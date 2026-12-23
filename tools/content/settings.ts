// Reads my-site/settings.yml.
//
// Every setting has a default in defaults.ts. A setting that is missing or
// has a value the site cannot use falls back to its default with a warning
// that says what was found, what is allowed and what is used instead.

import { SECTION_IDS } from '../../src/content/types.ts';
import type {
  FontId,
  MenuSide,
  Palette,
  SectionId,
  SiteLink,
  ThemeChoice,
} from '../../src/content/types.ts';
import {
  COLOUR_NAMES,
  DEFAULT_SETTINGS,
  HEAT_FOLDS_UP_TO,
  MENU_ENTRY_NAMES,
  PROTEIN_NAMES,
  SETTING_CHOICES,
  SETTING_NAMES,
  SETTING_RANGES,
} from './defaults.ts';
import type { SettingName } from './defaults.ts';
import type { Message } from './messages.ts';
import { MessageList } from './messages.ts';
import { andList, closest, didYouMean, hasTodo, isOnlyTodo } from './text.ts';
import { LINK_HELP, contrast, linkTrouble, linksAsText, toColour, toLink, toWholeNumber, toYesNo } from './values.ts';
import { curlyQuoted, curlyQuotesHelp, hashHelp, readYaml, trailingNoteHelp, trailingNotes } from './yamlRead.ts';
import type { YEntry, YValue } from './yamlRead.ts';

export const SETTINGS_FILE = 'settings.yml';

export interface ReadMenuEntry {
  id: SectionId;
  name: string;
  show: boolean;
  line?: number;
}

/** Settings as read from the file, before pictures and menu counts are worked out. */
export interface ReadSettings {
  name: string;
  tagline: string;
  bio: string;
  /** The line of "bio:" in the file, when it is there. */
  bioLine?: number;
  affiliation: string;
  photo: { name: string; line: number } | null;
  siteAddress: string | null;
  /** The line of "site-address" in the file, when it is there. */
  siteAddressLine?: number;
  links: SiteLink[];
  menu: ReadMenuEntry[];
  featured: { path: string; line: number }[];
  featuredLine?: number;
  /** False when settings.yml was missing or could not be read at all. */
  readable: boolean;
  featuredCount: number;
  menuSide: MenuSide;
  menuWidth: number;
  contentWidth: number;
  font: FontId;
  textSize: number;
  theme: ThemeChoice;
  colours: { light: Palette; dark: Palette };
  proteinId: string;
  heat: number;
  challenge: boolean;
}

export interface SettingsContext {
  messages: Message[];
  /** The site's base path, e.g. "/". */
  base: string;
  /** Whether a file exists in my-site/files. */
  fileExists: (name: string) => boolean;
  /** The names of the files in my-site/files, for "did you mean". */
  fileNames?: readonly string[];
}

function defaultMenu(): ReadMenuEntry[] {
  return DEFAULT_SETTINGS.menu.map((m) => ({ id: m.section, name: m.name, show: m.show }));
}

export function defaultSettings(): ReadSettings {
  const d = DEFAULT_SETTINGS;
  return {
    name: d.name,
    tagline: d.tagline,
    bio: d.bio,
    affiliation: d.affiliation,
    photo: null,
    siteAddress: d['site-address'],
    links: [],
    menu: defaultMenu(),
    featured: [],
    readable: true,
    featuredCount: d['featured-count'],
    menuSide: d['menu-side'],
    menuWidth: d['menu-width'],
    contentWidth: d['content-width'],
    font: d.font,
    textSize: d['text-size'],
    theme: d.theme,
    colours: { light: { ...d['colours-light'] }, dark: { ...d['colours-dark'] } },
    proteinId: PROTEIN_NAMES[d.protein],
    heat: d.heat,
    challenge: d.challenge,
  };
}

function describe(value: YValue): string {
  return value.kind === 'list' ? 'a list' : 'a group of indented lines';
}

