/**
 * "Fold this one" as the store sees it: proteinCommands.foldCustom() from the
 * text of an mmCIF file to a model in the list of proteins. The stage is a
 * stand-in that records what it is asked; the model is really built (from the
 * small files in src/simulation/model/fixtures, no network).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoModel } from '../simulation/types';
import {
  MAX_CUSTOM_PROTEINS,
  configureProteinDefaults,
  isCustomProtein,
  proteinCommands,
  proteinStore,
  registerStage,
  withCustomProtein,
} from './proteinStore';
import type { ProteinCommands } from './proteinStore';

const fixture = (name: string): string => readFileSync(new URL(`../simulation/model/fixtures/${name}`, import.meta.url), 'utf8');

interface FakeStage {
  calls: string[];
  models: GoModel[];
  commands: ProteinCommands;
}

/** A stage that records its commands. loadCustom does what the director does to the list, and answers `loads`. */
function fakeStage(loads = true): FakeStage {
  const calls: string[] = [];
  const models: GoModel[] = [];
  const quiet = (name: string) => (): void => {
    calls.push(name);
  };
  const commands: ProteinCommands = {
    setHeat: quiet('setHeat'),
    unfold: quiet('unfold'),
    refold: quiet('refold'),
    togglePause: quiet('togglePause'),
    resetView: quiet('resetView'),
    chooseProtein: (id) => {
      calls.push(`chooseProtein ${id}`);
    },
    startChallenge: quiet('startChallenge'),
    stopChallenge: quiet('stopChallenge'),
    playFolding: quiet('playFolding'),
    loadCustom: (model) => {
      calls.push(`loadCustom ${model.id}`);
      models.push(model);
      return Promise.resolve(loads);
    },
  };
  return { calls, models, commands };
}

let unregister: (() => void) | null = null;
function withStage(stage: FakeStage): void {
  unregister = registerStage(stage.commands);
  proteinStore.setState({ capability: 'webgl' });
}

beforeEach(() => {
  proteinStore.reset();
});
afterEach(() => {
  unregister?.();
  unregister = null;
  vi.useRealTimers();
});

