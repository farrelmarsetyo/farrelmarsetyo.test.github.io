/**
 * PDB text in, Gō model out: parsePdb() followed by buildGoModel(), with the
 * cleaning steps written into the model's source notes.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import type { Calibration, GoModel, ModelSource } from '../types';
import { GoModelError, buildGoModel, estimateSecondaryStructure } from './buildGoModel';
import { describeCleaning, parsePdb } from './parsePdb';
import type { ParsedPdb, PdbChain } from './parsePdb';

export interface PdbToGoModelOptions {
  /** Model id. Default: the PDB id in the file's HEADER record. */
  id?: string;
  /** Human name. Default: the id. */
  name?: string;
  /** Chain to use. Default: the only protein chain; an error if the file has several. */
  chain?: string;
  /** Which model of an NMR ensemble to use, counting from 1. Default 1. */
  modelNumber?: number;
  /** Calibrated numbers if known. */
  calibration?: Calibration;
}

export interface PdbToGoModelResult {
  model: GoModel;
  /** Everything the parser found, including the cleaning report. */
  parsed: ParsedPdb;
  /** The chain that was used. */
  chain: PdbChain;
  /** Where the secondary structure came from. */
  ssSource: 'file' | 'estimated';
  /**
   * Secondary structure estimated from C-alpha geometry alone, whether or not
   * it was used. Lets callers compare the estimate with the file's records.
   */
  ssEstimated: string;
  /** Shortest and longest distance between consecutive C-alpha atoms, Å. */
  caDistanceRange: [number, number];
}

export function pdbToGoModel(text: string, options: PdbToGoModelOptions = {}): PdbToGoModelResult {
  const parsed = parsePdb(text, { chain: options.chain, model: options.modelNumber });

  if (parsed.chains.length === 0) {
    throw new GoModelError('NO_PROTEIN', 'No protein chain was found in this file.');
  }
  if (parsed.chains.length > 1) {
    throw new GoModelError(
      'MULTIPLE_CHAINS',
      `This file contains ${parsed.chains.length} protein chains (${parsed.chains.map((c) => c.id).join(', ')}). ` +
        `Only a single chain can be folded; please choose one.`,
    );
  }
  const chain = parsed.chains[0];

  const id = options.id ?? (parsed.header.idCode !== '' ? parsed.header.idCode : 'CUSTOM');
  const notes = describeCleaning(parsed.report);
  const ssSource: 'file' | 'estimated' = parsed.report.hasSecondaryStructureRecords ? 'file' : 'estimated';
  notes.push(
    ssSource === 'file'
      ? 'Helices and strands are taken from the HELIX and SHEET records in the file.'
      : 'The file does not say where its helices and strands are, so they were estimated from the shape of the chain.',
  );

  const source: ModelSource = {
    pdbId: parsed.header.idCode,
    chain: chain.id,
    modelNumber: parsed.report.modelUsed,
    method: parsed.header.method,
    title: parsed.header.title,
    citation: parsed.header.citation,
    notes,
  };
  if (parsed.header.doi !== undefined) source.doi = parsed.header.doi;

  const model = buildGoModel(chain.residues, {
    id,
    name: options.name ?? id,
    source,
    calibration: options.calibration,
  });

  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i + 1 < model.n; i++) {
    const d = Math.hypot(
      model.native[3 * i + 3] - model.native[3 * i],
      model.native[3 * i + 4] - model.native[3 * i + 1],
      model.native[3 * i + 5] - model.native[3 * i + 2],
    );
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }

  return {
    model,
    parsed,
    chain,
    ssSource,
    ssEstimated: estimateSecondaryStructure(model.native),
    caDistanceRange: [lo, hi],
  };
}
