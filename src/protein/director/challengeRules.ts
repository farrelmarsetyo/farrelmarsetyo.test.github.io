/**
 * challengeRules.ts: the rules of "Fold it yourself", and the numbers they were tuned to.
 * Farrel: you do not need to open this folder.
 *
 * What the game changes in the simulation is ONE thing: how strongly each pair
 * of beads that touch in the folded protein attracts (the simulation's
 * per-contact strength), plus the thermostat. It never moves a bead and adds
 * no force of its own: the visitor's spring is the only thing that pulls.
 *
 * The rules:
 *   1. Start: a new extended chain, warm (CHALLENGE.temperatureOverMelt × the
 *      protein's melting temperature), with every native contact weakened to
 *      CHALLENGE.weak. Left alone the chain stays open (measured, see
 *      challengeExperiment.ts). The simulation runs at a speed that suits a
 *      hand: stepsPerResiduePerSecond × the number of residues (Trp-cage's
 *      normal speed; slower than normal for the larger proteins, whose chains
 *      would otherwise move far faster than anyone can drag).
 *   2. Latch: while the visitor drags residue p (and for graceMs after letting
 *      go), a native contact of p that is held formed for a moment (formed
 *      for most of about latchSteps steps) gets strength CHALLENGE.latched.
 *      It "clicks": the visitor put those two together, now they hold. One
 *      drag latches at most latchShare of the protein's contacts (one contact
 *      for Trp-cage, eight for ubiquitin), so every protein takes a similar
 *      number of drags. (`reach` widens "of p" to its neighbours along the
 *      chain; it is 0.)
 *   3. Unlatch: a latched contact whose residues are further apart than
 *      unlatchRatio × their native distance for unlatchMs goes back to weak.
 *      Pull something apart and it is lost again.
 *   4. Guides: a few native contacts that are not latched and not formed are
 *      suggested with a faint line: the ones closest to forming, with a small
 *      preference for those that have other unformed contacts next to them
 *      (making one brings its neighbours within easy reach). A line stays
 *      until its contact is made, or for guideMaxMs, so the lines do not
 *      flicker.
 *   5. Won when the fraction of native contacts formed, smoothed over
 *      winSmoothMs, reaches winQ (90 %).
 */
import { contactFormed } from '../../simulation/worker';
import { CHALLENGE_WIN_Q } from '../../state/proteinStore';
import type { GuideList, LoadedModel, Snapshot } from '../contracts';
import { MAX_GUIDES } from '../contracts';

export interface ChallengeTuning {
  /** Thermostat during the game, as a multiple of the protein's melting temperature. */
  temperatureOverMelt: number;
  /** Strength of a native contact nobody has put together (1 = normal). */
  weak: number;
  /** Strength of a contact the visitor has put together, while it holds. */
  latched: number;
  /** A drag of residue p can latch contacts of residues p - reach .. p + reach. */
  reach: number;
  /** After letting go, contacts within reach still latch for this long, ms. */
  graceMs: number;
  /**
   * A contact within reach latches once it has been formed for more than
   * `latchLevel` of the last (about) `latchSteps` simulation steps: 0.3 s at
   * Trp-cage's speed, about 0.1 s for the larger proteins, whose game runs
   * more steps per second.
   */
  latchSteps: number;
  latchLevel: number;
  /**
   * One drag can latch at most this fraction of the protein's native contacts
   * (at least one contact). It makes every protein take a similar number of
   * drags, whatever its size.
   */
  latchShare: number;
  /** Simulation speed during the game: this many steps per second for each residue (never above the protein's normal speed). */
  stepsPerResiduePerSecond: number;
  /** A latched contact stretched beyond this multiple of its native distance ... */
  unlatchRatio: number;
  /** ... for this long, ms, is lost. */
  unlatchMs: number;
  /** Score needed to win: fraction of native contacts formed. */
  winQ: number;
  /** The score is smoothed over about this long before it can win, ms, so one lucky flicker does not count. */
  winSmoothMs: number;
  /** Guide lines shown at once (at most MAX_GUIDES). */
  guides: number;
  /** A guide line is kept at least until its contact is made or this long has passed, ms. */
  guideMaxMs: number;
  /** A guide that timed out is not suggested again for this long, ms. */
  guideRestMs: number;
  /** How much one neighbouring unformed contact improves a guide's score (in units of distance / native distance). */
  guideUnlockBonus: number;
  /** Spring constant of the visitor's pull during the game, ε/Å². */
  pullStiffness: number;
  /**
   * Friction of the simulation while the visitor holds a bead during the game, 1/τ, for the short chains
   * (Trp-cage, villin): raised, as for a pull on a folded protein (../pulling.ts). It keeps one pull from
   * whipping a small chain about and tearing its locked pairs apart.
   */
  pullFriction: number;
  /**
   * Chains of this many residues or more (protein G, ubiquitin) are played with an ANCHOR instead: the
   * spring's free end stays where it is in the simulation until the pointer moves (it does not follow the
   * picture), and the friction while holding is anchorFriction, the simulation's own. A long open chain
   * has to be carried to its partner, not stretched. MEASURED (newcomer bot, games of 10 minutes):
   * ubiquitin with the short chains' hand 3 of 8 won, with the anchor 8 of 8 (median 374 s); protein G
   * 8 of 8 either way, median 357 s against 258 s. The short chains are the other way round: Trp-cage
   * 24 of 24 in a median 80 s with their own hand, 23 of 24 in 112 s with the anchor.
   */
  anchorFromResidues: number;
  anchorFriction: number;
}

