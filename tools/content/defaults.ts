// The built-in value of every setting and every label.
//
// my-site/settings.yml and my-site/wording.yml override these. When a setting
// or label is missing or has a value the site cannot use, the value here is
// used instead and the build report says so. Nothing here ever crashes the
// build.
//
// Adding a setting: add it to DEFAULT_SETTINGS (and to SETTING_RANGES or
// SETTING_CHOICES if it is a number or a fixed choice), read it in
// settings.ts, and add it with a plain-language comment to my-site/settings.yml.
//
// Adding a label: add it to DEFAULT_WORDING below and to my-site/wording.yml.
// A whole new group works the same way: add the group in both places. A test
// checks that the two files list exactly the same labels. Names are written
// likeThis here and like-this in wording.yml.

import type { FontId, MenuSide, Palette, SectionId, ThemeChoice } from '../../src/content/types';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface DefaultMenuEntry {
  section: SectionId;
  name: string;
  show: boolean;
}

/** Keys are spelled exactly as in my-site/settings.yml. */
export const DEFAULT_SETTINGS = {
  name: 'Your name',
  tagline: '',
  bio: '',
  affiliation: '',
  photo: null as string | null,
  'site-address': null as string | null,
  links: {} as Record<string, string>,
  menu: [
    { section: 'home', name: 'Home', show: true },
    { section: 'research', name: 'Research', show: true },
    { section: 'publications', name: 'Publications', show: true },
    { section: 'igem', name: 'iGEM', show: true },
    { section: 'talks-and-awards', name: 'Talks & awards', show: true },
    { section: 'about', name: 'About', show: true },
    { section: 'contact', name: 'Contact', show: true },
  ] as DefaultMenuEntry[],
  featured: [] as string[],
  'featured-count': 2,
  'menu-side': 'left' as MenuSide,
  'menu-width': 300,
  'content-width': 330,
  font: 'commit-mono' as FontId,
  'text-size': 15,
  theme: 'system' as ThemeChoice,
  'colours-light': {
    background: '#ffffff',
    text: '#16181d',
    muted: '#6a6f7a',
    line: '#e3e5e8',
    accent: '#0b6e69',
  } as Palette,
  'colours-dark': {
    background: '#101214',
    text: '#e8eaed',
    muted: '#9198a1',
    line: '#2a2e33',
    accent: '#4fd1c5',
  } as Palette,
  protein: 'villin',
  heat: 15,
  challenge: true,
};

export type SettingName = keyof typeof DEFAULT_SETTINGS;
export const SETTING_NAMES = Object.keys(DEFAULT_SETTINGS) as SettingName[];

/** Whole numbers: smallest and largest allowed value. */
export const SETTING_RANGES = {
  'featured-count': [0, 4],
  'menu-width': [220, 420],
  'content-width': [280, 600],
  'text-size': [14, 18],
  heat: [0, 100],
} as const satisfies Partial<Record<SettingName, readonly [number, number]>>;

/** The protein names Farrel can write, and the PDB entry each one stands for. */
export const PROTEIN_NAMES: Record<string, string> = {
  'trp-cage': '1L2Y',
  villin: '1YRF',
  'protein-g': '1PGB',
  ubiquitin: '1UBQ',
};

/** Settings with a fixed list of allowed words. */
export const SETTING_CHOICES = {
  'menu-side': ['left', 'right'],
  font: ['commit-mono', 'ibm-plex-mono', 'jetbrains-mono'],
  theme: ['system', 'light', 'dark'],
  protein: Object.keys(PROTEIN_NAMES),
} as const satisfies Partial<Record<SettingName, readonly string[]>>;

export const COLOUR_NAMES = ['background', 'text', 'muted', 'line', 'accent'] as const;

/** The names allowed inside one block of the menu. */
export const MENU_ENTRY_NAMES = ['section', 'name', 'show'] as const;

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

/**
 * Every label and message the site shows that is not content.
 * Two levels only: group, then label. Values are plain text; {curly} words
 * are replaced by the site (for example {protein} by the protein's name).
 */
