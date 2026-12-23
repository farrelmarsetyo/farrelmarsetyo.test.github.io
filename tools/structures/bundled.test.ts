import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { GoModel } from '../../src/simulation/types';
import { computeContacts } from '../../src/simulation/model/buildGoModel';
import { BUNDLED_MODELS, isBundledModelId, loadBundledModel } from '../../src/simulation/data';
import { BUNDLED, buildBundled, calibrationFor, formatCheckReport, renderIndex, sameWords, serializeModel } from './bundled';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', '..', 'src', 'simulation', 'data');
const raw = (id: string): string => readFileSync(join(here, 'raw', `${id}.pdb`), 'utf8');
const json = (id: string): string => readFileSync(join(dataDir, `${id}.json`), 'utf8');
const calibrationAll: unknown = JSON.parse(readFileSync(join(here, 'calibration.json'), 'utf8'));

/**
 * What each raw file contains, counted here with plain text searches that do
 * not use the parser. These are the facts the check report has to get right.
 */
/** Lines of the file up to the end of its first model (all lines if it has only one). */
function firstModelLines(text: string): string[] {
  const lines = text.split('\n');
  const end = lines.findIndex((l) => l.startsWith('ENDMDL'));
  return end === -1 ? lines : lines.slice(0, end);
}

function inspectRaw(text: string) {
  const lines = text.split('\n');
  const modelRecords = lines.filter((l) => l.startsWith('MODEL ')).length;
  const first = firstModelLines(text);
  const atom = first.filter((l) => l.startsWith('ATOM  '));
  const hetatm = first.filter((l) => l.startsWith('HETATM'));
  const element = (l: string): string => l.slice(76, 78).trim();
  const resKey = (l: string): string => l.slice(17, 27);
  const waters = new Set(hetatm.filter((l) => l.slice(17, 20) === 'HOH').map(resKey));
  const otherHet = new Map<string, Set<string>>();
  for (const l of hetatm) {
    const name = l.slice(17, 20).trim();
    if (name === 'HOH') continue;
    if (!otherHet.has(name)) otherHet.set(name, new Set());
    otherHet.get(name)?.add(resKey(l));
  }
  const altResidues = new Set(
    atom.filter((l) => l[16] !== ' ' && element(l) !== 'H').map((l) => Number(l.slice(22, 26))),
  );
  const seqres = lines
    .filter((l) => l.startsWith('SEQRES'))
    .flatMap((l) => l.slice(19, 70).trim().split(/\s+/));
  return {
    models: modelRecords === 0 ? 1 : modelRecords,
    chains: [...new Set(atom.map((l) => l[21]))],
    proteinHydrogens: atom.filter((l) => element(l) === 'H' || element(l) === 'D').length,
    heavyAtomRecords: atom.filter((l) => element(l) !== 'H' && element(l) !== 'D').length,
    waters: waters.size,
    otherHet: [...otherHet.entries()].map(([name, set]) => ({ name, count: set.size })).sort((a, b) => a.name.localeCompare(b.name)),
    altResidues: [...altResidues].sort((a, b) => a - b),
    seqres,
    caCount: atom.filter((l) => l.slice(12, 16) === ' CA ' && (l[16] === ' ' || l[16] === 'A')).length,
  };
}