export function readSettings(source: string | null, ctx: SettingsContext): ReadSettings {
  const msgs = new MessageList(ctx.messages, SETTINGS_FILE);
  const result = defaultSettings();

  if (source === null) {
    msgs.error(
      'this file is missing, and the site needs it for your name, menu and colours. Bring it back from the History of the my-site folder on github.com.',
    );
    result.readable = false;
    return result;
  }

  const parsed = readYaml(source);
  if (!parsed.ok) {
    msgs.error(parsed.problem.text, parsed.problem.line);
    result.readable = false;
    return result;
  }
  if (parsed.root === null || parsed.root.kind !== 'map') {
    msgs.error(
      'this file has no settings in it. Each setting is a name, a colon, a space and a value, for example  name: Farrel  . Bring the file back from its History on github.com if it was emptied by accident.',
    );
    result.readable = false;
    return result;
  }

  // "menu-width: 320 # a bit wider": the note is part of the value. Said first, so the
  // message about the value itself (not a number, not an allowed word) makes sense.
  for (const found of trailingNotes(parsed.root)) msgs.warning(trailingNoteHelp(found), found.line);
  for (const found of curlyQuoted(parsed.root)) msgs.warning(curlyQuotesHelp(found), found.line);

  const sourceLines = source.split(/\r?\n/);
  const entries = new Map<SettingName, YEntry>();
  /** Settings that are there under a misspelt name: no second warning for those. */
  const misspelt = new Set<string>();

  // Which settings are there, which are unknown, which are written twice.
  for (const entry of parsed.root.entries) {
    if (!(SETTING_NAMES as string[]).includes(entry.key)) {
      let hint = didYouMean(entry.key, SETTING_NAMES);
      const guess = closest(entry.key, SETTING_NAMES);
      if (guess) misspelt.add(guess);
      if (hint === '') {
        // A line that lost its two leading spaces drops out of its group.
        let above = entry.line - 2;
        while (above >= 0 && /^\s*(#.*)?$/.test(sourceLines[above])) above--;
        if (above >= 0 && /^\s+\S/.test(sourceLines[above])) {
          hint =
            ' If it belongs to the group above it, put two spaces at the start of the line so it lines up with that group.';
        }
      }
      msgs.warning(
        `I don't know a setting called "${entry.key}", so I'm ignoring it.${hint}${hint === '' ? ` Delete the line, or check its spelling: the settings I know are ${andList(SETTING_NAMES)}.` : ''}`,
        entry.line,
      );
      continue;
    }
    const name = entry.key as SettingName;
    const earlier = entries.get(name);
    if (earlier) {
      msgs.warning(
        `"${name}" is written twice (also on line ${earlier.line}). I'm using this one; delete the other.`,
        entry.line,
      );
    }
    entries.set(name, entry);
  }

  const show = (value: unknown): string => {
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    return String(value);
  };

  const missing = (name: SettingName, used: unknown): void => {
    // Already reported as a misspelt name, with a "did you mean".
    if (misspelt.has(name)) return;
    msgs.warning(
      `the setting "${name}" is missing, so I'm using ${show(used)}. To choose it yourself, add a line like this: ${name}: ${show(used)}`,
    );
  };

  /** A setting that may be empty was deleted: say what the site does without it and how to bring the line back. */
  const absent = (name: SettingName, consequence: string, line: string): void => {
    if (misspelt.has(name)) return;
    msgs.warning(`the setting "${name}" is missing, so ${consequence}. To bring it back, add a line like this: ${line}`);
  };

  // ---- plain text ---------------------------------------------------------

  const text = (name: 'name' | 'tagline' | 'bio' | 'affiliation'): string => {
    const fallback = DEFAULT_SETTINGS[name];
    const entry = entries.get(name);
    if (!entry) {
      if (name === 'name') missing(name, fallback);
      else absent(name, 'nothing is shown for it', `${name}: TODO`);
      return fallback;
    }
    if (entry.value.kind !== 'text') {
      msgs.warning(
        `"${name}" should be plain text, but I found ${describe(entry.value)}. Write it on one line after the colon, in double quotes if it contains punctuation.`,
        entry.line,
      );
      return fallback;
    }
    if (hasTodo(entry.value.value)) {
      msgs.todo(name, `"${name}" still says TODO, so it is left off the site.`, entry.line);
      return fallback;
    }
    if (entry.value.value === '' && entry.value.lostToHash !== undefined) {
      msgs.warning(`${hashHelp(name, entry.value.lostToHash)}  ${name === 'name' ? `The site shows "${fallback}" for now.` : 'Leaving it off for now.'}`, entry.line);
      return fallback;
    }
    if (entry.value.value === '' && name === 'name') {
      msgs.warning(`"name" is empty, so the site shows "${fallback}". Write your name after the colon.`, entry.line);
      return fallback;
    }
    return entry.value.value.replace(/\s*\n\s*/g, ' ').trim();
  };

  result.name = text('name');
  result.tagline = text('tagline');
  result.bio = text('bio');
  result.bioLine = entries.get('bio')?.line;
  result.affiliation = text('affiliation');

  // ---- photo --------------------------------------------------------------

  const photo = entries.get('photo');
  if (!photo) absent('photo', 'no photo is shown', 'photo: TODO');
  if (photo) {
    if (photo.value.kind !== 'text') {
      msgs.warning(
        `"photo" should be the name of one file in the images folder, for example farrel.jpg, but I found ${describe(photo.value)}. No photo is shown for now.`,
        photo.line,
      );
    } else if (hasTodo(photo.value.value)) {
      msgs.todo('photo', '"photo" still says TODO, so no photo is shown.', photo.line);
    } else if (photo.value.value !== '') {
      result.photo = { name: photo.value.value, line: photo.line };
    }
  }

  // ---- site address -------------------------------------------------------

  const address = entries.get('site-address');
  if (!address) absent('site-address', 'the address is left to GitHub', 'site-address: TODO');
  if (address) {
    if (address.value.kind !== 'text') {
      msgs.warning(
        `"site-address" should be one web address, but I found ${describe(address.value)}. Write it like https://yourname.github.io`,
        address.line,
      );
    } else if (hasTodo(address.value.value)) {
      msgs.todo(
        'site-address',
        '"site-address" still says TODO. That is fine: when GitHub publishes the site, the address is filled in by itself. Write it here only if a shared link or a search result shows the wrong address.',
        address.line,
      );
    } else if (address.value.value !== '') {
      const link = toLink('site', address.value.value, ctx.base, () => false);
      if (link && link.kind === 'web') {
        result.siteAddress = link.href.replace(/\/+$/, '');
        result.siteAddressLine = address.line;
      } else {
        msgs.warning(
          `"site-address" is "${address.value.value}", which isn't a web address. Write it like https://yourname.github.io  Leaving it out for now.`,
          address.line,
        );
      }
    }
  }

  // ---- links --------------------------------------------------------------

  const links = entries.get('links');
  if (!links && !misspelt.has('links')) {
    msgs.warning(
      'the group "links" is missing, so no links are shown. To bring it back, add a line  links:  and under it one line per link with two spaces in front, like this:  GitHub: https://github.com/your-name',
    );
  }
  if (links) {
    if (links.value.kind === 'text') {
      // Only "links: TODO" is a placeholder. A text that merely has TODO somewhere
      // in it is a group that went wrong, and must not pass without a message.
      if (isOnlyTodo(links.value.value)) {
        msgs.todo('links', '"links" still says TODO, so no links are shown.', links.line);
      } else if (links.value.value !== '') {
        msgs.warning(linksAsText(links.value, 'Email: you@example.com'), links.line);
      }
    } else if (links.value.kind === 'list') {
      msgs.warning(
        'the lines under "links" start with a dash, but each link is written as a word, a colon and an address, like this:  GitHub: https://github.com/you  . Remove the dashes.',
        links.line,
      );
    } else {
      const all = links.value.entries;
      for (const entry of all) {
        if (entry.key === '') continue;
        const twin = all.find((e) => e !== entry && e.key === entry.key && e.line < entry.line);
        if (twin) {
          msgs.warning(`there are two links called "${entry.key}" (also on line ${twin.line}), and both are shown. Give one of them another name, or delete it.`, entry.line);
        }
        if (entry.value.kind !== 'text') {
          msgs.warning(
            `the link "${entry.key}" should be one address on the same line, but I found ${describe(entry.value)}. ${LINK_HELP}`,
            entry.line,
          );
          continue;
        }
        const value = entry.value.value;
        if (hasTodo(value)) {
          msgs.todo(`links: ${entry.key}`, `the link "${entry.key}" still says TODO, so it is not shown.`, entry.line);
          continue;
        }
        if (value === '') {
          msgs.warning(
            `the link "${entry.key}" has no address, so it is not shown. Add the address after the colon, or delete the line.`,
            entry.line,
          );
          continue;
        }
        const link = toLink(entry.key, value, ctx.base, ctx.fileExists);
        if (!link) {
          msgs.warning(linkTrouble(entry.key, value, ctx.fileNames), entry.line);
          continue;
        }
        result.links.push(link);
      }
    }
  }

  // ---- numbers, choices, yes/no ------------------------------------------

  const number = (name: keyof typeof SETTING_RANGES): number => {
    const fallback = DEFAULT_SETTINGS[name];
    const [min, max] = SETTING_RANGES[name];
    const allowed = `a whole number from ${min} to ${max}`;
    const entry = entries.get(name);
    if (!entry) {
      missing(name, fallback);
      return fallback;
    }
    if (entry.value.kind !== 'text') {
      msgs.warning(
        `"${name}" should be ${allowed}, but I found ${describe(entry.value)}. Using ${fallback} for now.`,
        entry.line,
      );
      return fallback;
    }
    const raw = entry.value.value;
    if (raw === '') {
      msgs.warning(`"${name}" has no value. It has to be ${allowed}. Using ${fallback} for now.`, entry.line);
      return fallback;
    }
    if (hasTodo(raw)) {
      msgs.todo(name, `"${name}" still says TODO, so the site uses ${fallback}.`, entry.line);
      return fallback;
    }
    const value = toWholeNumber(raw);
    if (value === null) {
      msgs.warning(
        `"${name}" is "${raw}", but it has to be ${allowed}, written with digits only (no "px" or other words). Using ${fallback} for now.`,
        entry.line,
      );
      return fallback;
    }
    if (value < min || value > max) {
      msgs.warning(
        `"${name}" is ${value}, but it has to be ${allowed}. Using ${fallback} for now.`,
        entry.line,
      );
      return fallback;
    }
    return value;
  };

  const choice = <N extends keyof typeof SETTING_CHOICES>(name: N): string => {
    const fallback = DEFAULT_SETTINGS[name] as string;
    const options = SETTING_CHOICES[name] as readonly string[];
    const entry = entries.get(name);
    if (!entry) {
      missing(name, fallback);
      return fallback;
    }
    if (entry.value.kind !== 'text') {
      msgs.warning(
        `"${name}" should be one of ${andList(options)}, but I found ${describe(entry.value)}. Using ${fallback} for now.`,
        entry.line,
      );
      return fallback;
    }
    const raw = entry.value.value;
    if (raw === '') {
      msgs.warning(
        `"${name}" has no value. The allowed values are ${andList(options)}. Using ${fallback} for now.`,
        entry.line,
      );
      return fallback;
    }
    if (hasTodo(raw)) {
      msgs.todo(name, `"${name}" still says TODO, so the site uses ${fallback}.`, entry.line);
      return fallback;
    }
    const match = options.find((o) => o === raw.toLowerCase().replace(/[\s_]+/g, '-'));
    if (match) return match;
    msgs.warning(
      `"${name}" is "${raw}", but the allowed values are ${andList(options)}.${didYouMean(raw, options)} Using ${fallback} for now.`,
      entry.line,
    );
    return fallback;
  };

  const yesNo = (name: 'challenge'): boolean => {
    const fallback = DEFAULT_SETTINGS[name];
    const entry = entries.get(name);
    if (!entry) {
      missing(name, fallback);
      return fallback;
    }
    const raw = entry.value.kind === 'text' ? entry.value.value : null;
    if (raw !== null && hasTodo(raw)) {
      msgs.todo(name, `"${name}" still says TODO, so the site uses ${show(fallback)}.`, entry.line);
      return fallback;
    }
    const value = raw === null ? null : toYesNo(raw);
    if (value === null) {
      msgs.warning(
        `"${name}" is ${raw === null || raw === '' ? 'empty' : `"${raw}"`}, but it has to be yes or no. Using ${show(fallback)} for now.`,
        entry.line,
      );
      return fallback;
    }
    return value;
  };

  result.featuredCount = number('featured-count');
  result.menuSide = choice('menu-side') as MenuSide;
  result.menuWidth = number('menu-width');
  result.contentWidth = number('content-width');
  result.font = choice('font') as FontId;
  result.textSize = number('text-size');
  result.theme = choice('theme') as ThemeChoice;
  result.heat = number('heat');
  if (result.heat > HEAT_FOLDS_UP_TO) {
    msgs.note(
      `"heat" is ${result.heat}. Above about ${HEAT_FOLDS_UP_TO} the protein folds slowly or only part of the way, and from 50 it does not fold at all, so a visitor's first sight is a loose chain that keeps moving. That is how heat works, not a mistake; for a protein that folds by itself when the site opens, use ${DEFAULT_SETTINGS.heat}.`,
      entries.get('heat')?.line,
    );
  }
  result.challenge = yesNo('challenge');

  // ---- protein ------------------------------------------------------------

  {
    const entry = entries.get('protein');
    const raw = entry && entry.value.kind === 'text' ? entry.value.value : '';
    const byId = Object.entries(PROTEIN_NAMES).find(([, id]) => id === raw.toUpperCase());
    // The PDB id itself (1YRF) is accepted as well as the name (villin).
    result.proteinId = byId ? byId[1] : PROTEIN_NAMES[choice('protein')];
  }

  // ---- colours ------------------------------------------------------------

  const palette = (name: 'colours-light' | 'colours-dark'): Palette => {
    const fallback = DEFAULT_SETTINGS[name];
    const entry = entries.get(name);
    const out: Palette = { ...fallback };
    if (!entry) {
      if (misspelt.has(name)) return out;
      msgs.warning(
        `the group "${name}" is missing, so I'm using the built-in colours. To choose your own, copy the group back from the History of this file on github.com.`,
      );
      return out;
    }
    if (entry.value.kind !== 'map') {
      msgs.warning(
        `"${name}" should be followed by five indented lines (background, text, muted, line, accent), each with a colour in quotes. Using the built-in colours for now.`,
        entry.line,
      );
      return out;
    }
    const seen = new Set<string>();
    const lines = new Map<string, number>();
    for (const colour of entry.value.entries) {
      if (!(COLOUR_NAMES as readonly string[]).includes(colour.key)) {
        msgs.warning(
          `"${name}" has no colour called "${colour.key}", so I'm ignoring it.${didYouMean(colour.key, COLOUR_NAMES)} The colours are ${andList(COLOUR_NAMES)}.`,
          colour.line,
        );
        continue;
      }
      const key = colour.key as keyof Palette;
      seen.add(key);
      lines.set(key, colour.line);
      const raw = colour.value.kind === 'text' ? colour.value.value : null;
      if (raw === '') {
        const typed = /#\s*([0-9a-fA-F]{3,8})\b/.exec(sourceLines[colour.line - 1] ?? '');
        if (typed) {
          msgs.warning(
            `the colour "${key}" in ${name} has no quotes around it, so everything from the # onwards is read as a note and the colour is lost. Put it in double quotes, like this: ${key}: "#${typed[1]}"  Using ${fallback[key]} for now.`,
            colour.line,
          );
        } else {
          msgs.warning(
            `the colour "${key}" in ${name} has no value. Write a colour in double quotes, like this: ${key}: "${fallback[key]}"  Using ${fallback[key]} for now.`,
            colour.line,
          );
        }
        continue;
      }
      if (raw !== null && hasTodo(raw)) {
        msgs.todo(`${name}: ${key}`, `the colour "${key}" in ${name} still says TODO, so the site uses ${fallback[key]}.`, colour.line);
        continue;
      }
      const value = raw === null ? null : toColour(raw);
      if (value === null) {
        msgs.warning(
          `the colour "${key}" in ${name} is ${raw === null ? 'not a single value' : `"${raw}"`}, but a colour is a # followed by 6 digits or letters from a to f, in double quotes, like "${fallback[key]}". Using ${fallback[key]} for now.`,
          colour.line,
        );
        continue;
      }
      out[key] = value;
    }
    for (const key of COLOUR_NAMES) {
      if (!seen.has(key)) {
        msgs.warning(
          `"${name}" has no line for "${key}", so I'm using ${fallback[key]}. To choose it yourself, add this line under ${name} with two spaces in front: ${key}: "${fallback[key]}"`,
          entry.line,
        );
      }
    }
    // Readability (WCAG AA). The colour is still used; this is advice.
    for (const key of ['text', 'muted', 'accent'] as const) {
      const ratio = contrast(out[key], out.background);
      if (ratio < 4.5) {
        msgs.warning(
          `in ${name}, "${key}" (${out[key]}) is hard to read on the background (${out.background}): the contrast is ${ratio.toFixed(1)} and should be at least 4.5. Pick a colour that is further from the background.`,
          lines.get(key) ?? entry.line,
        );
      }
    }
    return out;
  };

  result.colours = { light: palette('colours-light'), dark: palette('colours-dark') };

  // ---- menu ---------------------------------------------------------------

  const menu = entries.get('menu');
  if (!menu) {
    if (!misspelt.has('menu')) msgs.warning(
      'the group "menu" is missing, so I\'m using the built-in menu. To change the menu, copy the group back from the History of this file on github.com.',
    );
  } else if (menu.value.kind !== 'list') {
    msgs.warning(
      '"menu" should be followed by one block per section, each starting with  - section:  . I couldn\'t find any, so I\'m using the built-in menu.',
      menu.line,
    );
  } else {
    const read: ReadMenuEntry[] = [];
    // A block that lost its dash runs into the block above it: the same name is
    // then there twice. Take the two apart again and say which line needs the dash.
    const blocks: { line: number; entries: YEntry[] }[] = [];
    for (const block of menu.value.items) {
      if (block.kind !== 'map') {
        msgs.warning(
          'this block of the menu should have three lines (section, name, show), the first starting with a dash. I\'m skipping it.',
          block.line,
        );
        continue;
      }
      let current: { line: number; entries: YEntry[] } = { line: block.line, entries: [] };
      blocks.push(current);
      for (const e of block.entries) {
        const repeated = (MENU_ENTRY_NAMES as readonly string[]).includes(e.key) && current.entries.some((earlier) => earlier.key === e.key);
        if (repeated && e.key === 'section') {
          const typed = (sourceLines[e.line - 1] ?? '').trim();
          msgs.warning(
            `this block of the menu has a second "section" line, so two blocks have run together. A new block has to start with a dash: write this line as  - ${typed}  (two spaces, a dash, a space). I'm reading it as the start of a new block for now.`,
            e.line,
          );
          current = { line: e.line, entries: [] };
          blocks.push(current);
        } else if (repeated) {
          msgs.warning(
            `this block of the menu has two "${e.key}" lines. I'm using this one; delete the other. (If a new block was meant to start here, its first line has to be  - section: ...  with a dash.)`,
            e.line,
          );
        }
        current.entries.push(e);
      }
    }
    for (const block of blocks) {
      let section: YEntry | undefined;
      let name: YEntry | undefined;
      let showEntry: YEntry | undefined;
      for (const e of block.entries) {
        if (e.key === 'section') section = e;
        else if (e.key === 'name') name = e;
        else if (e.key === 'show') showEntry = e;
        else {
          msgs.warning(
            `a menu block has a line called "${e.key}", which I don't know, so I'm ignoring it.${didYouMean(e.key, MENU_ENTRY_NAMES)} A block has section, name and show.`,
            e.line,
          );
        }
      }
      if (!section || section.value.kind !== 'text' || section.value.value === '') {
        msgs.warning(
          `this block of the menu has no "section" line, so I don't know which part of the site it is and I'm skipping it. Add a line like  - section: research  . Allowed: ${SECTION_IDS.join(', ')}.`,
          block.line,
        );
        continue;
      }
      const id = section.value.value.toLowerCase();
      if (!(SECTION_IDS as readonly string[]).includes(id)) {
        msgs.warning(
          `the menu has a section called "${section.value.value}", which doesn't exist, so I'm skipping it.${didYouMean(id, SECTION_IDS)} Allowed: ${SECTION_IDS.join(', ')}. (To rename a menu entry, change its "name" line instead.)`,
          section.line,
        );
        continue;
      }
      if (read.some((r) => r.id === id)) {
        msgs.warning(
          `the menu lists the section "${id}" twice. I'm keeping the first block; delete this one.`,
          section.line,
        );
        continue;
      }
      const fallbackName = DEFAULT_SETTINGS.menu.find((m) => m.section === id)!.name;
      let label = fallbackName;
      if (name && name.value.kind === 'text' && name.value.value !== '') {
        if (hasTodo(name.value.value)) {
          msgs.todo(`menu: ${id}`, `the menu name of "${id}" still says TODO, so the menu shows "${fallbackName}".`, name.line);
        } else {
          label = name.value.value;
        }
      } else {
        msgs.warning(
          `the menu block for "${id}" has no name, so the menu shows "${fallbackName}". Add a line like  name: ${fallbackName}  under it.`,
          name?.line ?? section.line,
        );
      }
      let visible = true;
      if (showEntry) {
        const value = showEntry.value.kind === 'text' ? toYesNo(showEntry.value.value) : null;
        if (value === null) {
          const raw = showEntry.value.kind === 'text' ? showEntry.value.value : '';
          msgs.warning(
            `"show" for the menu section "${id}" is ${raw === '' ? 'empty' : `"${raw}"`}, but it has to be yes or no. Using yes for now.`,
            showEntry.line,
          );
        } else {
          visible = value;
        }
      }
      read.push({ id: id as SectionId, name: label, show: visible, line: section.line });
    }
    if (read.length === 0) {
      msgs.warning('the menu has no usable blocks, so I\'m using the built-in menu.', menu.line);
    } else {
      for (const fallback of defaultMenu()) {
        if (!read.some((r) => r.id === fallback.id)) {
          msgs.note(
            `the menu has no block for "${fallback.id}", so that section is hidden. To bring it back, add a block with  - section: ${fallback.id}  , a name and  show: yes  .`,
            menu.line,
          );
          read.push({ ...fallback, show: false });
        }
      }
      result.menu = read;
    }
  }

  // ---- featured -----------------------------------------------------------

  const featured = entries.get('featured');
  if (!featured) absent('featured', 'the big cards are the items that say "featured: yes" in their own file', 'featured: []');
  if (featured) {
    result.featuredLine = featured.line;
    const value = featured.value;
    const items: YValue[] = value.kind === 'list' ? value.items : value.kind === 'text' ? [value] : [];
    if (value.kind === 'map') {
      msgs.warning(
        '"featured" should be a list: one line per item, each starting with two spaces and a dash, like this:  - projects/igem-2025.md  . I\'m using the items marked "featured: yes" instead.',
        featured.line,
      );
    }
    if (value.kind === 'text' && /\s/.test(value.value) && !isOnlyTodo(value.value)) {
      // Lines without dashes run together into one piece of text.
      msgs.warning(
        `"featured" is read as one piece of text ("${value.value}"), because the lines under it don't start with a dash. Write each item on a line of its own that starts with two spaces, a dash and a space, like this:  - projects/igem-2025.md  . I'm using the items marked "featured: yes" instead.`,
        featured.line,
      );
      items.length = 0;
    }
    for (const item of items) {
      if (item.kind !== 'text') {
        msgs.warning(
          'each line under "featured" should be one folder and file name, like  - projects/igem-2025.md  . I\'m skipping this one.',
          item.line,
        );
        continue;
      }
      if (item.value === '') continue;
      if (hasTodo(item.value)) {
        msgs.todo('featured', 'a line under "featured" still says TODO, so it is skipped.', item.line);
        continue;
      }
      result.featured.push({ path: item.value, line: item.line });
    }
  }

  return result;
}