/**
 * THE TUNED NUMBERS. Found by experiment with challengeExperiment.ts (a bot
 * that plays like a newcomer, and runs where nobody plays). Its header has the
 * measured results for these values and what happens with others. In short:
 * nobody playing never wins (smoothed score at most 0.66); the bot wins
 * Trp-cage in a median of 80 s (24 of 24 within 4 minutes), villin in 104 s,
 * protein G in 4.3 minutes and ubiquitin in 6.2 minutes (all 8 of 8 each,
 * dragging as the stage does).
 */
export const CHALLENGE: Readonly<ChallengeTuning> = Object.freeze({
  temperatureOverMelt: 0.8,
  weak: 0.1,
  latched: 2.5,
  reach: 0,
  graceMs: 300,
  latchSteps: 360,
  latchLevel: 0.6,
  latchShare: 0.05,
  stepsPerResiduePerSecond: 60,
  unlatchRatio: 1.6,
  unlatchMs: 300,
  winQ: CHALLENGE_WIN_Q,
  winSmoothMs: 400,
  guides: 3,
  guideMaxMs: 10_000,
  guideRestMs: 6_000,
  guideUnlockBonus: 0.1,
  pullStiffness: 1.5,
  pullFriction: 3,
  anchorFromResidues: 41,
  anchorFriction: 0.1,
});

/** Where the game sends its strength changes (the simulation client). */
export interface ChallengeSink {
  setContactStrength(contact: number, strength: number): void;
}

/** Smoothing of the per-contact distance and "formed" used to choose guides, ms. */
const GUIDE_DISTANCE_SMOOTH_MS = 400;
const GUIDE_FORMED_SMOOTH_MS = 800;
/** A contact that is formed this much of the time needs no guide. */
const GUIDE_DONE_FORMED = 0.8;
const GUIDE_CANDIDATE_FORMED = 0.5;
/** Two guides are "the same suggestion" if both their ends are within this many residues. */
const GUIDE_SAME_PATCH = 2;
/** At most this many neighbouring contacts count towards a guide's unlock bonus. */
const GUIDE_UNLOCK_MAX = 4;

export class ChallengeGame {
  /** True once the score has reached winQ. Nothing changes after that. */
  won = false;
  /** Smoothed score, 0..1. */
  score = 0;

  private readonly nc: number;
  private readonly ci: Uint16Array;
  private readonly cj: Uint16Array;
  /** Native distance of each contact, Å. */
  private readonly nativeDistance: Float32Array;
  private readonly latchedFlags: Uint8Array;
  /** How long a latched contact has been stretched, ms. */
  private readonly timer: Float32Array;
  /** Unlatched contact within reach: how much of the last moment it was formed, 0..1. */
  private readonly held: Float32Array;
  /** Smoothed distance / native distance, and smoothed "formed", per contact. */
  private readonly ratio: Float32Array;
  private readonly formed: Float32Array;
  /** Game time (ms) before which a contact is not suggested again. */
  private readonly restUntil: Float32Array;
  private readonly guideSince = new Float32Array(MAX_GUIDES);
  /** Residue whose neighbourhood can latch right now, or -1. */
  private touched = -1;
  private pulling = false;
  private sinceRelease = 0;
  private clock = 0;
  private first = true;
  private latchedTotal = 0;
  private lastSteps = -1;
  /** Contacts latched by the drag in progress (or just finished), and the most one drag may latch. */
  private latchedThisDrag = 0;
  private readonly perDrag: number;

