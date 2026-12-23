/**
 * The four proteins shipped with the site, and the steps that turn each raw
 * PDB file into a Gō model plus a truthful check report.
 * Farrel: you never need to edit this file.
 */
import type { Calibration, GoModel } from '../../src/simulation/types';
import { secondaryStructureAgreement } from '../../src/simulation/model/buildGoModel';
import { pdbToGoModel } from '../../src/simulation/model/pdbToGoModel';
import type { PdbToGoModelResult } from '../../src/simulation/model/pdbToGoModel';

export interface BundledEntry {
  /** PDB id, upper case. */
  id: string;
  /** Name shown on the site. */
  name: string;
  /** Chain to use. */
  chain: string;
  /**
   * The entry's title and its reference as they are printed on the site
   * ("About this simulation"). The Protein Data Bank's file has both in
   * capital letters throughout; here they are the same words with the
   * capitals put right, and "Å" for the unit. Nothing else may differ:
   * sameWords() below checks that when the models are built, and a test
   * checks it again.
   */
  title: string;
  citation: string;
}

export const BUNDLED: readonly BundledEntry[] = [
  {
    id: '1L2Y',
    name: 'Trp-cage',
    chain: 'A',
    title: 'NMR structure of Trp-cage miniprotein construct TC5b',
    citation: 'J. W. Neidigh, R. M. Fesinmeyer, N. H. Andersen. Designing a 20-residue protein. Nat. Struct. Biol. 9, 425 (2002).',
  },
  {
    id: '1YRF',
    name: 'Villin headpiece',
    chain: 'A',
    title: 'Chicken villin subdomain HP-35, N68H, pH 6.7',
    citation:
      'T. K. Chiu, J. Kubelka, R. Herbst-Irmer, W. A. Eaton, J. Hofrichter, D. R. Davies. High-resolution X-ray crystal structures of the villin headpiece subdomain, an ultrafast folding protein. Proc. Natl. Acad. Sci. USA 102, 7517 (2005).',
  },
  {
    id: '1PGB',
    name: 'Protein G B1 domain',
    chain: 'A',
    // "Streptoccocal" is how the entry itself spells it; the paper's own title, in the reference, has it right.
    title: 'Two crystal structures of the B1 immunoglobulin-binding domain of streptoccocal protein G and comparison with NMR',
    citation:
      'T. Gallagher, P. Alexander, P. Bryan, G. L. Gilliland. Two crystal structures of the B1 immunoglobulin-binding domain of streptococcal protein G and comparison with NMR. Biochemistry 33, 4721 (1994).',
  },
  {
    id: '1UBQ',
    name: 'Ubiquitin',
    chain: 'A',
    title: 'Structure of ubiquitin refined at 1.8 Å resolution',
    citation: 'S. Vijay-Kumar, C. E. Bugg, W. J. Cook. Structure of ubiquitin refined at 1.8 Å resolution. J. Mol. Biol. 194, 531 (1987).',
  },
];

/** A text reduced to what must not change: its letters and digits, without capitals, spaces or the way the ångström is written. */
function bareWords(text: string): string {
  return text
    .toUpperCase()
    .replace(/\bANGSTROMS?\b/g, 'A')
    .replace(/\u00c5/g, 'A')
    .replace(/\s+/g, '');
}

/** Do the two texts say the same, letter for letter, apart from capitals, spaces and "Å" for "ANGSTROMS"? */
export function sameWords(written: string, fromFile: string): boolean {
  return bareWords(written) === bareWords(fromFile);
}

export function rawUrl(id: string): string {
  return `https://files.rcsb.org/download/${id}.pdb`;
}

const CALIBRATION_KEYS: readonly (keyof Calibration)[] = ['dt', 'friction', 'tNative', 'tFold', 'tMelt', 'tUnfold'];

/**
 * Reads one protein's entry from the parsed contents of calibration.json.
 * Returns undefined if there is no entry; throws if the entry is malformed.
 */
