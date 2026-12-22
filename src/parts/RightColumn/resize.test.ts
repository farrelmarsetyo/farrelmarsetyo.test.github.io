import { describe, expect, it } from 'vitest';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN } from '../../state/storage';
import { clampWidth, draggedWidth, shownWidth, widthForKey, widthLimits } from './resize';

describe('how wide the content column may be', () => {
  it('uses the general limits while the window is unknown (server, first render)', () => {
    expect(widthLimits(null, 300)).toEqual({ min: CONTENT_WIDTH_MIN, max: CONTENT_WIDTH_MAX });
  });
  it('never takes more than 45% of the window', () => {
    expect(widthLimits(1280, 220).max).toBe(576);
  });
  it('leaves the protein at least 320px', () => {
    // 1100 - 300 (menu) - 320 (protein) = 480, less than 45% of 1100 (495).
    expect(widthLimits(1100, 300).max).toBe(480);
  });
  it('stops at the largest allowed width on a big screen', () => {
    expect(widthLimits(2560, 300).max).toBe(CONTENT_WIDTH_MAX);
  });
  it('never drops below the smallest width', () => {
    expect(widthLimits(800, 420)).toEqual({ min: CONTENT_WIDTH_MIN, max: CONTENT_WIDTH_MIN });
  });
  it('clamps and rounds', () => {
    const limits = { min: 280, max: 480 };
    expect(clampWidth(100, limits)).toBe(280);
    expect(clampWidth(999, limits)).toBe(480);
    expect(clampWidth(333.6, limits)).toBe(334);
  });
});

describe('the width that is really on screen', () => {
  it('is the chosen width when there is room', () => {
    expect(shownWidth(400, 1440, 300)).toBe(400);
    expect(shownWidth(330, null, 300)).toBe(330);
  });
  it('is held back when the protein would get less than 320px', () => {
    expect(shownWidth(600, 1100, 300)).toBe(480);
  });
  it('may be over 45% of the window when it was chosen in a bigger one', () => {
    expect(shownWidth(600, 1280, 300)).toBe(600);
    expect(widthLimits(1280, 300).max).toBe(576);
  });
  it('never drops below the smallest width', () => {
    expect(shownWidth(600, 700, 300)).toBe(280);
  });
});

describe('dragging the edge', () => {
  const limits = { min: 280, max: 600 };
  it('content on the right: dragging left makes it wider', () => {
    expect(draggedWidth(330, -70, 'left', limits)).toBe(400);
    expect(draggedWidth(330, 30, 'left', limits)).toBe(300);
  });
  it('content on the left (menu-side: right): dragging right makes it wider', () => {
    expect(draggedWidth(330, 70, 'right', limits)).toBe(400);
    expect(draggedWidth(330, -30, 'right', limits)).toBe(300);
  });
  it('stops at the limits', () => {
    expect(draggedWidth(330, -900, 'left', limits)).toBe(600);
    expect(draggedWidth(330, 900, 'left', limits)).toBe(280);
  });
});

describe('the keyboard on the edge', () => {
  const limits = { min: 280, max: 600 };
  it('arrows move the edge the way they point', () => {
    expect(widthForKey('ArrowLeft', false, 330, 'left', limits)).toEqual({ kind: 'width', width: 346 });
    expect(widthForKey('ArrowRight', false, 330, 'left', limits)).toEqual({ kind: 'width', width: 314 });
    expect(widthForKey('ArrowRight', false, 330, 'right', limits)).toEqual({ kind: 'width', width: 346 });
    expect(widthForKey('ArrowLeft', false, 330, 'right', limits)).toEqual({ kind: 'width', width: 314 });
  });
  it('Shift takes bigger steps', () => {
    expect(widthForKey('ArrowLeft', true, 330, 'left', limits)).toEqual({ kind: 'width', width: 394 });
  });
  it('stops at the limits', () => {
    expect(widthForKey('ArrowRight', true, 300, 'left', limits)).toEqual({ kind: 'width', width: 280 });
    expect(widthForKey('ArrowLeft', true, 590, 'left', limits)).toEqual({ kind: 'width', width: 600 });
  });
  it('Home is the narrowest, End the widest, Enter the width from settings.yml', () => {
    expect(widthForKey('Home', false, 330, 'left', limits)).toEqual({ kind: 'width', width: 280 });
    expect(widthForKey('End', false, 330, 'left', limits)).toEqual({ kind: 'width', width: 600 });
    expect(widthForKey('Enter', false, 330, 'left', limits)).toEqual({ kind: 'reset' });
  });
  it('leaves other keys alone', () => {
    expect(widthForKey('Tab', false, 330, 'left', limits)).toBeNull();
    expect(widthForKey('a', false, 330, 'left', limits)).toBeNull();
  });
});
