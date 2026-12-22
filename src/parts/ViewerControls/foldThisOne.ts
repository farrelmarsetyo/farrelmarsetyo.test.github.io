/**
 * foldThisOne: what the "Fold this one" button of the molecule viewer does.
 * It hands the structure on screen to the folding simulation, which builds
 * its model from it in the browser (src/state/proteinStore.ts, foldCustom),
 * and then switches the middle of the site to Fold mode.
 * Farrel: you do not need to open this file.
 *
 * Nothing is faked here: if the model cannot be built the viewer stays as it
 * is and says so (viewerUiStore.foldFailedFor; the sentences are "fold-failed"
 * and "fold-no-simulation" in my-site/wording.yml).
 */
import { leaveViewer } from '../../routing';
import { prepareProteinStage } from '../ProteinStage/ProteinStage';
import { proteinCommands } from '../../state/proteinStore';
import { viewerCommands, viewerStore, viewerUiStore } from '../../state/viewerStore';

/**
 * Resolves to true when the site has switched to Fold mode with the structure
 * that was on screen. false: nothing was built, or it was built but the
 * visitor has moved on to another structure in the meantime (then the protein
 * is in the list of proteins, chosen, and waits there; the viewer stays).
 */
export async function foldThisOne(): Promise<boolean> {
  if (viewerUiStore.getState().foldBuilding) return false;
  const source = viewerCommands.structureText();
  if (source === null) return false;
  viewerUiStore.setState({ foldBuilding: true, foldFailedFor: null, foldFailedCode: '' });
  let ok = false;
  let code = '';
  try {
    // A visit that began in View mode has not fetched the simulation yet: it is needed now.
    await prepareProteinStage();
    const result = await proteinCommands.foldCustom({ id: source.id, cifText: source.text, title: viewerStore.getState().title });
    ok = result.ok;
    if (!result.ok) code = result.code;
  } catch {
    // The simulation's code did not arrive, or something in it broke: the same "could not be built".
    ok = false;
  }
  viewerUiStore.setState({ foldBuilding: false, foldFailedFor: ok ? null : source.id, foldFailedCode: ok ? '' : code });
  if (!ok) return false;
  // Building can take a few seconds on a slow connection (the simulation's code is fetched first). If the
  // visitor has opened another structure by now, or closed the viewer, they are not pulled away from it.
  const now = viewerStore.getState();
  if (now.id !== source.id || now.status !== 'ready') return false;
  // The simulation is already running the new protein: show it.
  leaveViewer();
  return true;
}
