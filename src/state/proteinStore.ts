/**
 * proteinStore: the small shared state of the protein in the middle of the site,
 * and the commands every part uses to drive it (buttons, the command palette,
 * the keyboard).
 *
 * No dependencies and nothing here touches window or document when the file is
 * loaded, so it is safe during prerendering. The heavy 3D code is NOT imported
 * here: it loads later, registers itself with registerStage() and from then on
 * carries out the commands. Until then a command only records what was asked
 * for (which protein, how much heat) or does nothing.
 *
 *   read:     proteinStore.getState(), or useProteinStore(selector) in React
 *   command:  proteinCommands.unfold(), proteinCommands.chooseProtein('1UBQ'), ...
 */
import { BUNDLED_MODELS } from '../simulation/data';
import type { GoModel } from '../simulation/types';
import { STORAGE_KEYS, browserStorage } from './storage';

export type ProteinMode = 'fold' | 'view';

/**
 * What the chain is doing, in the words the interface uses.
 * - loading:   the protein (or the 3D code) is not there yet
 * - still:     shown folded and not moving (reduced motion) until "Play folding"
 * - folding:   on its way to the native structure
 * - checking:  cooled after reaching its shape and being watched: "folded" is only said once this check has passed
 * - folded:    native, breathing
 * - unfolding: being heated apart
 * - unfolded:  hot and open
 * - restarting: the chain failed its fold check twice and the site is heating it apart to let it fold again
 *              from the start. Nobody pressed Unfold, so the words say why the chain is coming apart.
 * - pulling:   the visitor is dragging a residue
 * - challenge: "Fold it yourself" is running
 * - won:       "Fold it yourself" was won (until the challenge is stopped)
 * - error:     the simulation could not start (see `error`)
 */
export type ProteinPhase = 'loading' | 'still' | 'folding' | 'checking' | 'folded' | 'unfolding' | 'unfolded' | 'restarting' | 'pulling' | 'challenge' | 'won' | 'error';

/**
 * How the protein can be shown on this device.
 * pending = not known yet, webgl = live 3D, static = a picture of the folded
 * protein (no WebGL), none = nothing could be drawn (the 3D code failed to load).
 */
export type StageCapability = 'pending' | 'webgl' | 'static' | 'none';

export interface ProteinInfo {
  /** PDB id, e.g. "1YRF". */
  id: string;
  name: string;
  /** Number of residues. */
  n: number;
  /**
   * Only for a protein the visitor brought over from the molecule viewer with
   * "Fold this one": the folding model that was built for it in the browser.
   * `name` is then the title of its PDB entry. Such a protein is listed for
   * this visit only (nothing is stored) and its simulation settings are
   * estimates (see ProteinState.estimated).
   */
  model?: GoModel;
}

export interface HoveredResidue {
  /** 0-based position in the chain. */
  index: number;
  /** Three-letter residue name, e.g. "TRP". */
  name: string;
  /** Residue number as in the PDB entry. */
  number: number;
}

/** Where the structure of the loaded protein came from. Copied from the PDB entry, never written by hand. */
export interface ProteinSource {
  pdbId: string;
  method: string;
  title: string;
  citation: string;
  doi?: string;
}

export interface ChallengeState {
  active: boolean;
  /** Time since the challenge started, ms (stops when won). */
  elapsedMs: number;
  won: boolean;
  /**
   * The game's score, 0..1: the share of native contacts formed, smoothed over a moment. It is what the
   * progress bar shows and what wins at CHALLENGE_WIN_Q; after a win it stays at the winning value.
   */
  score: number;
  /** Pairs the player has put together that are holding right now. */
  locked: number;
  /** Best winning time per protein id, ms. Kept in localStorage. */
  best: Readonly<Record<string, number>>;
}

/**
 * Q over time for the sparkline: a ring buffer that is written in place.
 * `values[(head - length + k + capacity) % capacity]` is the k-th oldest
 * sample (use qHistoryAt). ProteinState.qHistoryVersion changes on every write.
 */
export interface QHistory {
  readonly values: Float32Array;
  readonly capacity: number;
  /** Index the next sample will be written to. */
  head: number;
  /** Number of valid samples, at most capacity. */
  length: number;
}

