import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerViewer, viewerStore, viewerUiStore } from '../state/viewerStore';
import type { ViewerCommands } from '../state/viewerStore';
import type { StructureFacts } from '../viewer';
import { router, routes } from './router';
import { EMPTY_VIEW } from './routes';
import { KEEP_WHILE_FOLDING_ATOMS, followViewAddress, leaveViewer, openViewer, showInViewer } from './viewerRoute';

/** A browser's address bar and history, just enough of them for the router. */
function fakeBrowser(firstHref: string) {
  const browser = {
    steps: [{ href: firstHref, state: null as unknown }],
    at: 0,
    href: (): string => browser.steps[browser.at]?.href ?? '',
  };
  const url = (): URL => new URL(browser.href(), 'http://site.test');
  const location = {
    get pathname(): string {
      return url().pathname;
    },
    get search(): string {
      return url().search;
    },
    get hash(): string {
      return url().hash;
    },
  };
  const history = {
    get state(): unknown {
      return browser.steps[browser.at]?.state ?? null;
    },
    pushState(state: unknown, _title: string, href: string): void {
      browser.steps = [...browser.steps.slice(0, browser.at + 1), { href, state }];
      browser.at++;
    },
    replaceState(state: unknown, _title: string, href: string): void {
      browser.steps[browser.at] = { href, state };
    },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location, history, addEventListener: () => undefined } });
  return browser;
}

/** A viewer that only writes down what it was asked. */
function fakeViewer(): string[] {
  const calls: string[] = [];
  const commands: ViewerCommands = {
    show: (id, options) => void calls.push(`show ${id}${options?.allowLarge ? ' allowLarge' : ''}`),
    close: () => void calls.push('close'),
    setRepresentation: () => undefined,
    setColouring: () => undefined,
    setSpin: () => undefined,
    resetView: () => undefined,
    nudge: () => undefined,
    saveScreenshot: async () => true,
    structureText: () => null,
    recheckFoldable: () => undefined,
  };
  unregister = registerViewer(commands);
  return calls;
}

const FACTS: StructureFacts = { atoms: 660, chains: 1, proteinChains: 1, nucleicChains: 0, residues: 76, ligands: 0, ligandNames: [], waters: 0, models: 1, hasBFactors: true, detail: 'full' };
const HOME = routes.hrefFor({ path: '/' });

let unregister: (() => void) | null = null;
beforeEach(() => {
  router.reset();
  viewerStore.reset();
  viewerUiStore.reset();
});
afterEach(() => {
  unregister?.();
  unregister = null;
  router.reset();
  viewerStore.reset();
  viewerUiStore.reset();
  Reflect.deleteProperty(globalThis, 'window');
});

describe('typing an id, or choosing a structure in the list of commands', () => {
  it('writes the id into the address as one new step, so Back undoes it', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    showInViewer(' 1ubq ');
    expect(browser.steps).toHaveLength(2);
    expect(browser.href()).toBe(`${HOME}view/1UBQ/`);
    expect(router.getLocation().view).toBe('1UBQ');
    showInViewer('4hhb');
    expect(browser.steps).toHaveLength(3);
    expect(browser.href()).toBe(`${HOME}?view=4HHB`);
  });

  it('keeps the page that is being read', () => {
    const item = routes.hrefFor({ path: '/about' });
    const browser = fakeBrowser(item);
    router.start();
    showInViewer('1UBQ');
    expect(browser.href()).toBe(`${item}?view=1UBQ`);
  });

  it('loads the entry again, without a new step, when the address already names it', () => {
    const browser = fakeBrowser(`${HOME}?view=1UBQ`);
    router.start();
    const calls = fakeViewer();
    showInViewer('1ubq');
    expect(browser.steps).toHaveLength(1);
    expect(calls).toEqual(['show 1ubq']);
  });

  it('does nothing for an empty field', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    const calls = fakeViewer();
    showInViewer('   ');
    expect(browser.steps).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  it('keeps something that only looks wrong in the address, so the viewer can explain it and a reload shows the same', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    showInViewer('abcde');
    expect(router.getLocation().view).not.toBeNull();
    expect(browser.href()).toContain('?view=');
    expect(browser.steps).toHaveLength(2);
  });

  it('hands text that cannot be written into an address to the viewer, which says what a PDB id looks like', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    const calls = fakeViewer();
    showInViewer('<b>hello</b>');
    // The viewer is opened (empty) and told what was typed.
    expect(router.getLocation().view).toBe(EMPTY_VIEW);
    expect(browser.href()).toBe(`${HOME}view/`);
    expect(calls).toEqual(['show <b>hello</b>']);
  });

  it('does not leave the address on the structure that was shown when unusable text is typed over it', () => {
    const browser = fakeBrowser(`${HOME}?view=1UBQ`);
    router.start();
    const calls = fakeViewer();
    showInViewer('!!!!');
    // The address (and with it the tab's title) no longer names 1UBQ; Back returns to it.
    expect(router.getLocation().view).toBe(EMPTY_VIEW);
    expect(browser.href()).toBe(`${HOME}view/`);
    expect(browser.steps).toHaveLength(2);
    // (The step it arrived on is written the way the site's own links write it: /view/1UBQ/ has a page of its own.)
    expect(browser.steps[0].href).toBe(`${HOME}view/1UBQ/`);
    expect(calls).toEqual(['show !!!!']);
    // Typed again in the empty viewer: no further step.
    showInViewer('????');
    expect(browser.steps).toHaveLength(2);
  });

  it('reads the id out of a pasted address of the Protein Data Bank, or a file name', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    showInViewer('https://www.rcsb.org/structure/1UBQ');
    expect(browser.href()).toBe(`${HOME}view/1UBQ/`);
    showInViewer('4hhb.cif');
    expect(browser.href()).toBe(`${HOME}?view=4HHB`);
    expect(browser.steps).toHaveLength(3);
    // The same entry pasted again as an address: loaded again, by its id, without a new step.
    const calls = fakeViewer();
    showInViewer('https://files.rcsb.org/download/4HHB.cif');
    expect(browser.steps).toHaveLength(3);
    expect(calls).toEqual(['show 4HHB']);
  });
});

