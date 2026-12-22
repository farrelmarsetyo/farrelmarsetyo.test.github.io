/**
 * newcomerBot.ts: a bot that plays "Fold it yourself" like an unskilled visitor,
 * and one whole game played on the real director and simulation.
 * Used by challengeExperiment.ts and by the challenge tests. Not part of the site.
 * Farrel: you do not need to open this folder.
 *
 * The bot drags the way the stage does (testRig's grab / drag / letGo: the
 * hand is a point of the picture, whose middle is the chain's centre; the
 * spring's free end stays within reach of the bead; friction is raised while
 * holding) and does nothing else:
 *   - it thinks for 1.5 to 2.5 s, then picks one of the guide lines at random
 *     (1 time in 10 it does nothing; 15 times in 100 it drags some random
 *     residue somewhere instead);
 *   - it grabs one end of the line (1 time in 4 the residue next to it) and
 *     drags it towards where the other end appears ON SCREEN: it cannot move
 *     anything in depth, exactly like the stage, where the spring's free end
 *     stays at the depth of the grabbed residue. The screen faces the flattest
 *     side of the chain (as the stage's view does), tilted at random by up to
 *     35 degrees;
 *   - hand speed 30 to 80 % of the view width per second, aim off by 2.5 % of
 *     the view width (at least 1 Å), following the moving target with a 0.2 s
 *     lag; it lets go after 1 to 2 s whether it worked or not.
 */
import type { GuideList, LoadedModel } from '../contracts';
import { CHALLENGE } from './challengeRules';
import type { ChallengeTuning } from './challengeRules';
import { createRig } from './testRig';
import type { Rig } from './testRig';

/** THE BOT'S NUMBERS. (--bot viewTiltDeg=90 and the like try a clumsier one.) */
export const BOT = {
  thinkMs: [1500, 2500],
  /** Multiplies thinkMs: 2 is a player who looks for 3 to 5 s before each drag. */
  thinkScale: 1,
  dragMs: [1000, 2000],
  /** Hand speed, as a fraction of the view width per second. */
  handSpeed: [0.3, 0.8],
  /** Aim error (standard deviation), as a fraction of the view width, and its floor in Å. */
  aimError: 0.025,
  aimErrorMin: 1,
  /** How long the hand takes to follow a moving target, ms. */
  lagMs: 200,
  /** After reaching the target the hand stays this long before letting go, ms. */
  lingerMs: [300, 800],
  idleChance: 0.1,
  badPickChance: 0.15,
  neighbourGrabChance: 0.25,
  /** The screen faces the flattest side of the chain, off by up to this many degrees. */
  viewTiltDeg: 35,
};
export const BOT_SCALARS = ['thinkScale', 'aimError', 'aimErrorMin', 'lagMs', 'idleChance', 'badPickChance', 'neighbourGrabChance', 'viewTiltDeg'] as const;
export type BotScalar = (typeof BOT_SCALARS)[number];

// ---- small maths ---------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Vec3 = [number, number, number];

function normalise(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** The direction in which the chain is thinnest (smallest principal axis), and the chain's extent. */
function flattestDirection(p: Float32Array, n: number): { axis: Vec3; centre: Vec3; radius: number } {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += p[3 * i];
    cy += p[3 * i + 1];
    cz += p[3 * i + 2];
  }
  cx /= n;
  cy /= n;
  cz /= n;
  const c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let radius = 0;
  for (let i = 0; i < n; i++) {
    const d = [p[3 * i] - cx, p[3 * i + 1] - cy, p[3 * i + 2] - cz];
    radius = Math.max(radius, Math.hypot(d[0], d[1], d[2]));
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) c[3 * a + b] += d[a] * d[b];
  }
  // Smallest eigenvector of C = largest of (trace·I − C): power iteration.
  const tr = c[0] + c[4] + c[8];
  let v: Vec3 = normalise([0.3, 0.5, 0.8]);
  for (let it = 0; it < 60; it++) {
    v = normalise([
      (tr - c[0]) * v[0] - c[1] * v[1] - c[2] * v[2],
      -c[3] * v[0] + (tr - c[4]) * v[1] - c[5] * v[2],
      -c[6] * v[0] - c[7] * v[1] + (tr - c[8]) * v[2],
    ]);
  }
  return { axis: v, centre: [cx, cy, cz], radius };
}