export interface ProteinState {
  mode: ProteinMode;
  proteinId: string;
  proteins: readonly ProteinInfo[];
  /** Heat slider, 0 (cold) to 100 (unfolds fast). */
  heat: number;
  paused: boolean;
  phase: ProteinPhase;
  /** Fraction of native contacts formed, 0..1 ("% folded" = q × 100). */
  q: number;
  /** Cα RMSD to the native structure after optimal superposition, Å. */
  rmsd: number;
  /** The same object for the whole session; watch qHistoryVersion to redraw. */
  qHistory: QHistory;
  qHistoryVersion: number;
  hovered: HoveredResidue | null;
  challenge: ChallengeState;
  /** Whether "Fold it yourself" is offered at all ("challenge" in settings.yml). */
  challengeOffered: boolean;
  capability: StageCapability;
  reducedMotion: boolean;
  /** Citation data of the loaded protein, or null before it has loaded. */
  source: ProteinSource | null;
  /** A plain-language message if the simulation could not start, else null. */
  error: string | null;
  /**
   * True while the protein that is loaded came from the molecule viewer
   * ("Fold this one"): its temperatures and fold length were estimated
   * automatically, not measured like those of the bundled proteins. The
   * interface says so wherever this is true, and "Fold it yourself" is not
   * offered (the game was tuned on the bundled proteins only).
   */
  estimated: boolean;
  /**
   * True when such a protein has been trying to fold for a generous time
   * (FoldDirector: DIRECTOR.stallMedians) without getting there. The
   * simulation carries on; the interface says plainly that it has not folded.
   * Back to false when it does fold, or when anything else is started.
   */
  foldStalled: boolean;
}

/** Everything a part can ask the protein to do. The stage's director carries these out. */
export interface ProteinCommands {
  /** Heat slider position, 0..100. */
  setHeat(heat: number): void;
  unfold(): void;
  refold(): void;
  togglePause(): void;
  /** Camera back to its starting position and zoom. */
  resetView(): void;
  /** A bundled PDB id, e.g. "1UBQ" (upper or lower case). */
  chooseProtein(id: string): void;
  startChallenge(): void;
  stopChallenge(): void;
  /** Reduced motion: start the folding that was held back. */
  playFolding(): void;
  /**
   * Add a protein that is not bundled (a model built from a structure in the
   * molecule viewer) to the list and fold it. Resolves true once the
   * simulation is running it, false if it could not be loaded.
   */
  loadCustom(model: GoModel): Promise<boolean>;
}

/** At most this many proteins from the viewer are kept in the list; the oldest goes first. */
export const MAX_CUSTOM_PROTEINS = 5;

/**
 * Is this PDB id one of the proteins that come with the site? Their settings
 * were measured, so "Fold this one" uses the bundled model for them and
 * nothing about them is "estimated".
 */
export function isBundledProtein(id: string): boolean {
  const key = id.trim().toUpperCase();
  return BUNDLED_MODELS.some((p) => p.id === key);
}

/** Is this entry of the protein list one the visitor brought over from the viewer? */
export function isCustomProtein(info: ProteinInfo | undefined): info is ProteinInfo & { model: GoModel } {
  return info?.model !== undefined;
}

/**
 * The protein list with `model` added (in place of an entry with the same id),
 * custom proteins after the bundled ones, newest last, at most
 * MAX_CUSTOM_PROTEINS of them (`keepId`, the one on screen, is never dropped).
 */
export function withCustomProtein(proteins: readonly ProteinInfo[], model: GoModel, keepId?: string): ProteinInfo[] {
  const next = proteins.filter((p) => p.id !== model.id);
  next.push({ id: model.id, name: model.name, n: model.n, model });
  let extra = next.filter(isCustomProtein).length - MAX_CUSTOM_PROTEINS;
  for (let i = 0; i < next.length && extra > 0; ) {
    const p = next[i];
    if (isCustomProtein(p) && p.id !== model.id && p.id !== keepId) {
      next.splice(i, 1);
      extra--;
    } else i++;
  }
  return next;
}

export const DEFAULT_PROTEIN_ID = '1YRF';
/** Where the heat slider starts: the position that is the protein's calibrated "folded and breathing" temperature. */
export const DEFAULT_HEAT = 15;
export const Q_HISTORY_CAPACITY = 256;
/** "Fold it yourself" is won at this fraction of native contacts (the mark on the progress bar; the director's rule). */
export const CHALLENGE_WIN_Q = 0.9;
/** Where the best "Fold it yourself" times are kept in the visitor's browser (storage.ts lists everything the site keeps). */
const BEST_TIMES_KEY = STORAGE_KEYS.challengeBest;

