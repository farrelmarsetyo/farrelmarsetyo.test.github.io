/**
 * "Fold this one": a protein built from the molecule viewer's file, run by the
 * director against the real simulation host (in this thread, on a virtual
 * clock). The model comes from a small mmCIF file in the repository (crambin,
 * 1CRN, 46 residues) with the settings estimateCalibration() gives it: nothing
 * here was tuned for this protein.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCustomProtein } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { estimateCalibration } from '../../simulation/model/buildGoModel';
import { buildCustomModel } from '../../simulation/model/customModel';
import type { GoModel } from '../../simulation/types';
import { DIRECTOR } from './FoldDirector';
import type { FoldDirectorOptions } from './FoldDirector';
import { createRig } from './testRig';
import type { Rig } from './testRig';

const cif = (name: string): string => readFileSync(new URL(`../../simulation/model/fixtures/${name}`, import.meta.url), 'utf8');

function crambin(): GoModel {
  const built = buildCustomModel({ id: '1CRN', cifText: cif('1CRN.cif'), title: 'WATER STRUCTURE OF A HYDROPHOBIC PROTEIN AT ATOMIC RESOLUTION' });
  if (!built.ok) throw new Error(built.reason);
  return built.model;
}

const rigs: Rig[] = [];
function make(initial: Partial<ProteinState> = {}, options: FoldDirectorOptions = {}, seed?: number): Rig {
  const r = createRig(initial, options, seed);
  rigs.push(r);
  return r;
}
afterEach(() => {
  for (const r of rigs.splice(0)) r.dispose();
  vi.restoreAllMocks();
});

/** Trp-cage loaded and folded: the state a visitor is in before going to the viewer. */
async function resting(initial: Partial<ProteinState> = {}, options: FoldDirectorOptions = {}): Promise<Rig> {
  const r = make({ proteinId: '1L2Y', ...initial }, options);
  r.director.start();
  await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
  return r;
}

/** Everything the director is allowed to send. Nothing in this list places a bead or pulls. */
const ALLOWED = new Set(['load', 'fold', 'setTemperature', 'pause', 'resume', 'resetExtended', 'setContactStrength', 'setContactStrengths', 'resetContacts', 'setSpeed', 'requestSnapshot']);

