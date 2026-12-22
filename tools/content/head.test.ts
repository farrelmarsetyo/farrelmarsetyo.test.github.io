import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN, STORAGE_KEYS } from '../../src/state/storage.ts';
import { DEFAULT_SETTINGS, SETTING_RANGES } from './defaults.ts';
import { FONTS, siteFont } from './fonts.ts';
import { HEAD_MARKER, cssVariables, headScript, siteDescription, siteHead, textSizeCss } from './head.ts';
import { loadTestSite } from './testSite.ts';

const ROOT = resolve(import.meta.dirname, '../..');

/** Runs the <head> script against a pretend browser and reports what it did to <html>. */
function runHeadScript(script: string, stored: Record<string, string>, deviceIsDark: boolean, storageBroken = false) {
  const attributes: Record<string, string> = {};
  const style: Record<string, string> = {};
  const document = {
    documentElement: {
      setAttribute: (name: string, value: string) => {
        attributes[name] = value;
      },
      style: {
        setProperty: (name: string, value: string) => {
          style[name] = value;
        },
      },
    },
  };
  const localStorage = {
    getItem: (key: string) => {
      if (storageBroken) throw new Error('blocked');
      return stored[key] ?? null;
    },
  };
  const matchMedia = (query: string) => ({ matches: query.includes('dark') && deviceIsDark });
  const window = { matchMedia };
  new Function('document', 'localStorage', 'matchMedia', 'window', script)(document, localStorage, matchMedia, window);
  return { theme: attributes['data-theme'], width: style['--content-width'] };
}

