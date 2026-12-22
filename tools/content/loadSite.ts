// Turns the my-site/ folder into the data the site is built from.
//
// loadSite never prints and never stops the program: it returns the content
// and a list of messages. What to do with the messages (print them, stop the
// build) is decided by the caller: see report.ts, check.ts and vitePlugin.ts.
// The only thing it writes is resized pictures, into a cache folder.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SECTION_IDS, SECTION_OF_TYPE } from '../../src/content/types';
import type {
  AboutPage,
  MenuSection,
  SectionId,
  SiteContent,
  SiteImage,
  SiteItem,
  SitePage,
} from '../../src/content/types';
import type { Wording } from './defaults';
import { ImageStore } from './images';
import type { Asset } from './images';
import { PAGE_FIELDS, knownEntries, readDetails, readItem, splitFile, textField } from './items';
import type { DraftItem } from './items';
import { imagesIn, renderInline, renderMarkdown } from './markdown';
import type { Message } from './messages';
import { MessageList } from './messages';
import { SETTINGS_FILE, readSettings } from './settings';
import { closest } from './text';
import { WORDING_FILE, readWording } from './wording';
import type { YEntry } from './yamlRead';

export type { Asset } from './images';
export type { Message, MessageLevel } from './messages';

/** The folders that hold one file per item. */
export const CONTENT_FOLDERS = ['projects', 'publications', 'talks-and-awards'] as const;

export interface LoadOptions {
  /** The address the site is served under: "/" or "/repository-name/". */
  base?: string;
  /** Where resized pictures are kept between builds. */
  cacheDir?: string;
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
  const settings = readSettings(read(join(dir, SETTINGS_FILE)), { messages, base, fileExists });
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
    const rendered = renderMarkdown(body, { firstLine, headingIds, base, images: found, fileExists });
    for (const dropped of rendered.dropped) {
      msgs.todo(
        'text',
        `a ${dropped.kind} that starts "${dropped.start}" still says TODO, so it is left off the page.`,
        dropped.line,
      );
    }
    for (const missing of rendered.missingFiles) {
      const guess = closest(missing.name, fileNames);
      msgs.warning(
        `the text links to files/${missing.name}, but there is no such file in the files folder.${guess ? ` Did you mean "files/${guess}"?` : ''} Upload it there, or check the spelling including capital letters.`,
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
        msgs.warning(
          `this file is ignored because its name doesn't end in .md. If it is meant to be an item, rename it to ${name.replace(/\.[^.]*$/, '')}.md`,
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
      const result = readItem(file, slug, source, msgs, { wording, base, fileExists });
      if (result.state === 'ready') drafts.push(result.item);
      else if (result.state === 'hidden') hiddenFiles.add(file);
      else brokenFiles.add(file);
    }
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
    const rendered = await renderBody(draft.body, draft.bodyFirstLine, msgs, false);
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
  const photo = settings.photo
    ? await images.get({
        name: settings.photo.name,
        alt: settings.name,
        placeholderAlt,
        what: `your photo is set to "${settings.photo.name}"`,
        msgs: settingsMsgs,
        line: settings.photo.line,
      })
    : null;

  const cvFiles = fileNames.filter((n) => /^cv\.[a-z0-9]+$/i.test(n));
  const cvName = cvFiles.find((n) => /\.pdf$/i.test(n)) ?? cvFiles[0];
  const cv = cvName ? { url: `${base}files/${encodeURI(cvName)}`, fileName: cvName } : null;
  if (!cv) {
    new MessageList(messages, 'files/').todo(
      'cv',
      'there is no CV yet, so the "Download CV" button is hidden. Upload a file called cv.pdf to the files folder.',
    );
  }

  // ---- featured ------------------------------------------------------------

  let featured: string[] = [];
  if (settings.featured.length > 0) {
    for (const entry of settings.featured) {
      const cleaned = entry.path.replace(/^(?:\.?\/)?(?:my-site\/)?/, '');
      const withMd = /\.md$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
      const file =
        allItemFiles.find((f) => f === withMd) ??
        allItemFiles.find((f) => f.toLowerCase().endsWith(`/${withMd.toLowerCase()}`) && !withMd.includes('/'));
      const item = file ? items.find((i) => i.file === file) : undefined;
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
  } else {
    featured = items.filter((i) => i.featured).map((i) => i.slug);
  }
  featured = featured.slice(0, settings.featuredCount);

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

  const site: SiteContent = {
    settings: {
      name: settings.name,
      tagline: settings.tagline,
      bio: settings.bio,
      bioHtml: settings.bio === '' ? '' : renderInline(settings.bio),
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
