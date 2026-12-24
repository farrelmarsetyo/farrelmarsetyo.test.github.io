// The shape of everything the site knows about Farrel's content.
//
// tools/content reads the my-site/ folder at build time and produces one
// SiteContent object. The app reads it through src/content/index.ts.
// Nothing in here is written by hand: to change what the site says, edit the
// files in my-site/.

import type { Wording } from '../../tools/content/defaults.ts';

export type { Wording };

/** The menu sections, in their default order. */
export const SECTION_IDS = [
  'home',
  'research',
  'publications',
  'igem',
  'talks-and-awards',
  'blog',
  'about',
  'contact',
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** What an item can be. Written as `type:` at the top of a content file. */
export const ITEM_TYPES = ['project', 'igem', 'publication', 'talk', 'award', 'post'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/** The sections that list items (the others are single pages). */
export const ITEM_SECTION_IDS = ['research', 'publications', 'igem', 'talks-and-awards', 'blog'] as const satisfies readonly SectionId[];
export type ItemSectionId = (typeof ITEM_SECTION_IDS)[number];

/** Is this one of the sections that list items? */
export function isItemSectionId(id: string): id is ItemSectionId {
  return (ITEM_SECTION_IDS as readonly string[]).includes(id);
}

/** The type decides the section, whichever folder the file is in. */
export const SECTION_OF_TYPE: Record<ItemType, ItemSectionId> = {
  project: 'research',
  igem: 'igem',
  publication: 'publications',
  talk: 'talks-and-awards',
  award: 'talks-and-awards',
  post: 'blog',
};

export interface SiteLink {
  /** The word people see, e.g. "GitHub". */
  name: string;
  /** What was typed in the file, e.g. "you@example.com". */
  address: string;
  /** Ready for an <a href>: "mailto:you@example.com", "https://...". */
  href: string;
  /** web: opens in a new tab. email: a mailto link. file: something in my-site/files. */
  kind: 'web' | 'email' | 'file';
}

export interface MenuSection {
  id: SectionId;
  /** The word shown in the menu. */
  name: string;
  /** False when `show: no`, or when the section has nothing finished in it. */
  visible: boolean;
  /** Route of the section, e.g. "/" for home or "/igem". */
  path: string;
  /** How many things the section holds (items, About headings, contact links). */
  count: number;
}

export interface Palette {
  background: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
}

export type FontId = 'commit-mono' | 'ibm-plex-mono' | 'jetbrains-mono';
export type ThemeChoice = 'system' | 'light' | 'dark';
export type MenuSide = 'left' | 'right';

export interface ImageVariant {
  width: number;
  height: number;
  /** Address of the resized picture, including the site's base path. */
  url: string;
}

/**
 * A picture, already resized. `placeholder` means the file named in the
 * content could not be found, so the site shows a grey box instead.
 */
export type SiteImage =
  | {
      kind: 'image';
      /** Smallest first (about 112, 640 and 1280 pixels wide). */
      variants: ImageVariant[];
      /** Size of the largest variant, for reserving space before it loads. */
      width: number;
      height: number;
      alt: string;
    }
  | { kind: 'placeholder'; alt: string };

export interface SiteSettings {
  name: string;
  tagline: string;
  bio: string;
  /** The bio with *emphasis* and [links](…) turned into HTML. */
  bioHtml: string;
  affiliation: string;
  /** null when no photo is set. */
  photo: SiteImage | null;
  /** Full address of the published site without a trailing slash, or null. */
  siteAddress: string | null;
  links: SiteLink[];
  /** Menu sections in the order they are shown, hidden ones included. */
  menu: MenuSection[];
  layout: { menuSide: MenuSide; menuWidth: number; contentWidth: number };
  font: FontId;
  /** Size of normal text in pixels. */
  textSize: number;
  theme: ThemeChoice;
  colours: { light: Palette; dark: Palette };
  protein: {
    /** PDB id of the protein that folds when the site opens, e.g. "1YRF". */
    default: string;
    /** Starting position of the heat slider, 0 to 100. */
    heat: number;
    /** Whether the "Fold it yourself" challenge is offered. */
    challenge: boolean;
  };
  /** The most featured cards to show. */
  featuredCount: number;
}

export interface ItemDate {
  /** As typed: "2025-10-25", "2025-10" or "2025". */
  raw: string;
  year: number;
  month?: number;
  day?: number;
  /** Bigger is newer: year * 10000 + month * 100 + day. */
  sortKey: number;
  /** Ready to show: "25 October 2025", "October 2025" or "2025". */
  display: string;
}

export interface SiteItem {
  /** The file name without .md. Unique across the site. */
  slug: string;
  /** Where it came from, e.g. "projects/igem-2025.md". */
  file: string;
  section: ItemSectionId;
  type: ItemType;
  title: string;
  date: ItemDate;
  summary: string | null;
  role: string | null;
  authors: string | null;
  venue: string | null;
  links: SiteLink[];
  /** null when the item names no picture. */
  image: SiteImage | null;
  /** Four-character PDB id in capitals, or null. */
  pdbId: string | null;
  featured: boolean;
  /** The text under the details, as HTML. May be empty. */
  html: string;
  /** The item's own route, e.g. "/igem/igem-2025". */
  path: string;
}

export interface PageHeading {
  /** The id of the heading in the page's HTML, for linking to it. */
  id: string;
  text: string;
}

export interface SitePage {
  title: string | null;
  html: string;
  path: string;
}

export interface AboutPage extends SitePage {
  /** The "## headings" of the page: children of About in the menu. */
  headings: PageHeading[];
}

export interface SiteContent {
  settings: SiteSettings;
  wording: Wording;
  /** Every item that is ready to show, newest first. */
  items: SiteItem[];
  pages: {
    about: AboutPage;
    contact: SitePage;
    aboutThisSimulation: SitePage;
  };
  /** The CV in my-site/files, or null when there is none yet. */
  cv: { url: string; fileName: string } | null;
  /** Slugs of the featured items, in the order to show them. */
  featured: string[];
  counts: Record<SectionId, number>;
}
