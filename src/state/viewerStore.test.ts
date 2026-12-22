import { afterEach, describe, expect, it } from 'vitest';
import { hasViewer, registerViewer, viewerCommands, viewerStore, viewerUiStore } from './viewerStore';
import type { ViewerCommands } from './viewerStore';

function fakeViewer() {
  const calls: string[] = [];
  const commands: ViewerCommands = {
    show: (id, options) => void calls.push(`show ${id}${options?.allowLarge ? ' allowLarge' : ''}`),
    close: () => void calls.push('close'),
    setRepresentation: (kind) => void calls.push(`representation ${kind}`),
    setColouring: (kind) => void calls.push(`colouring ${kind}`),
    setSpin: (on) => void calls.push(`spin ${on}`),
    resetView: () => void calls.push('reset'),
    nudge: (a, b, z) => void calls.push(`nudge ${a} ${b} ${z}`),
    saveScreenshot: async () => {
      calls.push('screenshot');
      return true;
    },
    structureText: () => {
      calls.push('text');
      return { id: '1UBQ', text: 'data_1UBQ' };
    },
    recheckFoldable: () => void calls.push('recheck'),
  };
  return { calls, commands };
}

let unregister: (() => void) | null = null;
afterEach(() => {
  unregister?.();
  unregister = null;
  viewerStore.reset();
  viewerUiStore.reset();
});

describe('viewerStore', () => {
  it('starts empty: idle, cartoon coloured by chain, not spinning', () => {
    expect(viewerStore.getState()).toMatchObject({ id: null, status: 'idle', representation: 'cartoon', colouring: 'chain', spin: false, facts: null, foldable: null, error: null });
    expect(viewerStore.getServerState()).toEqual(viewerStore.getState());
    expect(hasViewer()).toBe(false);
  });

  it('before the viewer exists, show() records the wish as "loading"', () => {
    viewerCommands.show(' 1ubq ');
    expect(viewerStore.getState()).toMatchObject({ id: '1UBQ', status: 'loading', phase: 'downloading', pageUrl: 'https://www.rcsb.org/structure/1UBQ', error: null });
  });

  it('before the viewer exists, an invalid id is an error straight away', () => {
    viewerCommands.show('ubiquitin');
    expect(viewerStore.getState()).toMatchObject({ id: 'ubiquitin', status: 'error', error: { kind: 'invalid-id', id: 'ubiquitin' }, pageUrl: '' });
  });

  it('before the viewer exists, style, colouring and spin are remembered', () => {
    viewerCommands.setRepresentation('surface');
    viewerCommands.setColouring('b-factor');
    viewerCommands.setSpin(true);
    expect(viewerStore.getState()).toMatchObject({ representation: 'surface', colouring: 'b-factor', spin: true });
  });

  it('before the viewer exists, the other commands do nothing and do not fail', async () => {
    viewerCommands.resetView();
    viewerCommands.nudge(0.1, 0, 1);
    viewerCommands.close();
    expect(await viewerCommands.saveScreenshot()).toBe(false);
    expect(viewerStore.getState().status).toBe('idle');
  });

  it('registering a viewer starts the entry that was asked for', () => {
    viewerCommands.show('1ubq');
    const viewer = fakeViewer();
    unregister = registerViewer(viewer.commands);
    expect(viewer.calls).toEqual(['show 1UBQ']);
    expect(hasViewer()).toBe(true);
  });

  it('registering a viewer when nothing was asked for starts nothing', () => {
    const viewer = fakeViewer();
    unregister = registerViewer(viewer.commands);
    expect(viewer.calls).toEqual([]);
  });

  it('once a viewer is registered, commands go to it', async () => {
    const viewer = fakeViewer();
    unregister = registerViewer(viewer.commands);
    viewerCommands.show('1CRN', { allowLarge: true });
    viewerCommands.setRepresentation('ball-and-stick');
    viewerCommands.setColouring('secondary-structure');
    viewerCommands.setSpin(true);
    viewerCommands.resetView();
    viewerCommands.nudge(0.1, 0.2, 2);
    expect(await viewerCommands.saveScreenshot()).toBe(true);
    viewerCommands.close();
    expect(viewer.calls).toEqual(['show 1CRN allowLarge', 'representation ball-and-stick', 'colouring secondary-structure', 'spin true', 'reset', 'nudge 0.1 0.2 2', 'screenshot', 'close']);
    // The viewer reports its own state: the store is not written by the commands then.
    expect(viewerStore.getState()).toMatchObject({ status: 'idle', representation: 'cartoon' });
  });

  it('unregistering makes the commands harmless again; an older viewer cannot unregister a newer one', () => {
    const first = fakeViewer();
    const second = fakeViewer();
    const unregisterFirst = registerViewer(first.commands);
    unregister = registerViewer(second.commands);
    unregisterFirst();
    viewerCommands.resetView();
    expect(second.calls).toEqual(['reset']);
    unregister();
    viewerCommands.resetView();
    expect(second.calls).toEqual(['reset']);
    expect(hasViewer()).toBe(false);
  });
});

