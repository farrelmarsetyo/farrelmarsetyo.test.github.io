// Turns the my-site/ folder into the data the site is built from.
//
// loadSite never prints and never stops the program: it returns the content
// and a list of messages. What to do with the messages (print them, stop the
// build) is decided by the caller: see report.ts, check.ts and vitePlugin.ts.
// The only thing it writes is resized pictures, into a cache folder.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ITEM_TYPES, SECTION_IDS, SECTION_OF_TYPE } from '../../src/content/types.ts';
import { parsePdbId } from '../../src/viewer/pdbId.ts';
import type {
  AboutPage,
  ItemType,
  MenuSection,
  SectionId,
  SiteContent,
  SiteImage,
  SiteItem,
  SitePage,
} from '../../src/content/types.ts';
import { addressMismatch } from '../prerender/address.ts';
import type { Wording } from './defaults.ts';
import { ImageStore } from './images.ts';
import type { Asset } from './images.ts';
import { PAGE_FIELDS, knownEntries, readDetails, readItem, splitFile, textField } from './items.ts';
import type { DraftItem } from './items.ts';
import { imagesIn, renderInlineText, renderMarkdown, settleLinks } from './markdown.ts';
import type { Message } from './messages.ts';
import { MessageList } from './messages.ts';
import { SETTINGS_FILE, readSettings } from './settings.ts';
import { TODO_CAPITALS_HELP, closest, hasTodo } from './text.ts';
import { WORDING_FILE, readWording } from './wording.ts';
import { readYaml } from './yamlRead.ts';
import type { YEntry } from './yamlRead.ts';

export type { Asset } from './images.ts';
export type { Message, MessageLevel } from './messages.ts';

/** The folders that hold one file per item. */
export const CONTENT_FOLDERS = ['projects', 'publications', 'talks-and-awards', 'blog'] as const;

/** The folder each type of item is usually kept in. */
const FOLDER_OF_TYPE: Record<ItemType, (typeof CONTENT_FOLDERS)[number]> = {
  project: 'projects',
  igem: 'projects',
  publication: 'publications',
  talk: 'talks-and-awards',
  award: 'talks-and-awards',
  post: 'blog',
};
const TYPES_OF_FOLDER: Record<(typeof CONTENT_FOLDERS)[number], ItemType[]> = {
  projects: ['project', 'igem'],
  publications: ['publication'],
  'talks-and-awards': ['talk', 'award'],
  blog: ['post'],
};

/** The three pages, by file name in my-site/pages (without .md). */
const PAGE_NAMES = ['about', 'contact', 'about-this-simulation'] as const;

/** Every folder of my-site/ that is read. Folders that start with _ or . are left alone (_templates). */
const KNOWN_FOLDERS: readonly string[] = [...CONTENT_FOLDERS, 'pages', 'images', 'files'];

/** Files at the top of my-site/ that belong there. */
const KNOWN_TOP_FILES: readonly string[] = [SETTINGS_FILE, WORDING_FILE, 'START-HERE.md', 'README.md'];

export interface LoadOptions {
  /** The address the site is served under: "/" or "/repository-name/". */
  base?: string;
  /** Where resized pictures are kept between builds. */
  cacheDir?: string;
  /**
   * The address GitHub publishes the site at, when the build runs there (the
   * environment variable SITE_ADDRESS, see tools/prerender/address.ts). A
   * "site-address" in settings.yml that says something else gets a warning.
   */
  publishedAddress?: string | null;
}

export interface LoadResult {
  site: SiteContent;
  messages: Message[];
  /** Files the build has to copy into the finished site (pictures, the CV). */
  assets: Asset[];
}

