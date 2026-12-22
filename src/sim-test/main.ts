/**
 * Bare test page for the folding simulation (sim-test.html).
 * Farrel: you do not need to open this file. It is a developer page, not part
 * of the site: plain 2D canvas, no styling from settings.yml, text written
 * here on purpose. It exists to prove that the worker folds a protein in a
 * real browser and to measure how fast.
 */
import { BUNDLED_MODELS } from '../simulation/data';
import { SimClient } from '../simulation/worker';
import type { LoadedModel, Snapshot } from '../simulation/worker';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`sim-test.html is missing #${id}`);
  return node as T;
}

const canvas = el<HTMLCanvasElement>('view');
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const proteinSelect = el<HTMLSelectElement>('protein');
const temperatureInput = el<HTMLInputElement>('temperature');
const temperatureValue = el<HTMLOutputElement>('temperature-value');
const marks = el<HTMLParagraphElement>('marks');
const markList = el<HTMLDataListElement>('temperature-marks');
const speedSelect = el<HTMLSelectElement>('speed');
const pauseButton = el<HTMLButtonElement>('pause');
const errorBox = el<HTMLParagraphElement>('error');

const sim = new SimClient();
let model: LoadedModel | null = null;
let latest: Snapshot | null = null;
let paused = false;
let scale = 4; // pixels per Å, eased towards a value that fits the chain
let snapshotCount = 0;
let snapshotsPerSecond = 0;
let lastRateTime = performance.now();
let maxQSinceReset = 0;

/** What the Playwright check reads. */
interface TestState {
  loaded: string | null;
  /** Number of resets seen (extended start, native, new protein). */
  resets: number;
  q: number;
  maxQSinceReset: number;
  rmsd: number;
  stepsPerSecond: number;
  snapshotsPerSecond: number;
  stepsSinceReset: number;
  phase: string;
  /** The fold run cooled the chain and the chain passed its check. */
  confirmed: boolean;
  /** Steps from the start of the fold run to the latest cooling. */
  foldSettleSteps: number;
  /** Checks failed in this fold run. */
  reheats: number;
  temperature: number;
  recoveries: number;
  hardResets: number;
  running: boolean;
  finite: boolean;
}
declare global {
  interface Window {
    simTest: TestState;
    simClient: SimClient;
  }
}
window.simClient = sim;
window.simTest = {
  loaded: null,
  resets: 0,
  q: 0,
  maxQSinceReset: 0,
  rmsd: 0,
  stepsPerSecond: 0,
  snapshotsPerSecond: 0,
  stepsSinceReset: 0,
  phase: 'idle',
  confirmed: false,
  foldSettleSteps: 0,
  reheats: 0,
  temperature: 0,
  recoveries: 0,
  hardResets: 0,
  running: false,
  finite: true,
};

for (const m of BUNDLED_MODELS) {
  const option = document.createElement('option');
  option.value = m.id;
  option.textContent = `${m.name} (${m.id}, ${m.n} residues)`;
  proteinSelect.append(option);
}

function applySpeed(): void {
  if (!model) return;
  if (speedSelect.value === 'max') {
    // More than the default 8 ms; the worker itself keeps 5 ms of every snapshot interval free.
    sim.setTickBudget(12);
    sim.setSpeed(Infinity);
  } else {
    sim.setTickBudget(8);
    sim.setSpeed(model.recommendedStepsPerSecond);
  }
}

function showTemperature(t: number): void {
  temperatureInput.value = String(t);
  temperatureValue.textContent = t.toFixed(2);
}

async function load(id: string): Promise<void> {
  errorBox.textContent = '';
  try {
    model = await sim.load(id);
  } catch (err) {
    errorBox.textContent = err instanceof Error ? err.message : String(err);
    return;
  }
  const c = model.calibration;
  temperatureInput.max = String(Math.ceil(c.tUnfold * 1.2 * 10) / 10);
  marks.textContent = `native ${c.tNative} · fold ${c.tFold} · melt ${c.tMelt} · unfold ${c.tUnfold}`;
  markList.replaceChildren(
    ...[c.tNative, c.tFold, c.tMelt, c.tUnfold].map((t) => {
      const o = document.createElement('option');
      o.value = String(t);
      return o;
    }),
  );
  showTemperature(c.tNative);
  // A pause stays in force across a load: the new protein waits until Resume.
  maxQSinceReset = 0;
  window.simTest.loaded = model.id;
  applySpeed();
}

proteinSelect.addEventListener('change', () => void load(proteinSelect.value));
speedSelect.addEventListener('change', applySpeed);
temperatureInput.addEventListener('input', () => {
  const t = Number(temperatureInput.value);
  temperatureValue.textContent = t.toFixed(2);
  sim.setTemperature(t);
});
el<HTMLButtonElement>('fold').addEventListener('click', () => {
  sim.fold(); // also resumes
  paused = false;
  pauseButton.textContent = 'Pause';
});
el<HTMLButtonElement>('unfold').addEventListener('click', () => {
  if (model) sim.setTemperature(model.calibration.tUnfold);
});
el<HTMLButtonElement>('native').addEventListener('click', () => {
  if (!model) return;
  sim.setTemperature(model.calibration.tNative);
  sim.resetNative();
});
pauseButton.addEventListener('click', () => {
  paused = !paused;
  if (paused) sim.pause();
  else sim.resume();
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
});

sim.onError((message) => {
  errorBox.textContent = message;
});