export const DEFAULT_WORDING = {
  // The row of small buttons above the menu column.
  toolbar: {
    hideSidebars: 'Hide sidebars',
    showSidebars: 'Show sidebars',
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    filterMenu: 'Filter menu',
    clearFilter: 'Clear filter',
    search: 'Search',
    searchHint: 'Search the site or run a command',
  },

  // The menu column.
  menu: {
    label: 'Site menu',
    nothingFound: 'Nothing in the menu matches "{query}".',
    aboutThisSimulation: 'About this simulation',
  },

  // The content column (the cards and the page that opens from a card).
  content: {
    label: 'Content',
    allCategories: 'All',
    featured: 'Featured',
    recent: 'Recent',
    sortLabel: 'Sort',
    sortNewest: 'Newest first',
    sortOldest: 'Oldest first',
    sortAZ: 'A to Z',
    searchPlaceholder: 'Search projects and papers',
    nothingFound: 'Nothing matches "{query}".',
    clearSearch: 'Clear search',
    countOne: '{count} item',
    countMany: '{count} items',
    back: 'Back',
    role: 'Role',
    authors: 'Authors',
    venue: 'Published in',
    links: 'Links',
    showStructure: 'Show structure',
    downloadCv: 'Download CV',
    placeholderImageAlt: 'No picture yet',
    resize: 'Drag to change the width of this column',
    pageNotFound: 'Page not found',
    pageNotFoundText: "There is nothing at this address. It may have been moved or renamed.",
    goHome: 'Go to the start page',
  },

  // The names of the kinds of item, for one and for several.
  types: {
    projectOne: 'Project',
    projectMany: 'Projects',
    igemOne: 'iGEM project',
    igemMany: 'iGEM projects',
    publicationOne: 'Publication',
    publicationMany: 'Publications',
    talkOne: 'Talk',
    talkMany: 'Talks',
    awardOne: 'Award',
    awardMany: 'Awards',
  },

  // The light / dark switch.
  theme: {
    label: 'Colour theme',
    light: 'Light',
    dark: 'Dark',
    system: 'Same as device',
  },

  // The search box that opens with Ctrl+K or Cmd+K.
  palette: {
    title: 'Search and commands',
    placeholder: 'Type to search, or pick a command',
    groupPages: 'Pages',
    groupItems: 'Projects and papers',
    groupProteins: 'Proteins',
    groupActions: 'Actions',
    foldProtein: 'Fold {protein}',
    viewProtein: 'View {protein} in the molecule viewer',
    openCv: 'Open CV',
    lightTheme: 'Light theme',
    darkTheme: 'Dark theme',
    systemTheme: 'Same theme as device',
    hideSidebars: 'Hide sidebars',
    showSidebars: 'Show sidebars',
    noResults: 'Nothing matches "{query}".',
    close: 'Close',
  },

  // Phones and other narrow screens.
  mobile: {
    getStarted: 'Get started',
    openMenu: 'Menu',
    close: 'Close',
    sheetLabel: 'Menu and content',
  },

  // Words for people who use a keyboard or a screen reader.
  accessibility: {
    skipToContent: 'Skip to content',
    proteinRegion: 'Protein',
    canvasDescription:
      'A three-dimensional model of the protein {protein}, drawn as a chain of beads, one per residue. It folds and unfolds as the simulation runs.',
    noWebgl:
      'This browser cannot show the moving 3D model, so this is a still picture of {protein} in its folded shape.',
    loadingProtein: 'Loading the protein',
    externalLink: 'opens in a new tab',
  },

  // View mode: the molecule viewer.
  viewer: {
    title: 'Molecule viewer',
    pdbIdLabel: 'PDB id',
    pdbIdPlaceholder: 'for example 1UBQ',
    load: 'Load',
    loading: 'Loading {id}',
    representation: 'Drawing style',
    cartoon: 'Cartoon',
    ballAndStick: 'Ball and stick',
    spacefill: 'Spacefill',
    surface: 'Surface',
    colouring: 'Colouring',
    colourByChain: 'By chain',
    colourBySecondaryStructure: 'By secondary structure',
    colourByResidue: 'By residue type',
    colourByElement: 'By element',
    colourRainbow: 'Rainbow, start to end',
    spin: 'Spin',
    reset: 'Reset view',
    screenshot: 'Save picture',
    foldThisOne: 'Fold this one',
    errorInvalidId: 'I can\'t use {id} as a PDB id. A PDB id has 4 characters, for example 1UBQ.',
    errorNotFound: 'The Protein Data Bank has no entry called {id}. Check the id and try again.',
    errorNetwork:
      'I could not reach the Protein Data Bank. Check the internet connection and try again.',
    errorTooLarge: 'The structure {id} is too large to show here. Try a smaller one.',
  },

  // How dates are written. {day}, {month} and {year} are filled in.
  dates: {
    dayMonthYear: '{day} {month} {year}',
    monthYear: '{month} {year}',
  },

  // The names of the months.
  months: {
    january: 'January',
    february: 'February',
    march: 'March',
    april: 'April',
    may: 'May',
    june: 'June',
    july: 'July',
    august: 'August',
    september: 'September',
    october: 'October',
    november: 'November',
    december: 'December',
  },
};

export type Wording = typeof DEFAULT_WORDING;
export type WordingGroup = keyof Wording;

export const MONTH_KEYS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const satisfies readonly (keyof Wording['months'])[];
