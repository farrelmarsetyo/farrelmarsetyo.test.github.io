/**
 * Shared helpers for the calibration experiments (command-line tools, Node only).
 * Farrel: you do not need to open this folder.
 *
 * Every script in this folder is run with `npx tsx src/simulation/calibration/<name>.ts`.
 * A script describes its work as a list of small JSON "jobs"; runJobs() spreads
 * them over several processes (one per CPU core) and returns the results in job
 * order. Each job is deterministic given its own seed, so the output does not
 * depend on how many processes were used.
 */
import { fork } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GoModel } from '../types';

const here = dirname(fileURLToPath(import.meta.url));

export const PROTEIN_IDS = ['1L2Y', '1YRF', '1PGB', '1UBQ'] as const;

const cache = new Map<string, GoModel>();

/** Reads a bundled model straight from src/simulation/data/<ID>.json. */
export function loadModel(id: string): GoModel {
  let m = cache.get(id);
  if (!m) {
    m = JSON.parse(readFileSync(join(here, '..', 'data', `${id}.json`), 'utf8')) as GoModel;
    cache.set(id, m);
  }
  return m;
}

/** Where experiment outputs are written (JSON, kept in the repository as the record of what was measured). */
export function resultPath(name: string): string {
  const dir = join(here, 'results');
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
}

export function saveResult(name: string, data: unknown): void {
  writeFileSync(resultPath(name), JSON.stringify(data, null, 1) + '\n');
}

/** `--key value` and `--flag` command-line arguments. */
export function parseArgs(argv: readonly string[] = process.argv.slice(2)): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i++;
    } else {
      out[a.slice(2)] = 'true';
    }
  }
  return out;
}

export function argList(args: Record<string, string>, key: string, fallback: readonly string[]): string[] {
  const v = args[key];
  return v === undefined ? [...fallback] : v.split(',').filter((s) => s.length > 0);
}

export function argNumbers(args: Record<string, string>, key: string, fallback: readonly number[]): number[] {
  const v = args[key];
  return v === undefined ? [...fallback] : v.split(',').map(Number);
}

export function argNumber(args: Record<string, string>, key: string, fallback: number): number {
  const v = args[key];
  return v === undefined ? fallback : Number(v);
}

interface WorkerMessage<R> {
  index: number;
  result: R;
}

/**
 * Runs fn(job) for every job, spread over `processes` child processes.
 * `scriptUrl` must be the calling script's import.meta.url: children re-run the
 * same script, reach the same runJobs() call and then do the jobs the parent
 * hands them one at a time (so long and short jobs balance out).
 */
export async function runJobs<J, R>(
  scriptUrl: string,
  jobs: readonly J[],
  fn: (job: J) => R,
  options: { processes?: number; onResult?: (job: J, result: R, done: number, total: number) => void } = {},
): Promise<R[]> {
  if (process.env.CAL_WORKER !== undefined) {
    process.on('message', (raw) => {
      const index = raw as number;
      if (index < 0) process.exit(0);
      const msg: WorkerMessage<R> = { index, result: fn(jobs[index]) };
      process.send?.(msg);
    });
    // Children never return to the caller's reporting code.
    return new Promise<R[]>(() => undefined);
  }
  const wanted = options.processes ?? (Number(process.env.CAL_PROCS) || availableParallelism());
  const nProc = Math.max(1, Math.min(wanted, jobs.length));
  const results = new Array<R>(jobs.length);
  let done = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: nProc }, (_, k) => {
      return new Promise<void>((resolve, reject) => {
        const child = fork(fileURLToPath(scriptUrl), process.argv.slice(2), {
          env: { ...process.env, CAL_WORKER: String(k) },
          stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
        });
        const give = (): void => {
          child.send(next < jobs.length ? next++ : -1);
        };
        child.on('message', (raw) => {
          const msg = raw as WorkerMessage<R>;
          results[msg.index] = msg.result;
          done++;
          options.onResult?.(jobs[msg.index], msg.result, done, jobs.length);
          give();
        });
        child.on('error', reject);
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`calibration worker ${k} exited with code ${code}`))));
        give();
      });
    }),
  );
  return results;
}

export function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length === 0 ? NaN : s / a.length;
}

/** q in [0,1]; linear interpolation between order statistics. */
export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function fmt(x: number, digits = 3): string {
  return Number.isFinite(x) ? x.toFixed(digits) : String(x);
}

/** Prints rows as an aligned plain-text table. */
export function printTable(header: readonly string[], rows: readonly (readonly (string | number)[])[]): void {
  const all = [header.map(String), ...rows.map((r) => r.map(String))];
  const widths = header.map((_, c) => Math.max(...all.map((r) => (r[c] ?? '').length)));
  for (const r of all) console.log(r.map((cell, c) => cell.padStart(widths[c])).join('  '));
}
