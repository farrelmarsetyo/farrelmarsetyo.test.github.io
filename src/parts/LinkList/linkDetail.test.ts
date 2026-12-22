import { describe, expect, it } from 'vitest';
import type { SiteLink } from '../../content/types';
import { linkDetail } from './linkDetail';

const web = (address: string): SiteLink => ({ name: 'x', address, href: address, kind: 'web' });

describe('the grey text next to a link', () => {
  it('shows a website without https, www and the last slash', () => {
    expect(linkDetail(web('https://www.linkedin.com/in/example/'))).toBe('linkedin.com/in/example');
    expect(linkDetail(web('https://github.com/example'))).toBe('github.com/example');
    expect(linkDetail(web('https://example.org/'))).toBe('example.org');
  });
  it('keeps the DOI of a doi.org link readable', () => {
    expect(linkDetail(web('https://doi.org/10.1000/abc.123'))).toBe('doi.org/10.1000/abc.123');
  });
  it('leaves out what comes after ? and #', () => {
    expect(linkDetail(web('https://scholar.google.com/citations?user=abc#top'))).toBe('scholar.google.com/citations');
  });
  it('shows an email address as it is', () => {
    expect(linkDetail({ name: 'Email', address: 'you@example.org', href: 'mailto:you@example.org', kind: 'email' })).toBe('you@example.org');
  });
  it('shows the name of a file', () => {
    expect(linkDetail({ name: 'CV', address: 'files/cv.pdf', href: '/base/files/cv.pdf', kind: 'file' })).toBe('cv.pdf');
  });
  it('falls back to what was typed when the address cannot be read', () => {
    expect(linkDetail({ name: 'x', address: 'not an address', href: 'not an address', kind: 'web' })).toBe('not an address');
  });
});