describe('proteinCommands.foldCustom', () => {
  it('builds the model from the mmCIF text, hands it to the stage and reports its size and that its settings are estimated', async () => {
    const stage = fakeStage();
    withStage(stage);
    const result = await proteinCommands.foldCustom({ id: '1crn', cifText: fixture('1CRN.cif'), title: 'CRAMBIN  test title ' });
    expect(result).toEqual({ ok: true, residues: 46, calibrationEstimated: true });
    expect(stage.calls).toEqual(['loadCustom 1CRN']);
    const model = stage.models[0];
    expect(model.id).toBe('1CRN');
    // Listed under its id; the title given by the viewer is not a name for the protein.
    expect(model.name).toBe('1CRN');
    expect(model.n).toBe(46);
    expect(model.contacts.length / 2).toBe(80);
    expect(model.source.pdbId).toBe('1CRN');
    expect(model.source.notes.join(' ')).toMatch(/estimated automatically/);
  });

  it('uses the measured model of a protein that comes with the site, and says its settings are not estimates', async () => {
    const stage = fakeStage();
    withStage(stage);
    const result = await proteinCommands.foldCustom({ id: ' 1ubq ', cifText: fixture('1UBQ.cif'), title: 'UBIQUITIN' });
    expect(result).toEqual({ ok: true, residues: 76, calibrationEstimated: false });
    // Chosen like any bundled protein; asking to fold it is asking for motion.
    expect(stage.calls).toEqual(['chooseProtein 1UBQ', 'playFolding']);
    expect(proteinStore.getState().proteins.some(isCustomProtein)).toBe(false);
  });

  it('answers with the rule that said no, and changes nothing, when the structure cannot be folded', async () => {
    const stage = fakeStage();
    withStage(stage);
    const before = proteinStore.getState();
    const dna = await proteinCommands.foldCustom({ id: '1BNA', cifText: fixture('1BNA.cif'), title: 'DNA' });
    expect(dna).toMatchObject({ ok: false, code: 'NO_PROTEIN' });
    const junk = await proteinCommands.foldCustom({ id: '9XYZ', cifText: '<html>Not found</html>', title: '' });
    expect(junk).toMatchObject({ ok: false, code: 'UNREADABLE' });
    if (!junk.ok) expect(junk.reason.length).toBeGreaterThan(10);
    expect(stage.calls).toEqual([]);
    expect(proteinStore.getState()).toBe(before);
  });

  it('says so when the simulation would not take the model', async () => {
    const stage = fakeStage(false);
    withStage(stage);
    const result = await proteinCommands.foldCustom({ id: '1CRN', cifText: fixture('1CRN.cif'), title: 'CRAMBIN' });
    expect(result).toMatchObject({ ok: false, code: 'FAILED' });
  });

  it('answers NO_STAGE at once where the folding view cannot run (no WebGL, or its code did not load)', async () => {
    for (const capability of ['static', 'none'] as const) {
      proteinStore.reset();
      proteinStore.setState({ capability });
      const result = await proteinCommands.foldCustom({ id: '1CRN', cifText: fixture('1CRN.cif'), title: 'CRAMBIN' });
      expect(result).toMatchObject({ ok: false, code: 'NO_STAGE' });
    }
  });

  it('waits for a folding view that is still loading, and gives up after a while if it never comes', async () => {
    vi.useFakeTimers();
    // Still loading: the answer waits ...
    let settled = false;
    const waiting = proteinCommands.foldCustom({ id: '1CRN', cifText: fixture('1CRN.cif'), title: 'CRAMBIN' });
    void waiting.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toBe(false);
    // ... until the view registers (FoldStage registers and then reports its capability).
    const stage = fakeStage();
    withStage(stage);
    vi.useRealTimers();
    expect(await waiting).toEqual({ ok: true, residues: 46, calibrationEstimated: true });
    expect(stage.calls).toEqual(['loadCustom 1CRN']);

    // Never arrives: NO_STAGE after the wait.
    unregister?.();
    unregister = null;
    proteinStore.reset();
    vi.useFakeTimers();
    const never = proteinCommands.foldCustom({ id: '1CRN', cifText: fixture('1CRN.cif'), title: 'CRAMBIN' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await never).toMatchObject({ ok: false, code: 'NO_STAGE' });
  });

  it('never rejects, whatever it is given', async () => {
    const stage = fakeStage();
    withStage(stage);
    const odd = await proteinCommands.foldCustom({ id: undefined as unknown as string, cifText: undefined as unknown as string, title: undefined as unknown as string });
    expect(odd.ok).toBe(false);
    stage.commands.loadCustom = () => Promise.reject(new Error('worker died'));
    const thrown = await proteinCommands.foldCustom({ id: '1CRN', cifText: fixture('1CRN.cif'), title: 'CRAMBIN' });
    expect(thrown).toMatchObject({ ok: false, code: 'FAILED', reason: 'worker died' });
  });
});

describe('the list of proteins with proteins from the viewer in it', () => {
  const model = (id: string): GoModel => ({ id, name: `title of ${id}`, n: 30 }) as GoModel;

  it('puts a protein from the viewer after the bundled ones, once, with its model', () => {
    const start = proteinStore.getState().proteins;
    const once = withCustomProtein(start, model('1CRN'));
    expect(once.map((p) => p.id)).toEqual(['1L2Y', '1YRF', '1PGB', '1UBQ', '1CRN']);
    expect(once[4]).toMatchObject({ id: '1CRN', name: 'title of 1CRN', n: 30 });
    expect(isCustomProtein(once[4])).toBe(true);
    expect(isCustomProtein(once[0])).toBe(false);
    // Folding the same entry again replaces its line instead of adding one.
    const again = withCustomProtein(once, model('1CRN'));
    expect(again.map((p) => p.id)).toEqual(['1L2Y', '1YRF', '1PGB', '1UBQ', '1CRN']);
    // The list handed in is not changed.
    expect(start.length).toBe(4);
  });

  it(`keeps at most ${MAX_CUSTOM_PROTEINS} of them: the oldest goes, but never a bundled protein or the one on screen`, () => {
    let list = [...proteinStore.getState().proteins];
    for (let k = 1; k <= MAX_CUSTOM_PROTEINS; k++) list = withCustomProtein(list, model(`2AA${k}`));
    expect(list.length).toBe(4 + MAX_CUSTOM_PROTEINS);
    list = withCustomProtein(list, model('3NEW'), '2AA1');
    expect(list.map((p) => p.id)).toEqual(['1L2Y', '1YRF', '1PGB', '1UBQ', '2AA1', '2AA3', '2AA4', '2AA5', '3NEW']);
  });

  it('survives the site passing in its settings again, and is forgotten by a reset (nothing is stored)', () => {
    proteinStore.setState({ proteins: withCustomProtein(proteinStore.getState().proteins, model('1CRN')) });
    configureProteinDefaults({ names: { '1UBQ': 'Ubiquitin!' } });
    const names = proteinStore.getState().proteins.map((p) => p.name);
    expect(names).toContain('Ubiquitin!');
    expect(names).toContain('title of 1CRN');
    expect(proteinStore.getServerState().proteins.some(isCustomProtein)).toBe(false);
    // The viewer's protein can be chosen like any other in the list.
    const stage = fakeStage();
    withStage(stage);
    proteinCommands.chooseProtein('1crn');
    expect(stage.calls).toEqual(['chooseProtein 1CRN']);
    proteinStore.reset();
    expect(proteinStore.getState().proteins.some(isCustomProtein)).toBe(false);
    configureProteinDefaults({ names: {} });
  });
});