describe('what the site remembers about the viewer (viewerUiStore)', () => {
  it('starts with nothing', () => {
    expect(viewerUiStore.getState()).toEqual({ lastId: null, foldBuilding: false, foldFailedFor: null, foldFailedCode: '', outlineChosen: [] });
  });

  it('remembers the last entry that was shown, not one that is loading or failed', () => {
    viewerStore.setState({ id: '4HHB', status: 'loading' });
    expect(viewerUiStore.getState().lastId).toBeNull();
    viewerStore.setState({ id: '4HHB', status: 'ready' });
    expect(viewerUiStore.getState().lastId).toBe('4HHB');
    viewerStore.setState({ id: '9ZZZ', status: 'error' });
    expect(viewerUiStore.getState().lastId).toBe('4HHB');
    // Emptying the viewer does not forget it: the Fold / View switch comes back to it.
    viewerStore.reset();
    expect(viewerUiStore.getState().lastId).toBe('4HHB');
  });

  it('keeps "could not be folded" while its entry is on screen, and drops it when another entry is asked for', () => {
    viewerStore.setState({ id: '1CRN', status: 'ready' });
    viewerUiStore.setState({ foldFailedFor: '1CRN', foldFailedCode: 'FAILED' });
    viewerStore.setState({ spin: true });
    expect(viewerUiStore.getState()).toMatchObject({ foldFailedFor: '1CRN', foldFailedCode: 'FAILED' });
    viewerStore.setState({ id: '1UBQ', status: 'loading' });
    expect(viewerUiStore.getState()).toMatchObject({ foldFailedFor: null, foldFailedCode: '' });
  });
  it('remembers "Show the outline" for a very large entry: coming back to it does not ask again', () => {
    const { calls, commands } = fakeViewer();
    unregister = registerViewer(commands);
    viewerCommands.show('4V9D');
    viewerCommands.show('4v9d', { allowLarge: true });
    expect(viewerUiStore.getState().outlineChosen).toEqual(['4V9D']);
    // The Fold / View switch, the Back button, a link: the same entry without the option.
    viewerCommands.show('4V9D');
    // Any other entry is asked about as before.
    viewerCommands.show('4V88');
    expect(calls).toEqual(['show 4V9D', 'show 4v9d allowLarge', 'show 4V9D allowLarge', 'show 4V88']);
  });

  it('a viewer that is mounted later is told about that answer too', () => {
    viewerCommands.show('4V9D', { allowLarge: true });
    expect(viewerStore.getState()).toMatchObject({ id: '4V9D', status: 'loading' });
    const { calls, commands } = fakeViewer();
    unregister = registerViewer(commands);
    expect(calls).toEqual(['show 4V9D allowLarge']);
  });
});