export function calibrationFor(all: unknown, id: string): Calibration | undefined {
  if (typeof all !== 'object' || all === null || Array.isArray(all)) {
    throw new Error('calibration.json must contain an object keyed by PDB id, e.g. { "1YRF": { ... } }.');
  }
  const entry = (all as Record<string, unknown>)[id];
  if (entry === undefined) return undefined;
  if (typeof entry !== 'object' || entry === null) {
    throw new Error(`calibration.json: the entry for ${id} must be an object.`);
  }
  const record = entry as Record<string, unknown>;
  const out: Partial<Calibration> = {};
  for (const key of CALIBRATION_KEYS) {
    const value = record[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error(`calibration.json: ${id}.${key} must be a positive number.`);
    }
    out[key] = value;
  }
  // Optional: the measured median length of a fold run, used only to pick a playback speed.
  const foldSteps = record.foldSteps;
  if (foldSteps !== undefined) {
    if (typeof foldSteps !== 'number' || !Number.isFinite(foldSteps) || foldSteps <= 0) {
      throw new Error(`calibration.json: ${id}.foldSteps must be a positive number (or be left out).`);
    }
    out.foldSteps = foldSteps;
  }
  return out as Calibration;
}

export interface BundledBuild {
  entry: BundledEntry;
  /** The model exactly as written to src/simulation/data/<ID>.json. */
  model: GoModel;
  result: PdbToGoModelResult;
  calibrationSource: 'calibration.json' | 'placeholder estimate';
}

/** Coordinates are stored to 0.001 Å: far finer than the data, and keeps the files small. */
function round3(x: number): number {
  const r = Math.round(x * 1000) / 1000;
  return r === 0 ? 0 : r; // no "-0" in the JSON
}

/** Builds one bundled model from the text of its raw PDB file. */
export function buildBundled(entry: BundledEntry, pdbText: string, calibration?: Calibration): BundledBuild {
  const result = pdbToGoModel(pdbText, { id: entry.id, name: entry.name, chain: entry.chain, calibration });
  if (result.parsed.header.idCode !== entry.id) {
    throw new Error(
      `The raw file for ${entry.id} says it is "${result.parsed.header.idCode}". Wrong file in tools/structures/raw?`,
    );
  }
  // The title and the reference go onto the site with their capitals put right. They must still be the
  // file's own words: a slip of the hand here would put a wrong reference on the site.
  const fromFile = result.model.source;
  if (!sameWords(entry.title, fromFile.title)) {
    throw new Error(`The title written for ${entry.id} in tools/structures/bundled.ts is not the one in the PDB file ("${fromFile.title}"). Only capitals and spaces may differ.`);
  }
  if (!sameWords(entry.citation, fromFile.citation)) {
    throw new Error(`The reference written for ${entry.id} in tools/structures/bundled.ts is not the one in the PDB file ("${fromFile.citation}"). Only capitals and spaces may differ.`);
  }
  const source = { ...fromFile, title: entry.title, citation: entry.citation };
  const model: GoModel = { ...result.model, source, native: result.model.native.map(round3) };
  return {
    entry,
    model,
    result,
    calibrationSource: calibration === undefined ? 'placeholder estimate' : 'calibration.json',
  };
}

/** The exact text written to src/simulation/data/<ID>.json. */
export function serializeModel(model: GoModel): string {
  return JSON.stringify(model) + '\n';
}