type Listener = () => void;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** What the site starts with. Changed once, before anything is shown, by configureProteinDefaults(). */
const defaults: { proteinId: string; heat: number; challengeOffered: boolean; proteins: readonly ProteinInfo[] } = {
  proteinId: DEFAULT_PROTEIN_ID,
  heat: DEFAULT_HEAT,
  challengeOffered: true,
  proteins: BUNDLED_MODELS,
};

export interface ProteinDefaults {
  /** A bundled PDB id, e.g. "1UBQ". Anything else is ignored. */
  proteinId?: string;
  /** Heat slider position, 0..100. */
  heat?: number;
  /** false removes "Fold it yourself" from the site. */
  challengeOffered?: boolean;
  /**
   * What the proteins are called on screen, by PDB id ({ '1UBQ': 'Ubiquitin' }).
   * The site passes the names from my-site/wording.yml. A protein that is not
   * named keeps the name from its structure file.
   */
  names?: Readonly<Record<string, string>>;
}

function initialState(): ProteinState {
  return {
    mode: 'fold',
    proteinId: defaults.proteinId,
    proteins: defaults.proteins,
    heat: defaults.heat,
    paused: false,
    phase: 'loading',
    q: 0,
    rmsd: 0,
    qHistory: { values: new Float32Array(Q_HISTORY_CAPACITY), capacity: Q_HISTORY_CAPACITY, head: 0, length: 0 },
    qHistoryVersion: 0,
    hovered: null,
    challenge: { active: false, elapsedMs: 0, won: false, score: 0, locked: 0, best: {} },
    challengeOffered: defaults.challengeOffered,
    capability: 'pending',
    reducedMotion: false,
    source: null,
    error: null,
    estimated: false,
    foldStalled: false,
  };
}

/** What the server (prerender) and the first client render see: never changes once the site has started. */
let serverState: ProteinState = initialState();
let state: ProteinState = initialState();
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

export const proteinStore = {
  getState(): ProteinState {
    return state;
  },
  /** The state before anything happened (for useSyncExternalStore's server snapshot). */
  getServerState(): ProteinState {
    return serverState;
  },
  /**
   * Change some fields. Listeners are only called if a value really changed
   * (compared with Object.is), so writing the same readout twice costs nothing.
   */
  setState(patch: Partial<ProteinState>): void {
    let next: ProteinState | null = null;
    for (const key of Object.keys(patch) as (keyof ProteinState)[]) {
      const value = patch[key];
      if (value === undefined || Object.is(state[key], value)) continue;
      next ??= { ...state };
      (next as Record<keyof ProteinState, unknown>)[key] = value;
    }
    if (!next) return;
    state = next;
    emit();
  },
  /** Returns the function that unsubscribes. */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Back to the starting state (tests, and a hot reload of the stage). */
  reset(): void {
    state = initialState();
    emit();
  },
};

/**
 * Give the protein its starting values from my-site/settings.yml (default
 * protein, default heat, whether the challenge is offered). The app calls
 * this once when it is loaded, before anything is shown and before the 3D
 * view exists, on the server and in the browser alike, so both start from the
 * same state. A value that cannot be used is ignored.
 */
export function configureProteinDefaults(wanted: ProteinDefaults): void {
  const id = wanted.proteinId?.trim().toUpperCase();
  if (id !== undefined && BUNDLED_MODELS.some((p) => p.id === id)) defaults.proteinId = id;
  if (wanted.heat !== undefined && Number.isFinite(wanted.heat)) defaults.heat = clamp(wanted.heat, 0, 100);
  if (wanted.challengeOffered !== undefined) defaults.challengeOffered = wanted.challengeOffered;
  const { names } = wanted;
  if (names !== undefined) {
    defaults.proteins = BUNDLED_MODELS.map((p) => {
      const name = names[p.id]?.trim();
      return name ? { ...p, name } : p;
    });
  }
  serverState = initialState();
  // The stage starts from what the store holds: only fields nobody has touched yet are replaced.
  // Proteins the visitor brought over from the viewer stay in the list.
  const proteins = [...defaults.proteins, ...state.proteins.filter(isCustomProtein)];
  if (handler === null) {
    proteinStore.setState({ proteinId: defaults.proteinId, heat: defaults.heat, challengeOffered: defaults.challengeOffered, proteins });
  } else {
    proteinStore.setState({ challengeOffered: defaults.challengeOffered, proteins });
  }
}