describe('the switch between Fold and View', () => {
  it('opens the viewer empty the first time: nothing is loaded until asked', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    openViewer();
    expect(router.getLocation().view).toBe(EMPTY_VIEW);
    expect(browser.href()).toBe(`${HOME}view/`);
    expect(browser.steps).toHaveLength(2);
  });

  it('comes back to the structure that was last shown', () => {
    const browser = fakeBrowser(HOME);
    router.start();
    viewerUiStore.setState({ lastId: '4HHB' });
    openViewer();
    expect(browser.href()).toBe(`${HOME}?view=4HHB`);
  });

  it('does nothing when the viewer is open already', () => {
    const browser = fakeBrowser(`${HOME}?view=1UBQ`);
    router.start();
    viewerUiStore.setState({ lastId: '4HHB' });
    openViewer();
    expect(browser.steps).toHaveLength(1);
    expect(browser.href()).toBe(`${HOME}view/1UBQ/`);
  });

  it('takes "view" out of the address when going back to Fold, as one new step', () => {
    const browser = fakeBrowser(`${routes.hrefFor({ path: '/about' })}?view=1UBQ`);
    router.start();
    leaveViewer();
    expect(browser.href()).toBe(routes.hrefFor({ path: '/about' }));
    expect(router.getLocation().view).toBeNull();
    expect(browser.steps).toHaveLength(2);
    leaveViewer();
    expect(browser.steps).toHaveLength(2);
  });
});

describe('carrying out what the address says', () => {
  it('shows the entry the address names', () => {
    fakeBrowser(`${HOME}?view=1UBQ`);
    router.start();
    const calls = fakeViewer();
    followViewAddress('1UBQ');
    expect(calls).toEqual(['show 1UBQ']);
  });

  it('does not fetch an entry again that is already on screen or on its way', () => {
    fakeBrowser(`${HOME}?view=1UBQ`);
    router.start();
    const calls = fakeViewer();
    viewerStore.setState({ id: '1UBQ', status: 'ready', facts: FACTS });
    followViewAddress('1ubq');
    viewerStore.setState({ id: '1UBQ', status: 'loading', facts: null });
    followViewAddress('1UBQ');
    expect(calls).toEqual([]);
    // After an error the same address tries again.
    viewerStore.setState({ id: '1UBQ', status: 'error' });
    followViewAddress('1UBQ');
    expect(calls).toEqual(['show 1UBQ']);
  });

  it('hands a bad id to the viewer instead of failing: the viewer says what is wrong with it', () => {
    fakeBrowser(`${HOME}?view=ABCDE`);
    router.start();
    expect(() => followViewAddress('ABCDE')).not.toThrow();
    // No viewer yet: the store itself knows the id cannot be one.
    expect(viewerStore.getState()).toMatchObject({ status: 'error', error: { kind: 'invalid-id', id: 'ABCDE' } });
  });

  it('writes the long form of an id the short way, without a new step', () => {
    const browser = fakeBrowser(`${HOME}?view=pdb_00001ubq`);
    router.start();
    fakeViewer();
    followViewAddress(router.getLocation().view);
    expect(browser.href()).toBe(`${HOME}view/1UBQ/`);
    expect(browser.steps).toHaveLength(1);
  });

  it('empties the viewer for "?view" alone, but leaves a message about what was typed', () => {
    fakeBrowser(`${HOME}?view`);
    router.start();
    const calls = fakeViewer();
    viewerStore.setState({ id: '1UBQ', status: 'ready', facts: FACTS });
    followViewAddress(EMPTY_VIEW);
    expect(calls).toEqual(['close']);
    calls.length = 0;
    viewerStore.setState({ id: 'hello', status: 'error', facts: null });
    followViewAddress(EMPTY_VIEW);
    viewerStore.setState({ id: null, status: 'idle' });
    followViewAddress(EMPTY_VIEW);
    expect(calls).toEqual([]);
  });

  it('keeps a small structure in memory while Fold mode is shown, and lets a large one go', () => {
    fakeBrowser(HOME);
    router.start();
    const calls = fakeViewer();
    viewerStore.setState({ id: '1UBQ', status: 'ready', facts: FACTS });
    followViewAddress(null);
    expect(calls).toEqual([]);
    viewerStore.setState({ facts: { ...FACTS, atoms: KEEP_WHILE_FOLDING_ATOMS + 1 } });
    followViewAddress(null);
    expect(calls).toEqual(['close']);
    calls.length = 0;
    // An outline of a very large structure is always let go, and so is a download that is still running, or an error.
    viewerStore.setState({ facts: { ...FACTS, detail: 'simplified' } });
    followViewAddress(null);
    viewerStore.setState({ status: 'loading', facts: null });
    followViewAddress(null);
    viewerStore.setState({ status: 'error' });
    followViewAddress(null);
    expect(calls).toEqual(['close', 'close', 'close']);
    calls.length = 0;
    // Nothing was ever shown: nothing to do (the viewer's code is not even asked for).
    viewerStore.reset();
    followViewAddress(null);
    expect(calls).toEqual([]);
  });
});