function read(path: string): string | null {
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : null;
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

function listFolders(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

function sectionPath(id: SectionId): string {
  return id === 'home' ? '/' : `/${id}`;
}

export async function loadSite(dirPath: string, options: LoadOptions = {}): Promise<LoadResult> {
  const dir = resolve(dirPath);
  const base = options.base ?? '/';
  const cacheDir = options.cacheDir ?? resolve('node_modules/.cache/site-images');
  const messages: Message[] = [];

  const fileNames = listFiles(join(dir, 'files'));
  const fileExists = (name: string) => fileNames.includes(name);

  const wording: Wording = readWording(read(join(dir, WORDING_FILE)), messages);
  const settings = readSettings(read(join(dir, SETTINGS_FILE)), { messages, base, fileExists, fileNames });
  /** How a link to another website is marked inside running text. */
  const external = { sign: wording.signs.external, spoken: wording.accessibility.externalLink };
  /** Links to other pages of this site found in the texts: checked once the pages are known. */
  const siteLinks: { file: string; line?: number; href: string; key: string }[] = [];
  /** Links that are not a complete address ("igem-2025", "../about/"): explained once the pages are known. */
  const relativeLinks: { file: string; line?: number; href: string; key: string }[] = [];
  /**
   * What becomes of a link in a text that the build knows is wrong, by its key
   * (see settleLinks in markdown.ts): the address that was plainly meant, or
   * null when there is none, and then the words are shown without a link.
   * A dead link is never published; the warning says which of the two happened.
   */
  const linkFixes = new Map<string, string | null>();
  const images = new ImageStore(join(dir, 'images'), cacheDir, base);
  const assets: Asset[] = fileNames.map((name) => ({
    from: join(dir, 'files', name),
    to: `files/${name}`,
  }));
  const placeholderAlt = wording.content.placeholderImageAlt;

  /** Renders the text of an item or page, resizing any pictures used in it. */
  const renderBody = async (
    body: string,
    firstLine: number,
    msgs: MessageList,
    headingIds: boolean,
  ) => {
    const found = new Map<string, SiteImage>();
    for (const picture of imagesIn(body)) {
      if (found.has(picture.name)) continue;
      found.set(
        picture.name,
        await images.get({
          name: picture.name,
          alt: picture.alt,
          placeholderAlt,
          what: `the text uses the picture "${picture.name}"`,
          meanwhile: 'Leaving the picture out for now.',
          msgs,
          line: picture.line === undefined ? undefined : picture.line + firstLine,
        }),
      );
    }
    const rendered = renderMarkdown(body, { firstLine, headingIds, base, images: found, fileExists, external });
    for (const link of rendered.siteLinks) siteLinks.push({ file: msgs.file, ...link });
    for (const link of rendered.relativeLinks) relativeLinks.push({ file: msgs.file, ...link });
    for (const anchor of rendered.missingAnchors) {
      const guess = closest(anchor.hash, anchor.known);
      msgs.warning(
        `the text links to "#${anchor.hash}", but this text has no heading that gives "#${anchor.hash}", so the link does nothing.${guess ? ` Did you mean "#${guess}"?` : ''} The part after # is the heading in small letters with hyphens for spaces${anchor.known.length > 0 ? ` (now: ${anchor.known.map((a) => `#${a}`).join(', ')})` : ''}. To link to a heading of the About page from elsewhere, write /about/#heading.`,
        anchor.line,
      );
    }
    for (const slip of rendered.slips) {
      if (slip.kind === 'heading') {
        const signs = /^#+/.exec(slip.text)?.[0] ?? '##';
        msgs.warning(
          `the line "${slip.text}" looks like a heading, but there is no space after the ${signs} signs, so it is shown as plain text with the signs in front. Write it like this: ${signs} ${slip.text.slice(signs.length)}`,
          slip.line,
        );
      } else if (slip.kind === 'todo') {
        msgs.warning(`a paragraph starts "${slip.text}" and is shown on the site as written. ${TODO_CAPITALS_HELP}`, slip.line);
      } else {
        const picture = slip.text.startsWith('!');
        const target = /\(([^)]*)\)$/.exec(slip.text)?.[1].trim() ?? '';
        msgs.warning(
          `I can't read ${picture ? 'the picture' : 'the link'} ${slip.text} so it is shown on the page as typed, brackets and all. ` +
            (/\s/.test(target)
              ? `What is in the round brackets can't contain spaces. ${
                  /^(?:\.?\/)?files\//.test(target)
                    ? 'Rename the file in the files folder so its name has no spaces (for example with hyphens), and write the new name here.'
                    : picture
                      ? 'Write only the name of a picture in the images folder there.'
                      : 'Write one address there: a full address starting with https://, a page of this site like /about/, or files/name.pdf.'
                }`
              : `Check the brackets: ${picture ? '![what it shows](picture-name.jpg)' : '[words to click](https://example.org)'}`),
          slip.line,
        );
      }
    }
    for (const dropped of rendered.dropped) {
      msgs.todo(
        'text',
        `a ${dropped.kind} that starts "${dropped.start}" still says TODO, so it is left off the page.`,
        dropped.line,
      );
    }
    for (const missing of rendered.missingFiles) {
      const guess = closest(missing.name, fileNames);
      linkFixes.set(missing.key, null);
      msgs.warning(
        `the text links to files/${missing.name}, but there is no such file in the files folder, so the words are shown without a link for now.${guess ? ` Did you mean "files/${guess}"?` : ''} Upload it there, or check the spelling including capital letters.`,
        missing.line,
      );
    }
    return rendered;
  };

  // ---- items ---------------------------------------------------------------

  const drafts: DraftItem[] = [];
  const hiddenFiles = new Set<string>();
  const brokenFiles = new Set<string>();
  const allItemFiles: string[] = [];
  const slugOwner = new Map<string, string>();

  for (const folder of CONTENT_FOLDERS) {
    for (const name of listFiles(join(dir, folder))) {
      const file = `${folder}/${name}`;
      const msgs = new MessageList(messages, file);
      if (!/\.md$/i.test(name)) {
        // "my-project.md.txt" and "my-project.txt" both become "my-project.md".
        const wanted = `${name.replace(/\.[^.]*$/, '').replace(/\.md$/i, '')}.md`;
        msgs.warning(
          `this file is ignored because its name doesn't end in .md, so it is not on the site. If it is meant to be an item, rename it to ${wanted}  (open the file, press the pencil, change the name in the box above the text, then "Commit changes").`,
        );
        continue;
      }
      allItemFiles.push(file);

      const stem = name.replace(/\.md$/i, '');
      const slug = stem
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (slug === '') {
        msgs.error(
          'the name of this file has no letters or digits in it, and the name becomes the web address. Rename it to something like my-project.md',
        );
        brokenFiles.add(file);
        continue;
      }
      if (slug !== stem) {
        msgs.note(
          `the web address of this item will end in "${slug}", because addresses can't contain spaces, capital letters or special characters. To keep things simple, rename the file to ${slug}.md`,
        );
      }
      const owner = slugOwner.get(slug);
      if (owner) {
        msgs.error(
          `this file has the same name as ${owner}, and the file name becomes the web address, so two items would share one address. Rename one of them, for example to ${slug}-2.md`,
        );
        brokenFiles.add(file);
        continue;
      }
      slugOwner.set(slug, file);

      const source = readFileSync(join(dir, folder, name), 'utf8');
      const result = readItem(file, slug, source, msgs, { wording, base, fileExists, fileNames });
      if (result.state === 'ready') {
        drafts.push(result.item);
        // The type decides the menu section, not the folder. Say so when the two disagree.
        const usual = FOLDER_OF_TYPE[result.item.type];
        if (usual !== folder) {
          msgs.note(
            `this file is in the ${folder} folder, but it says "type: ${result.item.type}", and the type decides: it is shown under "${settings.menu.find((m) => m.id === SECTION_OF_TYPE[result.item.type])?.name ?? SECTION_OF_TYPE[result.item.type]}". If that is not what you meant, change the type (the ${folder} folder usually holds: ${TYPES_OF_FOLDER[folder].join(', ')}).`,
          );
        }
      } else if (result.state === 'hidden') hiddenFiles.add(file);
      else brokenFiles.add(file);
    }
  }

  // Things put where the site does not look: say so instead of ignoring them in silence.
  for (const folder of CONTENT_FOLDERS) {
    for (const inner of listFolders(join(dir, folder))) {
      new MessageList(messages, `${folder}/${inner}/`).warning(
        `this is a folder inside ${folder}, and I only read the files directly in ${folder}. Nothing in it is on the site. Move its .md files up into ${folder}.`,
      );
    }
  }
  // A template that was filled in where it is, instead of being copied first.
  for (const name of listFiles(join(dir, '_templates'))) {
    if (!/\.md$/i.test(name)) continue;
    const split = splitFile(readFileSync(join(dir, '_templates', name), 'utf8'));
    if (!split.ok) continue;
    const top = readYaml(split.details, split.detailsFirstLine);
    if (!top.ok || top.root === null || top.root.kind !== 'map') continue;
    const title = top.root.entries.find((e) => e.key === 'title');
    const type = top.root.entries.find((e) => e.key === 'type');
    if (!title || title.value.kind !== 'text' || title.value.value === '' || hasTodo(title.value.value)) continue;
    const typed = type && type.value.kind === 'text' ? type.value.value.toLowerCase() : '';
    const home = (ITEM_TYPES as readonly string[]).includes(typed) ? FOLDER_OF_TYPE[typed as ItemType] : 'projects';
    new MessageList(messages, `_templates/${name}`).warning(
      `this template has been filled in (its title is "${title.value.value}"), but the files in _templates are only blank examples and are never shown on the site. Copy everything in it into a new file in the ${home} folder, then put TODO back as the title here.`,
      title.line,
    );
  }
  for (const folder of listFolders(dir)) {
    if (KNOWN_FOLDERS.includes(folder)) continue;
    const guess = closest(folder, KNOWN_FOLDERS);
    new MessageList(messages, `${folder}/`).warning(
      `I don't read a folder called "${folder}", so nothing in it is on the site.${guess ? ` Did you mean "${guess}"?` : ''} The folders I read are ${KNOWN_FOLDERS.join(', ')}.`,
    );
  }
  for (const name of listFiles(dir)) {
    if (KNOWN_TOP_FILES.includes(name)) continue;
    const msgs = new MessageList(messages, name);
    if (/\.md$/i.test(name)) {
      msgs.warning(
        `this file is not in a folder, so it is not on the site. Move it into ${CONTENT_FOLDERS.join(', ')} (for an item) or pages (for a page).`,
      );
    } else if (/\.ya?ml$/i.test(name)) {
      const guess = closest(name.replace(/\.ya?ml$/i, '.yml'), [SETTINGS_FILE, WORDING_FILE]);
      msgs.warning(
        `I only read ${SETTINGS_FILE} and ${WORDING_FILE} here, so this file is ignored.${guess ? ` If it is meant to be ${guess}, rename it to exactly that.` : ''}`,
      );
    }
  }
  for (const name of listFiles(join(dir, 'pages'))) {
    const stem = name.replace(/\.md$/i, '');
    if (/\.md$/i.test(name) && (PAGE_NAMES as readonly string[]).includes(stem)) continue;
    const guess = closest(stem, PAGE_NAMES);
    new MessageList(messages, `pages/${name}`).warning(
      `the pages folder holds exactly three pages (${PAGE_NAMES.map((n) => `${n}.md`).join(', ')}), so this file is not on the site.${guess ? ` Did you mean "${guess}.md"?` : ''} A project, publication, talk, award or blog post goes into its own folder instead.`,
    );
  }

  const items: SiteItem[] = [];
  for (const draft of drafts) {
    const msgs = new MessageList(messages, draft.file);
    const image = draft.image
      ? await images.get({
          name: draft.image.name,
          alt: draft.title,
          placeholderAlt,
          what: `the image is set to "${draft.image.name}"`,
          msgs,
          line: draft.image.line,
        })
      : null;
    // Headings get an id here too, so a link can point at one (/igem/igem-2025/#results).
    const rendered = await renderBody(draft.body, draft.bodyFirstLine, msgs, true);
    const section = SECTION_OF_TYPE[draft.type];
    items.push({
      slug: draft.slug,
      file: draft.file,
      section,
      type: draft.type,
      title: draft.title,
      date: draft.date,
      summary: draft.summary,
      role: draft.role,
      authors: draft.authors,
      venue: draft.venue,
      links: draft.links,
      image,
      pdbId: draft.pdbId,
      featured: draft.featured,
      html: rendered.html,
      path: `/${section}/${draft.slug}`,
    });
  }
  items.sort(
    (a, b) => b.date.sortKey - a.date.sortKey || a.title.localeCompare(b.title, 'en'),
  );

  // ---- pages ---------------------------------------------------------------

  const loadPage = async (name: string, path: string, headingIds: boolean): Promise<AboutPage> => {
    const file = `pages/${name}.md`;
    const msgs = new MessageList(messages, file);
    const page: AboutPage = { title: null, html: '', path, headings: [] };
    const source = read(join(dir, 'pages', `${name}.md`));
    if (source === null) {
      msgs.warning(
        'this page is missing, so it is empty on the site. Bring it back from the History of the pages folder on github.com, or create a new file with this name.',
      );
      return page;
    }
    let body = source;
    let bodyFirstLine = 1;
    // A page may start with a details block (--- title: ... ---), but it does not have to.
    if (/^\uFEFF?\s*-{3,}\s*(\r?\n|$)/.test(source)) {
      const split = splitFile(source);
      if (!split.ok) {
        msgs.error(split.text, split.line);
        return page;
      }
      const details = readDetails(split, msgs);
      if (!details.ok) return page;
      const entries = knownEntries(details.map, PAGE_FIELDS, msgs, source.split(/\r?\n/)) as Map<
        string,
        YEntry
      >;
      const title = textField(entries, 'title', msgs, 'warning');
      if (title.state === 'ok') page.title = title.value;
      else if (title.state === 'todo') {
        msgs.todo('title', '"title" still says TODO, so the page uses its menu name.', title.line);
      }
      body = split.body;
      bodyFirstLine = split.bodyFirstLine;
    }
    const rendered = await renderBody(body, bodyFirstLine, msgs, headingIds);
    page.html = rendered.html;
    page.headings = rendered.headings;
    return page;
  };

  const withoutHeadings = (page: AboutPage): SitePage => ({
    title: page.title,
    html: page.html,
    path: page.path,
  });
  const pages: SiteContent['pages'] = {
    about: await loadPage('about', '/about', true),
    contact: withoutHeadings(await loadPage('contact', '/contact', true)),
    aboutThisSimulation: withoutHeadings(
      await loadPage('about-this-simulation', '/about-this-simulation', true),
    ),
  };

  // ---- photo and CV --------------------------------------------------------

  const settingsMsgs = new MessageList(messages, SETTINGS_FILE);
  // A wrong "site-address" breaks every link preview and search result, and nothing on the site shows it.
  const wrongAddress = addressMismatch(settings.siteAddress, options.publishedAddress);
  if (wrongAddress) settingsMsgs.warning(wrongAddress.text, settings.siteAddressLine);
  const photo = settings.photo
    ? await images.get({
        name: settings.photo.name,
        alt: settings.name,
        placeholderAlt,
        what: `your photo is set to "${settings.photo.name}"`,
        // The menu column leaves a missing photo out (no grey square next to the tagline).
        meanwhile: 'No photo is shown for now.',
        msgs: settingsMsgs,
        line: settings.photo.line,
      })
    : null;

  const cvFiles = fileNames.filter((n) => /^cv\.[a-z0-9]+$/i.test(n));
  const cvName = cvFiles.find((n) => /\.pdf$/i.test(n)) ?? cvFiles[0];
  const cv = cvName ? { url: `${base}files/${encodeURI(cvName)}`, fileName: cvName } : null;
  const cvButton = wording.content.downloadCv;
  if (!cv) {
    // A CV that was uploaded under another name, or into another folder, is the likely reason: point at it.
    const looksLikeCv = (n: string) => /\.(pdf|docx?|odt|rtf)$/i.test(n) && /(^|[^a-z])(cv|resume|curriculum)/i.test(n);
    const likely = fileNames.find((n) => looksLikeCv(n) && /\.pdf$/i.test(n)) ?? fileNames.find(looksLikeCv);
    const elsewhere = [
      ...listFiles(dir).map((n) => n),
      ...listFiles(join(dir, 'images')).map((n) => `images/${n}`),
      ...listFiles(join(dir, 'pages')).map((n) => `pages/${n}`),
    ].find((path) => looksLikeCv(path.split('/').pop() ?? ''));
    const renameHow = 'open it on github.com, press the pencil, change the name in the box above, then "Commit changes"';
    new MessageList(messages, 'files/').todo(
      'cv',
      likely && /\.pdf$/i.test(likely)
        ? `there is no CV yet, so the "${cvButton}" button is hidden. I found files/${likely}: if that is your CV, rename it to cv.pdf (${renameHow}).`
        : likely
          ? `there is no CV yet, so the "${cvButton}" button is hidden. I found files/${likely}: if that is your CV, save it as a PDF on your computer, name the PDF cv.pdf and upload it to the files folder.`
          : elsewhere
            ? `there is no CV yet, so the "${cvButton}" button is hidden. I found ${elsewhere}, but the CV has to be in the files folder: upload it there as cv.pdf.`
            : `there is no CV yet, so the "${cvButton}" button is hidden. Upload a file called cv.pdf to the files folder.`,
    );
  } else if (!/\.pdf$/i.test(cv.fileName)) {
    new MessageList(messages, `files/${cv.fileName}`).warning(
      `the "${cvButton}" button hands out this file, which is not a PDF. Many phones and browsers cannot open it. Save your CV as a PDF, name it cv.pdf and upload it to the files folder; then delete this file.`,
    );
  } else if (cvFiles.length > 1) {
    const others = cvFiles.filter((n) => n !== cv.fileName);
    new MessageList(messages, 'files/').note(
      `there is more than one CV in the files folder. The "${cvButton}" button uses ${cv.fileName}; ${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} not linked. Delete what you no longer need.`,
    );
  }

  // ---- counts and menu -----------------------------------------------------

  const counts = Object.fromEntries(SECTION_IDS.map((id) => [id, 0])) as Record<SectionId, number>;
  for (const item of items) counts[item.section]++;
  counts.home = items.length;
  counts.about = pages.about.headings.length;
  counts.contact = settings.links.length;

  const hasContent: Record<SectionId, boolean> = {
    home: true,
    research: counts.research > 0,
    publications: counts.publications > 0,
    igem: counts.igem > 0,
    'talks-and-awards': counts['talks-and-awards'] > 0,
    blog: counts.blog > 0,
    about: pages.about.html !== '',
    contact: pages.contact.html !== '' || settings.links.length > 0,
  };

  const menu: MenuSection[] = settings.menu.map((entry) => {
    const visible = entry.show && hasContent[entry.id];
    if (entry.show && !visible && settings.readable) {
      settingsMsgs.note(
        `the menu section "${entry.name}" hides itself for now because nothing in it is finished. It appears on its own as soon as there is something to show.`,
        entry.line,
      );
    }
    return { id: entry.id, name: entry.name, visible, path: sectionPath(entry.id), count: counts[entry.id] };
  });

  // ---- featured ------------------------------------------------------------
  // First the items listed in settings.yml, in that order; then every item
  // that says "featured: yes" in its own file, newest first. An item whose
  // menu section is not shown has no page, so it cannot be a card and does not
  // take one of the places.

  const shownSections = new Set<SectionId>(menu.filter((m) => m.visible).map((m) => m.id));
  const sectionName = (id: SectionId) => settings.menu.find((m) => m.id === id)?.name ?? id;
  let featured: string[] = [];
  for (const entry of settings.featured) {
    const cleaned = entry.path.replace(/^(?:\.?\/)?(?:my-site\/)?/, '');
    const withMd = /\.md$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
    const file =
      allItemFiles.find((f) => f === withMd) ??
      allItemFiles.find((f) => f.toLowerCase().endsWith(`/${withMd.toLowerCase()}`) && !withMd.includes('/'));
    const item = file ? items.find((i) => i.file === file) : undefined;
    if (item && !shownSections.has(item.section)) {
      settingsMsgs.warning(
        `"featured" lists ${item.file}, but its menu section "${sectionName(item.section)}" is not shown, so the item has no page and can't be a featured card. Set that section to show: yes in the menu, or take this line out.`,
        entry.line,
      );
      continue;
    }
    if (item) {
      if (!featured.includes(item.slug)) featured.push(item.slug);
      continue;
    }
    if (file && hiddenFiles.has(file)) {
      settingsMsgs.warning(
        `"featured" lists ${file}, but that item is still hidden because its title or date says TODO. It will be featured as soon as those are filled in.`,
        entry.line,
      );
    } else if (file) {
      settingsMsgs.warning(
        `"featured" lists ${file}, but that file has a mistake that has to be fixed first (see its own messages).`,
        entry.line,
      );
    } else {
      const guess = closest(withMd, allItemFiles);
      settingsMsgs.warning(
        `"featured" lists "${entry.path}", but there is no such file.${guess ? ` Did you mean "${guess}"?` : ''} Write the folder and the file name, like projects/igem-2025.md.`,
        entry.line,
      );
    }
  }
  if (featured.length > settings.featuredCount) {
    settingsMsgs.note(
      `"featured" lists ${featured.length} items but "featured-count" is ${settings.featuredCount}, so only the first ${settings.featuredCount} ${settings.featuredCount === 1 ? 'is' : 'are'} shown as big cards.`,
      settings.featuredLine,
    );
  }
  // items is sorted newest first already.
  for (const item of items) {
    if (!item.featured || featured.includes(item.slug)) continue;
    const draft = drafts.find((d) => d.file === item.file);
    const msgs = new MessageList(messages, item.file);
    if (!shownSections.has(item.section)) {
      msgs.note(
        `this item says "featured: yes", but its menu section "${sectionName(item.section)}" is not shown, so it has no page and can't be a featured card.`,
        draft?.featuredLine,
      );
      continue;
    }
    if (featured.length >= settings.featuredCount) {
      msgs.note(
        settings.featuredCount === 0
          ? 'this item says "featured: yes", but "featured-count" in settings.yml is 0, so no big cards are shown.'
          : `this item says "featured: yes", but the ${settings.featuredCount} ${settings.featuredCount === 1 ? 'place for a big card is' : 'places for big cards are'} already taken (the items listed under "featured" in settings.yml come first, then the newest). To show it, raise "featured-count" in settings.yml or put it in that list.`,
        draft?.featuredLine,
      );
      continue;
    }
    featured.push(item.slug);
  }
  featured = featured.slice(0, settings.featuredCount);

  // ---- links to other pages of the site ---------------------------------------
  // "/about/" in a text has to be a page that exists; a typo would only show
  // up as "page not found" for a visitor.

  const bio = settings.bio === '' ? { html: '', siteLinks: [], relativeLinks: [] } : renderInlineText(settings.bio, base, external);
  for (const link of bio.siteLinks) siteLinks.push({ file: SETTINGS_FILE, line: settings.bioLine, ...link });
  for (const link of bio.relativeLinks) relativeLinks.push({ file: SETTINGS_FILE, line: settings.bioLine, ...link });
  const knownPaths = new Map<string, string[]>();
  knownPaths.set('/', []);
  for (const section of menu) {
    if (!section.visible || section.id === 'home') continue;
    knownPaths.set(section.path, section.id === 'about' ? pages.about.headings.map((h) => h.id) : []);
  }
  for (const item of items) {
    if (shownSections.has(item.section)) knownPaths.set(item.path, []);
  }
  for (const link of siteLinks) {
    const [beforeHash, hash = ''] = link.href.split('#');
    const typedPath = beforeHash.split('?')[0];
    let path = typedPath.replace(/\/index\.html$/i, '/').replace(/\/+$/, '');
    try {
      path = decodeURIComponent(path);
    } catch {
      // Left as typed.
    }
    if (path === '') path = '/';
    const msgs = new MessageList(messages, link.file);
    // A link can open the molecule viewer: /view/1UBQ/, or ?view=1UBQ on any page. The id in it is
    // checked by the viewer's own rule, so that a slip is found here and not by a visitor.
    const viewPath = /^\/view\/([^/]+)$/.exec(path);
    const viewId = viewPath ? viewPath[1] : new URLSearchParams(beforeHash.split('?')[1] ?? '').get('view');
    if (viewId !== null && viewId !== '' && parsePdbId(viewId) === null) {
      msgs.warning(
        `the text links to ${link.href}, but "${viewId}" isn't a PDB id, so the molecule viewer will say it cannot use it. A PDB id has 4 characters and starts with a digit: write the link like /view/1UBQ/.`,
        link.line,
      );
    }
    // /view/1UBQ/ opens the start page with the molecule viewer; /view/ on its own opens the viewer empty.
    if (viewPath || path === '/view') continue;
    const anchors = knownPaths.get(path);
    if (anchors === undefined) {
      const guess = closest(path, [...knownPaths.keys()]);
      const hiddenItem = items.find((i) => i.path === path);
      // It would lead to "page not found": the words stay, the link goes.
      linkFixes.set(link.key, null);
      msgs.warning(
        hiddenItem
          ? `the text links to ${link.href}, but that item's menu section "${sectionName(hiddenItem.section)}" is not shown, so the link would lead to "page not found". The words are shown without a link for now.`
          : `the text links to ${link.href}, but there is no such page on this site, so the link would lead to "page not found". The words are shown without a link for now.${guess ? ` Did you mean "${guess === '/' ? '/' : `${guess}/`}"?` : ''} The address of an item is its menu section and its file name, like /igem/igem-2025/.`,
        link.line,
      );
    } else if (hash !== '' && path === '/about' && !anchors.includes(decodeURIComponent(hash))) {
      const guess = closest(hash, anchors);
      msgs.warning(
        `the text links to ${link.href}, but the About page has no heading that gives "#${hash}".${guess ? ` Did you mean "#${guess}"?` : ''} The part after # is the heading in small letters with hyphens for spaces${anchors.length > 0 ? ` (now: ${anchors.map((a) => `#${a}`).join(', ')})` : ''}.`,
        link.line,
      );
    }
  }

  // "igem-2025" or "../about/" in a text: the browser would look for it next to
  // the page the visitor happens to be on, and find nothing.
  for (const link of relativeLinks) {
    let typed = link.href;
    try {
      typed = decodeURIComponent(typed);
    } catch {
      // Left as typed.
    }
    // What was probably meant: a page whose address ends in the same name, or a file of that name.
    const name = typed.split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop()?.replace(/\.(md|markdown|html?)$/i, '') ?? '';
    const paths = [...knownPaths.keys()].filter((path) => path !== '/');
    const sameName = name === '' ? [] : paths.filter((path) => path.split('/').pop() === name);
    const page = name === '' ? undefined : (sameName[0] ?? closest(`/${name}`, paths) ?? undefined);
    const sameFile = fileNames.find((fileName) => fileName === typed);
    const file = sameFile ?? (page ? undefined : (closest(typed, fileNames) ?? undefined));
    const guess = file ? ` Did you mean "files/${file}"?` : page ? ` Did you mean "${page}/"?` : '';
    // Plainly meant: a file with exactly that name, or the one page whose address ends in exactly that name.
    const meant = sameFile !== undefined ? `files/${sameFile}` : sameName.length === 1 && sameFile === undefined ? `${sameName[0]}/` : null;
    linkFixes.set(link.key, meant === null ? null : meant.startsWith('files/') ? `${base}files/${encodeURI(meant.slice(6))}` : `${base.replace(/\/+$/, '')}${meant}`);
    new MessageList(messages, link.file).warning(
      meant !== null
        ? `the text links to "${typed}", which is not a complete address. I'm using "${meant}" for it, because that is the only ${meant.startsWith('files/') ? 'file' : 'page'} with that name. To make this message go away, write ${meant} in the link yourself.`
        : `the text links to "${typed}", which is not a complete address, so the link would lead to "page not found". The words are shown without a link for now.${guess} For a page of this site, write its address from the top, starting with / (like /igem/igem-2025/). For another website, write the full address starting with https://. For a file in the files folder, write files/name.pdf.`,
      link.line,
    );
  }

  // Now that every link has been judged: give each its final form in the texts.
  const settle = (html: string): string => settleLinks(html, (key) => linkFixes.get(key));
  for (const item of items) item.html = settle(item.html);
  for (const page of [pages.about, pages.contact, pages.aboutThisSimulation]) page.html = settle(page.html);
  bio.html = settle(bio.html);

  const site: SiteContent = {
    settings: {
      name: settings.name,
      tagline: settings.tagline,
      bio: settings.bio,
      bioHtml: bio.html,
      affiliation: settings.affiliation,
      photo,
      siteAddress: settings.siteAddress,
      links: settings.links,
      menu,
      layout: {
        menuSide: settings.menuSide,
        menuWidth: settings.menuWidth,
        contentWidth: settings.contentWidth,
      },
      font: settings.font,
      textSize: settings.textSize,
      theme: settings.theme,
      colours: settings.colours,
      protein: { default: settings.proteinId, heat: settings.heat, challenge: settings.challenge },
      featuredCount: settings.featuredCount,
    },
    wording,
    items,
    pages,
    cv,
    featured,
    counts,
  };

  if (!existsSync(dir)) {
    messages.length = 0;
    messages.push({
      level: 'error',
      file: '.',
      text: `I couldn't find the content folder (${dirPath}). It has to be called my-site and sit at the top of the repository.`,
    });
  }

  // Assets: pictures first resized, then the files folder. No duplicates.
  const seen = new Set<string>();
  const allAssets = [...images.assets, ...assets].filter((a) => !seen.has(a.to) && seen.add(a.to));

  return { site, messages, assets: allAssets };
}
