import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PROTEIN_ID,
  Q_HISTORY_CAPACITY,
  clearQHistory,
  configureProteinDefaults,
  hasStage,
  loadBestTimes,
  proteinCommands,
  proteinStore,
  pushQSample,
  qHistoryAt,
  readBestTimes,
  recordChallengeTime,
  registerStage,
  safeStorage,
} from './proteinStore';
import type { ProteinCommands } from './proteinStore';

class MemoryStorage {
  readonly data = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('quota');
    this.data.set(key, value);
  }
}

function recorder(): { calls: string[]; commands: ProteinCommands } {
  const calls: string[] = [];
  const commands: ProteinCommands = {
    setHeat: (h) => calls.push(`setHeat ${h}`),
    unfold: () => calls.push('unfold'),
    refold: () => calls.push('refold'),
    togglePause: () => calls.push('togglePause'),
    resetView: () => calls.push('resetView'),
    chooseProtein: (id) => calls.push(`chooseProtein ${id}`),
    startChallenge: () => calls.push('startChallenge'),
    stopChallenge: () => calls.push('stopChallenge'),
    playFolding: () => calls.push('playFolding'),
    loadCustom: (model) => {
      calls.push(`loadCustom ${model.id}`);
      return Promise.resolve(true);
    },
  };
  return { calls, commands };
}

beforeEach(() => {
  proteinStore.reset();
});

describe('proteinStore state', () => {
  it('starts with villin, loading, and the four bundled proteins', () => {
    const s = proteinStore.getState();
    expect(s.proteinId).toBe(DEFAULT_PROTEIN_ID);
    expect(s.phase).toBe('loading');
    expect(s.capability).toBe('pending');
    expect(s.proteins.map((p) => p.id)).toEqual(['1L2Y', '1YRF', '1PGB', '1UBQ']);
  });

  it('is safe without a browser (no window, no localStorage)', () => {
    expect(typeof window).toBe('undefined');
    expect(safeStorage()).toBeNull();
    expect(readBestTimes()).toEqual({});
    expect(() => loadBestTimes()).not.toThrow();
    expect(recordChallengeTime('1L2Y', 60_000)).toBe(true);
  });

  it('tells listeners only when a value really changed', () => {
    let calls = 0;
    const stop = proteinStore.subscribe(() => calls++);
    proteinStore.setState({ q: 0.5 });
    proteinStore.setState({ q: 0.5 });
    proteinStore.setState({ q: 0.5, rmsd: 0 });
    expect(calls).toBe(1);
    const before = proteinStore.getState();
    proteinStore.setState({});
    expect(proteinStore.getState()).toBe(before);
    stop();
    proteinStore.setState({ q: 0.6 });
    expect(calls).toBe(1);
  });

  it('gives a new state object on change, so selectors of untouched fields stay equal', () => {
    const a = proteinStore.getState();
    proteinStore.setState({ heat: 60 });
    const b = proteinStore.getState();
    expect(b).not.toBe(a);
    expect(b.challenge).toBe(a.challenge);
    expect(b.qHistory).toBe(a.qHistory);
    expect(proteinStore.getServerState().heat).toBe(15);
  });
});

describe('Q history', () => {
  it('is a ring buffer written in place, oldest first', () => {
    const history = proteinStore.getState().qHistory;
    const v0 = proteinStore.getState().qHistoryVersion;
    for (let k = 0; k < Q_HISTORY_CAPACITY + 10; k++) pushQSample(k / 1000);
    expect(proteinStore.getState().qHistory).toBe(history);
    expect(history.length).toBe(Q_HISTORY_CAPACITY);
    expect(proteinStore.getState().qHistoryVersion).toBe(v0 + Q_HISTORY_CAPACITY + 10);
    expect(qHistoryAt(history, 0)).toBeCloseTo(10 / 1000, 6);
    expect(qHistoryAt(history, history.length - 1)).toBeCloseTo((Q_HISTORY_CAPACITY + 9) / 1000, 6);
  });

  it('clamps to 0..1 and ignores NaN', () => {
    pushQSample(NaN);
    expect(proteinStore.getState().qHistory.length).toBe(0);
    pushQSample(7);
    pushQSample(-1);
    const h = proteinStore.getState().qHistory;
    expect(qHistoryAt(h, 0)).toBe(1);
    expect(qHistoryAt(h, 1)).toBe(0);
    clearQHistory();
    expect(h.length).toBe(0);
  });
});