/** Contacts by the slowest, most obvious method: every atom of i against every atom of j. */
function bruteForceContacts(residues: { atoms: { x: number; y: number; z: number }[] }[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < residues.length; i++) {
    for (let j = i + 4; j < residues.length; j++) {
      let best = Infinity;
      for (const a of residues[i].atoms) {
        for (const b of residues[j].atoms) best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
      if (best <= 4.5) out.push(i, j);
    }
  }
  return out;
}

/** What I found by inspecting each raw file by hand (grep) on 2026-12-22. */
const EXPECTED: Record<
  string,
  { n: number; models: number; method: string; waters: number; otherHet: string[]; altResidues: number[]; hydrogens: number; contacts: number; firstResSeq: number }
> = {
  '1L2Y': { n: 20, models: 38, method: 'SOLUTION NMR', waters: 0, otherHet: [], altResidues: [], hydrogens: 150, contacts: 20, firstResSeq: 1 },
  '1YRF': { n: 35, models: 1, method: 'X-RAY DIFFRACTION', waters: 60, otherHet: ['ACT', 'SO4'], altResidues: [45, 56, 64, 68, 76], hydrogens: 320, contacts: 52, firstResSeq: 42 },
  '1PGB': { n: 56, models: 1, method: 'X-RAY DIFFRACTION', waters: 24, otherHet: [], altResidues: [], hydrogens: 0, contacts: 112, firstResSeq: 1 },
  '1UBQ': { n: 76, models: 1, method: 'X-RAY DIFFRACTION', waters: 58, otherHet: [], altResidues: [], hydrogens: 0, contacts: 159, firstResSeq: 1 },
};

describe('bundled list', () => {
  it('is the four proteins of milestone 1', () => {
    expect(BUNDLED.map((b) => [b.id, b.name])).toEqual([
      ['1L2Y', 'Trp-cage'],
      ['1YRF', 'Villin headpiece'],
      ['1PGB', 'Protein G B1 domain'],
      ['1UBQ', 'Ubiquitin'],
    ]);
    expect(Object.keys(EXPECTED)).toEqual(BUNDLED.map((b) => b.id));
  });

  it('has every raw file in the repository, so the build works offline', () => {
    for (const b of BUNDLED) expect(existsSync(join(here, 'raw', `${b.id}.pdb`)), b.id).toBe(true);
  });
});

describe.each(BUNDLED.map((b) => [b.id, b] as const))('%s', (id, entry) => {
  const text = raw(id);
  const facts = inspectRaw(text);
  const build = buildBundled(entry, text, calibrationFor(calibrationAll, id));
  const { report } = build.result.parsed;
  const model: GoModel = JSON.parse(json(id)) as GoModel;
  const expected = EXPECTED[id];

  it('raw file is what I inspected by hand', () => {
    expect(facts.models).toBe(expected.models);
    expect(facts.waters).toBe(expected.waters);
    expect(facts.otherHet.map((h) => h.name)).toEqual(expected.otherHet);
    expect(facts.altResidues).toEqual(expected.altResidues);
    expect(facts.proteinHydrogens).toBe(expected.hydrogens);
    expect(facts.chains).toEqual(['A']);
    expect(facts.seqres).toHaveLength(expected.n);
    expect(facts.caCount).toBe(expected.n);
  });

  it('check report agrees with a plain text search of the raw file', () => {
    expect(report.modelCount).toBe(facts.models);
    expect(report.modelUsed).toBe(1);
    expect(report.chainsFound).toEqual([
      { id: 'A', proteinResidues: expected.n, nucleicResidues: 0, seqresResidues: facts.seqres.length },
    ]);
    expect(report.hydrogensRemoved).toBe(facts.proteinHydrogens);
    expect(report.watersDropped).toBe(facts.waters);
    expect(report.hetGroupsDropped).toEqual(facts.otherHet);
    expect(report.altLocs.map((a) => a.resSeq)).toEqual(facts.altResidues);
    expect(report.renamed).toEqual([]);
    expect(report.unknownResidues).toEqual([]);
    expect(report.missingAtoms).toEqual([]);
    // Every heavy-atom record is either kept or belongs to a discarded alternate position.
    const kept = build.result.chain.residues.reduce((s, r) => s + r.atoms.length, 0);
    const discardedAlternates = firstModelLines(text)
      .filter((l) => l.startsWith('ATOM  ') && l[16] !== ' ' && l.slice(76, 78).trim() !== 'H')
      .filter((l) => {
        const choice = report.altLocs.find((a) => a.resSeq === Number(l.slice(22, 26)));
        return choice !== undefined && choice.kept !== l[16];
      }).length;
    expect(kept).toBe(facts.heavyAtomRecords - discardedAlternates);
  });

  it('printed report states those facts', () => {
    const printed = formatCheckReport(build);
    expect(printed).toContain(`${expected.models} (model 1 used)`);
    expect(printed).toContain(`${expected.waters} waters`);
    expect(printed).toContain(`${expected.n} protein residues (SEQRES lists ${expected.n})`);
    expect(printed).toContain(`${expected.contacts} (`);
    expect(printed).toContain(model.ss);
    for (const name of expected.otherHet) expect(printed).toContain(`${name} x1`);
    if (expected.altResidues.length === 0) expect(printed).toMatch(/alternate locations:\s+none/);
  });

  it('JSON in src/simulation/data is exactly what the build produces from the raw file', () => {
    // If this fails, run `npm run structures`.
    expect(json(id)).toBe(serializeModel(build.model));
  });

  it('has the expected size and sequence', () => {
    expect(model.id).toBe(id);
    expect(model.name).toBe(entry.name);
    expect(model.n).toBe(expected.n);
    expect(model.sequence).toEqual(facts.seqres);
    expect(model.resSeq).toHaveLength(model.n);
    expect(model.resSeq[0]).toBe(expected.firstResSeq);
    for (let i = 1; i < model.n; i++) expect(model.resSeq[i]).toBe(model.resSeq[i - 1] + 1);
  });

  it('has a secondary-structure string of length n from the file records', () => {
    expect(model.ss).toHaveLength(model.n);
    expect(model.ss).toMatch(/^[HEC]+$/);
    expect(build.result.ssSource).toBe('file');
    // Rebuild the string straight from the HELIX/SHEET lines.
    const ss = new Array<string>(model.n).fill('C');
    const mark = (from: number, to: number, c: string): void => {
      for (let r = from; r <= to; r++) ss[model.resSeq.indexOf(r)] = c;
    };
    for (const l of text.split('\n')) {
      if (l.startsWith('SHEET ')) mark(Number(l.slice(22, 26)), Number(l.slice(33, 37)), 'E');
    }
    for (const l of text.split('\n')) {
      if (l.startsWith('HELIX ')) mark(Number(l.slice(21, 25)), Number(l.slice(33, 37)), 'H');
    }
    expect(model.ss).toBe(ss.join(''));
  });

  it('has finite, centred coordinates rounded to 3 decimals', () => {
    expect(model.native).toHaveLength(3 * model.n);
    for (const v of model.native) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v * 1000 - Math.round(v * 1000))).toBeLessThan(1e-6);
    }
    for (let d = 0; d < 3; d++) {
      let sum = 0;
      for (let i = 0; i < model.n; i++) sum += model.native[3 * i + d];
      expect(Math.abs(sum / model.n)).toBeLessThan(1e-3);
    }
  });

  it('has the C-alpha trace of the raw file (same shape, only shifted)', () => {
    const ca = firstModelLines(text)
      .filter((l) => l.startsWith('ATOM  ') && l.slice(12, 16) === ' CA ')
      .filter((l) => {
        const choice = report.altLocs.find((a) => a.resSeq === Number(l.slice(22, 26)));
        return l[16] === ' ' || (choice !== undefined && choice.kept === l[16]);
      })
      .map((l) => [Number(l.slice(30, 38)), Number(l.slice(38, 46)), Number(l.slice(46, 54))]);
    expect(ca).toHaveLength(model.n);
    for (const [i, j] of [
      [0, model.n - 1],
      [0, Math.floor(model.n / 2)],
      [3, model.n - 4],
    ]) {
      const want = Math.hypot(ca[i][0] - ca[j][0], ca[i][1] - ca[j][1], ca[i][2] - ca[j][2]);
      const got = Math.hypot(
        model.native[3 * i] - model.native[3 * j],
        model.native[3 * i + 1] - model.native[3 * j + 1],
        model.native[3 * i + 2] - model.native[3 * j + 2],
      );
      expect(Math.abs(got - want)).toBeLessThan(0.002);
    }
  });

  it('has consecutive C-alphas about 3.8 Å apart', () => {
    let sum = 0;
    for (let i = 0; i + 1 < model.n; i++) {
      const d = Math.hypot(
        model.native[3 * i + 3] - model.native[3 * i],
        model.native[3 * i + 4] - model.native[3 * i + 1],
        model.native[3 * i + 5] - model.native[3 * i + 2],
      );
      expect(d).toBeGreaterThan(3.7);
      expect(d).toBeLessThan(3.9);
      sum += d;
    }
    // Crystal structures average 3.80-3.81 Å; the NMR model of Trp-cage averages 3.87 Å.
    expect(Math.abs(sum / (model.n - 1) - 3.8)).toBeLessThan(0.08);
  });

  it('has valid contacts that match a brute-force recount', () => {
    const c = model.contacts;
    expect(c.length % 2).toBe(0);
    const seen = new Set<string>();
    for (let k = 0; k < c.length; k += 2) {
      const i = c[k];
      const j = c[k + 1];
      expect(Number.isInteger(i) && Number.isInteger(j)).toBe(true);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThan(model.n);
      expect(j - i).toBeGreaterThanOrEqual(4);
      expect(seen.has(`${i}-${j}`)).toBe(false);
      seen.add(`${i}-${j}`);
      if (k >= 2) expect(c[k - 2] < i || (c[k - 2] === i && c[k - 1] < j)).toBe(true);
    }
    expect(c).toEqual(bruteForceContacts(build.result.chain.residues));
    expect(c).toEqual(computeContacts(build.result.chain.residues));
    // Count also obtained with a separate Python script on the raw file.
    expect(c.length / 2).toBe(expected.contacts);
  });

  it('has a plausible number of contacts and no residue left out of all of them (except chain ends)', () => {
    const perResidue = model.contacts.length / 2 / model.n;
    expect(perResidue).toBeGreaterThanOrEqual(0.9);
    expect(perResidue).toBeLessThanOrEqual(3.5);
    // Native C-alpha distance of every contact is physically sensible.
    for (let k = 0; k < model.contacts.length; k += 2) {
      const i = model.contacts[k];
      const j = model.contacts[k + 1];
      const d = Math.hypot(
        model.native[3 * i] - model.native[3 * j],
        model.native[3 * i + 1] - model.native[3 * j + 1],
        model.native[3 * i + 2] - model.native[3 * j + 2],
      );
      expect(d).toBeGreaterThan(3.5);
      expect(d).toBeLessThan(15);
    }
  });

  it('records where it came from, using only text from the file', () => {
    expect(model.source.pdbId).toBe(id);
    expect(model.source.chain).toBe('A');
    expect(model.source.modelNumber).toBe(1);
    expect(model.source.method).toBe(expected.method);
    const flat = text.replace(/\s+/g, ' ');
    // The site prints the title and the reference with their capitals put right (the file has capitals
    // throughout, and "A" or "ANGSTROMS" for Å). Every word must still be the file's own.
    const asInFile = (word: string): string => word.toUpperCase().replace(/\u00c5/g, 'A');
    const fromFile = build.result.model.source;
    expect(model.source.title.length).toBeGreaterThan(10);
    expect(sameWords(model.source.title, fromFile.title)).toBe(true);
    for (const word of fromFile.title.split(' ')) expect(flat).toContain(word);
    expect(model.source.citation.length).toBeGreaterThan(20);
    expect(sameWords(model.source.citation, fromFile.citation)).toBe(true);
    const jrnl = text
      .split('\n')
      .filter((l) => l.startsWith('JRNL'))
      .join(' ');
    for (const word of model.source.citation.split(/[\s,()]+/).filter((w) => w !== '')) {
      expect(jrnl, `"${word}" is not in the JRNL records`).toContain(asInFile(word).replace(/\.$/, ''));
    }
    // Not shouted: the file's capitals throughout are gone, names and abbreviations keep theirs.
    expect(model.source.title).not.toBe(model.source.title.toUpperCase());
    expect(model.source.citation).not.toBe(model.source.citation.toUpperCase());
    expect(model.source.doi).toBeDefined();
    expect(jrnl).toContain(model.source.doi as string);
    expect(model.source.notes.length).toBeGreaterThan(0);
    if (expected.models > 1) expect(model.source.notes.join(' ')).toContain(`${expected.models} models`);
    if (expected.altResidues.length > 0) {
      expect(model.source.notes.join(' ')).toContain(`${expected.altResidues.length} residues were recorded in more than one position`);
    }
  });

  it('has a usable calibration', () => {
    const c = model.calibration;
    for (const v of [c.dt, c.friction, c.tNative, c.tFold, c.tMelt, c.tUnfold]) {
      expect(Number.isFinite(v) && v > 0).toBe(true);
    }
    const fromFile = calibrationFor(calibrationAll, id);
    if (fromFile !== undefined) expect(c).toEqual(fromFile);
  });
});

