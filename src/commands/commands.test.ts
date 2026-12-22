import { afterEach, describe, expect, it } from 'vitest';
import { fill, site, visibleItems, visibleSections, wording } from '../content';
import { layoutCommands, layoutStore } from '../state/layoutStore';
import { proteinStore } from '../state/proteinStore';
import { themeStore } from '../state/themeStore';
import { COMMAND_GROUPS, arrangeCommands, buildCommands, findCommands, groupTitle, listCommands, siteActions } from './commands';
import type { Command, CommandInput } from './commands';
import { shortcutSettings } from './shortcuts';
import { TEST_ITEMS, recordingActions, testInput } from './testInput';

const words = wording.palette;

function build(more: Partial<CommandInput> = {}): { commands: Command[]; log: string[] } {
  const { actions, log } = recordingActions();
  return { commands: buildCommands(testInput(more), actions), log };
}

const byId = (commands: readonly Command[], id: string): Command | undefined => commands.find((command) => command.id === id);
const ids = (commands: readonly Command[]): string[] => commands.map((command) => command.id);
const first = (query: string, commands: readonly Command[]): string | undefined => findCommands(query, commands)[0]?.id;

afterEach(() => {
  layoutStore.reset();
  themeStore.reset();
  proteinStore.reset();
  shortcutSettings.reset();
});

describe('the commands of the real site', () => {
  it('hold every page, every item and every bundled protein, with unique ids', () => {
    const commands = listCommands();
    expect(new Set(ids(commands)).size).toBe(commands.length);
    for (const section of visibleSections()) expect(ids(commands)).toContain(`page:${section.id}`);
    for (const item of visibleItems()) expect(ids(commands)).toContain(`item:${item.slug}`);
    for (const protein of proteinStore.getState().proteins) {
      expect(byId(commands, `fold:${protein.id}`)?.title).toBe(fill(words.foldProtein, { protein: protein.name }));
    }
    for (const command of commands) {
      expect(COMMAND_GROUPS.map((group) => group.id)).toContain(command.group);
      expect(command.title.trim()).not.toBe('');
    }
  });

  it('follow the stores: theme in use, CV, the challenge', () => {
    themeStore.setState({ choice: 'dark', shown: 'dark' });
    expect(byId(listCommands(), 'theme:dark')?.detail).toBe(words.current);
    expect(byId(listCommands(), 'theme:light')?.detail).toBeUndefined();
    expect(ids(listCommands()).includes('cv')).toBe(site.cv !== null);
    expect(ids(listCommands()).includes('challenge')).toBe(site.settings.protein.challenge);
    proteinStore.setState({ challengeOffered: false });
    expect(ids(listCommands())).not.toContain('challenge');
  });

  it('need no browser: nothing that depends on the page is offered without one', () => {
    expect(typeof window).toBe('undefined');
    const commands = listCommands();
    for (const id of ['sidebars', 'search-content', 'about-simulation']) expect(ids(commands)).not.toContain(id);
  });

  it('find "Fold ubiquitin" and "Dark theme" first', () => {
    expect(findCommands('Fold ubiquitin')[0]?.id).toBe('fold:1UBQ');
    expect(findCommands('1ubq')[0]?.id).toBe('fold:1UBQ');
    expect(findCommands('Dark theme')[0]?.id).toBe('theme:dark');
    expect(findCommands('zzzz-nothing')).toEqual([]);
    expect(findCommands('  ').length).toBe(listCommands().length);
    expect(arrangeCommands('Fold ubiquitin').rows[0]?.id).toBe('fold:1UBQ');
  });
});

