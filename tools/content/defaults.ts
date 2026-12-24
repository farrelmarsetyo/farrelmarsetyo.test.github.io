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

import type { FontId, MenuSide, Palette, SectionId, ThemeChoice } from '../../src/content/types.ts';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN } from '../../src/state/storage.ts';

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
    { section: 'blog', name: 'Blog', show: true },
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
    background: '#0f1413',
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
  // One place for these two numbers: the drag code and the page use them too.
  'content-width': [CONTENT_WIDTH_MIN, CONTENT_WIDTH_MAX],
  'text-size': [14, 18],
  heat: [0, 100],
} as const satisfies Partial<Record<SettingName, readonly [number, number]>>;

/**
 * Up to about this heat every bundled protein still folds by itself. Above it
 * the chain folds slowly or only part of the way, and from 50 (the melting
 * point, see src/protein/director/heat.ts) it stays a loose string. A higher
 * "heat" in settings.yml is allowed, but the report says what it means.
 */
export const HEAT_FOLDS_UP_TO = 30;

/**
 * The protein names Farrel can write, and the PDB entry each one stands for.
 * The same names, written likeThis, are the labels of the "proteins" group of
 * the wording (trp-cage -> trpCage); a test keeps the two in step.
 */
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
    shortcutMac: '⌘K',
    shortcutOther: 'Ctrl K',
    label: 'Menu tools',
    // The word on the filter button on a phone, where the buttons show words instead of signs.
    filterShort: 'Filter',
  },

  // The menu column.
  menu: {
    label: 'Site menu',
    nothingFound: 'Nothing in the menu matches "{query}".',
    aboutThisSimulation: 'About this simulation',
    branch: 'Pages in {section}',
    matchesOne: '{count} match',
    matchesMany: '{count} matches',
    filteredCount: '{shown} of {count}',
    headingsOne: '{count} section',
    headingsMany: '{count} sections',
    cv: 'CV',
    bioMore: 'More',
    bioLess: 'Less',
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
    searchPlaceholder: 'Search all items',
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
    resize: 'Width of this column',
    resizeHint: 'Drag to change the width of this column, or use the arrow keys. Double-click or press Enter to reset it.',
    categories: 'Categories',
    nothingYet: 'Nothing to show here yet.',
    pageNotFound: 'Page not found',
    pageNotFoundText: "There is nothing at this address. It may have been moved or renamed.",
    goHome: 'Go to {home}',
    metaLine: '{type} · {date}',
    browserTitle: '{page} · {name}',
    // The heading of the start page, for search engines and screen readers (not shown on screen).
    homeHeading: '{name}: {page}',
  },

  // The names of the kinds of item, as written on a card.
  types: {
    project: 'Project',
    igem: 'iGEM project',
    publication: 'Publication',
    talk: 'Talk',
    award: 'Award',
    post: 'Blog post',
  },

  // The light / dark switch.
  theme: {
    label: 'Colour theme',
    light: 'Light',
    dark: 'Dark',
    system: 'Auto',
    systemHint: 'Same as your device',
  },

  // The search box that opens with Ctrl+K or Cmd+K.
  palette: {
    title: 'Search and commands',
    placeholder: 'Search or pick a command',
    groupPages: 'Pages',
    groupItems: 'Items',
    groupProteins: 'Proteins',
    groupActions: 'Actions',
    foldProtein: 'Fold {protein}',
    viewProtein: 'View {protein} in the molecule viewer',
    viewMode: 'View mode',
    foldMode: 'Fold mode',
    openCv: 'Open CV',
    lightTheme: 'Light theme',
    darkTheme: 'Dark theme',
    systemTheme: 'Same theme as device',
    hideSidebars: 'Hide sidebars',
    showSidebars: 'Show sidebars',
    noResults: 'Nothing matches "{query}".',
    close: 'Close',
    current: 'in use',
    pause: 'Pause the simulation',
    resume: 'Resume the simulation',
    unfold: 'Unfold the protein',
    refold: 'Fold the protein again',
    resetView: 'Reset the view of the protein',
    stopChallenge: 'Stop "{challenge}"',
    expandMenu: 'Expand all menu sections',
    collapseMenu: 'Collapse all menu sections',
    openLink: 'Open {name}',
    writeEmail: 'Write an email',
    resultCountOne: '{count} result',
    resultCountMany: '{count} results',
    keyMove: '↑↓',
    hintMove: 'to move',
    keyRun: 'Enter',
    hintRun: 'to open',
    keyClose: 'Esc',
    hintClose: 'to close',
    keySearch: '/',
    keysOff: 'Turn off the {key} key shortcut',
    keysOn: 'Turn on the {key} key shortcut',
  },

  // Phones and other narrow screens.
  mobile: {
    getStarted: 'Get started',
    openMenu: 'Menu',
    close: 'Close',
    sheetLabel: 'Menu and content',
    sheetParts: 'Show the menu or the content',
  },

  // Words for people who use a keyboard or a screen reader.
  accessibility: {
    skipToContent: 'Skip to content',
    proteinRegion: 'Protein',
    externalLink: 'opens in a new tab',
  },

  // The small signs made of characters that stand in for icons.
  signs: {
    collapsed: '[+]',
    expanded: '[-]',
    back: '<-',
    external: '->',
    close: '×',
    prompt: '>',
    hideSidebars: '<->',
    expandAll: '++',
    collapseAll: '--',
    filter: '~',
  },

  // The protein in the middle of the page.
  protein: {
    label: 'Folding simulation',
    description:
      'A live simulation of {name}: a chain of {n} beads, one per amino acid, folding into its known shape.',
    keyboardHelp:
      'Arrow keys turn the protein. Plus and minus zoom in and out. 0 or Home resets the view. To pull a residue, choose it with [ and ], then hold Shift and press an arrow key; let go of Shift to let go of the residue.',
    loading: 'Loading the protein…',
    noWebgl:
      'The live 3D view needs WebGL, which this browser does not have or has switched off. This is a still drawing of the folded protein. Everything else on the site works.',
    failed: 'The 3D view could not be loaded. Check the connection and reload the page.',
    proteinFailed: 'This protein could not be loaded. Check the connection and choose it again.',
    residue: '{name} {number}',
    playFolding: 'Play folding',
    pictureLabel: 'Drawing of {name} in its folded shape: a chain of {n} amino acids.',
    noScript:
      'The protein that folds here needs JavaScript, which is switched off in this browser. Everything written on the site is still here to read.',
  },

  // The everyday names of the proteins that come with the site.
  proteins: {
    trpCage: 'Trp-cage',
    villin: 'Villin headpiece',
    proteinG: 'Protein G B1 domain',
    ubiquitin: 'Ubiquitin',
  },

  // The controls of the protein: heat, unfold, pause and the list of proteins.
  controls: {
    label: 'Folding controls',
    protein: 'Protein',
    proteinOption: '{name} ({id}, {n} residues)',
    proteinDetail: '{id} · {n} residues',
    proteinShown: '{name} {id}, {n} residues. Choose a protein',
    heat: 'Heat',
    heatCold: 'cold',
    heatHot: 'hot',
    heatValue: '{value} out of 100',
    unfold: 'Unfold',
    refold: 'Fold again',
    pause: 'Pause',
    resume: 'Resume',
    resetView: 'Reset view',
    more: 'More',
    moreLabel: 'More controls',
  },

  // The numbers shown over the protein.
  readout: {
    label: 'How folded the protein is',
    percentFolded: '{percent}% folded',
    rmsd: 'RMSD {value} Å',
    none: '–',
    announce: '{phase}. {percent}% folded.',
  },

  // One or two words for what the protein is doing right now.
  phase: {
    loading: 'Loading',
    still: 'Folded',
    folding: 'Folding',
    checking: 'Checking the fold',
    folded: 'Folded',
    unfolding: 'Unfolding',
    unfolded: 'Unfolded',
    restarting: 'The fold did not hold. Starting over',
    pulling: 'Pulling',
    challenge: 'Your turn',
    won: 'You folded it',
    error: 'Not running',
  },

  // The "Fold it yourself" game.
  challenge: {
    start: 'Fold it yourself',
    stop: 'Stop',
    elapsed: 'Time {time}',
    won: 'Folded in {time}',
    best: 'Best {time}',
    instruction:
      'Drag the two ringed ends of a dashed line together and hold them: the pair locks. The clock starts with your first pull.',
    locked: 'Pairs locked: {count}',
    // The game's own count, steadied so that it does not flicker. Not the live "% folded" over the protein.
    score: 'Score {percent}%',
    goal: 'Goal {percent}%',
    newBest: 'New best',
    again: 'Try again',
    done: 'Done',
  },

  // The "About this simulation" window. Its text is in pages/about-this-simulation.md.
  simulationInfo: {
    close: 'Close',
    sourcesLoading: 'Loading the references…',
    pdbLink: 'PDB entry {id}',
    doiLink: 'DOI {doi}',
  },

  // View mode: the molecule viewer.
  viewer: {
    title: 'Molecule viewer',
    browserTitle: '{id} in the molecule viewer',
    // The two-option switch in the corner of the middle column.
    modeLabel: 'Fold a protein or view a structure',
    modeFold: 'Fold',
    modeView: 'View',
    // The controls.
    controlsLabel: 'Viewer controls',
    pdbIdLabel: 'PDB id',
    pdbIdPlaceholder: 'for example 1UBQ',
    load: 'Load',
    representation: 'Drawing style',
    cartoon: 'Cartoon',
    surface: 'Surface',
    ballAndStick: 'Ball and stick',
    colouring: 'Colouring',
    colourByChain: 'By chain',
    colourBySecondaryStructure: 'By secondary structure',
    colourByBFactor: 'By B-factor',
    spin: 'Spin',
    reset: 'Reset view',
    screenshot: 'Save picture',
    screenshotFailed: 'The picture could not be saved. Try again.',
    screenshotSaved: 'The picture was saved as {file}.',
    simplifiedNote:
      'This structure is very large, so only a simple outline of its chains is drawn. The drawing style cannot be changed for it.',
    noBFactorsNote: 'This entry has no B-factors, so this colouring shows a single colour.',
    // What the middle column says.
    empty:
      'Type the PDB id of a structure (4 characters, for example 1UBQ) into the PDB id field and press "Load". Almost every entry of the Protein Data Bank can be shown. A few are too large for a browser.',
    emptySidebarsHidden: 'The viewer is empty. Press "{button}" to get the PDB id field back.',
    downloading: 'Fetching {id} from the Protein Data Bank…',
    starting: 'Getting the viewer ready for {id}…',
    viewerSlow:
      'The viewer itself is still on its way. It is a large download (about 1 MB), so it takes a while on a slow connection. If nothing changes, check the internet connection and reload the page.',
    reload: 'Reload the page',
    drawing: 'Drawing {id}…',
    shown: '{id} is shown.',
    working: 'Working…',
    entryLink: '{id} at the Protein Data Bank',
    facts: 'Chains {chains} · Residues {residues} · Atoms {atoms}',
    modelOneOf: 'Model 1 of {models} is shown.',
    hovered: '{residue} {number}, chain {chain}',
    // For screen readers: the name and the description of the 3D view.
    canvasLabel: '3D structure of {id}',
    description:
      'PDB entry {id}: {title}. Chains: {chains}. Residues: {residues}. Atoms: {atoms}. Drawing style: {style}. Colouring: {colouring}.',
    descriptionLigands: 'Other molecules shown: {names}.',
    keyboardHelp: 'Arrow keys turn the structure. Plus and minus zoom in and out. 0 or Home resets the view.',
    // When a structure cannot be shown.
    errorInvalidId:
      '"{id}" is not a PDB id. A PDB id has 4 characters and starts with a digit, for example 1UBQ.',
    errorNotFound: 'The Protein Data Bank has no entry called {id}. Check the id and try again.',
    errorNetwork:
      'The Protein Data Bank could not be reached. Check the internet connection and try again.',
    errorTooLargeCanShow:
      '{id} is a very large structure. A simple outline of its chains can be shown; that takes a little longer to load.',
    errorTooLargeSize: 'The file is about {megabytes} MB.',
    errorTooLargeRefused:
      '{id} is too large to show in a browser. Open it at the Protein Data Bank instead, or try a smaller structure.',
    errorNotAStructure:
      'What the Protein Data Bank sent for {id} is not a structure file that can be read here. Try again, or try another id.',
    errorNoWebgl: 'This browser cannot show 3D structures. You can still open {id} at the Protein Data Bank.',
    errorViewerFailed: 'The viewer could not be loaded. Check the internet connection and try again.',
    showAnyway: 'Show the outline',
    tryAgain: 'Try again',
    // "Fold this one": offered for a single protein chain without gaps that is short enough.
    foldThisOne: 'Fold this one',
    foldThisOneHint:
      'Folds this protein with settings that are estimated automatically. It may fold poorly, or not at all.',
    foldThisOneHintBundled:
      'This protein comes with the site, so it folds with the settings that were measured for it.',
    foldBuilding: 'Building the model…',
    foldFailed: 'A folding model could not be built from {id}. The structure is still here in the viewer.',
    cannotFoldNoProtein: 'This one cannot be folded here, because the entry has no protein chain.',
    cannotFoldMultipleChains:
      'This one cannot be folded here, because it has {chains} protein chains and the simulation folds a single chain.',
    cannotFoldTooLong:
      'This one cannot be folded here, because its chain has {residues} residues and the simulation takes at most {limit}.',
    cannotFoldTooShort: 'This one cannot be folded here, because its chain has only {residues} residues, too few to fold.',
    cannotFoldGapRange:
      'This one cannot be folded here, because residues {from} to {to} are missing in this entry and the simulation needs a chain without gaps.',
    cannotFoldGapOne:
      'This one cannot be folded here, because residue {number} is missing in this entry and the simulation needs a chain without gaps.',
    cannotFoldGap:
      'This one cannot be folded here, because residues are missing from its chain and the simulation needs a chain without gaps.',
    cannotFoldMissingAtom:
      'This one cannot be folded here, because one of its residues has no position for its alpha carbon atom in this entry, and the simulation needs that atom of every residue.',
    cannotFoldNucleicAcid:
      'This one cannot be folded here, because its protein chain comes together with DNA or RNA and the simulation folds a protein chain on its own.',
    cannotFoldTooLarge:
      'This one cannot be folded here, because the structure is far larger than a single chain of {limit} residues.',
    cannotFoldOther: 'This one cannot be folded here, because a folding model could not be built from its file.',
    foldCheckFailed:
      'Whether this one can be folded here could not be checked, because a part of this site did not load. Check the internet connection and check again.',
    foldCheckAgain: 'Check again',
    // After "Fold this one": the folding simulation of a protein that came from the viewer.
    foldNoSimulation: 'The folding simulation is not running in this browser, so this structure cannot be folded here.',
    fromViewerDetail: '{n} residues · from the viewer',
    estimatedNote: 'Settings for {id} were estimated automatically, not checked by hand.',
    notFoldedYet: 'This one has not folded yet. Automatic settings do not suit every protein. Try again or pick another.',
    foldTryAgain: 'Try again',
    aboutEstimated:
      'The simulation settings for this protein were estimated automatically from its length and the number of contacts in its structure. Nobody has measured them or checked them by hand, so it may fold slowly or not at all.',
    aboutEndLeftOut:
      'One residue at an end of the chain ({residues}) has no position for its alpha carbon atom in this entry, so the folding model leaves it out. That is why the fold view counts one residue fewer than the viewer.',
    aboutEndsLeftOut:
      '{n} residues at the ends of the chain ({residues}) have no position for their alpha carbon atom in this entry, so the folding model leaves them out. That is why the fold view counts {n} residues fewer than the viewer.',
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

  // What search engines and link previews (WhatsApp, LinkedIn, Slack) show for a page.
  sharing: {
    sectionDescription: '{section}: {titles}. {name}.',
    itemDescription: '{type} by {name}, {date}.',
    viewerDescription: 'The structure {id} from the Protein Data Bank, in the molecule viewer on the site of {name}.',
    viewerEmptyDescription: 'A molecule viewer for any structure of the Protein Data Bank, on the site of {name}.',
    pictureAlt: '{title}: a card with a line drawing of a folded protein chain.',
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
