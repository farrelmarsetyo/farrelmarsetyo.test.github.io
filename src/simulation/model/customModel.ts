/**
 * "Fold this one": the text of an mmCIF file a visitor is looking at in the
 * molecule viewer becomes a Gō model that the folding simulation can run.
 *
 *   const built = buildCustomModel({ id: '1CRN', cifText, title: 'CRAMBIN' });
 *   if (built.ok) simClient.load(built.model);
 *   else show the wording for built.code;
 *
 * It is the same model the bundled proteins use (buildGoModel: one bead per
 * residue, the native contacts of the structure in the file), built by the
 * same code. What is different is where its simulation numbers come from: the
 * bundled four were measured (src/simulation/calibration/), these are filled
 * in by estimateCalibration() from the chain length and the number of
 * contacts. Nobody has checked them for this protein, the model's notes say so,
 * and the interface must say so too (src/state/proteinStore.ts: `estimated`).
 * How well the estimate does on proteins it was not fitted to is measured by
 * calibration/foldthisone.ts.
 *
 * Never throws: a structure that cannot be folded gives ok: false with the
 * code of the rule that said no (foldableMmcif.ts) or 'FAILED'.
 *
 * Pure TypeScript, no dependencies: runs in the browser, in a Web Worker and
 * in Node. Farrel: you do not need to open this folder.
 */
import type { GoModel } from '../types';
import { GoModelError } from './buildGoModel';
import { assessFoldableMmcif } from './foldableMmcif';
import type { FoldableCode, FoldableVerdict } from './foldableMmcif';
import { mmcifToGoModel } from './mmcifToGoModel';
import { StructureParseError } from './structureErrors';

export interface CustomModelRequest {
  /** PDB id as the viewer shows it, e.g. "1CRN". Becomes the model's id. */
  id: string;
  /** The text of the entry's mmCIF file. */
  cifText: string;
  /** The entry's title as the viewer shows it. Used as the entry's title in the model's source if the file itself gives none. The model's name is always the id. */
  title?: string;
}

export type CustomModelResult =
  | {
      ok: true;
      model: GoModel;
      /** Always true here: the model carries estimateCalibration()'s numbers. */
      calibrationEstimated: true;
      verdict: FoldableVerdict;
    }
  | {
      ok: false;
      /** The rule that said no, or 'FAILED' for anything unforeseen. */
      code: FoldableCode | 'FAILED';
      /** The same in one plain English sentence (for the console and the tests; the site uses my-site/wording.yml). */
      reason: string;
      verdict?: FoldableVerdict;
    };

/** The sentence added to the model's notes, shown with its source. */
export const ESTIMATED_NOTE =
  'The simulation settings of this protein (its temperatures and how long a fold takes) were estimated automatically ' +
  'from its length and its number of contacts. They were not measured or checked by hand.';

/** One line, single spaces, no leading or trailing blanks. */
function tidy(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

export function buildCustomModel(request: CustomModelRequest): CustomModelResult {
  const id = tidy(request.id).toUpperCase();
  if (id === '' || typeof request.cifText !== 'string') {
    return { ok: false, code: 'FAILED', reason: 'No structure was given.' };
  }
  const verdict = assessFoldableMmcif(request.cifText);
  if (!verdict.ok) {
    return { ok: false, code: verdict.code ?? 'FAILED', reason: verdict.reason ?? 'This structure cannot be folded here.', verdict };
  }
  try {
    // The protein is listed under its PDB id. (The title of a PDB entry is usually the title of a paper,
    // "Water structure of a hydrophobic protein at atomic resolution": not a name for the protein. It is
    // kept as the entry's title, model.source.title, and shown with the reference.)
    const { model } = mmcifToGoModel(request.cifText, { id, name: id });
    const title = tidy(request.title);
    if (model.source.title === '' && title !== '') model.source.title = title;
    model.source.notes.push(ESTIMATED_NOTE);
    // The entry's own id, when the file gives one; otherwise the one the viewer asked for.
    if (model.source.pdbId === '') model.source.pdbId = id;
    return { ok: true, model, calibrationEstimated: true, verdict };
  } catch (error) {
    if (error instanceof GoModelError) return { ok: false, code: error.code, reason: error.message, verdict };
    if (error instanceof StructureParseError) return { ok: false, code: 'UNREADABLE', reason: error.message, verdict };
    return { ok: false, code: 'FAILED', reason: error instanceof Error ? error.message : 'The folding model could not be built.', verdict };
  }
}
