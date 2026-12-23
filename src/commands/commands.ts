/**
 * commands: everything the search-and-commands window (Ctrl+K / Cmd+K) can
 * do, as one list. Go to a page or an item, fold one of the proteins, pause
 * or unfold it, look at a structure in the molecule viewer, switch between
 * the folding simulation and the viewer, change the theme, hide or show the
 * side columns, open or close the whole menu, open the CV or one of the links.
 * Typing a PDB id (4 characters, for example 4HHB) offers to view that entry.
 * Farrel: the wording of every entry is in my-site/wording.yml (palette).
 * The pages, items, links and proteins are found by themselves.
 *
 *   listCommands()                 every command that makes sense right now
 *   findCommands('ubi')            the ones that match what was typed, best first
 *   command.run()                  do it
 *
 * buildCommands() is the list itself: it is handed the content and the state
 * of the site and touches nothing, so it can be tested without a browser.
 * listCommands() collects those from the real site and calls it.
 */
import { countLabel, featuredItems, fill, htmlToText, itemSearchText, metaLine, pageSearchText, pages, sectionName, site, typeName, visibleItems, visibleSections, wording } from '../content';
import type { MenuSection, PageHeading, SiteItem, SiteLink, ThemeChoice } from '../content';
import { fromViewerDetail } from '../content/customFoldWording';
import { VIEW_MODE_AVAILABLE, isPdbId, leaveViewer, openViewer, router, showInViewer } from '../routing';
import { currentBreakpoint } from '../state/breakpoint';
import { layoutCommands, layoutStore } from '../state/layoutStore';
import { isCustomProtein, proteinCommands, proteinStore } from '../state/proteinStore';
import type { ProteinInfo, ProteinPhase } from '../state/proteinStore';
import { themeCommands, themeStore } from '../state/themeStore';
import type { ShownTheme } from '../state/themeStore';
import { arrangeCommands as arrange, findCommands as find } from './match';
import type { ArrangedCommands } from './match';
import { aboutSimulationButton, contentSearchField, focusContentSearch } from './page';
import { shortcutSettings } from './shortcuts';

export type CommandGroup = 'pages' | 'items' | 'proteins' | 'actions';

export interface Command {
  /** Never changes for the same command: use it as a React key. */
  id: string;
  group: CommandGroup;
  /** What the row says. */
  title: string;
  /** A small grey detail at the right of the row (a date, a count, a PDB id). */
  detail?: string;
  /** More words that find this command. They are not shown. */
  keywords?: string;
  /** The key that does the same without opening the window, as it is written on screen ("/", "Esc"). */
  shortcut?: string;
  /** Opens something outside the site, in a new tab. */
  external?: boolean;
  /** Shown before anything is typed. */
  suggested?: boolean;
  run(): void;
}

/** The heading of each group, in the order the groups are shown before anything is typed. */
export const COMMAND_GROUPS: readonly { id: CommandGroup; title: string }[] = [
  { id: 'pages', title: wording.palette.groupPages },
  { id: 'items', title: wording.palette.groupItems },
  { id: 'proteins', title: wording.palette.groupProteins },
  { id: 'actions', title: wording.palette.groupActions },
];

/** The heading of one group. */
export function groupTitle(group: CommandGroup): string {
  return COMMAND_GROUPS.find((entry) => entry.id === group)?.title ?? '';
}

/** How many items are suggested before anything is typed. */
const SUGGESTED_ITEMS = 3;

