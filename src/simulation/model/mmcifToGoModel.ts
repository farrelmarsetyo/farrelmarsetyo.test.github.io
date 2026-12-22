/**
 * mmCIF text in, Gō model out: parseMmcif() followed by buildGoModel(), with
 * the cleaning steps written into the model's source notes. This is what
 * "Fold this one" uses for a structure a visitor fetched from the Protein Data
 * Bank; it needs no library and gives the same model as pdbToGoModel() gives
 * for the PDB-format file of the same entry (see parseMmcif.test.ts).
 *
 * No calibration is passed for such a protein, so buildGoModel() fills in
 * estimateCalibration(): its temperatures and step counts are ESTIMATES, not
 * measurements. `calibrationEstimated` in the result says which it was.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import { parseMmcif } from './parseMmcif';
import { parsedToGoModel } from './pdbToGoModel';
import type { PdbToGoModelOptions, PdbToGoModelResult } from './pdbToGoModel';

export type MmcifToGoModelOptions = PdbToGoModelOptions;

export interface MmcifToGoModelResult extends PdbToGoModelResult {
  /** True when no calibration was given, so the model carries estimateCalibration()'s numbers. */
  calibrationEstimated: boolean;
}

/**
 * Throws an MmcifParseError (the text is not a readable mmCIF structure file)
 * or a GoModelError (no protein chain, several chains, a gap, too few
 * residues...). Both carry a plain-language message.
 */
export function mmcifToGoModel(text: string, options: MmcifToGoModelOptions = {}): MmcifToGoModelResult {
  const parsed = parseMmcif(text, { chain: options.chain, model: options.modelNumber });
  const result = parsedToGoModel(parsed, options, 'Helices and strands are the ones listed in the file.');
  return { ...result, calibrationEstimated: options.calibration === undefined };
}
