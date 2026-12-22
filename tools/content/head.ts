// Writes the part of the page's <head> that comes from my-site/settings.yml:
// the title, the description, the colours, widths, typeface and text size (as
// CSS variables), and a very small script that applies the visitor's
// remembered theme and column width before anything is drawn, so the page
// never flashes in the wrong colours.
//
// The CSS variables every part of the site uses:
//   --bg --text --muted --line --accent     colours (light or dark)
//   --menu-width --content-width            column widths
//   --font --text-size                      typeface and size of normal text
//
// How the theme is chosen: <html data-theme="light"> or "dark". The script
// sets it from the visitor's choice, or from "theme" in settings.yml; "system"
// follows the device. Without JavaScript the same happens through CSS alone.

import type { Palette, SiteContent, SiteSettings } from '../../src/content/types.ts';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN, STORAGE_KEYS } from '../../src/state/storage.ts';
import type { SiteFont } from './fonts.ts';

/** Where index.html wants the generated tags. */
export const HEAD_MARKER = '<!--site:head-->';

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function colours(palette: Palette, scheme: 'light' | 'dark'): string {
  return `--bg:${palette.background};--text:${palette.text};--muted:${palette.muted};--line:${palette.line};--accent:${palette.accent};color-scheme:${scheme}`;
}

/**
 * "text-size: 15" as CSS. Written in rem (15 / 16 of the browser's own text
 * size), so that it is 15px for nearly everyone, and larger in proportion for
 * visitors who have set larger text in their browser.
 */
export function textSizeCss(pixels: number): string {
  return `${Number((pixels / 16).toFixed(4))}rem`;
}

/** The <style> text: the variables for light and dark, and the typeface files. */
export function cssVariables(settings: SiteSettings, font: Pick<SiteFont, 'stack' | 'css'>): string {
  const light = colours(settings.colours.light, 'light');
  const dark = colours(settings.colours.dark, 'dark');
  const sizes =
    `--menu-width:${settings.layout.menuWidth}px;--content-width:${settings.layout.contentWidth}px;` +
    // The narrowest the content column can be dragged: the same number the drag code uses (src/state/storage.ts).
    `--content-width-min:${CONTENT_WIDTH_MIN}px;` +
    `--font:${font.stack};--text-size:${textSizeCss(settings.textSize)}`;
  const rules = [
    `:root{${sizes};${light}}`,
    `:root[data-theme="dark"]{${dark}}`,
    // Until the script has run (or when JavaScript is off) the setting decides, through CSS alone.
    settings.theme === 'dark'
      ? `:root:not([data-theme]){${dark}}`
      : settings.theme === 'system'
        ? `@media (prefers-color-scheme:dark){:root:not([data-theme]){${dark}}}`
        : '',
  ];
  return [font.css, ...rules].filter((rule) => rule !== '').join('\n');
}

/**
 * The script that runs before the first paint. It only reads the two things
 * the site is allowed to remember (see src/state/storage.ts).
 */
export function headScript(settings: Pick<SiteSettings, 'theme'>): string {
  const fallback = JSON.stringify(settings.theme);
  return (
    `(function(){var d=document.documentElement,t=${fallback};` +
    `try{var s=localStorage.getItem(${JSON.stringify(STORAGE_KEYS.theme)});if(s==="light"||s==="dark"||s==="system")t=s;` +
    `var w=parseInt(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.contentWidth)}),10);` +
    `if(w>=${CONTENT_WIDTH_MIN}&&w<=${CONTENT_WIDTH_MAX})d.style.setProperty("--content-width",w+"px")}catch(e){}` +
    `if(t==="system")t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";` +
    `d.setAttribute("data-theme",t)})()`
  );
}

/** One or two plain sentences for search engines and link previews. */
export function siteDescription(settings: Pick<SiteSettings, 'tagline' | 'bio'>): string {
  const text = [settings.tagline, settings.bio]
    .filter((part) => part !== '')
    .join('. ')
    // The bio may hold [links](https://…) and *emphasis*: keep the words only.
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 300) return text;
  const cut = text.slice(0, 300);
  const stop = cut.lastIndexOf('. ');
  return stop > 80 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** The tags that replace <!--site:head--> in index.html. */
export function siteHead(site: Pick<SiteContent, 'settings'>, font: SiteFont): string {
  const { settings } = site;
  const description = siteDescription(settings);
  return [
    `<title>${escapeHtml(settings.name)}</title>`,
    description === '' ? '' : `<meta name="description" content="${escapeHtml(description)}" />`,
    '<meta name="color-scheme" content="light dark" />',
    ...font.preload.map((href) => `<link rel="preload" href="${escapeHtml(href)}" as="font" type="font/woff2" crossorigin />`),
    `<style id="site-variables">\n${cssVariables(settings, font)}\n</style>`,
    `<script>${headScript(settings)}</script>`,
  ]
    .filter((tag) => tag !== '')
    .join('\n    ');
}
