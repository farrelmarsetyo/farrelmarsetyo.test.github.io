// mountViewer with stand-ins for the network and for Mol*: no browser, no network.
// What it promises the page: commands reach the viewer while it is mounted, and unmount() takes
// everything away again (the Mol* canvas included), so that mounting twice never leaves two viewers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { viewerCommands, viewerStore } from '../state/viewerStore';
import type { FetchStructureResult } from './fetchStructure';
import { mountViewer } from './mountViewer';
import type { StructureFacts } from './types';

const FACTS: StructureFacts = { atoms: 660, chains: 1, proteinChains: 1, nucleicChains: 0, residues: 76, ligands: 0, ligandNames: [], waters: 58, models: 1, hasBFactors: true, detail: 'full' };

function mount() {
  const calls: string[] = [];
  const viewer = {
    load: async (_text: string, id: string) => {
      calls.push(`load ${id}`);
      return { ...FACTS };
    },
    clear: async () => void calls.push('clear'),
    setRepresentation: async () => undefined,
    setColouring: async () => undefined,
    setSpin: (on: boolean) => void calls.push(`spin ${on}`),
    resetView: () => void calls.push('reset'),
    nudge: () => undefined,
    setBackground: () => undefined,
    setHighlight: () => undefined,
    setCoilColour: async () => undefined,
    setCoveredCorner: () => undefined,
    setPaused: (paused: boolean) => void calls.push(`paused ${paused}`),
    setReducedMotion: () => undefined,
    screenshot: async () => new Blob(['png'], { type: 'image/png' }),
    dispose: () => void calls.push('dispose'),
  };
  const mounted = mountViewer({} as HTMLElement, {
    limits: { askAboveBytes: 1000, maxBytes: 5000, simplifyAboveAtoms: 777 },
    nextPaint: () => Promise.resolve(),
    assessFoldable: () => ({ ok: true, proteinChains: 1, residues: 76, chain: 'A', limit: 120 }),
    fetchStructure: async (id): Promise<FetchStructureResult> => {
      calls.push(`fetch ${id}`);
      return { ok: true, id, text: `data_${id}`, title: 'UBIQUITIN', bytes: 900, pageUrl: `https://www.rcsb.org/structure/${id}` };
    },
    loadEngine: async () => ({ NoWebglError: class extends Error {}, UnreadableStructureError: class extends Error {}, MoleculeViewer: { create: async () => viewer } }) as never,
  });
  return { mounted, calls };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('mountViewer', () => {
  afterEach(() => {
    viewerStore.reset();
    vi.restoreAllMocks();
  });

  it('carries out the site\'s viewer commands and keeps the store up to date', async () => {
    const { mounted, calls } = mount();
    viewerCommands.show('1UBQ');
    await settle();
    expect(calls).toEqual(['fetch 1UBQ', 'load 1UBQ']);
    expect(viewerStore.getState()).toMatchObject({ id: '1UBQ', status: 'ready', title: 'UBIQUITIN', foldable: { ok: true } });
    expect(viewerCommands.structureText()).toEqual({ id: '1UBQ', text: 'data_1UBQ' });
    viewerCommands.resetView();
    expect(calls).toContain('reset');
    mounted.unmount();
  });

  it('pauses the viewer while Fold mode has the middle, and lets it draw again afterwards', async () => {
    const { mounted, calls } = mount();
    viewerCommands.show('1UBQ');
    await settle();
    mounted.session.setPaused(true);
    mounted.session.setPaused(false);
    expect(calls.filter((c) => c.startsWith('paused'))).toEqual(['paused true', 'paused false']);
    mounted.unmount();
  });

  it('unmount() disposes of the Mol* viewer, stops taking commands, and leaves the entry to be asked for again', async () => {
    const { mounted, calls } = mount();
    viewerCommands.show('1UBQ');
    await settle();
    mounted.unmount();
    expect(calls.filter((c) => c === 'dispose')).toHaveLength(1);
    // The store says the entry is wanted but not on screen: the next mount loads it again.
    expect(viewerStore.getState()).toMatchObject({ id: '1UBQ', status: 'loading', facts: null, foldable: null });
    const before = calls.length;
    viewerCommands.resetView();
    viewerCommands.setSpin(true);
    expect(viewerCommands.structureText()).toBeNull();
    expect(calls).toHaveLength(before);
    // Unmounting twice (React does that in development) is harmless.
    mounted.unmount();
    expect(calls.filter((c) => c === 'dispose')).toHaveLength(1);
  });

  it('a second mount gets the commands; the first one\'s unmount does not take them away from it', async () => {
    const first = mount();
    const second = mount();
    first.mounted.unmount();
    viewerCommands.show('1CRN');
    await settle();
    expect(second.calls).toEqual(['fetch 1CRN', 'load 1CRN']);
    expect(first.calls).toEqual([]);
    second.mounted.unmount();
  });
});