// ---- Q history ------------------------------------------------------------------

/** Add one Q sample to the sparkline history (in place) and tell the listeners. */
export function pushQSample(q: number): void {
  if (!Number.isFinite(q)) return;
  const h = state.qHistory;
  h.values[h.head] = clamp(q, 0, 1);
  h.head = (h.head + 1) % h.capacity;
  if (h.length < h.capacity) h.length++;
  proteinStore.setState({ qHistoryVersion: state.qHistoryVersion + 1 });
}

/** Forget the history (a new protein was loaded). */
export function clearQHistory(): void {
  const h = state.qHistory;
  h.head = 0;
  h.length = 0;
  proteinStore.setState({ qHistoryVersion: state.qHistoryVersion + 1 });
}

/** The k-th oldest sample, k = 0 .. history.length - 1. */
export function qHistoryAt(history: QHistory, k: number): number {
  return history.values[(history.head - history.length + k + 2 * history.capacity) % history.capacity];
}

// ---- commands -------------------------------------------------------------------

let handler: ProteinCommands | null = null;

/**
 * Called by the 3D stage when it is ready: from now on commands go to it.
 * Returns the function that unregisters (commands become harmless again).
 * Only one stage exists; a second registration replaces the first.
 */
export function registerStage(commands: ProteinCommands): () => void {
  handler = commands;
  return () => {
    if (handler === commands) handler = null;
  };
}

/** Is a stage carrying out commands right now? (For tests: nothing on the site needs to ask.) */
export function hasStage(): boolean {
  return handler !== null;
}

function knownProtein(id: string): string | null {
  const key = id.trim().toUpperCase();
  return state.proteins.some((p) => p.id === key) ? key : null;
}

/**
 * "Fold this one" in the molecule viewer: a structure that is not one of the
 * bundled proteins, as the text of its mmCIF file.
 */
export interface FoldCustomRequest {
  /** PDB id, e.g. "1CRN". */
  id: string;
  /** The text of the entry's mmCIF file (ViewerSession.structureText()). */
  cifText: string;
  /** The entry's title, as the viewer shows it. */
  title: string;
}

/**
 * ok: the model was built from this structure and the simulation is running
 * it (Fold mode shows it as soon as it is on screen). `calibrationEstimated`
 * is false only when the entry is one of the bundled proteins, whose measured
 * model is then used.
 * Not ok: nothing changed. `code` says why: the codes of FoldableVerdict when
 * the structure itself cannot be folded, 'NO_STAGE' when the live folding view
 * is not running in this browser, 'FAILED' for anything else. `reason` is the
 * same in a plain English sentence for the console; what the visitor reads
 * comes from my-site/wording.yml (src/content/customFoldWording.ts).
 */
export type FoldCustomResult =
  | { ok: true; residues: number; calibrationEstimated: boolean }
  | { ok: false; code: string; reason: string };

/** How long foldCustom waits for the 3D code of the folding view, if that is still on its way, ms. */
const STAGE_WAIT_MS = 15_000;

/** Resolves when the folding view is carrying out commands, or clearly never will (no WebGL, failed to load, or too long). */
function stageSettled(): Promise<void> {
  const settled = (): boolean => handler !== null || state.capability === 'static' || state.capability === 'none';
  if (settled()) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = (): void => {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      resolve();
    };
    const unsubscribe = proteinStore.subscribe(() => {
      if (settled()) done();
    });
    timer = setTimeout(done, STAGE_WAIT_MS);
  });
}

