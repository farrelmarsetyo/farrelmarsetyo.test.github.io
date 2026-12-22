/**
 * Downloads the PDB entries that experiment 6 (heldout.ts) runs on.
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/fetch-heldout.ts [--dir <folder>]
 *
 * The files come from https://files.rcsb.org/download/<ID>.pdb and go into
 * `--dir` (default: a folder "folding-heldout" in the system's temporary
 * directory, which is also where heldout.ts looks; 8 MB in all). Only 1CRN and
 * 1SHG are kept in the repository (calibration/heldout/), because
 * heldout.test.ts uses them. Each file is compared with the SHA-256 of the
 * copy the recorded results were made from (downloaded 2026-12-22). A different checksum means the RCSB has re-issued
 * the entry since then: the file is still saved, the script says so and exits
 * with code 1, and results/heldout.json may then not reproduce exactly.
 *
 * Three of the eighteen are there on purpose although the model builder
 * refuses them (1LMB: two chains, neither called A; 1PIN: a gap in the chain;
 * 1TEN: a residue without Cα): heldout.ts lists them as skipped.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './common';

/** Where the files go, and where heldout.ts looks, unless --dir says otherwise. */
export function defaultHeldOutDir(): string {
  return join(tmpdir(), 'folding-heldout');
}

export const HELD_OUT: Readonly<Record<string, string>> = {
  '1APS': '5d9e17a1441c4f36bec9a42e079fc11342929abe002922efc458bbca714fd97f',
  '1BDD': '06daa3b0a77a693967ddc1da55e92ae86918a27e863b40e0be8eda5c71b1a335',
  '1CRN': '42199a30a0701864a2a5cc76cd7f35cc544cd0e65fbcf63e03c166543249b811',
  '1CSP': '0b3335beb32172e4e8fab1cf6533db795f88de71f46192904aff67a23a6f5b9e',
  '1E0L': 'bdebcf8d1e81159c2dc0818aa011ba23d3c2340fa03eb50c7750c250c0ccf5ac',
  '1ENH': '9d4774cb36cefbc2b44cec83a72622d31e5e5a1a8ca0bd8cc1c6be98a5deeb0a',
  '1FKB': '564c290706b50fb51e0c0a1ac517ff4eb600a5e8bbc056571fe997d4e49984c3',
  '1HRC': '7d2156aa30fa67f181f5bd283ed49c1a69941fa231c04a23e7f1c9bb7078fc0c',
  '1LMB': 'a61e5ae05fe2c588dc4c86943774f90b6610313cea8040e1b0189dc5c0548257',
  '1PIN': '00f64fbdb2fb900101abf9d9ea85fbd9e8e57f3ddce1cbac70bff51e322bbe13',
  '1SHG': '1b64db54178d7ca24b2a9c1e375e143ff4a67c5e3ed9bf17b1c0eaee6032eccb',
  '1SRL': 'fc5038b7b93a9934b87c5650f90c0f3753da1eb7e256af9be0be97b2765f638c',
  '1TEN': '5b2165e4e495d05e230c6438a8585966578fc70006ec228ac0a0d8b65d06c73c',
  '1VII': 'ebecd3d6c0dd9c8b34bcbea9b57c73e4f73986cc674150f0aaa0687db66e77ef',
  '2ABD': '4995b15aff594e927f451cafd53c3dd08416e7745f1531b9e92ffa4a4ceb5e6e',
  '2CI2': '8a42f06a0a59074eddf9ac6274962057fc965a1256dce268d96b9d903ba4ae4d',
  '2JOF': '2cb2ebc097abed3cd5004c6d5056e1e8e2a47bc9e7f36433bbfcbfe9cf124332',
  '2PTL': 'f56503afc7c574490c59a62eecc3fd0ebf722139ffa7590066bde29124ca6278',
};

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function main(): Promise<void> {
  const args = parseArgs();
  const dir = args.dir ?? defaultHeldOutDir();
  mkdirSync(dir, { recursive: true });
  let changed = 0;
  let failed = 0;
  for (const [id, expected] of Object.entries(HELD_OUT)) {
    const path = join(dir, `${id}.pdb`);
    let data: Uint8Array;
    let how = 'already there';
    if (existsSync(path)) {
      data = readFileSync(path);
    } else {
      try {
        const response = await fetch(`https://files.rcsb.org/download/${id}.pdb`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = new Uint8Array(await response.arrayBuffer());
        writeFileSync(path, data);
        how = 'downloaded';
      } catch (err) {
        failed++;
        console.log(`${id}: could not be downloaded (${err instanceof Error ? err.message : String(err)})`);
        continue;
      }
    }
    const same = sha256(data) === expected;
    if (!same) changed++;
    console.log(`${id}: ${how}, ${data.length} bytes, ${same ? 'checksum matches' : 'CHECKSUM DIFFERS from the copy the recorded results used'}`);
  }
  console.log(`\n${Object.keys(HELD_OUT).length - changed - failed} of ${Object.keys(HELD_OUT).length} files present and identical, in ${dir}`);
  if (changed + failed > 0) process.exitCode = 1;
}

// Only when run as a command (heldout.test.ts imports the checksum list).
if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) await main();
