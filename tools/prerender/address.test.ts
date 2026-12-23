import { describe, expect, it } from 'vitest';
import { ADDRESS_VARIABLE, addressMismatch, BASE_PATH_VARIABLE, basePathFrom, cleanAddress, decideAddress, fileUrl, pageUrl, WITHOUT_ADDRESS } from './address.ts';

describe('the base path (the folder the site is served under)', () => {
  it('is "/" on your own computer, where nothing is set', () => {
    expect(basePathFrom({})).toEqual({ base: '/', problem: null });
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: '' })).toEqual({ base: '/', problem: null });
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: '/' })).toEqual({ base: '/', problem: null });
  });

  it('takes what GitHub Pages reports: "" for name.github.io, "/some-repo" for a repository', () => {
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: '/some-repo' }).base).toBe('/some-repo/');
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: 'some-repo/' }).base).toBe('/some-repo/');
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: '//a//b/' }).base).toBe('/a/b/');
    expect(basePathFrom({ [BASE_PATH_VARIABLE]: '/My_Site.v2' }).base).toBe('/My_Site.v2/');
  });

  it('falls back to "/" with a plain message for something that is not a folder', () => {
    for (const bad of ['https://example.github.io/repo', '/a b', '/../secrets', '/repo?x=1', '/repo#top']) {
      const result = basePathFrom({ [BASE_PATH_VARIABLE]: bad });
      expect(result.base).toBe('/');
      expect(result.problem).toContain(BASE_PATH_VARIABLE);
      expect(result.problem).toContain(bad);
    }
  });
});

describe("the site's full address", () => {
  it('reads a web address and drops the slash at the end', () => {
    expect(cleanAddress('https://name.github.io/')).toBe('https://name.github.io');
    expect(cleanAddress(' https://name.github.io/some-repo// ')).toBe('https://name.github.io/some-repo');
    expect(cleanAddress('http://www.example.com')).toBe('http://www.example.com');
    expect(cleanAddress('name.github.io')).toBeNull();
    expect(cleanAddress('TODO')).toBeNull();
    expect(cleanAddress('')).toBeNull();
    expect(cleanAddress(null)).toBeNull();
    expect(cleanAddress(undefined)).toBeNull();
  });

  it('uses "site-address" from settings.yml when it is filled in', () => {
    const decided = decideAddress('https://farrel.example', { [ADDRESS_VARIABLE]: 'https://farrel.example' });
    expect(decided).toEqual({ address: 'https://farrel.example', from: 'settings', notes: [] });
    expect(decideAddress('https://farrel.example/', {})).toEqual({ address: 'https://farrel.example', from: 'settings', notes: [] });
  });

  it('otherwise uses what the publishing workflow reports', () => {
    expect(decideAddress(null, { [ADDRESS_VARIABLE]: 'https://name.github.io/some-repo' })).toEqual({
      address: 'https://name.github.io/some-repo',
      from: 'workflow',
      notes: [],
    });
  });

  it('says so when settings.yml and GitHub disagree, and keeps what Farrel wrote', () => {
    const decided = decideAddress('https://old.example', { [ADDRESS_VARIABLE]: 'https://name.github.io/some-repo' });
    expect(decided.address).toBe('https://old.example');
    expect(decided.notes).toHaveLength(1);
    expect(decided.notes[0]).toContain('https://old.example');
    expect(decided.notes[0]).toContain('https://name.github.io/some-repo');
    expect(decided.notes[0]).toContain('site-address');
  });

  it('uses GitHub\'s address when settings.yml names the same website but the wrong folder', () => {
    // The example in settings.yml is https://yourname.github.io; a site in a repository is one folder further in.
    const decided = decideAddress('https://name.github.io', { [ADDRESS_VARIABLE]: 'https://name.github.io/some-repo' });
    expect(decided.address).toBe('https://name.github.io/some-repo');
    expect(decided.from).toBe('workflow');
    expect(decided.notes).toHaveLength(1);
    expect(decided.notes[0]).toContain('the same website, another folder');
    const mismatch = addressMismatch('https://name.github.io/', 'https://name.github.io/some-repo');
    expect(mismatch?.use).toBe('workflow');
    expect(mismatch?.text).toContain('change "site-address" to https://name.github.io/some-repo, or write TODO there');
    // Another website (a domain of his own): what is written is used, and the warning says what is at stake.
    expect(addressMismatch('https://farrel.example', 'https://name.github.io/some-repo')?.use).toBe('settings');
    // Nothing to say when they agree, or when one is not known.
    expect(addressMismatch('https://name.github.io/some-repo/', 'https://NAME.github.io/some-repo')).toBeNull();
    expect(addressMismatch(null, 'https://name.github.io')).toBeNull();
    expect(addressMismatch('https://name.github.io', undefined)).toBeNull();
  });

  it('builds without an address and names what is left out', () => {
    for (const env of [{}, { [ADDRESS_VARIABLE]: '' }, { [ADDRESS_VARIABLE]: 'not an address' }]) {
      const decided = decideAddress(null, env);
      expect(decided.address).toBeNull();
      expect(decided.from).toBeNull();
      expect(decided.notes.join(' ')).toContain(WITHOUT_ADDRESS);
      expect(decided.notes.join(' ')).toContain('site-address');
    }
  });

  it('makes full addresses of pages and files, at the top of a domain and in a folder', () => {
    expect(pageUrl('https://name.github.io', '/')).toBe('https://name.github.io/');
    expect(pageUrl('https://name.github.io/some-repo', '/igem/igem-2025/')).toBe('https://name.github.io/some-repo/igem/igem-2025/');
    expect(fileUrl('https://name.github.io', '/', '/img/a-640.webp')).toBe('https://name.github.io/img/a-640.webp');
    expect(fileUrl('https://name.github.io/some-repo', '/some-repo/', '/some-repo/og/site.png')).toBe('https://name.github.io/some-repo/og/site.png');
    // A custom domain in settings.yml while the files were built for a folder: the folder is not doubled.
    expect(fileUrl('https://farrel.example', '/some-repo/', '/some-repo/og/site.png')).toBe('https://farrel.example/og/site.png');
  });
});