/** What the list is made from. */
export interface CommandInput {
  /** The menu sections that are shown, in menu order. */
  sections: readonly MenuSection[];
  /** The headings of the About page ([] when About is not shown). */
  aboutHeadings: readonly PageHeading[];
  /**
   * The words of the About and Contact pages, so that typing a word from
   * their text finds them. About: by heading id, and '' for what stands above
   * the first heading (see pageSearchText). Left out: only names and headings are searched.
   */
  pageText?: { about?: Readonly<Record<string, string>>; contact?: string };
  /** Every item a visitor can reach, newest first. */
  items: readonly SiteItem[];
  /** The featured items, in their order. */
  featured: readonly SiteItem[];
  /** Email, GitHub and so on: only the ones that are filled in. */
  links: readonly SiteLink[];
  cv: { url: string; fileName: string } | null;
  proteins: readonly ProteinInfo[];
  protein: {
    /** The protein that is showing. */
    id: string;
    phase: ProteinPhase;
    paused: boolean;
    /** A live simulation is running (not a picture, not an error). */
    live: boolean;
    challengeOffered: boolean;
    challengeActive: boolean;
  };
  theme: { choice: ThemeChoice; shown: ShownTheme };
  sidebarsHidden: boolean;
  /** The three columns are on screen (hiding the side columns means something). */
  wide: boolean;
  /** The content column shows its search box right now. */
  contentSearch: boolean;
  /** The "About this simulation" window can be opened from here. */
  aboutSimulation: boolean;
  /** The "/" shortcut is on. */
  singleKeys: boolean;
  /** The molecule viewer: whether the site has it, and whether the middle shows it right now. */
  viewer: { available: boolean; shown: boolean };
}

/** What the commands do. The real ones are below; tests pass their own. */
export interface CommandActions {
  /** Open a page of the site (content form: "/igem/igem-2025"), optionally at a heading. */
  go(path: string, hash?: string): void;
  foldProtein(id: string): void;
  /** Show a PDB entry in the molecule viewer. */
  viewEntry(id: string): void;
  /** Switch the middle of the site to the molecule viewer, or back to the folding simulation. */
  viewMode(): void;
  foldMode(): void;
  togglePause(): void;
  unfold(): void;
  refold(): void;
  resetView(): void;
  playFolding(): void;
  startChallenge(): void;
  stopChallenge(): void;
  chooseTheme(choice: ThemeChoice): void;
  toggleSidebars(): void;
  expandMenu(): void;
  collapseMenu(): void;
  /** Open a file or another website in a new tab. */
  openTab(href: string): void;
  /** Start an email in the visitor's mail program. */
  writeEmail(href: string): void;
  searchContent(): void;
  aboutSimulation(): void;
  setSingleKeys(on: boolean): void;
}