describe('commands', () => {
  it('do nothing harmful before a stage registers, but remember protein and heat', () => {
    expect(hasStage()).toBe(false);
    proteinCommands.unfold();
    proteinCommands.togglePause();
    proteinCommands.startChallenge();
    expect(proteinStore.getState().paused).toBe(false);
    proteinCommands.chooseProtein('1ubq');
    proteinCommands.setHeat(140);
    proteinCommands.setHeat(NaN);
    expect(proteinStore.getState().proteinId).toBe('1UBQ');
    expect(proteinStore.getState().heat).toBe(100);
    proteinCommands.chooseProtein('9XYZ');
    expect(proteinStore.getState().proteinId).toBe('1UBQ');
  });

  it('go to the registered stage, and stop when it unregisters', () => {
    const { calls, commands } = recorder();
    const unregister = registerStage(commands);
    expect(hasStage()).toBe(true);
    proteinCommands.setHeat(-5);
    proteinCommands.chooseProtein(' 1l2y ');
    proteinCommands.chooseProtein('nope');
    proteinCommands.unfold();
    proteinCommands.refold();
    proteinCommands.togglePause();
    proteinCommands.resetView();
    proteinCommands.startChallenge();
    proteinCommands.stopChallenge();
    proteinCommands.playFolding();
    expect(calls).toEqual(['setHeat 0', 'chooseProtein 1L2Y', 'unfold', 'refold', 'togglePause', 'resetView', 'startChallenge', 'stopChallenge', 'playFolding']);
    // The stage, not the store, decides what the state becomes.
    expect(proteinStore.getState().proteinId).toBe(DEFAULT_PROTEIN_ID);
    unregister();
    proteinCommands.unfold();
    expect(calls.length).toBe(9);
  });

  it('a second stage replaces the first, and the first cannot unregister the second', () => {
    const a = recorder();
    const b = recorder();
    const offA = registerStage(a.commands);
    registerStage(b.commands);
    offA();
    proteinCommands.unfold();
    expect(a.calls).toEqual([]);
    expect(b.calls).toEqual(['unfold']);
  });
});

describe('best challenge times', () => {
  it('keeps only improvements and writes them to storage', () => {
    const storage = new MemoryStorage();
    expect(recordChallengeTime('1L2Y', 90_000, storage)).toBe(true);
    expect(recordChallengeTime('1L2Y', 95_000, storage)).toBe(false);
    expect(recordChallengeTime('1L2Y', 70_000, storage)).toBe(true);
    expect(recordChallengeTime('1L2Y', NaN, storage)).toBe(false);
    expect(recordChallengeTime('1YRF', 0, storage)).toBe(false);
    expect(proteinStore.getState().challenge.best).toEqual({ '1L2Y': 70_000 });
    expect(readBestTimes(storage)).toEqual({ '1L2Y': 70_000 });

    proteinStore.reset();
    expect(proteinStore.getState().challenge.best).toEqual({});
    loadBestTimes(storage);
    expect(proteinStore.getState().challenge.best).toEqual({ '1L2Y': 70_000 });
  });

  it('survives damaged or blocked storage', () => {
    const storage = new MemoryStorage();
    storage.data.set('protein.challenge.best.v1', '{not json');
    expect(readBestTimes(storage)).toEqual({});
    storage.data.set('protein.challenge.best.v1', JSON.stringify({ '1L2Y': 'fast', '1YRF': -3, '1PGB': 1234, x: null }));
    expect(readBestTimes(storage)).toEqual({ '1PGB': 1234 });
    storage.data.set('protein.challenge.best.v1', '[1,2]');
    expect(readBestTimes(storage)).toEqual({});
    storage.failWrites = true;
    expect(recordChallengeTime('1UBQ', 5000, storage)).toBe(true);
    expect(proteinStore.getState().challenge.best['1UBQ']).toBe(5000);
  });
});

