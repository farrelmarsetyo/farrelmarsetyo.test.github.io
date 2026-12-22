/**
 * `npm run structures`
 *
 * Turns the raw PDB files in tools/structures/raw/ into the Gō models in
 * src/simulation/data/, and prints a check report for each one.
 *
 * Raw files are downloaded from the RCSB only if they are missing, so the
 * build works offline once they are in the repository.
 * Farrel: you never need to edit this file.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { BUNDLED, buildBundled, calibrationFor, formatCheckReport, rawUrl, renderIndex, serializeModel } from './bundled';

const here = dirname(fileURLToPath(import.meta.url));
const RAW_DIR = join(here, 'raw');
const DATA_DIR = join(here, '..', '..', 'src', 'simulation', 'data');
const CALIBRATION_FILE = join(here, 'calibration.json');

function looksLikePdb(text: string, id: string): boolean {
  return text.startsWith('HEADER') && text.includes(id) && /^ATOM  /m.test(text);
}

async function download(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (fetchError) {
    // Behind some proxies Node's fetch cannot connect but curl can.
    try {
      const { stdout } = await promisify(execFile)('curl', ['-fsSL', '--max-time', '60', url], {
        maxBuffer: 64 * 1024 * 1024,
      });
      return stdout;
    } catch (curlError) {
      throw new Error(
        `Could not download ${url}.\n  fetch: ${String(fetchError)}\n  curl: ${String(curlError)}`,
      );
    }
  }
}

async function rawText(id: string): Promise<{ text: string; origin: string }> {
  const path = join(RAW_DIR, `${id}.pdb`);
  if (existsSync(path)) return { text: await readFile(path, 'utf8'), origin: 'cached raw file' };
  const text = await download(rawUrl(id));
  if (!looksLikePdb(text, id)) {
    throw new Error(`What came back from ${rawUrl(id)} does not look like the PDB file for ${id}.`);
  }
  await mkdir(RAW_DIR, { recursive: true });
  await writeFile(path, text);
  return { text, origin: `downloaded from ${rawUrl(id)}` };
}

async function main(): Promise<void> {
  const calibrationAll: unknown = existsSync(CALIBRATION_FILE)
    ? JSON.parse(await readFile(CALIBRATION_FILE, 'utf8'))
    : {};
  await mkdir(DATA_DIR, { recursive: true });

  const built = [];
  for (const entry of BUNDLED) {
    const { text, origin } = await rawText(entry.id);
    const build = buildBundled(entry, text, calibrationFor(calibrationAll, entry.id));
    const outPath = join(DATA_DIR, `${entry.id}.json`);
    const json = serializeModel(build.model);
    await writeFile(outPath, json);
    built.push(build);
    console.log(formatCheckReport(build));
    console.log(`  ${'source:'.padEnd(24)}${origin}`);
    console.log(`  ${'written:'.padEnd(24)}src/simulation/data/${entry.id}.json (${json.length} bytes)`);
    console.log('');
  }

  await writeFile(join(DATA_DIR, 'index.ts'), renderIndex(built.map((b) => b.model)));
  console.log('written: src/simulation/data/index.ts');
  console.log('');
  console.log('id    name                  n    contacts  SS');
  for (const b of built) {
    const m = b.model;
    console.log(
      `${m.id.padEnd(6)}${m.name.padEnd(22)}${String(m.n).padEnd(5)}${String(m.contacts.length / 2).padEnd(10)}${m.ss}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
