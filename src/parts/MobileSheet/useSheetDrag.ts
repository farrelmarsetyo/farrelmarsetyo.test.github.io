/**
 * useSheetDrag: pulling the phone sheet down by its top strip puts it away.
 * The sheet follows the finger; letting go after a flick or a long pull
 * closes it, otherwise it goes back up. Never needed: the Close buttons,
 * Escape and a tap on the protein do the same.
 * Farrel: you do not need to open this file. How far or how fast a pull must
 * be is set in sheetLogic.ts (CLOSE_SHARE, FLICK_VELOCITY).
 */
import { useEffect } from 'react';
import type { RefObject } from 'react';
import { DRAG_START, dragOffset, dragOutcome } from './sheetLogic';

interface Sample {
  y: number;
  time: number;
}

export function useSheetDrag(handle: RefObject<HTMLElement | null>, sheet: RefObject<HTMLElement | null>, active: boolean, onClose: () => void): void {
  useEffect(() => {
    const grip = handle.current;
    const panel = sheet.current;
    if (!active || !grip || !panel) return undefined;

    let pointer: number | null = null;
    let startY = 0;
    let dragging = false;
    let samples: Sample[] = [];
    /** The press that ends a pull must not also press the button under the finger. */
    let swallowClick = false;

    const release = (): void => {
      panel.removeAttribute('data-dragging');
      panel.style.removeProperty('transform');
    };

    const onDown = (event: PointerEvent): void => {
      if (pointer !== null || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
      pointer = event.pointerId;
      startY = event.clientY;
      dragging = false;
      swallowClick = false;
      samples = [{ y: event.clientY, time: event.timeStamp }];
    };

    const onMove = (event: PointerEvent): void => {
      if (event.pointerId !== pointer) return;
      const pulled = event.clientY - startY;
      if (!dragging) {
        if (Math.abs(pulled) < DRAG_START) return;
        dragging = true;
        // From here on every move comes to the strip, also when the finger leaves it.
        try {
          grip.setPointerCapture(event.pointerId);
        } catch {
          /* the pointer is already gone */
        }
        panel.setAttribute('data-dragging', '');
      }
      samples.push({ y: event.clientY, time: event.timeStamp });
      if (samples.length > 5) samples.shift();
      panel.style.transform = `translateY(${dragOffset(pulled)}px)`;
    };

    const finish = (event: PointerEvent, cancelled: boolean): void => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      if (!dragging) return;
      dragging = false;
      swallowClick = !cancelled;
      const first = samples[0];
      const last = samples[samples.length - 1];
      const elapsed = first && last ? last.time - first.time : 0;
      const velocity = first && last && elapsed > 0 ? (last.y - first.y) / elapsed : 0;
      const distance = event.clientY - startY;
      // Without the inline position the sheet moves, from where the finger left it, to where CSS says it belongs.
      release();
      if (!cancelled && dragOutcome({ distance, velocity, height: panel.getBoundingClientRect().height }) === 'close') onClose();
      // A press that never becomes a click (released off the button) must not swallow the next real one.
      setTimeout(() => {
        swallowClick = false;
      }, 0);
    };

    const onUp = (event: PointerEvent): void => finish(event, false);
    const onCancel = (event: PointerEvent): void => finish(event, true);
    const onClick = (event: MouseEvent): void => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    };

    grip.addEventListener('pointerdown', onDown);
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onUp);
    grip.addEventListener('pointercancel', onCancel);
    grip.addEventListener('click', onClick, true);
    return () => {
      grip.removeEventListener('pointerdown', onDown);
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onUp);
      grip.removeEventListener('pointercancel', onCancel);
      grip.removeEventListener('click', onClick, true);
      release();
    };
  }, [active, handle, sheet, onClose]);
}
