// AboutSimulation: the "About this simulation" button and the window it opens.
// The window says, in plain language, what the simulation is and is not, what
// pulling, the heat slider and "Fold it yourself" change in it, what the two
// numbers mean, and which published structures the proteins come from. A
// structure the visitor brought over from the molecule viewer ("Fold this
// one") is cited there too, with a sentence saying that its settings were
// estimated automatically and not checked by hand.
// Safe to change: the look in AboutSimulation.css. The text is the page
// my-site/pages/about-this-simulation.md; the few labels around it are in
// my-site/wording.yml (simulation-info; the sentences about estimated settings
// and about a chain end the model leaves out are "about-estimated",
// "about-end-left-out" and "about-ends-left-out" in the group viewer).
// Do not: type a title, citation or DOI here. They come from the PDB entries
// when the structures are built (npm run structures; tools/structures/bundled.ts
// holds them with their capitals put right, and checks them word for word
// against the files), so they cannot drift from the source.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { JSX, MouseEvent } from 'react';
import { pages, proteinName, wording } from '../../content';
import { customFoldWords, endsLeftOutNote } from '../../content/customFoldWording';
import { fillWording, foldWording } from '../../content/foldWording';
import { BUNDLED_MODELS, loadBundledModel } from '../../simulation/data';
import type { ModelSource } from '../../simulation/types';
import { isCustomProtein } from '../../state/proteinStore';
import type { ProteinInfo } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import { Glyph } from '../shared/Glyph';
import { doiUrl, pdbEntryUrl } from '../shared/pdbLinks';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import './AboutSimulation.css';

/** One published structure, as its PDB entry describes it. */
export interface AboutSource extends Pick<ModelSource, 'pdbId' | 'title' | 'citation' | 'doi' | 'endsLeftOut'> {
  /** The protein's everyday name, e.g. "Villin headpiece". */
  name?: string;
  /**
   * True for a structure from the molecule viewer: its simulation settings
   * were estimated automatically, and the window says so under its reference.
   */
  estimated?: boolean;
}

/** The sources of the structures the visitor brought over from the molecule viewer during this visit. */
export function customAboutSources(proteins: readonly ProteinInfo[]): AboutSource[] {
  return proteins.filter(isCustomProtein).map((protein) => {
    const source = protein.model.source;
    // No everyday name: the entry's own title is shown, as the Protein Data Bank has it.
    return { pdbId: source.pdbId === '' ? protein.id : source.pdbId, title: source.title, citation: source.citation, doi: source.doi, endsLeftOut: source.endsLeftOut, estimated: true };
  });
}

/** The sources of all bundled proteins, read from the bundled structure files. */
export async function loadAboutSources(): Promise<AboutSource[]> {
  const models = await Promise.all(BUNDLED_MODELS.map((info) => loadBundledModel(info.id)));
  return models.map((model) => ({
    // The everyday name is a label (my-site/wording.yml, proteins); title, citation and DOI are the PDB entry's own.
    name: proteinName(model.source.pdbId, model.name),
    pdbId: model.source.pdbId,
    title: model.source.title,
    citation: model.source.citation,
    doi: model.source.doi,
  }));
}

export interface AboutSimulationTextProps {
  /** The structures to cite. null = not known yet. */
  sources: readonly AboutSource[] | null;
}

/** The text itself, without the window around it. Needs no browser, so it can also be written into a page. */
export function AboutSimulationText({ sources }: AboutSimulationTextProps): JSX.Element {
  const words = foldWording.about;
  return (
    <div className="about-simulation__text">
      {/* Farrel's own page, already turned into HTML (and made safe) when the site was built. It ends with the heading for the list below. */}
      <div className="about-simulation__page" dangerouslySetInnerHTML={{ __html: pages.aboutThisSimulation.html }} />
      {sources === null ? (
        <p>{words.sourcesLoading}</p>
      ) : (
        <ul className="about-simulation__sources">
          {sources.map((source) => (
            <li key={source.pdbId}>
              <p className="about-simulation__source-head">
                {source.name ? <strong>{source.name}</strong> : null}
                <a href={pdbEntryUrl(source.pdbId)} target="_blank" rel="noopener noreferrer">
                  {fillWording(words.pdbLink, { id: source.pdbId })}
                  <Glyph name="external" />
                  <VisuallyHidden> ({wording.accessibility.externalLink})</VisuallyHidden>
                </a>
              </p>
              {source.title ? <p className="about-simulation__entry">{source.title}</p> : null}
              {source.citation ? <p className="about-simulation__entry">{source.citation}</p> : null}
              {source.doi ? (
                <p className="about-simulation__entry">
                  <a href={doiUrl(source.doi)} target="_blank" rel="noopener noreferrer">
                    {fillWording(words.doiLink, { doi: source.doi })}
                    <Glyph name="external" />
                    <VisuallyHidden> ({wording.accessibility.externalLink})</VisuallyHidden>
                  </a>
                </p>
              ) : null}
              {source.estimated ? <p className="about-simulation__entry about-simulation__estimated">{customFoldWords.aboutEstimated}</p> : null}
              {/* The model is shorter than the entry: say so, or the two residue counts look like a mistake. */}
              {source.endsLeftOut && source.endsLeftOut.length > 0 ? (
                <p className="about-simulation__entry about-simulation__estimated">{endsLeftOutNote(source.endsLeftOut)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AboutSimulation(): JSX.Element {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<readonly AboutSource[] | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Until the full list has arrived, the protein that is showing is cited from what the stage already knows.
  const current = useProteinStore((s) => s.source);
  const currentName = useProteinStore((s) => s.proteins.find((p) => p.id === s.source?.pdbId)?.name);
  // Structures from the molecule viewer are cited from the models that were built for them.
  const estimated = useProteinStore((s) => s.estimated);
  const proteins = useProteinStore((s) => s.proteins);
  const custom = useMemo(() => customAboutSources(proteins), [proteins]);

  // showModal() gives what a dialog needs: focus stays inside, Escape closes,
  // and focus returns to the button afterwards.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Fetch the citations the first time the window opens (a few kilobytes).
  useEffect(() => {
    if (!open || sources !== null) return undefined;
    let cancelled = false;
    loadAboutSources().then(
      (loaded) => {
        if (!cancelled) setSources(loaded);
      },
      () => {
        // Offline: keep showing what is known (the current protein, or the "loading" line).
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, sources]);

  const bundled = sources ?? (current && !estimated ? [{ ...current, name: currentName }] : []);
  const shown = sources === null && bundled.length + custom.length === 0 ? null : [...bundled, ...custom];

  const onDialogClick = (event: MouseEvent<HTMLDialogElement>): void => {
    // A click on the dimmed area around the window (the dialog element itself) closes it.
    if (event.target === event.currentTarget) setOpen(false);
  };

  return (
    <>
      <button className="about-simulation__trigger" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {foldWording.about.title}
      </button>
      <dialog
        className="about-simulation"
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={onDialogClick}
        onKeyDown={(event) => {
          // Escape closes this window only, not a pop-up it was opened from.
          if (event.key === 'Escape') event.stopPropagation();
        }}
      >
        {open ? (
          <div className="about-simulation__window">
            <header className="about-simulation__head">
              <h2 id={titleId}>{pages.aboutThisSimulation.title ?? foldWording.about.title}</h2>
              <button className="about-simulation__close" type="button" onClick={() => setOpen(false)}>
                {foldWording.about.close}
              </button>
            </header>
            <AboutSimulationText sources={shown} />
          </div>
        ) : null}
      </dialog>
    </>
  );
}
