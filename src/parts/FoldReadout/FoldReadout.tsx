// FoldReadout: the two live numbers of the simulation ("87% folded" and the
// RMSD in Å), a small chart of % folded over the last minute, and one word for
// what the chain is doing. It sits in a corner of the protein's area.
// (When a protein cannot be loaded, the sentence that says so is shown by
// ProteinStage in the middle of the area; here it is one word, "Not running".)
// In a browser without WebGL (a still drawing takes the simulation's place)
// it shows nothing: no numbers are made up for a picture.
// Safe to change: sizes and spacing in FoldReadout.css. The words are in
// my-site/wording.yml (readout, phase).
// Do not: make the numbers a live region. A screen reader would read them out
// several times a second. It hears one short sentence when the chain starts
// doing something else ("Folded. 94% folded.").
import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { fillWording, foldWording } from '../../content/foldWording';
import { proteinStore, qHistoryAt } from '../../state/proteinStore';
import type { ProteinPhase } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import './FoldReadout.css';

/**
 * The ids of the lines that say what the chain is doing now ("Folding", "62% folded"). ProteinStage names
 * them as part of the canvas's description, so a screen reader that lands on the protein hears its state.
 */
export const FOLD_PHASE_ID = 'fold-readout-phase';
export const FOLD_PERCENT_ID = 'fold-readout-percent';

/** A space as wide as a digit, so the "Å" does not jump when the RMSD goes from 9.9 to 10.0. */
const FIGURE_SPACE = '\u2007';

/**
 * Phases that are not read aloud: they come and go with every drag, or say nothing new.
 * 'checking' lasts a second or two and is followed by "Folded" (or by "Folding" again): that is what is read.
 */
const QUIET_PHASES: readonly ProteinPhase[] = ['loading', 'pulling', 'checking'];

/** Read a colour variable as it applies to the canvas. */
function colour(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const value = style.getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

/** Draw the chart: a hairline at 0 and at 100 %, and % folded over time, oldest on the left. */
function drawSparkline(canvas: HTMLCanvasElement): void {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (width < 2 || height < 2) return;
  // Setting the size clears the canvas, so only when it really changed.
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  const style = getComputedStyle(canvas);
  const line = Math.max(1, Math.round(ratio));
  context.clearRect(0, 0, width, height);

  context.fillStyle = colour(style, '--line', 'currentColor');
  context.fillRect(0, 0, width, line);
  context.fillRect(0, height - line, width, line);

  const history = proteinStore.getState().qHistory;
  if (history.length < 2) return;
  const top = line * 1.5;
  const usable = height - 3 * line;
  const step = (width - line) / (history.capacity - 1);
  context.beginPath();
  for (let k = 0; k < history.length; k++) {
    const x = line / 2 + k * step;
    const y = top + (1 - qHistoryAt(history, k)) * usable;
    if (k === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.lineWidth = line * 1.25;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.strokeStyle = colour(style, '--text', 'currentColor');
  context.stroke();
}

/** The chart of % folded. Drawn straight onto a canvas when the history changes: React is not involved. */
function Sparkline(): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    let version = -1;
    let frame = 0;
    const draw = (): void => {
      frame = 0;
      version = proteinStore.getState().qHistoryVersion;
      drawSparkline(canvas);
    };
    // At most one drawing per screen refresh, and none while the tab is hidden.
    const schedule = (): void => {
      if (frame === 0 && !document.hidden) frame = requestAnimationFrame(draw);
    };
    const onStore = (): void => {
      if (proteinStore.getState().qHistoryVersion !== version) schedule();
    };
    const unsubscribe = proteinStore.subscribe(onStore);
    // Redraw when the size, the zoom or the theme changes.
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    const theme = new MutationObserver(schedule);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', schedule);
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      unsubscribe();
      resize.disconnect();
      theme.disconnect();
      scheme.removeEventListener('change', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas className="fold-readout__chart" ref={ref} aria-hidden="true" />;
}

/** How long after a change of phase the sentence for screen readers is said (the store has fresh numbers by then). */
export const ANNOUNCE_AFTER_MS = 1000;
/** How long the sentence stays in the page before it is taken away again. */
export const ANNOUNCE_FOR_MS = 6000;

/** The sentence read aloud when the chain starts doing something else. `q` is the fraction folded now, 0 to 1. */
export function announcementFor(phase: ProteinPhase, q: number): string {
  // Nothing is measured when nothing runs: only the word.
  if (phase === 'error') return foldWording.phase.error;
  return fillWording(foldWording.readout.announce, { phase: foldWording.phase[phase], percent: Math.round(q * 100) });
}

export function FoldReadout(): JSX.Element | null {
  // Rounded in the selectors: the part redraws only when a shown digit changes
  // (the stage writes new values about ten times a second).
  const percent = useProteinStore((s) => Math.round(s.q * 100));
  const rmsd = useProteinStore((s) => s.rmsd.toFixed(1));
  const phase = useProteinStore((s) => s.phase);
  // The 3D code itself did not arrive (ProteinStage says so in a sentence): nothing runs, so no "Loading".
  const failed = useProteinStore((s) => s.capability === 'none');
  const measured = phase !== 'loading' && phase !== 'error' && !failed;
  // A browser without WebGL shows a drawing, not a simulation: there is nothing to measure.
  const drawingOnly = useProteinStore((s) => s.capability === 'static');

  // One polite sentence when the chain starts doing something else. Not on the
  // first render. It is said a moment after the change, so that the percentage
  // in it is the one on screen (at the instant of the change the old protein's
  // number is still in the store), and taken away again after a few seconds, so
  // that someone reading the page later does not find a sentence that is no longer true.
  const [announcement, setAnnouncement] = useState('');
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (phase === lastPhase.current) return undefined;
    lastPhase.current = phase;
    setAnnouncement('');
    if (QUIET_PHASES.includes(phase)) return undefined;
    let clear = 0;
    const say = window.setTimeout(() => {
      setAnnouncement(announcementFor(phase, proteinStore.getState().q));
      clear = window.setTimeout(() => setAnnouncement(''), ANNOUNCE_FOR_MS);
    }, ANNOUNCE_AFTER_MS);
    return () => {
      window.clearTimeout(say);
      window.clearTimeout(clear);
    };
  }, [phase]);

  if (drawingOnly) return null;

  return (
    <div className="fold-readout" role="group" aria-label={foldWording.readout.label}>
      <p className="fold-readout__percent" id={FOLD_PERCENT_ID} aria-live="off" data-testid="percent">
        {fillWording(foldWording.readout.percentFolded, { percent: measured ? percent : foldWording.readout.none })}
      </p>
      <p className="fold-readout__rmsd" aria-live="off" data-testid="rmsd">
        {fillWording(foldWording.readout.rmsd, { value: measured ? rmsd.padStart(4, FIGURE_SPACE) : foldWording.readout.none })}
      </p>
      <Sparkline />
      <p className="fold-readout__phase" id={FOLD_PHASE_ID} aria-live="off" data-testid="phase">
        {failed ? foldWording.phase.error : foldWording.phase[phase]}
      </p>
      <p className="fold-readout__announcer" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
