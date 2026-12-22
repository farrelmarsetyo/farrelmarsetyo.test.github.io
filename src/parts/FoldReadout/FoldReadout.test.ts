import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { foldWording } from '../../content/foldWording';
import { FoldReadout } from './FoldReadout';

describe('FoldReadout on the server', () => {
  it('renders without a browser: labels, a dash for each number, the chart canvas', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(FoldReadout));
    expect(html).toContain(`aria-label="${foldWording.readout.label}"`);
    // Nothing measured yet (the protein is still loading).
    expect(html).toContain('–% folded');
    expect(html).toContain('RMSD – Å');
    expect(html).toContain(`>${foldWording.phase.loading}<`);
    expect(html).toMatch(/<canvas[^>]*aria-hidden="true"/);
  });

  it('does not read the numbers aloud; only the summary line is live, and it starts empty', () => {
    const html = renderToString(createElement(FoldReadout));
    expect(html.match(/aria-live="off"/g)).toHaveLength(3);
    expect(html.match(/aria-live="polite"/g)).toHaveLength(1);
    expect(html).toMatch(/<p[^>]*role="status"[^>]*><\/p>/);
  });
});