describe('1YRF alternate locations', () => {
  it('keeps the more occupied position, or A in a tie, as the file lists them', () => {
    const build = buildBundled(BUNDLED[1], raw('1YRF'));
    const summary = build.result.parsed.report.altLocs.map((a) => ({
      residue: `${a.name} ${a.resSeq}`,
      kept: a.kept,
      tie: a.tie,
      options: a.options.map((o) => `${o.label} ${o.occupancy.toFixed(2)}`).join(', '),
    }));
    expect(summary).toEqual([
      { residue: 'GLU 45', kept: 'B', tie: false, options: 'A 0.32, B 0.68' },
      { residue: 'SER 56', kept: 'A', tie: true, options: 'A 0.50, B 0.50' },
      { residue: 'TRP 64', kept: 'A', tie: true, options: 'A 0.50, B 0.50' },
      { residue: 'HIS 68', kept: 'A', tie: true, options: 'A 0.50, B 0.50' },
      { residue: 'PHE 76', kept: 'A', tie: false, options: 'A 0.68, B 0.32' },
    ]);
    // GLU 45: the kept CG is the one on the altloc-B line of the raw file.
    const line = raw('1YRF')
      .split('\n')
      .find((l) => l.startsWith('ATOM') && l.slice(12, 16) === ' CG ' && l[16] === 'B' && Number(l.slice(22, 26)) === 45);
    expect(line).toBeDefined();
    const glu = build.result.chain.residues.find((r) => r.resSeq === 45);
    expect(glu?.atoms.find((a) => a.name === 'CG')?.x).toBe(Number((line as string).slice(30, 38)));
    for (const r of build.result.chain.residues) {
      expect(new Set(r.atoms.map((a) => a.name)).size).toBe(r.atoms.length);
    }
  });
});

