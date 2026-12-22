// ModeSwitch: the small two-option switch in the corner of the middle column.
// "Fold" shows the folding simulation, "View" shows the molecule viewer (any
// structure of the Protein Data Bank). The one that is showing is filled.
// Choosing "View" comes back to the structure that was last shown; the first
// time, the viewer is empty and asks for a PDB id.
// Safe to change: the look in ModeSwitch.css. The three words are in
// my-site/wording.yml (viewer: mode-label, mode-fold, mode-view).
// Do not: switch the middle column from here directly. The address decides
// what it shows (src/routing/viewerRoute.ts), so the browser's Back button
// undoes the switch.
import type { JSX } from 'react';
import { wording } from '../../content';
import { VIEW_MODE_AVAILABLE, leaveViewer, openViewer } from '../../routing';
import { useProteinStore } from '../../state/useProteinStore';
import '../shared/shared.css';
import './ModeSwitch.css';

/** Marks the "Fold" half of the switch, so that "Fold this one" can hand the keyboard to it when the protein itself cannot take it. */
export const FOLD_MODE_ATTRIBUTE = 'data-fold-mode-control';

export function ModeSwitch(): JSX.Element | null {
  const mode = useProteinStore((s) => s.mode);
  if (!VIEW_MODE_AVAILABLE) return null;
  const words = wording.viewer;
  return (
    <div className="mode-switch" role="group" aria-label={words.modeLabel}>
      <button className="mode-switch__option" type="button" aria-pressed={mode === 'fold'} onClick={leaveViewer} {...{ [FOLD_MODE_ATTRIBUTE]: '' }}>
        {words.modeFold}
      </button>
      <button className="mode-switch__option" type="button" aria-pressed={mode === 'view'} onClick={openViewer}>
        {words.modeView}
      </button>
    </div>
  );
}