/** The list. Same input, same list: nothing is read from the page or the stores here. */
export function buildCommands(input: CommandInput, actions: CommandActions): Command[] {
  const words = wording.palette;
  const commands: Command[] = [];

  // ---- Pages -------------------------------------------------------------------
  for (const section of input.sections) {
    commands.push({
      id: `page:${section.id}`,
      group: 'pages',
      title: section.name,
      detail: section.id === 'home' || section.count === 0 || section.id === 'about' || section.id === 'contact' ? undefined : countLabel(section.count),
      // The text of the page itself: "the command palette searches all content".
      keywords: section.id === 'about' ? input.pageText?.about?.[''] : section.id === 'contact' ? input.pageText?.contact : undefined,
      suggested: true,
      run: () => actions.go(section.path),
    });
    if (section.id !== 'about') continue;
    // The headings of the About page: "Education", "Languages", ...
    for (const heading of input.aboutHeadings) {
      commands.push({
        id: `page:about#${heading.id}`,
        group: 'pages',
        title: heading.text,
        detail: section.name,
        // What stands under this heading: "Japanese" leads to "Languages".
        keywords: input.pageText?.about?.[heading.id],
        run: () => actions.go(section.path, heading.id),
      });
    }
  }

  // ---- Projects and papers -------------------------------------------------------
  const featured = input.featured.slice(0, SUGGESTED_ITEMS);
  const suggestedItems = new Set((featured.length > 0 ? featured : input.items.slice(0, SUGGESTED_ITEMS)).map((item) => item.slug));
  for (const item of input.items) {
    commands.push({
      id: `item:${item.slug}`,
      group: 'items',
      title: item.title,
      detail: metaLine(item),
      // The same words the search box of the content column looks in, plus the section's name.
      keywords: `${itemSearchText(item, typeName(item.type))} ${sectionName(item.section)}`,
      suggested: suggestedItems.has(item.slug),
      run: () => actions.go(item.path),
    });
  }

  // ---- Proteins ------------------------------------------------------------------
  const { protein } = input;
  for (const info of input.proteins) {
    commands.push({
      id: `fold:${info.id}`,
      group: 'proteins',
      title: fill(words.foldProtein, { protein: info.name }),
      // A protein from the viewer is called by its PDB id: its detail is the line the list of proteins shows, not the id again.
      detail: isCustomProtein(info) ? fromViewerDetail(info.id, info.n) : fill(wording.controls.proteinDetail, { id: info.id, n: info.n }),
      keywords: `${wording.controls.protein} ${wording.protein.label}`,
      suggested: info.id !== protein.id,
      run: () => actions.foldProtein(info.id),
    });
  }
  // The same proteins, and the structures that belong to items, in the molecule viewer.
  if (input.viewer.available) {
    const offered = new Set<string>();
    const view = (id: string, name: string, detail: string, keywords: string): void => {
      if (offered.has(id)) return;
      offered.add(id);
      commands.push({
        id: viewCommandId(id),
        group: 'proteins',
        title: fill(words.viewProtein, { protein: name }),
        // The id is the detail of a protein that has a name; one that is called by its id does not say it twice.
        detail: detail === name ? undefined : detail,
        keywords: `${wording.viewer.title} ${id} ${keywords}`,
        run: () => actions.viewEntry(id),
      });
    };
    for (const info of input.proteins) view(info.id, info.name, info.id, wording.controls.protein);
    for (const item of input.items) {
      if (item.pdbId !== null) view(item.pdbId.toUpperCase(), item.pdbId.toUpperCase(), item.title, wording.content.showStructure);
    }
  }

  // ---- Actions -------------------------------------------------------------------
  const action = (id: string, title: string, run: () => void, more: Partial<Command> = {}): void => {
    commands.push({ id, group: 'actions', title, run, ...more });
  };
  const aboutProtein = `${wording.controls.protein} ${wording.protein.label}`;

  // The protein. The same conditions as the buttons under it (FoldControls).
  if (protein.live) {
    if (protein.phase === 'still') action('protein:play', wording.protein.playFolding, actions.playFolding, { keywords: aboutProtein });
    if (protein.phase !== 'still' && protein.phase !== 'loading') {
      action('protein:pause', protein.paused ? words.resume : words.pause, actions.togglePause, { keywords: aboutProtein });
    }
    if (!protein.challengeActive) {
      const open = protein.phase === 'unfolded' || protein.phase === 'unfolding' || protein.phase === 'restarting';
      action('protein:unfold', open ? words.refold : words.unfold, open ? actions.refold : actions.unfold, { keywords: aboutProtein });
    }
    action('protein:reset-view', words.resetView, actions.resetView, { keywords: aboutProtein });
    if (protein.challengeOffered) {
      if (protein.challengeActive) action('challenge', fill(words.stopChallenge, { challenge: wording.challenge.start }), actions.stopChallenge);
      else action('challenge', wording.challenge.start, actions.startChallenge, { keywords: aboutProtein, suggested: true });
    }
  }
  if (input.aboutSimulation) action('about-simulation', wording.menu.aboutThisSimulation, actions.aboutSimulation);

  // What the middle of the site shows: the folding simulation or the molecule viewer.
  if (input.viewer.available) {
    const both = `${wording.viewer.title} ${wording.viewer.modeLabel} ${wording.protein.label}`;
    if (input.viewer.shown) action('mode', words.foldMode, actions.foldMode, { keywords: both, suggested: true });
    else action('mode', words.viewMode, actions.viewMode, { keywords: both, suggested: true });
  }

  // The theme. All three are always there; the one in use says so.
  // Each is also found by the word on the switch under the menu ("Auto", "Light", "Dark").
  const themes: readonly { choice: ThemeChoice; title: string; onSwitch: string }[] = [
    { choice: 'light', title: words.lightTheme, onSwitch: wording.theme.light },
    { choice: 'dark', title: words.darkTheme, onSwitch: wording.theme.dark },
    { choice: 'system', title: words.systemTheme, onSwitch: `${wording.theme.system} ${wording.theme.systemHint}` },
  ];
  for (const theme of themes) {
    action(`theme:${theme.choice}`, theme.title, () => actions.chooseTheme(theme.choice), {
      detail: theme.choice === input.theme.choice ? words.current : undefined,
      keywords: `${wording.theme.label} ${theme.onSwitch}`,
      // Suggest the one step most visitors want: the other of light and dark.
      suggested: theme.choice !== 'system' && theme.choice !== input.theme.shown,
    });
  }

  // The layout.
  if (input.wide) {
    action('sidebars', input.sidebarsHidden ? words.showSidebars : words.hideSidebars, actions.toggleSidebars, {
      shortcut: input.sidebarsHidden ? words.keyClose : undefined,
      suggested: true,
    });
  }
  action('menu:expand', words.expandMenu, actions.expandMenu, { keywords: wording.toolbar.expandAll });
  action('menu:collapse', words.collapseMenu, actions.collapseMenu, { keywords: wording.toolbar.collapseAll });
  if (input.contentSearch) {
    action('search-content', wording.content.searchPlaceholder, actions.searchContent, { shortcut: input.singleKeys ? words.keySearch : undefined });
  }

  // The CV and the links.
  const { cv } = input;
  if (cv) {
    action('cv', words.openCv, () => actions.openTab(cv.url), {
      keywords: `${wording.content.downloadCv} ${cv.fileName}`,
      external: true,
      suggested: true,
    });
  }
  for (const link of input.links) {
    if (link.kind === 'email') action(`link:${link.name}`, words.writeEmail, () => actions.writeEmail(link.href), { keywords: link.name });
    else action(`link:${link.name}`, fill(words.openLink, { name: link.name }), () => actions.openTab(link.href), { external: true });
  }

  // The one shortcut that is a single character can be turned off (and on again).
  action('single-keys', fill(input.singleKeys ? words.keysOff : words.keysOn, { key: words.keySearch }), () => actions.setSingleKeys(!input.singleKeys));

  return commands;
}