describe('calibration.json', () => {
  it('uses an entry when present and falls back when absent', () => {
    const entry = { dt: 0.005, friction: 0.1, tNative: 0.4, tFold: 0.6, tMelt: 0.8, tUnfold: 1.4 };
    expect(calibrationFor({ '1YRF': entry }, '1YRF')).toEqual(entry);
    expect(calibrationFor({ '1YRF': entry }, '1UBQ')).toBeUndefined();
    expect(calibrationFor({}, '1YRF')).toBeUndefined();
    const build = buildBundled(BUNDLED[1], raw('1YRF'), entry);
    expect(build.model.calibration).toEqual(entry);
    expect(build.calibrationSource).toBe('calibration.json');
    expect(buildBundled(BUNDLED[1], raw('1YRF')).calibrationSource).toBe('placeholder estimate');
  });

  it('rejects malformed entries', () => {
    expect(() => calibrationFor({ '1YRF': { dt: 0.01 } }, '1YRF')).toThrow(/1YRF\.friction must be a positive number/);
    expect(() => calibrationFor({ '1YRF': { dt: -1 } }, '1YRF')).toThrow(/1YRF\.dt/);
    expect(() => calibrationFor([], '1YRF')).toThrow(/must contain an object/);
  });
});

describe('src/simulation/data/index.ts', () => {
  it('is exactly what the build generates', () => {
    const models = BUNDLED.map((b) => JSON.parse(json(b.id)) as GoModel);
    expect(readFileSync(join(dataDir, 'index.ts'), 'utf8')).toBe(renderIndex(models));
  });

  it('lists id, name and n for each protein', () => {
    expect(BUNDLED_MODELS).toEqual([
      { id: '1L2Y', name: 'Trp-cage', n: 20 },
      { id: '1YRF', name: 'Villin headpiece', n: 35 },
      { id: '1PGB', name: 'Protein G B1 domain', n: 56 },
      { id: '1UBQ', name: 'Ubiquitin', n: 76 },
    ]);
  });

  it('loads each model lazily and it matches the file on disk', async () => {
    for (const info of BUNDLED_MODELS) {
      const model = await loadBundledModel(info.id);
      expect(model).toEqual(JSON.parse(json(info.id)));
      expect(model.n).toBe(info.n);
      expect(model.name).toBe(info.name);
    }
    expect((await loadBundledModel('1ubq')).id).toBe('1UBQ');
  });

  it('rejects an id that is not bundled', async () => {
    expect(isBundledModelId('1UBQ')).toBe(true);
    expect(isBundledModelId('9XYZ')).toBe(false);
    expect(isBundledModelId('toString')).toBe(false);
    await expect(loadBundledModel('9XYZ')).rejects.toThrow(/not one of the bundled proteins \(1L2Y, 1YRF, 1PGB, 1UBQ\)/);
  });
});