describe('the <head> of the page', () => {
  it('writes the nine shared variables from settings.yml, for light and for dark', async () => {
    const { site } = await loadTestSite();
    const font = siteFont(site.settings.font, ROOT, '/');
    const css = cssVariables(site.settings, font);
    const root = /:root\{([^}]*)\}/.exec(css)?.[1] ?? '';
    for (const name of ['--bg', '--text', '--muted', '--line', '--accent', '--menu-width', '--content-width', '--font', '--text-size']) {
      expect(root).toContain(`${name}:`);
    }
    expect(root).toContain('--bg:#ffffff');
    expect(root).toContain('--menu-width:300px');
    expect(root).toContain('--content-width:330px');
    // 15px for a browser at its usual 16px, and larger in proportion when the visitor has set larger text.
    expect(root).toContain('--text-size:0.9375rem');
    expect(textSizeCss(16)).toBe('1rem');
    expect(textSizeCss(14)).toBe('0.875rem');
    expect(root).toContain(`--content-width-min:${CONTENT_WIDTH_MIN}px`);
    expect(root).toContain('--font:"Commit Mono", ui-monospace');
    expect(root).toContain('color-scheme:light');
    expect(css).toContain(':root[data-theme="dark"]{--bg:#0f1413;');
    expect(css).toContain('color-scheme:dark');
    // "system": without JavaScript the device decides.
    expect(css).toContain('@media (prefers-color-scheme:dark){:root:not([data-theme]){--bg:#0f1413;');
  });

  it('follows the "theme" setting when JavaScript has not run', async () => {
    const { site } = await loadTestSite();
    const font = { stack: 'monospace', css: '' };
    const dark = cssVariables({ ...site.settings, theme: 'dark' }, font);
    expect(dark).toContain(':root:not([data-theme]){--bg:#0f1413;');
    expect(dark).not.toContain('@media');
    const light = cssVariables({ ...site.settings, theme: 'light' }, font);
    expect(light).not.toContain(':not([data-theme])');
  });

  it('bundles only the chosen typeface: regular and bold, woff2, shown at once with a fallback', () => {
    for (const id of Object.keys(FONTS) as (keyof typeof FONTS)[]) {
      const font = siteFont(id, ROOT, '/base/');
      expect(font.found).toBe(true);
      expect(font.stack.startsWith(`"${FONTS[id].family}", `)).toBe(true);
      expect(font.assets.length).toBeGreaterThanOrEqual(2);
      for (const asset of font.assets) {
        expect(asset.to).toMatch(new RegExp(`^fonts/${FONTS[id].folder}-latin(-ext)?-(400|700)-normal\\.woff2$`));
        expect(font.css).toContain(`url(/base/${asset.to}) format("woff2")`);
      }
      expect(font.css.match(/font-display:swap/g)?.length).toBe(font.assets.length);
      // No other typeface, no other weight, nothing from a font service.
      expect(font.css).not.toMatch(/https?:/);
      expect(font.preload).toEqual([`/base/fonts/${FONTS[id].folder}-latin-400-normal.woff2`]);
    }
  });

  it('falls back to the device typeface when the files are missing, without failing', () => {
    const font = siteFont('commit-mono', '/nowhere', '/');
    expect(font.found).toBe(false);
    expect(font.css).toBe('');
    expect(font.assets).toEqual([]);
    expect(font.stack).toContain('monospace');
  });

  it('applies the remembered theme and width before the first paint', async () => {
    const { site } = await loadTestSite();
    const script = headScript(site.settings);
    expect(script.length).toBeLessThan(700);
    // Nothing remembered: the setting ("system") follows the device.
    expect(runHeadScript(script, {}, false)).toEqual({ theme: 'light', width: undefined });
    expect(runHeadScript(script, {}, true)).toEqual({ theme: 'dark', width: undefined });
    // The visitor's choice wins over the device.
    expect(runHeadScript(script, { [STORAGE_KEYS.theme]: 'light' }, true).theme).toBe('light');
    expect(runHeadScript(script, { [STORAGE_KEYS.theme]: 'dark' }, false).theme).toBe('dark');
    expect(runHeadScript(script, { [STORAGE_KEYS.theme]: 'system' }, true).theme).toBe('dark');
    expect(runHeadScript(script, { [STORAGE_KEYS.theme]: 'purple' }, false).theme).toBe('light');
    // The width only when it is a number within the limits.
    expect(runHeadScript(script, { [STORAGE_KEYS.contentWidth]: '412' }, false).width).toBe('412px');
    expect(runHeadScript(script, { [STORAGE_KEYS.contentWidth]: '9999' }, false).width).toBeUndefined();
    expect(runHeadScript(script, { [STORAGE_KEYS.contentWidth]: 'wide' }, false).width).toBeUndefined();
    // A browser that blocks storage still gets a theme.
    expect(runHeadScript(script, {}, true, true)).toEqual({ theme: 'dark', width: undefined });
    // A site whose setting is "dark" starts dark whatever the device says.
    expect(runHeadScript(headScript({ theme: 'dark' }), {}, false).theme).toBe('dark');
  });

  it('keeps the drag limits of the content column equal to the limits of the setting', () => {
    expect([CONTENT_WIDTH_MIN, CONTENT_WIDTH_MAX]).toEqual([...SETTING_RANGES['content-width']]);
    expect(DEFAULT_SETTINGS['content-width']).toBeGreaterThanOrEqual(CONTENT_WIDTH_MIN);
    // The page takes the lower limit from the variable, not from a number of its own.
    const shell = readFileSync(resolve(ROOT, 'src/parts/Shell/Shell.css'), 'utf8');
    expect(shell).toContain('var(--content-width-min)');
    expect(shell).not.toContain(`${CONTENT_WIDTH_MIN}px`);
  });

  it('writes title and description from settings.yml, safely', async () => {
    const { site } = await loadTestSite();
    const font = siteFont(site.settings.font, ROOT, '/');
    const head = siteHead({ settings: { ...site.settings, name: 'A <b> & "C"', bio: 'See [my lab](https://example.org) for *more*.' } }, font);
    expect(head).toContain('<title>A &lt;b&gt; &amp; &quot;C&quot;</title>');
    expect(head).toContain('<meta name="description" content="A tagline. See my lab for more." />');
    expect(head).toContain('<link rel="preload" href="/fonts/commit-mono-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />');
    expect(head).toContain('<style id="site-variables">');
    expect(head).toContain('<script>(function(){');
    expect(HEAD_MARKER).toBe('<!--site:head-->');
  });

  it('shortens a long bio at the end of a sentence', () => {
    const bio = `${'This is one sentence of the bio. '.repeat(20)}`.trim();
    const text = siteDescription({ tagline: '', bio });
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text.endsWith('.')).toBe(true);
    expect(siteDescription({ tagline: '', bio: '' })).toBe('');
  });
});