describe('FoldDirector: a protein from the viewer', () => {
  it('says that the fold did not hold when the site itself melts a chain that failed its check twice: never "Unfolding", which nobody asked for', async () => {
    const r = await resting();
    // Crambin with a "cooled" temperature as high as the folding temperature: the chain comes together
    // (more than 90 % folded) but cannot pass the check, as happens to some proteins with estimated settings.
    const model = crambin();
    const restless: GoModel = { ...model, calibration: { ...model.calibration, tNative: model.calibration.tFold } };
    expect(await r.director.loadCustom(restless)).toBe(true);
    const from = r.phases.length;
    // The schedule's own melt: two failed checks, then the thermostat at the unfolding temperature.
    await r.runUntil(() => r.hasSnapshot() && r.last().foldReheats >= 2 && r.last().temperature >= restless.calibration.tUnfold - 1e-9, 600_000);
    await r.runUntil(() => r.state().phase === 'restarting', 5_000);
    expect(r.last().foldConfirmed).toBe(false);
    // It stays "restarting" for the whole melt, however far the chain has come apart ...
    await r.runUntil(() => r.last().q < 0.2 || r.last().temperature < restless.calibration.tUnfold - 1e-9, 200_000);
    if (r.last().temperature >= restless.calibration.tUnfold - 1e-9) expect(r.state().phase).toBe('restarting');
    // ... and stays on screen long enough to be read (the melt alone can be over in under a second),
    // while the chain is already folding again ...
    await r.runUntil(() => r.last().temperature < restless.calibration.tUnfold - 1e-9, 200_000);
    const meltOver = r.now();
    expect(r.state().phase).toBe('restarting');
    // ... and is followed by "folding".
    await r.runUntil(() => r.state().phase === 'folding', 10_000);
    const shownAfterMelt = r.now() - meltOver;
    expect(shownAfterMelt).toBeGreaterThanOrEqual(DIRECTOR.restartNoticeMs - 300);
    expect(shownAfterMelt).toBeLessThan(DIRECTOR.restartNoticeMs + 1_000);
    const seen = r.phases.slice(from);
    expect(seen).toContain('checking');
    expect(seen).toContain('restarting');
    expect(seen).not.toContain('unfolding');
    expect(seen).not.toContain('unfolded');
    expect(seen).not.toContain('folded');
    expect(seen[seen.lastIndexOf('restarting') + 1]).toBe('folding');
    // The melt is the schedule's: the director itself sent no temperature, no new chain and nothing that moves a bead.
    for (const command of r.worker.sent) expect(ALLOWED.has(command.type), command.type).toBe(true);
  }, 120_000);

  it('really folds, from an extended chain, with estimated settings and nothing else', async () => {
    const started = Date.now();
    const r = await resting();
    const model = crambin();
    expect(model.calibration).toEqual(estimateCalibration(model));
    const mark = r.worker.sent.length;

    const answer = r.director.loadCustom(model);
    // At once: in the list (after the bundled four), chosen, marked as estimated, the game taken off.
    expect(r.state().proteins.map((p) => p.id)).toEqual(['1L2Y', '1YRF', '1PGB', '1UBQ', '1CRN']);
    expect(r.state().proteins[4]).toMatchObject({ id: '1CRN', name: model.name, n: 46 });
    expect(r.state().proteinId).toBe('1CRN');
    expect(r.state().phase).toBe('loading');
    expect(r.state().estimated).toBe(true);
    expect(r.state().challengeOffered).toBe(false);
    expect(r.state().foldStalled).toBe(false);

    expect(await answer).toBe(true);
    expect(r.models[1].id).toBe('1CRN');
    expect(r.models[1].n).toBe(46);
    // The entry is cited with its own words.
    expect(r.state().source).toMatchObject({ pdbId: '1CRN', method: 'X-RAY DIFFRACTION' });
    expect(r.state().source?.citation).toMatch(/Teeter/);

    await r.runUntil(() => r.state().phase === 'folding' && r.hasSnapshot() && r.last().q < 0.2);
    expect(r.last().stepsSinceReset).toBeLessThan(3000);
    expect(r.last().temperature).toBeCloseTo(model.calibration.tFold, 6);

    await r.runUntil(() => r.last().foldConfirmed, 200_000);
    expect(r.state().phase).toBe('folded');
    expect(r.director.currentActivity).toBe('rest');
    expect(r.last().q).toBeGreaterThan(0.9);
    expect(r.last().rmsd).toBeLessThan(3);
    expect(r.state().foldStalled).toBe(false);
    expect(r.state().estimated).toBe(true);

    // The model went to the simulation as it was built, and only the usual commands followed: no steering.
    const sent = r.sentSince(mark);
    expect(sent[0]).toMatchObject({ type: 'load', model: { id: '1CRN', calibration: model.calibration } });
    for (const c of sent) expect(ALLOWED.has(c.type), c.type).toBe(true);
    expect(sent.some((c) => c.type === 'setContactStrength' || c.type === 'setContactStrengths')).toBe(false);
    // On this machine in well under the 20 s the task allows (the clock in the rig is virtual).
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it('can be unfolded with the heat slider and folded again like any other protein', async () => {
    const r = await resting();
    expect(await r.director.loadCustom(crambin())).toBe(true);
    await r.runUntil(() => r.hasSnapshot() && r.last().foldConfirmed, 200_000);
    r.director.setHeat(100);
    await r.runUntil(() => r.last().q < 0.3 && r.state().phase === 'unfolded', 60_000);
    r.director.refold();
    expect(r.state().heat).toBe(15);
    await r.runUntil(() => r.last().foldConfirmed && r.state().phase === 'folded', 200_000);
    expect(r.last().q).toBeGreaterThan(0.9);
  }, 30_000);

  it('does not offer "Fold it yourself", and offers it again when a bundled protein is chosen', async () => {
    const r = await resting();
    expect(r.state().challengeOffered).toBe(true);
    expect(await r.director.loadCustom(crambin())).toBe(true);
    await r.runUntil(() => r.hasSnapshot() && r.state().phase === 'folding');
    r.director.startChallenge();
    expect(r.state().challenge.active).toBe(false);
    expect(r.director.currentActivity).toBe('schedule');
    expect(r.state().challengeOffered).toBe(false);

    // Back to a bundled protein: measured settings, the game again, and the viewer's protein still in the list.
    r.director.chooseProtein('1YRF');
    expect(r.state().estimated).toBe(false);
    expect(r.state().challengeOffered).toBe(true);
    await r.runUntil(() => r.models.length === 3);
    expect(r.models[2].id).toBe('1YRF');
    expect(r.state().proteins.filter(isCustomProtein).map((p) => p.id)).toEqual(['1CRN']);

    // Chosen from the list again: the model that was built comes back, still marked as estimated.
    r.director.chooseProtein('1CRN');
    expect(r.state().estimated).toBe(true);
    expect(r.state().challengeOffered).toBe(false);
    await r.runUntil(() => r.models.length === 4);
    expect(r.models[3].id).toBe('1CRN');
    expect(r.state().source?.pdbId).toBe('1CRN');
  });

  it('leaves the game off when the site has it switched off in settings.yml', async () => {
    const r = await resting({ challengeOffered: false });
    expect(await r.director.loadCustom(crambin())).toBe(true);
    expect(r.state().challengeOffered).toBe(false);
    r.director.chooseProtein('1L2Y');
    expect(r.state().challengeOffered).toBe(false);
  });

  it('plays the fold even when the visitor asked for less motion', async () => {
    const r = make({ proteinId: '1L2Y', reducedMotion: true });
    r.director.start();
    // Reduced motion: the bundled protein is shown still.
    await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'still');
    expect(await r.director.loadCustom(crambin())).toBe(true);
    await r.runUntil(() => r.hasSnapshot() && r.state().phase === 'folding');
    // "Fold this one" is asking to see it fold.
    expect(r.director.currentActivity).toBe('schedule');
  });

  it('says so when a fold run has gone on far longer than expected, and carries on unchanged', async () => {
    // A patience of a twentieth of the typical fold, so that an ordinary run overruns it.
    const r = await resting({}, { stallMedians: 0.05 });
    expect(await r.director.loadCustom(crambin())).toBe(true);
    await r.runUntil(() => r.state().foldStalled, 60_000);
    expect(r.state().phase).toBe('folding');
    expect(r.last().foldConfirmed).toBe(false);
    // Reporting it sent nothing to the simulation.
    const mark = r.worker.sent.length;
    await r.runFor(500);
    expect(r.sentSince(mark)).toEqual([]);
    expect(r.state().foldStalled).toBe(true);

    // "Try again": a new extended chain, and the message goes.
    const steps = r.last().steps;
    r.director.refold();
    expect(r.state().foldStalled).toBe(false);
    const again = r.sentSince(mark).find((c) => c.type === 'fold');
    expect(again).toBeDefined();
    expect((again as { fromCurrent?: boolean }).fromCurrent ?? false).toBe(false);
    await r.runUntil(() => r.last().steps > steps && r.last().stepsSinceReset < 3000 && r.last().q < 0.2);
    // It overruns again (the patience is tiny) and then, when the fold is confirmed, the message goes by itself.
    await r.runUntil(() => r.state().foldStalled, 60_000);
    await r.runUntil(() => r.last().foldConfirmed, 200_000);
    expect(r.state().foldStalled).toBe(false);
    expect(r.state().phase).toBe('folded');
  }, 30_000);

  it('reports the overrun by the clock too, for a device that cannot keep up', async () => {
    const r = await resting({}, { stallMs: 300 });
    expect(await r.director.loadCustom(crambin())).toBe(true);
    await r.runUntil(() => r.state().foldStalled || (r.hasSnapshot() && r.last().foldConfirmed), 60_000);
    expect(r.state().foldStalled).toBe(true);
    // Choosing another protein clears it.
    r.director.chooseProtein('1L2Y');
    expect(r.state().foldStalled).toBe(false);
  });

  it('with the usual patience an ordinary fold is never reported, and a bundled protein never is', async () => {
    expect(DIRECTOR.stallMedians).toBeGreaterThanOrEqual(10);
    expect(DIRECTOR.stallMs).toBeGreaterThanOrEqual(60_000);
    const stalled: boolean[] = [];
    const r = await resting({}, { stallMedians: 0.05 });
    // Trp-cage folded under the tiny patience without a word: it is not an estimated protein.
    expect(r.state().foldStalled).toBe(false);
    r.director.refold();
    await r.runUntil(() => r.state().phase === 'folding');
    await r.runUntil(() => {
      stalled.push(r.state().foldStalled);
      return r.last().foldConfirmed && r.state().phase === 'folded';
    }, 60_000);
    expect(stalled.includes(true)).toBe(false);
  });

  it('a model the simulation will not take leaves the list again and the protein that was showing comes back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = await resting();
    const broken = { ...crambin(), native: [1, 2, 3] };
    const answer = r.director.loadCustom(broken);
    expect(r.state().proteins.some(isCustomProtein)).toBe(true);
    expect(await answer).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(r.state().proteins.some(isCustomProtein)).toBe(false);
    expect(r.state().proteinId).toBe('1L2Y');
    expect(r.state().estimated).toBe(false);
    expect(r.state().challengeOffered).toBe(true);
    await r.runUntil(() => r.models.length === 2);
    expect(r.models[1].id).toBe('1L2Y');
    expect(r.state().phase).not.toBe('error');
    expect(r.state().error).toBeNull();
  });
});
