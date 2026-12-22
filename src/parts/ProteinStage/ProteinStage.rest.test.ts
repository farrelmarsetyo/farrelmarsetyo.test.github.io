// The fold view while the molecule viewer has the middle: it must wait (no drawing, no simulation),
// keep its canvas where it is, and carry on afterwards. A stand-in stage records what it is told.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proteinStore } from '../../state/proteinStore';

const record = vi.hoisted(() => ({ calls: [] as string[], made: 0 }));

vi.mock('../../protein', () => ({
  FoldStage: class {
    capability = 'webgl';
    constructor() {
      record.made++;
    }
    mount(host: { name: string }): void {
      record.calls.push(`mount ${host.name}`);
    }
    hold(): void {
      record.calls.push('hold');
    }
    unmount(): void {
      record.calls.push('unmount');
    }
  },
}));

const { runFoldStageIn, removeFoldStageFrom } = await import('./ProteinStage');

const host = { name: 'host' } as unknown as HTMLElement;
const arrived = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the fold view and the Fold / View switch', () => {
  beforeEach(() => {
    record.calls.length = 0;
    proteinStore.reset();
  });

  it('is not started, and its 3D code not even fetched, when the site opens in View mode', async () => {
    proteinStore.setState({ mode: 'view' });
    expect(runFoldStageIn(host, 'description')).toBeUndefined();
    await arrived();
    expect(record.made).toBe(0);
    expect(record.calls).toEqual([]);
  });

  it('does nothing without an element to draw in', () => {
    expect(runFoldStageIn(null, 'description')).toBeUndefined();
    expect(record.made).toBe(0);
  });

  it('runs in Fold mode; waits, with its canvas left in place, while View mode is shown; carries on afterwards', async () => {
    const toView = runFoldStageIn(host, 'description');
    await arrived();
    expect(record.made).toBe(1);
    expect(record.calls).toEqual(['mount host']);

    // The visitor switches to View.
    proteinStore.setState({ mode: 'view' });
    toView?.();
    expect(record.calls).toEqual(['mount host', 'hold']);
    expect(runFoldStageIn(host, 'description')).toBeUndefined();
    await arrived();
    // Held, not taken off the page, and not started again behind the viewer.
    expect(record.calls).toEqual(['mount host', 'hold']);

    // …and back to Fold: the same stage, the same element. Nothing is made anew.
    proteinStore.setState({ mode: 'fold' });
    const again = runFoldStageIn(host, 'description');
    await arrived();
    expect(record.calls).toEqual(['mount host', 'hold', 'mount host']);
    expect(record.made).toBe(1);
    again?.();
  });

  it('does not start behind the viewer when View mode is chosen while the 3D code is still on its way', async () => {
    const toView = runFoldStageIn(host, 'description');
    toView?.();
    await arrived();
    expect(record.calls.filter((c) => c.startsWith('mount'))).toEqual([]);
  });

  it('takes the canvas out only when the part itself leaves the page', async () => {
    runFoldStageIn(host, 'description');
    await arrived();
    removeFoldStageFrom({ name: 'another' } as unknown as HTMLElement);
    expect(record.calls).not.toContain('unmount');
    removeFoldStageFrom(host);
    expect(record.calls).toContain('unmount');
  });
});
