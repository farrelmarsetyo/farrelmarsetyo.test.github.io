// Where the site lives: the folder it is served under (the "base path") and
// its full address.
//
// Both come from outside the code, so the same build works at
//   https://name.github.io/              base path "/"
//   https://name.github.io/some-repo/    base path "/some-repo/"
//
// The base path:    the environment variable SITE_BASE_PATH. The publishing
//                   workflow (.github/workflows/publish.yml) fills it in from
//                   what GitHub Pages reports. Not set (on your own computer): "/".
// The full address: "site-address" in my-site/settings.yml when it is filled
//                   in; otherwise the environment variable SITE_ADDRESS, which
//                   the workflow fills in the same way. Neither: unknown. The
//                   site still builds; the tags that need a full address
//                   (see WITHOUT_ADDRESS) are left out and the report says so.

/** Set by the publishing workflow: "" or "/some-repo". */
export const BASE_PATH_VARIABLE = 'SITE_BASE_PATH';
/** Set by the publishing workflow: "https://name.github.io" or "https://name.github.io/some-repo". */
export const ADDRESS_VARIABLE = 'SITE_ADDRESS';

type Env = Readonly<Record<string, string | undefined>>;

export interface BasePath {
  /** Always starts and ends with a slash: "/" or "/some-repo/". */
  base: string;
  /** Something to tell the person who ran the build, or null. */
  problem: string | null;
}

/** The base path from the environment. Anything that cannot be a path gives "/" and a message. */
export function basePathFrom(env: Env): BasePath {
  const raw = (env[BASE_PATH_VARIABLE] ?? '').trim();
  if (raw === '' || raw === '/') return { base: '/', problem: null };
  const parts = raw.split('/').filter((part) => part !== '');
  const usable = !/^[a-z][a-z0-9+.-]*:/i.test(raw) && parts.every((part) => /^[A-Za-z0-9._~-]+$/.test(part) && part !== '.' && part !== '..');
  if (!usable) {
    return {
      base: '/',
      problem: `${BASE_PATH_VARIABLE} is "${raw}", which is not a folder name such as /my-site. Building the site for the top of its address ("/") instead.`,
    };
  }
  return { base: `/${parts.join('/')}/`, problem: null };
}

/** "https://name.github.io/some-repo/" -> "https://name.github.io/some-repo". Not a web address -> null. */
export function cleanAddress(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!/^https?:\/\//i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.hostname === '') return null;
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
}

export interface SiteAddress {
  /** The address of the start page without the slash at the end, or null when it is not known. */
  address: string | null;
  /** Who said so: settings.yml, the publishing workflow, or nobody. */
  from: 'settings' | 'workflow' | null;
  /** Things worth telling Farrel (plain sentences). */
  notes: string[];
}

/** What cannot be written without the full address. Named in the report. */
export const WITHOUT_ADDRESS = 'the preview picture and the page address in link previews, the "canonical" address for search engines, sitemap.xml and robots.txt';

export interface AddressMismatch {
  /** Whose address the build uses. */
  use: 'settings' | 'workflow';
  /** What to tell Farrel: a warning about "site-address" in settings.yml. */
  text: string;
}

/**
 * "site-address" in settings.yml says one thing and GitHub, which publishes
 * the site, another. Returns what to do and what to say, or null when the two
 * agree or one of them is not known.
 *
 *  - The same website, another folder (https://name.github.io written, but
 *    the site is at https://name.github.io/some-repo): what is written cannot
 *    be right, because the pages are not there. GitHub's address is used.
 *  - Another website altogether (a domain of his own in front of GitHub):
 *    what Farrel wrote is used; that is what the setting is for.
 */
export function addressMismatch(settingsAddress: string | null | undefined, reportedAddress: string | null | undefined): AddressMismatch | null {
  const own = cleanAddress(settingsAddress);
  const reported = cleanAddress(reportedAddress);
  if (own === null || reported === null || own.toLowerCase() === reported.toLowerCase()) return null;
  const fix = `change "site-address" to ${reported}, or write TODO there and GitHub fills it in by itself`;
  if (new URL(own).host.toLowerCase() === new URL(reported).host.toLowerCase()) {
    return {
      use: 'workflow',
      text: `"site-address" is ${own}, but GitHub publishes the site at ${reported}: the same website, another folder. The pages are not at ${own}, so link previews and search engines are given GitHub's address instead. To make this message go away, ${fix}.`,
    };
  }
  return {
    use: 'settings',
    text: `"site-address" is ${own}, but GitHub publishes the site at ${reported}. Link previews and search engines are given ${own}, as written. If the site is not really there, every shared link and search result leads nowhere: ${fix}.`,
  };
}

/**
 * Decides the site's full address. `settingsAddress` is "site-address" from
 * settings.yml as the content loader read it (null while it says TODO).
 */
export function decideAddress(settingsAddress: string | null, env: Env): SiteAddress {
  const own = cleanAddress(settingsAddress);
  const reported = cleanAddress(env[ADDRESS_VARIABLE]);
  const notes: string[] = [];
  if (own !== null) {
    // (The content check at the start of the build says the same as a warning, with the line in settings.yml.)
    const mismatch = addressMismatch(own, reported);
    if (mismatch) notes.push(`settings.yml: ${mismatch.text}`);
    if (mismatch?.use === 'workflow' && reported !== null) return { address: reported, from: 'workflow', notes };
    return { address: own, from: 'settings', notes };
  }
  if (reported !== null) return { address: reported, from: 'workflow', notes };
  notes.push(
    `The site's address is not known yet, so these are left out: ${WITHOUT_ADDRESS}. Everything else works. They are added by themselves when the site is published from GitHub, or when "site-address" in settings.yml is filled in.`,
  );
  return { address: null, from: null, notes };
}

/** The full address of a page: pageUrl("https://x.io/repo", "/igem/") -> "https://x.io/repo/igem/". */
export function pageUrl(address: string, sitePath: string): string {
  return `${address}${sitePath.startsWith('/') ? sitePath : `/${sitePath}`}`;
}

/**
 * The full address of a file of the site whose address is written with the
 * base path in front ("/some-repo/img/a.webp"), as the content has them.
 */
export function fileUrl(address: string, base: string, urlWithBase: string): string {
  const inside = urlWithBase.startsWith(base) ? urlWithBase.slice(base.length) : urlWithBase.replace(/^\/+/, '');
  return `${address}/${inside}`;
}
