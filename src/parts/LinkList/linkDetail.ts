/**
 * linkDetail: the short grey text shown next to a link's name, so a visitor
 * sees where it leads before clicking:
 *   a website      "github.com/example"   (no "https://", no "www.")
 *   an email       "you@example.com"
 *   a file         "cv.pdf"
 * Farrel: the links themselves are in my-site/settings.yml and in each item's file.
 */
import type { SiteLink } from '../../content/types';

export function linkDetail(link: SiteLink): string {
  if (link.kind === 'email') return link.address.replace(/^mailto:/i, '');
  if (link.kind === 'file') return link.address.replace(/[?#].*$/, '').split('/').filter(Boolean).pop() ?? link.address;
  try {
    const url = new URL(link.href);
    const host = url.hostname.replace(/^www\./i, '');
    let path = url.pathname.replace(/\/+$/, '');
    try {
      path = decodeURI(path);
    } catch {
      // Keep the address as it was typed.
    }
    return `${host}${path}`;
  } catch {
    return link.address;
  }
}
