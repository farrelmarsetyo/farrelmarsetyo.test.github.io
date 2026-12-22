import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proteinCommands } from '../../state/proteinStore';
import { registerViewer, viewerStore, viewerUiStore } from '../../state/viewerStore';
import type { ViewerCommands } from '../../state/viewerStore';
import { foldThisOne } from './foldThisOne';

const moves = vi.hoisted(() => ({ left: 0, prepared: 0 }));
// The address bar and the 3D code are not what is tested here.
vi.mock('../../routing', () => ({ leaveViewer: () => void moves.left++ }));
vi.mock('../ProteinStage/ProteinStage', () => ({ prepareProteinStage: async () => void moves.prepared++ }));

function viewerWith(text: { id: string; text: string } | null): void {
  const commands: ViewerCommands = {
    show: () => undefined,
    close: () => undefined,
    setRepresentation: () => undefined,
    setColouring: () => undefined,
    setSpin: () => undefined,
    resetView: () => undefined,
    nudge: () => undefined,
    saveScreenshot: async () => true,
    structureText: () => text,
    recheckFoldable: () => undefined,
  };
  unregister = registerViewer(commands);
}

let unregister: (() => void) | null = null;
beforeEach(() => {
  moves.left = 0;
  moves.prepared = 0;
  viewerStore.reset();
  viewerUiStore.reset();
  viewerStore.setState({ id: '1CRN', status: 'ready', title: 'CRAMBIN' });
});
afterEach(() => {
  unregister?.();
  unregister = null;
  vi.restoreAllMocks();
  viewerStore.reset();
  viewerUiStore.reset();
});

describe('"Fold this one"', () => {
  it('hands the structure on screen to the simulation and switches to Fold mode when the model was built', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    const fold = vi.spyOn(proteinCommands, 'foldCustom').mockResolvedValue({ ok: true, residues: 46, calibrationEstimated: true });
    const done = foldThisOne();
    // While the model is built the button says so.
    expect(viewerUiStore.getState().foldBuilding).toBe(true);
    expect(await done).toBe(true);
    expect(fold).toHaveBeenCalledWith({ id: '1CRN', cifText: 'data_1CRN', title: 'CRAMBIN' });
    // The simulation's code is asked for first: a visit that began in View mode has not fetched it.
    expect(moves.prepared).toBe(1);
    expect(moves.left).toBe(1);
    expect(viewerUiStore.getState()).toMatchObject({ foldBuilding: false, foldFailedFor: null, foldFailedCode: '' });
  });

  it('does not pull the visitor into Fold mode if they opened another structure while the model was being built', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    let built!: (result: { ok: true; residues: number; calibrationEstimated: boolean }) => void;
    vi.spyOn(proteinCommands, 'foldCustom').mockReturnValue(new Promise((resolve) => (built = resolve)));
    const done = foldThisOne();
    await Promise.resolve();
    await Promise.resolve();
    // "4HHB" + Load while the button still says "Building the model…".
    viewerStore.setState({ id: '4HHB', status: 'ready', title: 'HAEMOGLOBIN' });
    built({ ok: true, residues: 46, calibrationEstimated: true });
    expect(await done).toBe(false);
    expect(moves.left).toBe(0);
    // Nothing went wrong: no "could not build" message.
    expect(viewerUiStore.getState()).toMatchObject({ foldBuilding: false, foldFailedFor: null, foldFailedCode: '' });
  });

  it('…nor if they closed the viewer or it is busy loading something', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    let built!: (result: { ok: true; residues: number; calibrationEstimated: boolean }) => void;
    vi.spyOn(proteinCommands, 'foldCustom').mockReturnValue(new Promise((resolve) => (built = resolve)));
    const done = foldThisOne();
    await Promise.resolve();
    await Promise.resolve();
    viewerStore.setState({ id: '1CRN', status: 'loading' });
    built({ ok: true, residues: 46, calibrationEstimated: true });
    expect(await done).toBe(false);
    expect(moves.left).toBe(0);
  });

  it('stays in the viewer and says so when the model could not be built', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    vi.spyOn(proteinCommands, 'foldCustom').mockResolvedValue({ ok: false, code: 'NO_STAGE', reason: 'for developers' });
    expect(await foldThisOne()).toBe(false);
    expect(moves.left).toBe(0);
    expect(viewerUiStore.getState()).toMatchObject({ foldBuilding: false, foldFailedFor: '1CRN', foldFailedCode: 'NO_STAGE' });
  });

  it('treats a simulation that breaks the same way: no crash, the viewer stays', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    vi.spyOn(proteinCommands, 'foldCustom').mockRejectedValue(new Error('not built yet'));
    expect(await foldThisOne()).toBe(false);
    expect(moves.left).toBe(0);
    expect(viewerUiStore.getState()).toMatchObject({ foldBuilding: false, foldFailedFor: '1CRN', foldFailedCode: '' });
  });

  it('does nothing when there is no structure to hand over', async () => {
    viewerWith(null);
    const fold = vi.spyOn(proteinCommands, 'foldCustom');
    expect(await foldThisOne()).toBe(false);
    expect(fold).not.toHaveBeenCalled();
    expect(viewerUiStore.getState()).toMatchObject({ foldBuilding: false, foldFailedFor: null });
  });

  it('ignores a second press while the first is still building', async () => {
    viewerWith({ id: '1CRN', text: 'data_1CRN' });
    const fold = vi.spyOn(proteinCommands, 'foldCustom').mockResolvedValue({ ok: true, residues: 46, calibrationEstimated: true });
    const first = foldThisOne();
    expect(await foldThisOne()).toBe(false);
    await first;
    expect(fold).toHaveBeenCalledTimes(1);
  });
});