export const proteinCommands: ProteinCommands & {
  /**
   * "Fold this one": build the folding model for a structure from the viewer,
   * here in the browser, add it to the list of proteins for this visit and
   * switch the simulation to it. It is the same simulation as for the bundled
   * proteins; only its settings are estimated automatically instead of
   * measured (ProteinState.estimated). Never rejects.
   */
  foldCustom(request: FoldCustomRequest): Promise<FoldCustomResult>;
} = {
  async foldCustom(request) {
    const id = typeof request.id === 'string' ? request.id.trim().toUpperCase() : '';
    await stageSettled();
    if (handler === null) {
      return { ok: false, code: 'NO_STAGE', reason: 'The live folding view is not running in this browser, so there is nothing to fold this structure in.' };
    }
    // One of the proteins that come with the site: its own, measured model is used.
    const bundled = BUNDLED_MODELS.find((p) => p.id === id);
    if (bundled) {
      handler.chooseProtein(id);
      // Asking to fold it is asking to see it move, also for a visitor who asked for reduced motion.
      handler.playFolding();
      return { ok: true, residues: bundled.n, calibrationEstimated: false };
    }
    try {
      // The reader and the model builder are fetched now, the first time they are needed.
      const { buildCustomModel } = await import('../simulation/model/customModel');
      const built = buildCustomModel({ id, cifText: request.cifText, title: request.title });
      if (!built.ok) return { ok: false, code: built.code, reason: built.reason };
      // The stage may have gone while the builder was on its way.
      const loaded = handler === null ? false : await handler.loadCustom(built.model);
      if (!loaded) return { ok: false, code: 'FAILED', reason: 'The simulation could not load the model that was built from this structure.' };
      return { ok: true, residues: built.model.n, calibrationEstimated: true };
    } catch (error) {
      return { ok: false, code: 'FAILED', reason: error instanceof Error ? error.message : 'The folding model could not be built.' };
    }
  },
  loadCustom(model) {
    return handler ? handler.loadCustom(model) : Promise.resolve(false);
  },
  setHeat(heat) {
    if (!Number.isFinite(heat)) return;
    const h = clamp(heat, 0, 100);
    // Before the stage exists the wish is remembered; the director starts from it.
    if (handler) handler.setHeat(h);
    else proteinStore.setState({ heat: h });
  },
  unfold() {
    handler?.unfold();
  },
  refold() {
    handler?.refold();
  },
  togglePause() {
    handler?.togglePause();
  },
  resetView() {
    handler?.resetView();
  },
  chooseProtein(id) {
    const key = knownProtein(id);
    if (!key) return;
    if (handler) handler.chooseProtein(key);
    else proteinStore.setState({ proteinId: key });
  },
  startChallenge() {
    if (!state.challengeOffered) return;
    handler?.startChallenge();
  },
  stopChallenge() {
    handler?.stopChallenge();
  },
  playFolding() {
    handler?.playFolding();
  },
};

// ---- localStorage (best challenge times) ------------------------------------------

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage if it exists and may be used (not during prerendering, not when the browser blocks it). */
export function safeStorage(): StorageLike | null {
  return browserStorage();
}

/** Read the saved best times. Anything unreadable counts as "no best time yet". */
export function readBestTimes(storage: StorageLike | null = safeStorage()): Record<string, number> {
  const out: Record<string, number> = {};
  if (!storage) return out;
  try {
    const parsed: unknown = JSON.parse(storage.getItem(BEST_TIMES_KEY) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return out;
    for (const [id, ms] of Object.entries(parsed)) {
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) out[id] = ms;
    }
  } catch {
    // A damaged entry is simply ignored.
  }
  return out;
}

/** Bring the saved best times into the store (call once in the browser, e.g. when the stage mounts). */
export function loadBestTimes(storage: StorageLike | null = safeStorage()): void {
  proteinStore.setState({ challenge: { ...state.challenge, best: readBestTimes(storage) } });
}

/**
 * Record a winning time. Kept (in the store and in localStorage) only if it
 * beats the previous best for that protein. Returns true if it is a new best.
 */
export function recordChallengeTime(proteinId: string, ms: number, storage: StorageLike | null = safeStorage()): boolean {
  if (!Number.isFinite(ms) || ms <= 0) return false;
  const previous = state.challenge.best[proteinId];
  if (previous !== undefined && previous <= ms) return false;
  const best = { ...state.challenge.best, [proteinId]: ms };
  proteinStore.setState({ challenge: { ...state.challenge, best } });
  try {
    storage?.setItem(BEST_TIMES_KEY, JSON.stringify(best));
  } catch {
    // Storage full or blocked: the best time still counts for this visit.
  }
  return true;
}