describe('the list of commands', () => {
  it('is the same list for the same input, with unique ids and known groups', () => {
    const one = build().commands;
    const two = build().commands;
    expect(one.map((c) => [c.id, c.group, c.title, c.detail, c.shortcut, c.suggested])).toEqual(two.map((c) => [c.id, c.group, c.title, c.detail, c.shortcut, c.suggested]));
    expect(new Set(ids(one)).size).toBe(one.length);
    for (const group of COMMAND_GROUPS) expect(groupTitle(group.id)).toBe(group.title);
  });

  it('goes to every section, and to the headings of the About page', () => {
    const { commands, log } = build();
    const pages = commands.filter((command) => command.group === 'pages');
    expect(pages.map((command) => command.title)).toEqual(['Home', 'Research', 'Publications', 'iGEM', 'Talks & awards', 'About', 'Bio', 'Education', 'Contact']);
    byId(commands, 'page:igem')?.run();
    byId(commands, 'page:about#education')?.run();
    expect(log).toEqual(['go /igem', 'go /about #education']);
    expect(byId(commands, 'page:about#education')?.detail).toBe('About');
    // Without the About section there are no headings to go to.
    const without = build({ sections: testInput().sections.filter((s) => s.id !== 'about'), aboutHeadings: [] }).commands;
    expect(ids(without).some((id) => id.startsWith('page:about'))).toBe(false);
  });

  it('opens every item, found by title, summary, authors, venue, kind and year', () => {
    const { commands, log } = build();
    for (const item of TEST_ITEMS) expect(ids(commands)).toContain(`item:${item.slug}`);
    expect(first('duchenne', commands)).toBe('item:dystrophin');
    expect(first('antisense', commands)).toBe('item:dystrophin');
    expect(first('first author', commands)).toBe('item:dystrophin');
    expect(first('example b', commands)).toBe('item:nanosystems');
    expect(first('journal of test', commands)).toBe('item:nanosystems');
    expect(first('2023', commands)).toBe('item:nanosystems');
    // The kind of item finds it too (after the "Talks & awards" page, whose own name says "award").
    expect(ids(findCommands(wording.types.award, commands))).toContain('item:poster');
    expect(ids(findCommands(wording.types.publication, commands))).toContain('item:nanosystems');
    expect(first('gold igem', commands)).toBe('item:igem-2025');
    byId(commands, 'item:nanosystems')?.run();
    expect(log).toEqual(['go /publications/nanosystems']);
  });

  it('ignores case and accents, and wants every typed word', () => {
    const { commands } = build();
    expect(first('GO-MODEL', commands)).toBe('item:go-model');
    expect(first('een bead', commands)).toBe('item:go-model');
    expect(findCommands('duchenne villin', commands)).toEqual([]);
  });

  it('folds each protein, and finds "Fold ubiquitin" first', () => {
    const { commands, log } = build();
    expect(first('Fold ubiquitin', commands)).toBe('fold:1UBQ');
    expect(first('fold villin', commands)).toBe('fold:1YRF');
    expect(byId(commands, 'fold:1UBQ')?.detail).toBe(fill(wording.controls.proteinDetail, { id: '1UBQ', n: 76 }));
    byId(commands, 'fold:1UBQ')?.run();
    expect(log).toEqual(['fold 1UBQ']);
  });

  it('pauses, unfolds and resets as the buttons under the protein do', () => {
    let { commands, log } = build();
    expect(byId(commands, 'protein:pause')?.title).toBe(words.pause);
    expect(byId(commands, 'protein:unfold')?.title).toBe(words.unfold);
    for (const id of ['protein:pause', 'protein:unfold', 'protein:reset-view']) byId(commands, id)?.run();
    expect(log).toEqual(['pause', 'unfold', 'reset-view']);

    ({ commands, log } = build({ protein: { ...testInput().protein, paused: true, phase: 'unfolded' } }));
    expect(byId(commands, 'protein:pause')?.title).toBe(words.resume);
    expect(byId(commands, 'protein:unfold')?.title).toBe(words.refold);
    byId(commands, 'protein:unfold')?.run();
    expect(log).toEqual(['refold']);

    // Reduced motion: the folding waits for "Play folding"; there is nothing to pause yet.
    ({ commands } = build({ protein: { ...testInput().protein, phase: 'still' } }));
    expect(byId(commands, 'protein:play')?.title).toBe(wording.protein.playFolding);
    expect(byId(commands, 'protein:pause')).toBeUndefined();

    // No live simulation (no WebGL, or an error): nothing to drive.
    ({ commands } = build({ protein: { ...testInput().protein, live: false } }));
    expect(ids(commands).filter((id) => id.startsWith('protein:') || id === 'challenge')).toEqual([]);
    expect(ids(commands)).toContain('fold:1UBQ');
  });

  it('offers "Fold it yourself" only when the settings allow it', () => {
    let { commands, log } = build();
    expect(byId(commands, 'challenge')?.title).toBe(wording.challenge.start);
    byId(commands, 'challenge')?.run();
    expect(log).toEqual(['challenge-start']);

    ({ commands } = build({ protein: { ...testInput().protein, challengeOffered: false } }));
    expect(byId(commands, 'challenge')).toBeUndefined();

    ({ commands, log } = build({ protein: { ...testInput().protein, challengeActive: true, phase: 'challenge' } }));
    expect(byId(commands, 'challenge')?.title).toBe(fill(words.stopChallenge, { challenge: wording.challenge.start }));
    // The game owns unfolding while it runs.
    expect(byId(commands, 'protein:unfold')).toBeUndefined();
    byId(commands, 'challenge')?.run();
    expect(log).toEqual(['challenge-stop']);
  });

  it('offers the three themes, says which is in use, and finds "Dark theme" first', () => {
    const { commands, log } = build({ theme: { choice: 'dark', shown: 'dark' } });
    expect(first('Dark theme', commands)).toBe('theme:dark');
    expect(first('light', commands)).toBe('theme:light');
    expect(first('device', commands)).toBe('theme:system');
    // The word on the switch under the menu finds it too.
    expect(first(wording.theme.system, commands)).toBe('theme:system');
    expect(byId(commands, 'theme:dark')?.detail).toBe(words.current);
    expect(byId(commands, 'theme:light')?.detail).toBeUndefined();
    for (const id of ['theme:light', 'theme:dark', 'theme:system']) byId(commands, id)?.run();
    expect(log).toEqual(['theme light', 'theme dark', 'theme system']);
  });

  it('hides or shows the side columns on a wide screen only, and opens or closes the menu', () => {
    let { commands, log } = build();
    expect(byId(commands, 'sidebars')?.title).toBe(words.hideSidebars);
    expect(byId(commands, 'sidebars')?.shortcut).toBeUndefined();
    ({ commands, log } = build({ sidebarsHidden: true }));
    expect(byId(commands, 'sidebars')?.title).toBe(words.showSidebars);
    // Escape does the same, and the row says so.
    expect(byId(commands, 'sidebars')?.shortcut).toBe(words.keyClose);
    for (const id of ['sidebars', 'menu:expand', 'menu:collapse']) byId(commands, id)?.run();
    expect(log).toEqual(['sidebars', 'expand', 'collapse']);
    expect(first(wording.toolbar.expandAll, commands)).toBe('menu:expand');
    expect(first(wording.toolbar.collapseAll, commands)).toBe('menu:collapse');
    expect(byId(build({ wide: false }).commands, 'sidebars')).toBeUndefined();
  });

  it('opens the CV only when there is one, and finds "Open CV" first', () => {
    const { commands, log } = build();
    expect(first('Open CV', commands)).toBe('cv');
    expect(first('cv', commands)).toBe('cv');
    expect(byId(commands, 'cv')?.external).toBe(true);
    byId(commands, 'cv')?.run();
    expect(log).toEqual(['tab /files/cv.pdf']);
    expect(byId(build({ cv: null }).commands, 'cv')).toBeUndefined();
    expect(findCommands('Open CV', build({ cv: null }).commands)).toEqual([]);
  });

  it('opens the links that are filled in', () => {
    const { commands, log } = build();
    expect(byId(commands, 'link:GitHub')?.title).toBe(fill(words.openLink, { name: 'GitHub' }));
    expect(byId(commands, 'link:Email')?.title).toBe(words.writeEmail);
    expect(first('github', commands)).toBe('link:GitHub');
    byId(commands, 'link:GitHub')?.run();
    byId(commands, 'link:Email')?.run();
    expect(log).toEqual(['tab https://github.com/example', 'email mailto:person@example.org']);
    expect(ids(build({ links: [] }).commands).some((id) => id.startsWith('link:'))).toBe(false);
  });

  it('offers what is on the page only while it is there', () => {
    const { commands, log } = build();
    expect(byId(commands, 'about-simulation')?.title).toBe(wording.menu.aboutThisSimulation);
    expect(byId(commands, 'search-content')?.shortcut).toBe(words.keySearch);
    byId(commands, 'about-simulation')?.run();
    byId(commands, 'search-content')?.run();
    expect(log).toEqual(['about-simulation', 'search']);
    const without = build({ aboutSimulation: false, contentSearch: false }).commands;
    expect(byId(without, 'about-simulation')).toBeUndefined();
    expect(byId(without, 'search-content')).toBeUndefined();
  });

  it('lets the "/" shortcut be turned off and on again, and shows the key only while it works', () => {
    let { commands, log } = build();
    expect(byId(commands, 'single-keys')?.title).toBe(fill(words.keysOff, { key: words.keySearch }));
    byId(commands, 'single-keys')?.run();
    expect(log).toEqual(['single-keys false']);
    ({ commands, log } = build({ singleKeys: false }));
    expect(byId(commands, 'single-keys')?.title).toBe(fill(words.keysOn, { key: words.keySearch }));
    expect(byId(commands, 'search-content')?.shortcut).toBeUndefined();
    byId(commands, 'single-keys')?.run();
    expect(log).toEqual(['single-keys true']);
  });

  it('suggests a short list before anything is typed', () => {
    const { commands } = build();
    const { sections, rows } = arrangeCommands('', commands);
    expect(sections.map((section) => section.group)).toEqual(['pages', 'items', 'proteins', 'actions']);
    expect(rows.length).toBeLessThanOrEqual(18);
    expect(rows.length).toBeLessThan(commands.length);
    const shown = ids(rows);
    // Every section, the featured item, the proteins that are not showing, and a few actions.
    for (const section of testInput().sections) expect(shown).toContain(`page:${section.id}`);
    expect(shown).not.toContain('page:about#education');
    expect(shown.filter((id) => id.startsWith('item:'))).toEqual(['item:dystrophin']);
    expect(shown.filter((id) => id.startsWith('fold:'))).toEqual(['fold:1L2Y', 'fold:1UBQ']);
    expect(shown.filter((id) => !/^(page|item|fold):/.test(id))).toEqual(['challenge', 'theme:dark', 'sidebars', 'cv']);
    // Nothing featured: the newest items instead.
    const newest = arrangeCommands('', build({ featured: [] }).commands).rows;
    expect(ids(newest).filter((id) => id.startsWith('item:'))).toEqual(TEST_ITEMS.slice(0, 3).map((item) => `item:${item.slug}`));
    // In the dark, the suggestion is the light theme.
    expect(ids(arrangeCommands('', build({ theme: { choice: 'system', shown: 'dark' } }).commands).rows)).toContain('theme:light');
  });
});

describe('going to a page from the search window', () => {
  it('brings the side columns back first: with them hidden the page would open where nobody sees it', () => {
    layoutCommands.setSidebarsHidden(true);
    expect(layoutStore.getState().sidebarsHidden).toBe(true);
    siteActions.go('/about');
    expect(layoutStore.getState().sidebarsHidden).toBe(false);
  });

  it('leaves the columns alone when they are showing', () => {
    siteActions.go('/about');
    expect(layoutStore.getState().sidebarsHidden).toBe(false);
  });
});
