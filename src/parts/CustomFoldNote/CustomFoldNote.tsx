// CustomFoldNote: the small note over the folding protein when that protein
// came from the molecule viewer ("Fold this one"). It says, for as long as
// such a protein is on screen, that its settings were estimated automatically
// and not checked by hand. If the protein has still not folded after about a
// minute, it says so plainly and offers "Try again" (a new chain, the same
// simulation). For the four proteins that come with the site it shows nothing.
// Safe to change: the look in CustomFoldNote.css. The wording is in
// my-site/wording.yml, at the end of the group viewer (estimated-note,
// not-folded-yet, fold-try-again).
// Do not: remove the first sentence. The site promises to say when a fold
// runs on estimated settings.
import { useRef } from 'react';
import type { JSX } from 'react';
import { customFoldWords, estimatedNote } from '../../content/customFoldWording';
import { proteinCommands } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import './CustomFoldNote.css';

export interface CustomFoldNoteTextProps {
  /** The protein's PDB id. */
  id: string;
  /** True when its fold run has gone on far longer than expected. */
  stalled: boolean;
  onTryAgain: () => void;
}

/** The note itself, for a protein from the viewer that is on screen. */
export function CustomFoldNoteText({ id, stalled, onTryAgain }: CustomFoldNoteTextProps): JSX.Element {
  const note = useRef<HTMLDivElement>(null);
  return (
    <div className="custom-fold-note" ref={note} tabIndex={-1}>
      {/* Announced when it appears, and again when the "not folded yet" sentence joins it. */}
      <div role="status" aria-live="polite">
        {stalled ? <p className="custom-fold-note__stalled">{customFoldWords.notFoldedYet}</p> : null}
        <p className="custom-fold-note__estimated">{estimatedNote(id)}</p>
      </div>
      {stalled ? (
        <button
          className="ui-button custom-fold-note__again"
          type="button"
          onClick={() => {
            // The button goes away when the new run starts: keep the keyboard's place on the note.
            note.current?.focus();
            onTryAgain();
          }}
        >
          {customFoldWords.tryAgain}
        </button>
      ) : null}
    </div>
  );
}

export function CustomFoldNote(): JSX.Element | null {
  const estimated = useProteinStore((s) => s.estimated);
  const mode = useProteinStore((s) => s.mode);
  const id = useProteinStore((s) => s.proteinId);
  const stalled = useProteinStore((s) => s.foldStalled);
  const failed = useProteinStore((s) => s.phase === 'error');
  // Only while such a protein is being folded on screen.
  if (!estimated || mode !== 'fold' || failed) return null;
  return <CustomFoldNoteText id={id} stalled={stalled} onTryAgain={proteinCommands.refold} />;
}