  constructor(
    private readonly model: LoadedModel,
    private readonly tuning: Readonly<ChallengeTuning>,
    private readonly sink: ChallengeSink,
    /** Written in place: the contacts to hint at. */
    private readonly guides: GuideList,
  ) {
    const nc = model.nContacts;
    this.nc = nc;
    this.ci = new Uint16Array(nc);
    this.cj = new Uint16Array(nc);
    this.nativeDistance = new Float32Array(nc);
    for (let c = 0; c < nc; c++) {
      const i = model.contacts[2 * c];
      const j = model.contacts[2 * c + 1];
      this.ci[c] = i;
      this.cj[c] = j;
      const d = Math.hypot(
        model.native[3 * i] - model.native[3 * j],
        model.native[3 * i + 1] - model.native[3 * j + 1],
        model.native[3 * i + 2] - model.native[3 * j + 2],
      );
      this.nativeDistance[c] = d > 0 && Number.isFinite(d) ? d : 1;
    }
    this.latchedFlags = new Uint8Array(nc);
    this.timer = new Float32Array(nc);
    this.held = new Float32Array(nc);
    this.ratio = new Float32Array(nc);
    this.formed = new Float32Array(nc);
    this.restUntil = new Float32Array(nc);
    this.perDrag = Math.max(1, Math.round(tuning.latchShare * nc));
    guides.count = 0;
  }

  /** Thermostat temperature of the game for this protein. */
  get temperature(): number {
    const c = this.model.calibration;
    return this.tuning.temperatureOverMelt * c.tMelt;
  }

  /** Simulation speed of the game for this protein, steps per second. */
  get stepsPerSecond(): number {
    const own = this.tuning.stepsPerResiduePerSecond * this.model.n;
    const normal = this.model.recommendedStepsPerSecond;
    return own > 0 && own < normal ? Math.round(own) : normal;
  }

  /** Strengths to start the game with (a new array: called once). */
  initialStrengths(): number[] {
    return new Array<number>(this.nc).fill(this.tuning.weak);
  }

  /** How many contacts are latched right now. */
  get latchedCount(): number {
    return this.latchedTotal;
  }

  isLatched(contact: number): boolean {
    return this.latchedFlags[contact] === 1;
  }

  onPullStart(index: number): void {
    this.pulling = true;
    this.touched = index;
    this.sinceRelease = 0;
    this.latchedThisDrag = 0;
  }

  /** The most contacts one drag can latch for this protein. */
  get latchesPerDrag(): number {
    return this.perDrag;
  }

  onPullEnd(): void {
    this.pulling = false;
    this.sinceRelease = 0;
  }

  /**
   * One snapshot of the game's chain; `elapsedMs` is the playing time since
   * the previous one (0 while paused). Allocates nothing.
   */
  update(s: Snapshot, elapsedMs: number): void {
    if (this.won || s.nContacts !== this.nc || s.positions.length < 3 * this.model.n) return;
    const t = this.tuning;
    const nc = this.nc;
    const p = s.positions;
    this.clock += elapsedMs;
    if (!this.pulling && this.touched >= 0) {
      this.sinceRelease += elapsedMs;
      if (this.sinceRelease > t.graceMs) this.touched = -1;
    }
    const touched = this.touched;
    const first = this.first;
    this.first = false;
    const aRatio = first ? 1 : 1 - Math.exp(-elapsedMs / GUIDE_DISTANCE_SMOOTH_MS);
    const aFormed = first ? 1 : 1 - Math.exp(-elapsedMs / GUIDE_FORMED_SMOOTH_MS);
    const steps = this.lastSteps >= 0 && s.steps > this.lastSteps ? s.steps - this.lastSteps : 0;
    this.lastSteps = s.steps;
    const aHeld = t.latchSteps > 0 ? 1 - Math.exp(-steps / t.latchSteps) : 1;

    for (let c = 0; c < nc; c++) {
      const i = this.ci[c];
      const j = this.cj[c];
      const dx = p[3 * i] - p[3 * j];
      const dy = p[3 * i + 1] - p[3 * j + 1];
      const dz = p[3 * i + 2] - p[3 * j + 2];
      let r = Math.sqrt(dx * dx + dy * dy + dz * dz) / this.nativeDistance[c];
      if (!Number.isFinite(r)) r = 99;
      const isFormed = contactFormed(s.contactBits, c);
      this.ratio[c] += (r - this.ratio[c]) * aRatio;
      this.formed[c] += ((isFormed ? 1 : 0) - this.formed[c]) * aFormed;

      if (this.latchedFlags[c] === 1) {
        if (r > t.unlatchRatio) {
          this.timer[c] += elapsedMs;
          if (this.timer[c] >= t.unlatchMs) {
            this.latchedFlags[c] = 0;
            this.latchedTotal--;
            this.timer[c] = 0;
            this.sink.setContactStrength(c, t.weak);
          }
        } else {
          this.timer[c] = 0;
        }
      } else if (touched >= 0 && (Math.abs(i - touched) <= t.reach || Math.abs(j - touched) <= t.reach)) {
        this.held[c] += ((isFormed ? 1 : 0) - this.held[c]) * aHeld;
        if (isFormed && this.held[c] >= t.latchLevel && this.latchedThisDrag < this.perDrag) {
          this.latchedFlags[c] = 1;
          this.latchedTotal++;
          this.latchedThisDrag++;
          this.held[c] = 0;
          this.timer[c] = 0;
          this.sink.setContactStrength(c, t.latched);
        }
      } else {
        this.held[c] = 0;
      }
    }

    const q = Number.isFinite(s.q) ? s.q : 0;
    this.score += (q - this.score) * (first ? 0 : 1 - Math.exp(-elapsedMs / t.winSmoothMs));
    if (this.score >= t.winQ) {
      this.won = true;
      this.guides.count = 0;
      return;
    }
    this.chooseGuides();
  }

