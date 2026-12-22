/**
 * limits.ts: what "a very large structure" means for the molecule viewer.
 * Farrel: you do not need to open this folder.
 *
 * WHY THERE ARE LIMITS. Most entries in the Protein Data Bank are small (a few
 * thousand atoms, under 1 MB). A few are enormous: a ribosome is 300,000 atoms
 * and a 36 MB file; the largest entries are over 400 MB. Mol* reads and draws
 * on the page's own thread, so a huge structure makes the page stop responding
 * while it works, and can use more memory than a phone has.
 *
 * WHAT WAS MEASURED (December 2026; Chromium 159 with software WebGL, which
 * draws slowly but reads and builds at normal speed; "memory" is the
 * JavaScript memory in use afterwards, 40 MB before anything is loaded):
 *
 *   entry  file     atoms    cartoon  surface  ball+stick  memory (cartoon / worst)
 *   1UBQ   0.1 MB       660   0.8 s    1.2 s     1.5 s      53 /   77 MB
 *   4HHB   0.8 MB     4,779   4.3 s*   2.6 s     0.7 s      63 /  104 MB
 *   6VXX   2.6 MB    23,694   3.1 s    6.2 s     2.3 s      93 /  178 MB
 *   1AON   6.3 MB    58,870   6.2 s   13.1 s     3.7 s     141 /  182 MB
 *   4V9D  35.8 MB   292,354   4.0 s   45.0 s    14.3 s     360 / 1037 MB
 *   4V9D  simplified drawing: 1.5 s                         242 MB
 *   4V88  54.4 MB   416,785  simplified: 2.0 s              273 MB
 *   4U3U  87.5 MB   411,205  simplified: 2.2 s              448 MB
 *   (* includes the first-time start of the viewer)
 *
 * WHAT FOLLOWS FROM IT
 *  - Up to about 100,000 atoms everything works on a desktop, the slowest step
 *    (a surface) taking 10 to 15 seconds. A mid-range phone computes roughly 3
 *    times slower, so the interface must say "drawing" while it waits; the
 *    session does (ViewerSnapshot.working).
 *  - Above that, ball and stick needs a gigabyte of memory and a surface takes
 *    the better part of a minute: both are refused, and the chains are drawn
 *    as a thin coarse cartoon ("simplified"), which takes 1 to 2 seconds.
 *  - Memory after loading is 5 to 7 times the size of the file. A phone
 *    browser gives a page a few hundred MB at most, so a phone is not offered
 *    files beyond 40 MB (about 250 MB of memory, measured), a computer not
 *    beyond 100 MB (87.5 MB measured: 448 MB).
 *  - Downloading: the file travels compressed, about 4.5 times smaller. The
 *    visitor is asked before more than 12 MB of file (about 2.7 MB of data on
 *    the wire) is fetched: that is where "simplified" begins anyway.
 *
 * Not measured: a real phone, and a real graphics card.
 */

const MB = 1024 * 1024;

export interface ViewerLimits {
  /**
   * Files up to this many bytes (uncompressed) are fetched without asking.
   * A larger one stops with the error 'too-large' and "show anyway" on offer.
   */
  askAboveBytes: number;
  /** Files larger than this are never fetched to the end: 'too-large' without "show anyway". */
  maxBytes: number;
  /** A structure with more atoms than this is drawn simplified, and only as a cartoon. */
  simplifyAboveAtoms: number;
}

export const DESKTOP_LIMITS: Readonly<ViewerLimits> = { askAboveBytes: 12 * MB, maxBytes: 100 * MB, simplifyAboveAtoms: 100_000 };
export const PHONE_LIMITS: Readonly<ViewerLimits> = { askAboveBytes: 12 * MB, maxBytes: 40 * MB, simplifyAboveAtoms: 100_000 };

/**
 * The viewer's own code is one large download (about 0.85 MB compressed) the first time View mode is
 * used. A browser gives no progress and no way to cancel or repeat that download, so it cannot be
 * told apart from a stalled connection. After this long the interface says that it is still waiting
 * and offers to reload the page; if the code does arrive, the structure is drawn as usual.
 * 20 s is the download at about 45 KB per second, slower than a poor mobile connection.
 */
export const VIEWER_CODE_SLOW_MS = 20_000;

/**
 * The same for the small piece of code (8 KB) that answers "can this be folded?": after this long
 * without it, the question counts as not answered and can be asked again.
 */
export const FOLD_CHECK_SLOW_MS = 15_000;

/** The file travels compressed; this is the typical ratio (measured 4.1 to 5.2), for estimating a size before it has arrived. */
export const TYPICAL_COMPRESSION = 4.5;

/**
 * Is this probably a phone or a small tablet, as far as memory goes? Chrome
 * says how much memory the device has (4 GB or less counts). Other browsers do
 * not, so a device that is operated by touch alone counts too.
 */
export function isLowMemoryDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (typeof memory === 'number') return memory <= 4;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
}

/** The limits for the device the site is open on. */
export function limitsForThisDevice(): Readonly<ViewerLimits> {
  return isLowMemoryDevice() ? PHONE_LIMITS : DESKTOP_LIMITS;
}
