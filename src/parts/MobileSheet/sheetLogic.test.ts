import { describe, expect, it } from 'vitest';
import { afterPop, dragOffset, dragOutcome, isMarked, opensContent, whatIsShown, withMark } from './sheetLogic';

describe('what the phone sheet shows', () => {
  it('follows the address until the visitor chooses', () => {
    // The start page: the protein, sheet away.
    expect(whatIsShown(true, null, 'menu')).toEqual({ open: false, tab: 'menu' });
    // A direct link to an item or a page: the sheet is up on the content, whatever half was stored.
    expect(whatIsShown(false, null, 'menu')).toEqual({ open: true, tab: 'content' });
  });

  it('follows the visitor once they opened or closed it', () => {
    expect(whatIsShown(true, true, 'menu')).toEqual({ open: true, tab: 'menu' });
    expect(whatIsShown(false, false, 'content')).toEqual({ open: false, tab: 'content' });
    expect(whatIsShown(false, true, 'menu')).toEqual({ open: true, tab: 'menu' });
  });
});

describe('pulling the sheet down', () => {
  it('moves with the finger downwards and hardly at all upwards', () => {
    expect(dragOffset(0)).toBe(0);
    expect(dragOffset(120)).toBe(120);
    expect(dragOffset(-30)).toBe(-5);
    expect(dragOffset(-600)).toBe(-12);
  });

  it('goes back up after a short, slow pull', () => {
    expect(dragOutcome({ distance: 30, velocity: 0.05, height: 600 })).toBe('stay');
    expect(dragOutcome({ distance: 0, velocity: 0, height: 600 })).toBe('stay');
    expect(dragOutcome({ distance: -20, velocity: -1, height: 600 })).toBe('stay');
  });

  it('closes after a long pull', () => {
    expect(dragOutcome({ distance: 200, velocity: 0, height: 600 })).toBe('close');
    // A low sheet (a phone on its side) still needs a real pull, not a twitch.
    expect(dragOutcome({ distance: 40, velocity: 0, height: 150 })).toBe('stay');
    expect(dragOutcome({ distance: 70, velocity: 0, height: 150 })).toBe('close');
  });

  it('closes after a quick flick down', () => {
    expect(dragOutcome({ distance: 24, velocity: 0.9, height: 600 })).toBe('close');
  });

  it('stays when the finger was moving back up at the end', () => {
    expect(dragOutcome({ distance: 300, velocity: -0.4, height: 600 })).toBe('stay');
  });
});

describe("the sheet's step in the browser's history", () => {
  it('is marked without losing what the router keeps there', () => {
    expect(isMarked(null)).toBe(false);
    expect(isMarked({ depth: 2 })).toBe(false);
    expect(isMarked('sheet')).toBe(false);
    const marked = withMark({ depth: 2 });
    expect(marked).toEqual({ depth: 2, sheet: true });
    expect(isMarked(marked)).toBe(true);
    expect(isMarked(withMark(null))).toBe(true);
  });

  it('decides what Back and Forward do to the sheet', () => {
    // Onto the step where the sheet was up.
    expect(afterPop(true, true)).toBe('open');
    expect(afterPop(true, false)).toBe('open');
    // Back from that step, same address: only the sheet goes.
    expect(afterPop(false, true)).toBe('close');
    // Another page: the Shell decides (it shows the page in the sheet).
    expect(afterPop(false, false)).toBe('leave');
  });
});

describe('a press on a link in the menu half', () => {
  const plain = { modified: false, leavesThePage: false, sameSite: true, knownPage: true };

  it('shows the content for a page of this site', () => {
    expect(opensContent(plain)).toBe(true);
  });

  it('leaves the menu showing for new tabs, other sites, files and modified clicks', () => {
    expect(opensContent({ ...plain, modified: true })).toBe(false);
    expect(opensContent({ ...plain, leavesThePage: true })).toBe(false);
    expect(opensContent({ ...plain, sameSite: false })).toBe(false);
    expect(opensContent({ ...plain, knownPage: false })).toBe(false);
  });
});