  // ---- guides ---------------------------------------------------------------------

  private chooseGuides(): void {
    const g = this.guides;
    const t = this.tuning;
    const want = Math.min(Math.max(0, Math.floor(t.guides)), MAX_GUIDES, g.contacts.length);
    // Drop the guides whose contact has been made, and those that have had their time.
    let kept = 0;
    for (let k = 0; k < g.count; k++) {
      const c = g.contacts[k];
      const done = c >= this.nc || this.latchedFlags[c] === 1 || this.formed[c] > GUIDE_DONE_FORMED;
      const stale = !done && this.clock - this.guideSince[k] >= t.guideMaxMs;
      if (stale) this.restUntil[c] = this.clock + t.guideRestMs;
      if (done || stale) continue;
      g.contacts[kept] = c;
      this.guideSince[kept] = this.guideSince[k];
      kept++;
    }
    g.count = kept;
    while (g.count < want) {
      let best = this.bestCandidate(true);
      if (best < 0) best = this.bestCandidate(false);
      if (best < 0) break;
      g.contacts[g.count] = best;
      this.guideSince[g.count] = this.clock;
      g.count++;
    }
  }

  /** The unformed, unlatched contact with the best score that is not already (nearly) shown, or -1. */
  private bestCandidate(respectRest: boolean): number {
    const g = this.guides;
    let best = -1;
    let bestScore = Infinity;
    for (let c = 0; c < this.nc; c++) {
      if (this.latchedFlags[c] === 1 || this.formed[c] >= GUIDE_CANDIDATE_FORMED) continue;
      if (respectRest && this.restUntil[c] > this.clock) continue;
      const i = this.ci[c];
      const j = this.cj[c];
      let shown = false;
      for (let k = 0; k < g.count; k++) {
        const o = g.contacts[k];
        if (o === c || (Math.abs(this.ci[o] - i) <= GUIDE_SAME_PATCH && Math.abs(this.cj[o] - j) <= GUIDE_SAME_PATCH)) {
          shown = true;
          break;
        }
      }
      if (shown) continue;
      const score = this.ratio[c] - this.tuning.guideUnlockBonus * this.unlocks(c);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  /** How many other unmade contacts sit next to contact c in the contact map (the same drag would make them too). */
  private unlocks(c: number): number {
    const i = this.ci[c];
    const j = this.cj[c];
    const near = this.tuning.reach + 1;
    let count = 0;
    for (let o = 0; o < this.nc && count < GUIDE_UNLOCK_MAX; o++) {
      if (o === c || this.latchedFlags[o] === 1 || this.formed[o] >= GUIDE_CANDIDATE_FORMED) continue;
      if (Math.abs(this.ci[o] - i) <= near && Math.abs(this.cj[o] - j) <= near) count++;
    }
    return count;
  }
}