/** The exact text written to src/simulation/data/index.ts. */
export function renderIndex(models: readonly Pick<GoModel, 'id' | 'name' | 'n'>[]): string {
  const q = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const lines: string[] = [];
  lines.push('// GENERATED by `npm run structures` (tools/structures/build-structures.ts).');
  lines.push('// Do not edit by hand: change tools/structures/bundled.ts and run the command again.');
  lines.push('// Farrel: you do not need to open this folder.');
  lines.push("import type { GoModel } from '../types';");
  lines.push('');
  lines.push('export interface BundledModelInfo {');
  lines.push('  /** PDB id, e.g. "1YRF". */');
  lines.push('  id: string;');
  lines.push('  /** Human name, e.g. "Villin headpiece". */');
  lines.push('  name: string;');
  lines.push('  /** Number of residues. */');
  lines.push('  n: number;');
  lines.push('}');
  lines.push('');
  lines.push('/** The proteins that ship with the site, smallest first. */');
  lines.push('export const BUNDLED_MODELS = [');
  for (const m of models) lines.push(`  { id: ${q(m.id)}, name: ${q(m.name)}, n: ${m.n} },`);
  lines.push('] as const satisfies readonly BundledModelInfo[];');
  lines.push('');
  lines.push("export type BundledModelId = (typeof BUNDLED_MODELS)[number]['id'];");
  lines.push('');
  lines.push('// Each model is a separate file that is only downloaded when asked for.');
  lines.push('const LOADERS: Record<BundledModelId, () => Promise<GoModel>> = {');
  for (const m of models) lines.push(`  ${q(m.id)}: async () => (await import(${q(`./${m.id}.json`)})).default,`);
  lines.push('};');
  lines.push('');
  lines.push('export function isBundledModelId(id: string): id is BundledModelId {');
  lines.push('  return Object.prototype.hasOwnProperty.call(LOADERS, id);');
  lines.push('}');
  lines.push('');
  lines.push('/** Loads one bundled Gō model by PDB id (upper or lower case). */');
  lines.push('export async function loadBundledModel(id: string): Promise<GoModel> {');
  lines.push('  const key = id.toUpperCase();');
  lines.push('  if (!isBundledModelId(key)) {');
  lines.push('    const known = BUNDLED_MODELS.map((m) => m.id).join(\', \');');
  lines.push('    throw new Error(`"${id}" is not one of the bundled proteins (${known}).`);');
  lines.push('  }');
  lines.push('  return LOADERS[key]();');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

/** The per-file check report printed by `npm run structures`. Every line is computed from the file. */
export function formatCheckReport(build: BundledBuild): string {
  const { model, result, entry } = build;
  const { report, header } = result.parsed;
  const lines: string[] = [];
  const row = (label: string, value: string): void => {
    lines.push(`  ${(label + ':').padEnd(24)}${value}`);
  };
  const none = (items: string[]): string => (items.length === 0 ? 'none' : items.join('; '));

  lines.push(`== ${entry.id}  ${entry.name} ==`);
  row('title', header.title);
  row('method', header.method);
  row('citation', header.citation === '' ? '(none in file)' : header.citation);
  row('doi', header.doi ?? '(none in file)');
  row('models in file', `${report.modelCount} (model ${report.modelUsed} used)`);
  row(
    'chains',
    report.chainsFound
      .map(
        (c) =>
          `${c.id}: ${c.proteinResidues} protein residues` +
          (c.seqresResidues === null ? '' : ` (SEQRES lists ${c.seqresResidues})`) +
          (c.nucleicResidues > 0 ? `, ${c.nucleicResidues} nucleotides` : ''),
      )
      .join('; ') + `  -> chain ${result.chain.id} used`,
  );
  row('hydrogens removed', String(report.hydrogensRemoved));
  row(
    'alternate locations',
    none(
      report.altLocs.map(
        (a) =>
          `${a.name} ${a.resSeq}${a.iCode} [${a.options.map((o) => `${o.label} ${o.occupancy.toFixed(2)}`).join(', ')}] -> kept ${a.kept}` +
          (a.tie ? ' (tie, first taken)' : ' (highest occupancy)'),
      ),
    ),
  );
  row(
    'non-standard residues',
    none([
      ...report.renamed.map((r) => `${r.from} ${r.resSeq}${r.iCode} -> ${r.name} (${r.basis})`),
      ...report.unknownResidues.map((r) => `${r.name} ${r.resSeq}${r.iCode} unknown, kept as is`),
    ]),
  );
  row(
    'HETATM groups dropped',
    `${report.watersDropped} waters` +
      (report.hetGroupsDropped.length === 0
        ? ', no ligands or ions'
        : ', ' + report.hetGroupsDropped.map((h) => `${h.name} x${h.count}`).join(', ')),
  );
  row('missing heavy atoms', none(report.missingAtoms.map((m) => `${m.name} ${m.resSeq}${m.iCode}: ${m.missing.join(' ')}`)));
  row(
    'chain gaps',
    `none (consecutive CA-CA distances ${result.caDistanceRange[0].toFixed(2)}-${result.caDistanceRange[1].toFixed(2)} A)`,
  );
  row('residues', `${model.n} (numbered ${model.resSeq[0]}-${model.resSeq[model.n - 1]})`);
  const nContacts = model.contacts.length / 2;
  row('native contacts', `${nContacts} (${(nContacts / model.n).toFixed(2)} per residue)`);
  row(`SS (${result.ssSource})`, model.ss);
  row('SS (CA estimate)', result.ssEstimated);
  row(
    'SS agreement',
    `${(secondaryStructureAgreement(model.ss, result.ssEstimated) * 100).toFixed(1)}% of residues (${report.helixRecords} HELIX, ${report.sheetRecords} SHEET records)`,
  );
  const c = model.calibration;
  row(
    'calibration',
    `${build.calibrationSource}: dt ${c.dt}, friction ${c.friction}, T native/fold/melt/unfold ${c.tNative}/${c.tFold}/${c.tMelt}/${c.tUnfold}` +
      (c.foldSteps === undefined ? '' : `, median fold ${c.foldSteps} steps`),
  );
  return lines.join('\n');
}
