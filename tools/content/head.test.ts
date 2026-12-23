import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN, STORAGE_KEYS } from '../../src/state/storage.ts';
import { DEFAULT_SETTINGS, SETTING_RANGES } from './defaults.ts';
import { FONTS, siteFont } from './fonts.ts';
import { DESCRIPTION_MAX, HEAD_MARKER, PAGE_HEAD_END, PAGE_HEAD_START, clipText, cssVariables, headScript, replacePageHead, siteDescription, siteHead, textSizeCss } from './head.ts';
import { iconAsset, iconFileName, iconSvg } from './icon.ts';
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
    // Still a very small script. (It was under 700 characters before it also measured the scrollbar.)
    expect(script.length).toBeLessThan(1100);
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

  it('tells the columns how wide a scrollbar is before the first paint, so their text does not re-wrap when the site starts', async () => {
    const { site } = await loadTestSite();
    const script = headScript(site.settings);
    const run = (scrollbar: number): Record<string, string> => {
      const style: Record<string, string> = {};
      const probes: { style: { cssText: string } }[] = [];
      const html = {
        setAttribute: () => undefined,
        style: { setProperty: (name: string, value: string) => void (style[name] = value) },
        appendChild: (node: { style: { cssText: string } }) => void probes.push(node),
        removeChild: (node: { style: { cssText: string } }) => void probes.splice(probes.indexOf(node), 1),
      };
      const document = { documentElement: html, createElement: () => ({ style: { cssText: '' }, offsetWidth: 50, clientWidth: 50 - scrollbar }) };
      const matchMedia = () => ({ matches: false });
      new Function('document', 'localStorage', 'matchMedia', 'window', script)(document, { getItem: () => null }, matchMedia, { matchMedia });
      // The test box is taken out again.
      expect(probes).toEqual([]);
      return style;
    };
    // Windows and Linux: the same two variables the columns set once the site runs (LeftColumn.css, RightColumn.css).
    expect(run(10)).toEqual({ '--menu-gutter': '10px', '--content-scrollbar': '10px' });
    // A Mac or a phone, where the scrollbar lies over the text: nothing is set.
    expect(run(0)).toEqual({});
    // The box is measured with the thin scrollbar the columns use.
    expect(script).toContain('overflow-y:auto;scrollbar-gutter:stable;scrollbar-width:thin');
    const left = readFileSync(resolve(ROOT, 'src/parts/LeftColumn/LeftColumn.css'), 'utf8');
    const right = readFileSync(resolve(ROOT, 'src/parts/RightColumn/RightColumn.css'), 'utf8');
    expect(left).toContain('var(--menu-gutter, 0px)');
    expect(right).toContain('var(--content-scrollbar, 0px)');
  });

  it('gives the browser tab an icon in the accent colour, linked from the site\'s own folder', async () => {
    const { site, dir } = await loadTestSite();
    const svg = iconSvg(site.settings);
    expect(svg).toContain(`fill="${site.settings.colours.light.accent}"`);
    expect(svg).toContain(`stroke="${site.settings.colours.light.background}"`);
    // One bead per residue, like the protein: a short chain of beads.
    expect(svg.match(/<circle /g)?.length).toBeGreaterThanOrEqual(4);
    const head = siteHead(site, siteFont(site.settings.font, ROOT, '/some-repo/'), '/some-repo/');
    expect(head).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
    // Nothing in the data address ends the attribute or starts a tag.
    const data = /href="(data:image\/svg\+xml,[^"]*)"/.exec(head)?.[1] ?? '';
    expect(data).not.toMatch(/[<>#]/);
    expect(decodeURIComponent(data.slice('data:image/svg+xml,'.length)).replace(/'/g, '"')).toBe(svg);
    // The picture file sits under the site's base path, so it is found at https://name.github.io/some-repo/ too.
    const file = iconFileName(site.settings);
    expect(head).toContain(`<link rel="icon" type="image/png" sizes="180x180" href="/some-repo/${file}" />`);
    expect(head).toContain(`<link rel="apple-touch-icon" href="/some-repo/${file}" />`);
    // Another accent, another file name: browsers do not keep showing the old icon.
    const red = { colours: { ...site.settings.colours, light: { ...site.settings.colours.light, accent: '#b3261e' } } };
    expect(iconFileName(red)).not.toBe(file);
    // The picture itself: a square PNG.
    const asset = await iconAsset(site.settings, resolve(dir, '.icon-cache'));
    expect(asset.to).toBe(file);
    const picture = readFileSync(asset.from);
    expect(picture.subarray(1, 4).toString()).toBe('PNG');
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([180, 180]);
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
    const head = siteHead({ settings: { ...site.settings, name: 'A <b> & "C"', bio: 'See [my lab](https://example.org) for *more*.' } }, font, '/');
    expect(head).toContain('<title>A &lt;b&gt; &amp; &quot;C&quot;</title>');
    expect(head).toContain('<meta name="description" content="A tagline. See my lab for more." />');
    expect(head).toContain('<link rel="preload" href="/fonts/commit-mono-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />');
    expect(head).toContain('<style id="site-variables">');
    expect(head).toContain('<script>(function(){');
    expect(HEAD_MARKER).toBe('<!--site:head-->');
  });

  it('marks title and description as the part that differs from page to page', async () => {
    const { site } = await loadTestSite();
    const head = siteHead(site, siteFont(site.settings.font, ROOT, '/'), '/');
    const block = head.slice(head.indexOf(PAGE_HEAD_START), head.indexOf(PAGE_HEAD_END) + PAGE_HEAD_END.length);
    expect(block).toContain('<title>Test Person</title>');
    expect(block).toContain('<meta name="description" content="A tagline. A short bio." />');
    // Colours, typeface and the script that applies the remembered theme are the same on every page.
    expect(block).not.toContain('<style');
    expect(block).not.toContain('<script');
    const replaced = replacePageHead(`<head>${head}</head>`, '<title>Other</title>') ?? '';
    expect(replaced).toContain('<head><title>Other</title>\n');
    expect(replaced).not.toContain('Test Person');
    expect(replaced).toContain('<style id="site-variables">');
    expect(replaced).toContain('<script>(function(){');
    expect(replacePageHead('<head></head>', '<title>Other</title>')).toBeNull();
  });

  it('reads a tagline with or without a full stop', () => {
    expect(siteDescription({ tagline: 'A tagline.', bio: 'A bio.' })).toBe('A tagline. A bio.');
    expect(siteDescription({ tagline: 'A tagline', bio: '' })).toBe('A tagline');
    expect(siteDescription({ tagline: '', bio: 'A bio.' })).toBe('A bio.');
  });

  it('shortens any long text at a sentence, or else at a word', () => {
    expect(clipText('Short.')).toBe('Short.');
    expect(clipText('  spread   over\n lines ')).toBe('spread over lines');
    const words = clipText('word '.repeat(200));
    expect(words.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(words.endsWith('word…')).toBe(true);
    const sentences = clipText(`${'A sentence that is fairly long, about nothing. '.repeat(30)}`, 160);
    expect(sentences.length).toBeLessThanOrEqual(160);
    expect(sentences.endsWith('nothing.')).toBe(true);
    const unbroken = clipText('x'.repeat(500), 100);
    expect([...unbroken].length).toBe(100);
    expect(unbroken.endsWith('…')).toBe(true);
  });

  it('shortens a long bio at the end of a sentence', () => {
    const bio = `${'This is one sentence of the bio. '.repeat(20)}`.trim();
    const text = siteDescription({ tagline: '', bio });
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text.endsWith('.')).toBe(true);
    expect(siteDescription({ tagline: '', bio: '' })).toBe('');
  });
});
