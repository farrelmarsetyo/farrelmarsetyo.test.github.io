// Turns the text Farrel typed into yes/no, numbers, colours and links.
// Each helper returns null when the text cannot be used, so the caller can
// fall back to a default and explain.

import type { SiteLink } from '../../src/content/types.ts';
import { closest } from './text.ts';

const YES = ['yes', 'y', 'true', 'on'];
const NO = ['no', 'n', 'false', 'off'];

export function toYesNo(text: string): boolean | null {
  const t = text.trim().toLowerCase();
  if (YES.includes(t)) return true;
  if (NO.includes(t)) return false;
  return null;
}

export function toWholeNumber(text: string): number | null {
  const t = text.trim();
  return /^-?\d+$/.test(t) ? Number(t) : null;
}

/** "#fff", "#FFFFFF" or "ffffff" -> "#ffffff". Anything else -> null. */
export function toColour(text: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!m) return null;
  let hex = m[1].toLowerCase();
  if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c);
  return `#${hex}`;
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two "#rrggbb" colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Turns an address into a link. Accepts email addresses, full web addresses,
 * web addresses without https:// and files in my-site/files (files/name.pdf).
 * `base` is the site's base path, e.g. "/".
 */
export function toLink(
  name: string,
  addressText: string,
  base: string,
  fileExists: (name: string) => boolean,
): SiteLink | null {
  const address = addressText.trim();
  if (address === '' || /\s/.test(address)) return null;

  if (/^mailto:/i.test(address)) {
    const email = address.slice(7);
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? { name, address: email, href: `mailto:${email}`, kind: 'email' }
      : null;
  }
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(address)) {
    return { name, address, href: `mailto:${address}`, kind: 'email' };
  }
  if (/^https?:\/\//i.test(address)) {
    try {
      const url = new URL(address);
      if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
      return { name, address, href: url.href, kind: 'web' };
    } catch {
      return null;
    }
  }
  const file = /^(?:\.?\/)?files\/(.+)$/.exec(address);
  if (file) {
    return fileExists(file[1])
      ? { name, address, href: `${base}files/${encodeURI(file[1])}`, kind: 'file' }
      : null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return null; // javascript:, ftp:, ...
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(address)) {
    try {
      return { name, address, href: new URL(`https://${address}`).href, kind: 'web' };
    } catch {
      return null;
    }
  }
  return null;
}

export const LINK_HELP =
  'Write a full web address that starts with https://, an email address like you@example.com, or files/name.pdf for something in the files folder.';

/**
 * Why an address could not be turned into a link, in plain words. When it
 * points into the files folder the trouble is the file, not the address, so
 * the message says which file is missing and which one was probably meant.
 */
export function linkTrouble(
  name: string,
  addressText: string,
  fileNames: readonly string[] | undefined,
): string {
  const address = addressText.trim();
  const file = /^(?:\.?\/)?files\/(.+)$/.exec(address);
  if (file && !/\s/.test(address)) {
    const guess = fileNames ? closest(file[1], fileNames) : null;
    // No near miss: showing what is there usually settles it.
    const there =
      guess || !fileNames
        ? ''
        : fileNames.length === 0
          ? ' The files folder is empty.'
          : fileNames.length <= 8
            ? ` The files folder holds: ${fileNames.join(', ')}.`
            : '';
    return (
      `the link "${name}" points to files/${file[1]}, but there is no file with that name in the files folder, so the link is not shown.` +
      `${guess ? ` Did you mean "files/${guess}"?` : there} Upload the file there, or check the spelling including capital letters.`
    );
  }
  if (file) {
    return `the link "${name}" points to "${address}", but a file name in a link can't contain spaces, so the link is not shown. Rename the file in the files folder so it has no spaces (for example with hyphens), and write the new name here.`;
  }
  return `the link "${name}" has the address "${address}", which I can't turn into a link, so it is not shown. ${LINK_HELP}`;
}
