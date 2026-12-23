// Writes the part of the page's <head> that comes from my-site/settings.yml:
// the title, the description, the colours, widths, typeface and text size (as
// CSS variables), and a very small script that applies the visitor's
// remembered theme and column width before anything is drawn, so the page
// never flashes in the wrong colours.
//
// Title and description sit between two markers (PAGE_HEAD_START and
// PAGE_HEAD_END). What is written here describes the start page. When the
// site is built, every page gets a copy of the HTML in which that block is
// replaced by the page's own title, description and sharing tags
// (tools/prerender/pageHead.ts).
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
import { iconTags } from './icon.ts';

/** Where index.html wants the generated tags. */
export const HEAD_MARKER = '<!--site:head-->';

/** Around the tags that differ from page to page (title, description, sharing tags). */
export const PAGE_HEAD_START = '<!--page:head-->';
export const PAGE_HEAD_END = '<!--/page:head-->';

/**
 * Puts a page's own tags where the start page's title and description are.
 * Returns null when the HTML has no such block (then it is not this site's page).
 */
export function replacePageHead(html: string, tags: string): string | null {
  const start = html.indexOf(PAGE_HEAD_START);
  const end = html.indexOf(PAGE_HEAD_END);
  if (start === -1 || end === -1 || end < start) return null;
  return html.slice(0, start) + tags + html.slice(end + PAGE_HEAD_END.length);
}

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
 * the site is allowed to remember (see src/state/storage.ts), and measures
 * how wide this browser's scrollbars are.
 */
export function headScript(settings: Pick<SiteSettings, 'theme'>): string {
  const fallback = JSON.stringify(settings.theme);
  return (
    `(function(){var d=document.documentElement,t=${fallback};` +
    `try{var s=localStorage.getItem(${JSON.stringify(STORAGE_KEYS.theme)});if(s==="light"||s==="dark"||s==="system")t=s;` +
    `var w=parseInt(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.contentWidth)}),10);` +
    `if(w>=${CONTENT_WIDTH_MIN}&&w<=${CONTENT_WIDTH_MAX})d.style.setProperty("--content-width",w+"px")}catch(e){}` +
    `if(t==="system")t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";` +
    `d.setAttribute("data-theme",t);` +
    // How much room a scrollbar takes beside a column (about 10px on Windows and Linux, none on a Mac or a
    // phone). The columns measure it themselves once the site runs (useScrollbarRoom); told here already,
    // the text of both columns is laid out with it from the first paint and does not re-wrap a moment later.
    // The test box is styled exactly as the columns are (LeftColumn.css, RightColumn.css, shared.css: .ui-scroll).
    `try{var p=document.createElement("div");p.style.cssText="position:absolute;top:-99px;width:50px;height:50px;overflow-y:auto;scrollbar-gutter:stable;scrollbar-width:thin";` +
    `d.appendChild(p);var b=p.offsetWidth-p.clientWidth;d.removeChild(p);` +
    `if(b>0){d.style.setProperty("--menu-gutter",b+"px");d.style.setProperty("--content-scrollbar",b+"px")}}catch(e){}})()`
  );
}

/** The longest description that is written into a page. Search engines show about half of it; link previews a little more. */
export const DESCRIPTION_MAX = 300;

/**
 * Shortens a text to at most `max` characters: at the end of a sentence when
 * there is one far enough in, otherwise at the end of a word, with "…".
 */
export function clipText(text: string, max = DESCRIPTION_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (stop > 80) return cut.slice(0, stop + 1);
  const space = cut.slice(0, max - 1).lastIndexOf(' ');
  return `${cut.slice(0, space > 0 ? space : max - 1).replace(/[\s,;:.\u2013\u2014-]+$/, '')}…`;
}

/** One or two plain sentences for search engines and link previews. */
export function siteDescription(settings: Pick<SiteSettings, 'tagline' | 'bio'>): string {
  const text = [settings.tagline, settings.bio]
    .filter((part) => part !== '')
    // "A tagline." and "A tagline" both read well in front of the bio.
    .map((part, index, parts) => (index < parts.length - 1 ? part.trim().replace(/[.\s]+$/, '') : part))
    .join('. ')
    // The bio may hold [links](https://…) and *emphasis*: keep the words only.
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '');
  return clipText(text);
}

/**
 * The tags that replace <!--site:head--> in index.html. `base` is the site's
 * base path ("/" or "/repository-name/"): the icon's file is linked from there.
 */
export function siteHead(site: Pick<SiteContent, 'settings'>, font: SiteFont, base: string): string {
  const { settings } = site;
  const description = siteDescription(settings);
  const pageTags = [
    `<title>${escapeHtml(settings.name)}</title>`,
    description === '' ? '' : `<meta name="description" content="${escapeHtml(description)}" />`,
  ]
    .filter((tag) => tag !== '')
    .join('\n    ');
  return [
    `${PAGE_HEAD_START}${pageTags}${PAGE_HEAD_END}`,
    '<meta name="color-scheme" content="light dark" />',
    // The icon of the browser tab, in the site's accent colour (icon.ts).
    ...iconTags(settings, base),
    ...font.preload.map((href) => `<link rel="preload" href="${escapeHtml(href)}" as="font" type="font/woff2" crossorigin />`),
    `<style id="site-variables">\n${cssVariables(settings, font)}\n</style>`,
    `<script>${headScript(settings)}</script>`,
  ]
    .filter((tag) => tag !== '')
    .join('\n    ');
}
