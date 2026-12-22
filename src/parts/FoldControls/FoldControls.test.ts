import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { foldWording } from '../../protein/foldWording';
import { FoldControls } from './FoldControls';

const words = foldWording.controls;

describe('FoldControls on the server', () => {
  it('renders the panel without a browser, with every control', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(FoldControls, { variant: 'panel' }));
    expect(html).toContain(`aria-label="${words.label}"`);
    expect(html).toContain('fold-controls--panel');
    // Heat: a real slider, 0 to 100, with a label and its two ends named.
    expect(html).toMatch(/<label[^>]*for="([^"]+)"[^>]*>Heat<\/label>/);
    expect(html).toMatch(/<input[^>]*type="range"/);
    expect(html).toMatch(/<input[^>]*min="0"[^>]*max="100"/);
    expect(html).toContain(`>${words.heatCold}<`);
    expect(html).toContain(`>${words.heatHot}<`);
    // Real buttons.
    for (const label of [words.unfold, words.pause, words.resetView, foldWording.challenge.start, foldWording.about.title]) {
      expect(html).toMatch(new RegExp(`<button[^>]*>${label}</button>`));
    }
    expect(html).toMatch(/<button[^>]*data-on="false"[^>]*>Pause<\/button>/);
    expect(html).not.toContain('aria-pressed');
    // The protein picker, showing the default protein.
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('Villin headpiece');
  });

  it('renders the bar: four buttons in a row, the rest behind "More"', () => {
    const html = renderToString(createElement(FoldControls, { variant: 'bar' }));
    expect(html).toContain('fold-controls--bar');
    for (const label of [words.unfold, words.pause, words.more]) expect(html).toMatch(new RegExp(`<button[^>]*>${label}</button>`));
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>More<\/button>/);
    expect(html).toContain('1YRF');
    // Closed: the slider and the less used buttons are not there yet.
    expect(html).not.toContain('type="range"');
    expect(html).not.toContain(words.resetView);
  });

  it('gives the heat slider and its label matching ids, different in each copy', () => {
    const html = renderToString(createElement('div', null, createElement(FoldControls, { variant: 'panel' }), createElement(FoldControls, { variant: 'panel' })));
    const labels = [...html.matchAll(/<label[^>]*for="([^"]+)"/g)].map((m) => m[1]);
    const inputs = [...html.matchAll(/<input[^>]*id="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toHaveLength(2);
    expect(inputs).toEqual(labels);
    expect(labels[0]).not.toBe(labels[1]);
  });
});
