// FoldControls: the controls of the folding protein. Choose the protein, set
// the heat, unfold or fold again, pause, reset the view, start "Fold it
// yourself", and open "About this simulation".
// It comes in two shapes:
//   variant="panel"  a block about 330px wide for the bottom of the right column
//   variant="bar"    one row of large buttons for the bottom of a phone screen;
//                    the heat slider and the less used buttons are behind "More"
// Safe to change: sizes and spacing in FoldControls.css. The wording is in
// src/protein/foldWording.ts.
// Do not: make the protein do things from here directly. Every button calls a
// command of src/state/proteinStore.ts, the same commands the command palette uses.
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX } from 'react';
import { fillWording, foldWording } from '../../protein/foldWording';
import { proteinCommands } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import { AboutSimulation } from '../AboutSimulation/AboutSimulation';
import { ChallengePanel } from '../ChallengePanel/ChallengePanel';
import { ProteinPicker } from '../ProteinPicker/ProteinPicker';
import './FoldControls.css';

export interface FoldControlsProps {
  variant: 'panel' | 'bar';
}

interface ControlState {
  /** No live simulation: no WebGL, the 3D code failed, or the simulation could not start. */
  inert: boolean;
  /** "Fold it yourself" is running: unfolding, refolding and the temperature are the game's. */
  playing: boolean;
}

function useControlState(): ControlState {
  const inert = useProteinStore((s) => s.capability === 'static' || s.capability === 'none' || s.phase === 'error');
  const playing = useProteinStore((s) => s.challenge.active);
  return { inert, playing };
}

function HeatSlider({ disabled }: { disabled: boolean }): JSX.Element {
  const heat = useProteinStore((s) => Math.round(s.heat));
  const id = useId();
  return (
    <div className="fold-controls__heat">
      <label className="fold-controls__label" htmlFor={id}>
        {foldWording.controls.heat}
      </label>
      <div className="fold-controls__slider">
        <span className="fold-controls__end" aria-hidden="true">
          {foldWording.controls.heatCold}
        </span>
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={heat}
          disabled={disabled}
          aria-valuetext={fillWording(foldWording.controls.heatValue, { value: heat })}
          onChange={(event) => proteinCommands.setHeat(Number(event.currentTarget.value))}
        />
        <span className="fold-controls__end" aria-hidden="true">
          {foldWording.controls.heatHot}
        </span>
      </div>
    </div>
  );
}

/** Unfold, or "Fold again" once the chain is open. */
function UnfoldButton({ disabled }: { disabled: boolean }): JSX.Element {
  const open = useProteinStore((s) => s.phase === 'unfolded' || s.phase === 'unfolding');
  return (
    <button className="fold-controls__button" type="button" disabled={disabled} onClick={open ? proteinCommands.refold : proteinCommands.unfold}>
      {open ? foldWording.controls.refold : foldWording.controls.unfold}
    </button>
  );
}

function PauseButton({ disabled }: { disabled: boolean }): JSX.Element {
  const paused = useProteinStore((s) => s.paused);
  const idle = useProteinStore((s) => s.phase === 'still' || s.phase === 'loading');
  return (
    // The words change with the state ("Pause" / "Resume"), so the button is not also announced as "pressed".
    <button className="fold-controls__button" type="button" data-on={paused} disabled={disabled || idle} onClick={proteinCommands.togglePause}>
      {paused ? foldWording.controls.resume : foldWording.controls.pause}
    </button>
  );
}

function ResetViewButton({ disabled }: { disabled: boolean }): JSX.Element {
  return (
    <button className="fold-controls__button" type="button" disabled={disabled} onClick={proteinCommands.resetView}>
      {foldWording.controls.resetView}
    </button>
  );
}

function Panel(): JSX.Element {
  const { inert, playing } = useControlState();
  return (
    <section className="fold-controls fold-controls--panel" aria-label={foldWording.controls.label}>
      <div className="fold-controls__field">
        <span className="fold-controls__label">{foldWording.controls.protein}</span>
        <ProteinPicker />
      </div>
      <HeatSlider disabled={inert || playing} />
      <div className="fold-controls__buttons">
        <UnfoldButton disabled={inert || playing} />
        <PauseButton disabled={inert} />
        <ResetViewButton disabled={inert} />
      </div>
      <ChallengePanel variant="panel" disabled={inert} />
      <AboutSimulation />
    </section>
  );
}

function Bar(): JSX.Element {
  const { inert, playing } = useControlState();
  const [moreOpen, setMoreOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreId = useId();

  // When a game ends, its Stop button disappears from under the keyboard: move on to "More".
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (wasPlaying.current && !playing && document.activeElement === document.body) moreRef.current?.focus();
    wasPlaying.current = playing;
  }, [playing]);

  // A press outside the pop-up closes it.
  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [moreOpen]);

  return (
    <section
      className="fold-controls fold-controls--bar"
      ref={rootRef}
      aria-label={foldWording.controls.label}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && moreOpen) {
          setMoreOpen(false);
          moreRef.current?.focus();
        }
      }}
    >
      <ChallengePanel variant="strip" />
      {moreOpen ? (
        <div className="fold-controls__more" id={moreId} role="group" aria-label={foldWording.controls.moreLabel}>
          <HeatSlider disabled={inert || playing} />
          <div className="fold-controls__buttons">
            <ResetViewButton disabled={inert} />
            <button
              className="fold-controls__button"
              type="button"
              disabled={inert}
              onClick={() => {
                proteinCommands.startChallenge();
                setMoreOpen(false);
                moreRef.current?.focus();
              }}
            >
              {foldWording.challenge.start}
            </button>
          </div>
          <AboutSimulation />
        </div>
      ) : null}
      <div className="fold-controls__row">
        {/* Only one pop-up at a time: the list of proteins would open over the "More" controls. */}
        <ProteinPicker compact onOpen={() => setMoreOpen(false)} />
        <UnfoldButton disabled={inert || playing} />
        <PauseButton disabled={inert} />
        <button
          className="fold-controls__button"
          type="button"
          ref={moreRef}
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? moreId : undefined}
          onClick={() => setMoreOpen((open) => !open)}
        >
          {foldWording.controls.more}
        </button>
      </div>
    </section>
  );
}

export function FoldControls({ variant }: FoldControlsProps): JSX.Element {
  return variant === 'bar' ? <Bar /> : <Panel />;
}