sim.onSnapshot((s) => {
  // A reset shows up as the step counter going back; snapshots still in flight from before it must not count.
  if (latest === null || s.stepsSinceReset < latest.stepsSinceReset) {
    maxQSinceReset = 0;
    window.simTest.resets++;
  }
  latest = s;
  snapshotCount++;
  if (s.q > maxQSinceReset) maxQSinceReset = s.q;
  let finite = Number.isFinite(s.q) && Number.isFinite(s.rmsd);
  for (let k = 0; k < s.positions.length && finite; k++) finite = Number.isFinite(s.positions[k]);
  const st = window.simTest;
  st.q = s.q;
  st.maxQSinceReset = maxQSinceReset;
  st.rmsd = s.rmsd;
  st.stepsPerSecond = s.stepsPerSecond;
  st.stepsSinceReset = s.stepsSinceReset;
  st.phase = s.foldPhase;
  st.confirmed = s.foldConfirmed;
  st.foldSettleSteps = s.foldSettleSteps;
  st.reheats = s.foldReheats;
  st.temperature = s.temperature;
  st.recoveries = s.recoveries;
  st.hardResets = s.hardResets;
  st.running = s.running;
  st.finite = st.finite && finite;
});

// ---- drawing ---------------------------------------------------------------------

function resize(): void {
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * ratio);
  const h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

/** Grey (no native contacts formed) to orange (all formed). */
function colour(nativeness: number): string {
  const t = Math.min(Math.max(nativeness, 0), 1);
  const r = Math.round(150 + (224 - 150) * t);
  const g = Math.round(155 + (108 - 155) * t);
  const b = Math.round(165 + (20 - 165) * t);
  return `rgb(${r},${g},${b})`;
}

const order: number[] = [];

function draw(): void {
  resize();
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const s = latest;
  if (s) {
    const p = s.positions;
    const n = s.n;
    // Fit: the furthest bead from the origin sits at 45% of the smaller side.
    let rMax = 1;
    for (let i = 0; i < n; i++) rMax = Math.max(rMax, Math.hypot(p[3 * i], p[3 * i + 1]));
    const wanted = (0.45 * Math.min(w, h)) / (rMax + 4);
    scale += (wanted - scale) * (wanted < scale ? 0.5 : 0.05);
    const X = (i: number): number => w / 2 + p[3 * i] * scale;
    const Y = (i: number): number => h / 2 - p[3 * i + 1] * scale;
    ctx.lineWidth = Math.max(1, 0.5 * scale);
    ctx.strokeStyle = '#b9b6ac';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(X(i), Y(i));
      else ctx.lineTo(X(i), Y(i));
    }
    ctx.stroke();
    // Far beads first so that near ones are drawn over them.
    order.length = n;
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => p[3 * a + 2] - p[3 * b + 2]);
    const radius = Math.max(2, 1.3 * scale);
    for (const i of order) {
      ctx.beginPath();
      ctx.arc(X(i), Y(i), radius, 0, 2 * Math.PI);
      ctx.fillStyle = colour(s.nativeness[i]);
      ctx.fill();
      if (i === s.pullIndex) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#1b1b1b';
        ctx.stroke();
      }
    }
    el('q').textContent = s.q.toFixed(3);
    el('rmsd').textContent = `${s.rmsd.toFixed(2)} Å`;
    el('sps').textContent = Math.round(s.stepsPerSecond).toLocaleString('en');
    el('target').textContent = Number.isFinite(s.targetStepsPerSecond) ? Math.round(s.targetStepsPerSecond).toLocaleString('en') : 'unlimited';
    el('steps').textContent = s.stepsSinceReset.toLocaleString('en');
    el('time').textContent = `${s.time.toFixed(0)} τ`;
    el('phase').textContent =
      s.foldPhase === 'settled'
        ? s.foldConfirmed
          ? `folded in ${s.foldSettleSteps.toLocaleString('en')} steps (check passed)`
          : `cooled at ${s.foldSettleSteps.toLocaleString('en')} steps, checking`
        : s.foldPhase === 'folding' && s.foldReheats > 0
          ? `folding again (${s.foldReheats} failed check${s.foldReheats === 1 ? '' : 's'})`
          : s.foldPhase;
    el('recoveries').textContent = `${s.recoveries} (restarts from extended: ${s.hardResets})`;
    if (document.activeElement !== temperatureInput) showTemperature(s.temperature);
  }
  const now = performance.now();
  if (now - lastRateTime >= 1000) {
    snapshotsPerSecond = (snapshotCount * 1000) / (now - lastRateTime);
    snapshotCount = 0;
    lastRateTime = now;
    el('fps').textContent = snapshotsPerSecond.toFixed(0);
    window.simTest.snapshotsPerSecond = snapshotsPerSecond;
  }
  requestAnimationFrame(draw);
}

// ---- pulling a bead with the pointer -------------------------------------------------

let dragging = -1;
let dragDepth = 0;

function toWorld(event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const ratio = canvas.width / rect.width;
  return {
    x: ((event.clientX - rect.left) * ratio - canvas.width / 2) / scale,
    y: -((event.clientY - rect.top) * ratio - canvas.height / 2) / scale,
  };
}

canvas.addEventListener('pointerdown', (event) => {
  const s = latest;
  if (!s) return;
  const at = toWorld(event);
  let best = -1;
  let bestD = 6; // Å: how close to a bead the pointer must be
  for (let i = 0; i < s.n; i++) {
    const d = Math.hypot(s.positions[3 * i] - at.x, s.positions[3 * i + 1] - at.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) return;
  dragging = best;
  dragDepth = s.positions[3 * best + 2];
  canvas.setPointerCapture(event.pointerId);
  sim.pull(best, at.x, at.y, dragDepth);
});
canvas.addEventListener('pointermove', (event) => {
  if (dragging < 0) return;
  const at = toWorld(event);
  sim.pull(dragging, at.x, at.y, dragDepth);
});
function endDrag(): void {
  if (dragging < 0) return;
  dragging = -1;
  sim.release();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

requestAnimationFrame(draw);
void load(BUNDLED_MODELS[1].id);