export function median(sorted: number[]): number {
  if (sorted.length === 0) return Number.NaN;
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

// ---- the bot -------------------------------------------------------------------------

export class NewcomerBot {
  pulls = 0;
  private readonly random: () => number;
  private state: 'think' | 'drag' = 'think';
  private until = 0;
  private grabbed = -1;
  private partner = -1;
  /** Unit vector pointing into the screen, and a point of the plane the hand moves in. */
  private depth: Vec3 = [0, 0, 1];
  private plane: Vec3 = [0, 0, 0];
  private hand: Vec3 = [0, 0, 0];
  private goal: Vec3 = [0, 0, 0];
  private aim: Vec3 = [0, 0, 0];
  private speed = 0;
  private lastTime = 0;
  private reachedAt = -1;
  private linger = 0;
  private fixedGoal = false;

  constructor(
    private readonly rig: Rig,
    private readonly model: LoadedModel,
    private readonly guides: Readonly<GuideList>,
    seed: number,
  ) {
    this.random = mulberry32(seed * 7919 + 13);
    this.until = rig.now() + this.between(BOT.thinkMs) * BOT.thinkScale;
  }

  private between(range: readonly [number, number] | readonly number[]): number {
    return range[0] + (range[1] - range[0]) * this.random();
  }

  private gaussian(): number {
    const u = Math.max(1e-12, this.random());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.random());
  }

  /** Project a point onto the plane the hand moves in. */
  private onPlane(x: number, y: number, z: number): Vec3 {
    const d = this.depth;
    const off = (x - this.plane[0]) * d[0] + (y - this.plane[1]) * d[1] + (z - this.plane[2]) * d[2];
    return [x - off * d[0], y - off * d[1], z - off * d[2]];
  }

  /** Call after every snapshot. */
  step(): void {
    const now = this.rig.now();
    const dt = Math.min(100, Math.max(0, now - this.lastTime));
    this.lastTime = now;
    if (this.state === 'think') {
      if (now >= this.until) this.decide(now);
      return;
    }
    // Dragging. (The stage may have let go by itself: a chain dragged out of range.)
    if (this.rig.holding < 0) {
      this.state = 'think';
      this.until = now + this.between(BOT.thinkMs) * BOT.thinkScale;
      return;
    }
    const p = this.rig.view();
    if (!this.fixedGoal) {
      const target = this.onPlane(p[3 * this.partner], p[3 * this.partner + 1], p[3 * this.partner + 2]);
      const a = 1 - Math.exp(-dt / BOT.lagMs);
      for (let k = 0; k < 3; k++) this.goal[k] += (target[k] + this.aim[k] - this.goal[k]) * a;
    }
    const to: Vec3 = [this.goal[0] - this.hand[0], this.goal[1] - this.hand[1], this.goal[2] - this.hand[2]];
    const dist = Math.hypot(to[0], to[1], to[2]);
    const stepLength = (this.speed * dt) / 1000;
    if (dist <= stepLength || dist < 1e-6) {
      this.hand = [this.goal[0], this.goal[1], this.goal[2]];
      if (this.reachedAt < 0) this.reachedAt = now;
    } else {
      for (let k = 0; k < 3; k++) this.hand[k] += (to[k] / dist) * stepLength;
    }
    this.rig.drag(this.hand[0], this.hand[1], this.hand[2]);
    const lingered = this.reachedAt >= 0 && now - this.reachedAt >= this.linger;
    if (now >= this.until || (lingered && now >= this.until - (BOT.dragMs[1] - BOT.dragMs[0]))) {
      this.rig.letGo();
      this.state = 'think';
      this.until = now + this.between(BOT.thinkMs) * BOT.thinkScale;
    }
  }

  private decide(now: number): void {
    const roll = this.random();
    const n = this.model.n;
    if (roll < BOT.idleChance || (this.guides.count === 0 && roll >= BOT.idleChance + BOT.badPickChance)) {
      this.until = now + this.between(BOT.thinkMs) * BOT.thinkScale;
      return;
    }
    const p = this.rig.view();
    const view = flattestDirection(p, n);
    // Tilt the screen normal at random.
    const tilt = (BOT.viewTiltDeg * Math.PI * this.random()) / 180;
    const any = normalise([this.gaussian(), this.gaussian(), this.gaussian()]);
    const side = normalise(cross(view.axis, any));
    this.depth = normalise([
      view.axis[0] * Math.cos(tilt) + side[0] * Math.sin(tilt),
      view.axis[1] * Math.cos(tilt) + side[1] * Math.sin(tilt),
      view.axis[2] * Math.cos(tilt) + side[2] * Math.sin(tilt),
    ]);
    const span = 2.4 * Math.max(view.radius, 5);
    this.speed = this.between(BOT.handSpeed) * span;
    const sigma = Math.max(BOT.aimErrorMin, BOT.aimError * span);
    const u = normalise(cross(this.depth, any));
    const w = cross(this.depth, u);
    const ex = this.gaussian() * sigma;
    const ey = this.gaussian() * sigma;
    this.aim = [u[0] * ex + w[0] * ey, u[1] * ex + w[1] * ey, u[2] * ex + w[2] * ey];

    let grab: number;
    if (roll < BOT.idleChance + BOT.badPickChance) {
      // A bad pick: some residue, dragged somewhere.
      grab = Math.floor(this.random() * n);
      this.partner = grab;
      this.fixedGoal = true;
    } else {
      const c = this.guides.contacts[Math.floor(this.random() * this.guides.count)];
      const i = this.model.contacts[2 * c];
      const j = this.model.contacts[2 * c + 1];
      const first = this.random() < 0.5;
      grab = first ? i : j;
      this.partner = first ? j : i;
      if (this.random() < BOT.neighbourGrabChance) {
        const near = grab + (this.random() < 0.5 ? -1 : 1);
        if (near >= 0 && near < n && near !== this.partner) grab = near;
      }
      this.fixedGoal = false;
    }
    this.grabbed = grab;
    this.plane = [p[3 * grab], p[3 * grab + 1], p[3 * grab + 2]];
    this.hand = [this.plane[0], this.plane[1], this.plane[2]];
    if (this.fixedGoal) {
      const angle = 2 * Math.PI * this.random();
      const far = this.between([0.1, 0.4]) * span;
      this.goal = [
        this.hand[0] + far * (Math.cos(angle) * u[0] + Math.sin(angle) * w[0]),
        this.hand[1] + far * (Math.cos(angle) * u[1] + Math.sin(angle) * w[1]),
        this.hand[2] + far * (Math.cos(angle) * u[2] + Math.sin(angle) * w[2]),
      ];
    } else {
      const target = this.onPlane(p[3 * this.partner], p[3 * this.partner + 1], p[3 * this.partner + 2]);
      this.goal = [target[0] + this.aim[0], target[1] + this.aim[1], target[2] + this.aim[2]];
    }
    this.reachedAt = -1;
    this.linger = this.between(BOT.lingerMs);
    this.until = now + BOT.dragMs[1];
    this.state = 'drag';
    this.pulls++;
    this.rig.grab(this.grabbed, this.hand[0], this.hand[1], this.hand[2]);
  }
}