/** The id of the command that shows a PDB entry in the molecule viewer. */
function viewCommandId(pdbId: string): string {
  return `view:${pdbId.toUpperCase()}`;
}

/**
 * What was typed is itself a PDB id (4 characters, the first a digit, for
 * example 4HHB): offer to show that entry, whatever it is. Nothing is looked
 * up; if the Protein Data Bank has no such entry the viewer says so.
 * Four digits and no letter is read as a year someone is searching for, not as an id.
 */
export function typedCommands(query: string, commands: readonly Command[], actions: CommandActions = siteActions, available: boolean = VIEW_MODE_AVAILABLE): Command[] {
  const typed = query.trim();
  if (!available || !isPdbId(typed) || !/[A-Za-z]/.test(typed)) return [];
  const id = typed.toUpperCase();
  if (commands.some((command) => command.id === viewCommandId(id))) return [];
  return [{ id: viewCommandId(id), group: 'proteins', title: fill(wording.palette.viewProtein, { protein: id }), keywords: wording.viewer.title, run: () => actions.viewEntry(id) }];
}

/** The real actions: the router, the stores and the page. */
export const siteActions: CommandActions = {
  go(path, hash) {
    // A page opens in the content column. With the side columns hidden nothing
    // would be seen (or read out), so they come back first.
    if (layoutStore.getState().sidebarsHidden) layoutCommands.setSidebarsHidden(false);
    router.navigate({ path, hash });
  },
  foldProtein(id) {
    // Leave the molecule viewer if it is open: the address decides what the middle shows.
    if (router.getLocation().view !== null) router.navigate({ view: null });
    proteinCommands.chooseProtein(id);
  },
  viewEntry: (id) => showInViewer(id),
  viewMode: () => openViewer(),
  foldMode: () => leaveViewer(),
  togglePause: () => proteinCommands.togglePause(),
  unfold: () => proteinCommands.unfold(),
  refold: () => proteinCommands.refold(),
  resetView: () => proteinCommands.resetView(),
  playFolding: () => proteinCommands.playFolding(),
  startChallenge: () => proteinCommands.startChallenge(),
  stopChallenge: () => proteinCommands.stopChallenge(),
  chooseTheme: (choice) => themeCommands.choose(choice),
  toggleSidebars: () => layoutCommands.toggleSidebars(),
  expandMenu: () => layoutCommands.expandAll(),
  collapseMenu: () => layoutCommands.collapseAll(),
  openTab(href) {
    window.open(href, '_blank', 'noopener');
  },
  writeEmail(href) {
    window.location.href = href;
  },
  searchContent() {
    focusContentSearch();
  },
  aboutSimulation() {
    // The window belongs to the button under the protein's controls, so that button is pressed.
    // It cannot open while its column is hidden: bring the columns back first.
    if (layoutStore.getState().sidebarsHidden) layoutCommands.setSidebarsHidden(false);
    window.requestAnimationFrame(() => aboutSimulationButton()?.click());
  },
  setSingleKeys: (on) => shortcutSettings.setState({ singleKeys: on }),
};