describe('starting values from settings.yml', () => {
  /** Makes sure no stage is registered (an earlier test may have left one). */
  const withoutStage = (): void => {
    registerStage(new Proxy({} as ProteinCommands, { get: () => () => undefined }))();
  };
  beforeEach(withoutStage);
  afterEach(() => {
    withoutStage();
    configureProteinDefaults({ proteinId: DEFAULT_PROTEIN_ID, heat: 15, challengeOffered: true });
  });

  it('sets the protein, the heat and whether the challenge is offered, for server and browser alike', () => {
    configureProteinDefaults({ proteinId: '1ubq', heat: 40, challengeOffered: false });
    for (const state of [proteinStore.getState(), proteinStore.getServerState()]) {
      expect(state.proteinId).toBe('1UBQ');
      expect(state.heat).toBe(40);
      expect(state.challengeOffered).toBe(false);
    }
    // A reset (tests, hot reload) goes back to these, not to the built-in ones.
    proteinStore.setState({ proteinId: '1L2Y', heat: 90 });
    proteinStore.reset();
    expect(proteinStore.getState().proteinId).toBe('1UBQ');
    expect(proteinStore.getState().heat).toBe(40);
  });

  it('ignores values it cannot use', () => {
    configureProteinDefaults({ proteinId: '9ZZZ', heat: Number.NaN });
    expect(proteinStore.getState().proteinId).toBe(DEFAULT_PROTEIN_ID);
    expect(proteinStore.getState().heat).toBe(15);
    configureProteinDefaults({ heat: 500 });
    expect(proteinStore.getState().heat).toBe(100);
  });

  it('does not start the challenge when it is not offered', () => {
    const calls: string[] = [];
    const stage = new Proxy({} as ProteinCommands, {
      get: (_target, name) => () => {
        calls.push(String(name));
      },
    });
    const unregister = registerStage(stage);
    configureProteinDefaults({ challengeOffered: false });
    proteinCommands.startChallenge();
    expect(calls).toEqual([]);
    configureProteinDefaults({ challengeOffered: true });
    proteinCommands.startChallenge();
    expect(calls).toEqual(['startChallenge']);
    unregister();
  });

  it('leaves the running protein alone once the stage exists', () => {
    const stage = new Proxy({} as ProteinCommands, { get: () => () => undefined });
    const unregister = registerStage(stage);
    proteinStore.setState({ proteinId: '1PGB', heat: 70 });
    configureProteinDefaults({ proteinId: '1UBQ', heat: 5 });
    expect(proteinStore.getState().proteinId).toBe('1PGB');
    expect(proteinStore.getState().heat).toBe(70);
    unregister();
  });
});

describe('the names of the proteins on screen', () => {
  afterEach(() => {
    configureProteinDefaults({ proteinId: DEFAULT_PROTEIN_ID, heat: 15, challengeOffered: true, names: {} });
    proteinStore.reset();
  });

  it('are the ones the site passes in (my-site/wording.yml); an unnamed protein keeps its own', () => {
    const before = proteinStore.getState().proteins;
    configureProteinDefaults({ names: { '1UBQ': 'Ubiquitin, renamed', '1YRF': '   ' } });
    const now = proteinStore.getState().proteins;
    expect(now.find((p) => p.id === '1UBQ')?.name).toBe('Ubiquitin, renamed');
    expect(now.find((p) => p.id === '1YRF')?.name).toBe(before.find((p) => p.id === '1YRF')?.name);
    expect(now.map((p) => p.id)).toEqual(before.map((p) => p.id));
    // The same on the server and after a reset: the first client render equals the server's.
    expect(proteinStore.getServerState().proteins.find((p) => p.id === '1UBQ')?.name).toBe('Ubiquitin, renamed');
    proteinStore.reset();
    expect(proteinStore.getState().proteins.find((p) => p.id === '1UBQ')?.name).toBe('Ubiquitin, renamed');
  });
});
