/**
 * Speed benchmark for the folding engine.
 * Farrel: you do not need to open this folder.
 *
 * Run with:  npx tsx src/simulation/engine/bench.ts
 *
 * Prints integration steps per second for synthetic chains of several lengths
 * and for the bundled protein models if their JSON files exist. This file is a
 * command-line tool: it is the only file in engine/ that touches Node APIs, and
 * the site never imports it.
 */
import type { GoModel } from '../types';
import { GoEngine } from './GoEngine';
import type { GoEngineOptions } from './GoEngine';
import { RECOMMENDED_DT } from './integrator';
import { makeRandomCompact } from './synthetic';

interface BenchResult {
  label: string;
  n: number;
  contacts: number;
  stepsPerSecond: number;
  q: number;
  recoveries: number;
}

function timeEngine(model: GoModel, options: GoEngineOptions, minSeconds: number): { sps: number; engine: GoEngine } {
  const engine = new GoEngine(model, { seed: 1, dt: RECOMMENDED_DT, friction: 1, ...options });
  engine.step(3000); // warm up the JIT and leave the exact native geometry
  const chunk = 2000;
  let steps = 0;
  const t0 = performance.now();
  let elapsed = 0;
  while (elapsed < minSeconds * 1000) {
    engine.step(chunk);
    steps += chunk;
    elapsed = performance.now() - t0;
  }
  return { sps: (steps / elapsed) * 1000, engine };
}

function bench(label: string, model: GoModel, temperature: number, extended: boolean, minSeconds: number): BenchResult {
  let best = 0;
  let last: GoEngine | undefined;
  // Best of three: we want the machine's capability, not its scheduling noise.
  for (let rep = 0; rep < 3; rep++) {
    const { sps, engine } = extended
      ? timeExtended(model, temperature, minSeconds)
      : timeEngine(model, { temperature }, minSeconds);
    if (sps > best) best = sps;
    last = engine;
  }
  const engine = last as GoEngine;
  return {
    label,
    n: model.n,
    contacts: model.contacts.length / 2,
    stepsPerSecond: best,
    q: engine.getQ(),
    recoveries: engine.recoveries,
  };
}

function timeExtended(model: GoModel, temperature: number, minSeconds: number): { sps: number; engine: GoEngine } {
  const engine = new GoEngine(model, { seed: 1, dt: RECOMMENDED_DT, friction: 1, temperature });
  const chunk = 2000;
  let steps = 0;
  let elapsed = 0;
  let t0 = performance.now();
  // Restart from an extended chain every 20000 steps so the timing covers the
  // open, partly collapsed and compact stages of a folding run.
  engine.setExtended(1);
  engine.step(2000);
  t0 = performance.now();
  while (elapsed < minSeconds * 1000) {
    if (steps % 20000 === 0) engine.setExtended(1 + steps);
    engine.step(chunk);
    steps += chunk;
    elapsed = performance.now() - t0;
  }
  return { sps: (steps / elapsed) * 1000, engine };
}

function print(results: BenchResult[]): void {
  console.log('model                          n  contacts     steps/s   Q(end)  recoveries');
  for (const r of results) {
    console.log(
      `${r.label.padEnd(28)} ${String(r.n).padStart(3)}  ${String(r.contacts).padStart(8)}  ${Math.round(r.stepsPerSecond)
        .toLocaleString('en-US')
        .padStart(10)}   ${r.q.toFixed(3)}  ${String(r.recoveries).padStart(10)}`,
    );
  }
}

async function loadBundledModels(): Promise<GoModel[]> {
  const models: GoModel[] = [];
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const url = await import('node:url');
    const dir = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..', 'data');
    if (!fs.existsSync(dir)) return models;
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Partial<GoModel>;
        if (typeof parsed.n === 'number' && Array.isArray(parsed.native) && Array.isArray(parsed.contacts)) {
          models.push(parsed as GoModel);
        }
      } catch {
        // Not a model file (or still being written); skip it.
      }
    }
  } catch {
    // No file system (e.g. run in a browser): synthetic models only.
  }
  return models;
}

async function main(): Promise<void> {
  const seconds = 1.0;
  console.log(`dt = ${RECOMMENDED_DT} τ, friction 1/τ, Langevin (BAOAB), best of 3 runs of ${seconds} s each\n`);

  console.log('Synthetic random compact chains, near native (T = 0.5):');
  const native: BenchResult[] = [];
  for (const n of [20, 35, 56, 76, 120]) native.push(bench(`synthetic compact`, makeRandomCompact(n, 7), 0.5, false, seconds));
  print(native);

  console.log('\nSame chains, repeatedly restarted from an extended conformation (T = 0.5):');
  const ext: BenchResult[] = [];
  for (const n of [20, 35, 56, 76, 120]) ext.push(bench(`synthetic, from extended`, makeRandomCompact(n, 7), 0.5, true, seconds));
  print(ext);

  const bundled = await loadBundledModels();
  if (bundled.length === 0) {
    console.log('\nNo bundled protein models found in src/simulation/data (nothing to benchmark there yet).');
  } else {
    console.log('\nBundled protein models, near native (T = 0.5):');
    const real: BenchResult[] = [];
    for (const m of bundled) real.push(bench(`${m.id} ${m.name}`.slice(0, 28), m, 0.5, false, seconds));
    print(real);
  }

  const n76 = native.find((r) => r.n === 76);
  if (n76) {
    const ok = n76.stepsPerSecond >= 30000;
    console.log(`\nTarget: >= 30,000 steps/s at n = 76. Measured ${Math.round(n76.stepsPerSecond).toLocaleString('en-US')} -> ${ok ? 'met' : 'NOT met'}.`);
  }
}

void main();