/** The words of About and Contact. Worked out once: the pages do not change while the site is open. */
let pageWordsKept: CommandInput['pageText'];
function pageWords(): CommandInput['pageText'] {
  pageWordsKept ??= {
    about: pageSearchText(pages.about.html),
    // Contact also lists the links: their names and addresses are words a visitor may type.
    contact: `${htmlToText(pages.contact.html)} ${site.settings.links.map((link) => `${link.name} ${link.address}`).join(' ')}`.trim(),
  };
  return pageWordsKept;
}

/** What the site looks like right now, as buildCommands() wants it. */
export function currentInput(): CommandInput {
  const sections = visibleSections();
  const protein = proteinStore.getState();
  const theme = themeStore.getState();
  const wide = currentBreakpoint() === 'desktop';
  const sidebarsHidden = layoutStore.getState().sidebarsHidden;
  return {
    sections,
    aboutHeadings: sections.some((section) => section.id === 'about') ? pages.about.headings : [],
    pageText: pageWords(),
    items: visibleItems(),
    featured: featuredItems(),
    links: site.settings.links,
    cv: site.cv,
    proteins: protein.proteins,
    protein: {
      id: protein.proteinId,
      phase: protein.phase,
      paused: protein.paused,
      // While the molecule viewer is shown the simulation waits out of sight: its commands would do nothing one can see.
      live: protein.mode === 'fold' && protein.capability !== 'static' && protein.capability !== 'none' && protein.phase !== 'error',
      challengeOffered: protein.challengeOffered,
      challengeActive: protein.challenge.active,
    },
    theme: { choice: theme.choice, shown: theme.shown },
    sidebarsHidden,
    wide,
    contentSearch: contentSearchField() !== null,
    // On a wide screen the button is in the content column (also while that is hidden); on a phone it is only there while "More" is open.
    aboutSimulation: aboutSimulationButton(!(wide && sidebarsHidden)) !== null,
    singleKeys: shortcutSettings.getState().singleKeys,
    viewer: { available: VIEW_MODE_AVAILABLE, shown: protein.mode === 'view' },
  };
}

/** Every command that makes sense right now (the list depends on the protein, the theme and the side columns). */
export function listCommands(): Command[] {
  return buildCommands(currentInput(), siteActions);
}

/** The commands that match what was typed, best first. Nothing typed: all of them. */
export function findCommands(query: string, commands: readonly Command[] = listCommands()): Command[] {
  return find(query, [...commands, ...typedCommands(query, commands)]);
}

/** What the window shows for what was typed: the rows under their group headings (see match.ts). */
export function arrangeCommands(query: string, commands: readonly Command[] = listCommands()): ArrangedCommands {
  return arrange(query, [...commands, ...typedCommands(query, commands)]);
}