// ---- one game ------------------------------------------------------------------------

export interface GameResult {
  protein: string;
  mode: 'noinput' | 'bot';
  seed: number;
  won: boolean;
  /** Playing time: to the win, or all of it. */
  seconds: number;
  /** Highest fraction of native contacts seen in any snapshot, and highest smoothed score (the one that wins at 0.9). */
  maxQ: number;
  maxScore: number;
  /** Mean Q over the game, and how many snapshots (of 60 a second) showed Q at 0.9 or more. */
  meanQ: number;
  snapshotsAtWinQ: number;
  pulls: number;
  /** Most contacts latched at once. */
  maxLatched: number;
  /** Q at the end of every 30 s of play. */
  trace: number[];
  /** Guide lines: how many were shown in all, their median life in seconds, and how many lived less than a second without their contact being latched. */
  guidesShown: number;
  guideMedianLife: number;
  guidesBrief: number;
}

export async function playGame(protein: string, mode: 'noinput' | 'bot', seed: number, limitSeconds: number, tuning: Partial<ChallengeTuning>): Promise<GameResult> {
  const rig = createRig({ proteinId: protein }, { challenge: tuning }, seed);
  rig.director.start();
  await rig.runUntil(() => rig.models.length === 1 && rig.hasSnapshot(), 2000);
  const model = rig.models[0];
  rig.director.startChallenge();
  const bot = mode === 'bot' ? new NewcomerBot(rig, model, rig.director.guides, seed) : null;
  const start = rig.now();
  let maxQ = 0;
  let maxScore = 0;
  let sumQ = 0;
  let count = 0;
  let maxLatched = 0;
  let atWinQ = 0;
  const trace: number[] = [];
  const guideBorn = new Map<number, number>();
  const guideLives: number[] = [];
  let guidesBrief = 0;
  while (rig.wins.length === 0 && rig.now() - start < limitSeconds * 1000) {
    if (!rig.tick()) break;
    const s = rig.last();
    const game = rig.director.challengeGame;
    if (s.stepsSinceReset > 0 && rig.now() - start > 1000) {
      maxQ = Math.max(maxQ, s.q);
      sumQ += s.q;
      count++;
      if (s.q >= CHALLENGE.winQ) atWinQ++;
    }
    if (game) {
      maxScore = Math.max(maxScore, game.score);
      maxLatched = Math.max(maxLatched, game.latchedCount);
    }
    if (rig.now() - start >= 30_000 * (trace.length + 1)) trace.push(Math.round(100 * s.q) / 100);
    if (game) {
      const g = rig.director.guides;
      const shown = new Set<number>();
      for (let k = 0; k < g.count; k++) shown.add(g.contacts[k]);
      for (const c of shown) if (!guideBorn.has(c)) guideBorn.set(c, rig.now());
      for (const [c, born] of guideBorn) {
        if (shown.has(c)) continue;
        guideBorn.delete(c);
        const life = (rig.now() - born) / 1000;
        guideLives.push(life);
        if (life < 1 && !game.isLatched(c) && !game.won) guidesBrief++;
      }
    }
    if (rig.wins.length === 0) bot?.step();
    // The test environment keeps everything that was sent and posted; a long game does not need it.
    rig.worker.env.events.length = 0;
    rig.worker.env.transfers.length = 0;
    rig.worker.sent.length = 0;
  }
  const won = rig.wins.length > 0;
  const seconds = won ? rig.wins[0][1] / 1000 : (rig.now() - start) / 1000;
  const result: GameResult = {
    protein,
    mode,
    seed,
    won,
    seconds: Math.round(seconds * 10) / 10,
    maxQ: Math.round(maxQ * 1000) / 1000,
    maxScore: Math.round(maxScore * 1000) / 1000,
    meanQ: Math.round((sumQ / Math.max(1, count)) * 1000) / 1000,
    snapshotsAtWinQ: atWinQ,
    pulls: bot?.pulls ?? 0,
    maxLatched,
    trace,
    guidesShown: guideLives.length,
    guideMedianLife: guideLives.length ? Math.round(median(guideLives.sort((a, b) => a - b)) * 10) / 10 : 0,
    guidesBrief,
  };
  rig.dispose();
  return result;
}
