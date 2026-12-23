import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProteinPicker } from './ProteinPicker';

describe('ProteinPicker on the server', () => {
  it('renders without a browser as a closed list button naming the protein', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(ProteinPicker));
    expect(html).toMatch(/<button[^>]*aria-haspopup="listbox"/);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Villin headpiece 1YRF, 35 residues. Choose a protein"');
    expect(html).toContain('>Villin headpiece<');
    expect(html).toContain('>1YRF<');
    // The words on the button, read as text, are the start of its spoken name (voice control looks for them).
    const shown = /<button[^>]*>(.*?)<\/button>/.exec(html)![1].replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '');
    expect(shown).toBe('Villin headpiece 1YRF');
    expect('Villin headpiece 1YRF, 35 residues. Choose a protein'.startsWith(shown)).toBe(true);
    // Closed: no list in the page.
    expect(html).not.toContain('role="listbox"');
    expect(html).toContain('protein-picker--up');
  });

  it('has a short form for the bottom bar, with the same full name for screen readers', () => {
    const html = renderToString(createElement(ProteinPicker, { compact: true, placement: 'down' }));
    expect(html).toContain('protein-picker--compact');
    expect(html).toContain('protein-picker--down');
    expect(html).toContain('>1YRF<');
    expect(html).not.toContain('>Villin headpiece<');
    expect(html).toContain('aria-label="Villin headpiece 1YRF, 35 residues. Choose a protein"');
  });
});
