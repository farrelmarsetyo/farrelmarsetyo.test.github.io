/**
 * fetchStructure.ts: gets the structure file of a PDB entry from the Protein
 * Data Bank (https://files.rcsb.org/download/<ID>.cif) and says clearly what
 * went wrong when it cannot.
 * Farrel: you do not need to open this folder.
 *
 * No Mol* here. It never throws for the things that go wrong in real life: it
 * returns { ok: false, kind } with one of
 *   invalid-id        what was typed cannot be a PDB id (nothing is fetched)
 *   not-found         the Protein Data Bank has no such entry (HTTP 404)
 *   network           no connection, blocked, server trouble, or it stopped answering
 *   too-large         the file is bigger than the limit (see limits.ts)
 *   not-a-structure   what came back is not an mmCIF structure file
 * The only thing it throws is an AbortError, when the caller's own signal
 * cancels it (a newer load was asked for).
 *
 * Facts about files.rcsb.org this relies on (checked with curl, December 2026):
 *  - "access-control-allow-origin: *" is sent on 200 and on 404, so a web page
 *    may read both the file and the status.
 *  - The file is sent gzip-compressed and "content-length" is the COMPRESSED
 *    size, so the size is counted as it arrives instead.
 *  - A 404 has an HTML body; "1ubq", "1UBQ" and "pdb_00001ubq" all give 1UBQ.
 */
import { readMmcifEntry } from '../simulation/model/mmcifEntry';
import { DESKTOP_LIMITS, TYPICAL_COMPRESSION } from './limits';
import type { ViewerLimits } from './limits';
import { parsePdbId } from './pdbId';

export type FetchFailureKind = 'invalid-id' | 'not-found' | 'network' | 'too-large' | 'not-a-structure';

export interface FetchedStructure {
  ok: true;
  /** The cleaned-up id, e.g. "1UBQ". */
  id: string;
  /** The text of the mmCIF file. */
  text: string;
  /** The entry's title, read from the file itself (no second request). "" if the file has none. */
  title: string;
  /** Size of the file in bytes, uncompressed. */
  bytes: number;
  /** The entry's page at the Protein Data Bank. */
  pageUrl: string;
}

export interface FetchFailure {
  ok: false;
  kind: FetchFailureKind;
  /** The cleaned-up id if it could be cleaned up, otherwise what was passed in (trimmed). */
  id: string;
  /** too-large: true if fetching again with allowLarge would be allowed to finish. */
  canShowAnyway: boolean;
  /**
   * too-large: the size of the whole file in bytes (uncompressed), estimated
   * from what the server said, or 0 if it did not say.
   */
  estimatedBytes: number;
  /** For developers (console), never for visitors: the underlying message. */
  detail: string;
}

export type FetchStructureResult = FetchedStructure | FetchFailure;

export interface FetchStructureOptions {
  /** Cancels the request: fetchStructure() then rejects with an AbortError. */
  signal?: AbortSignal;
  /** The visitor chose "show anyway": fetch up to limits.maxBytes instead of limits.askAboveBytes. */
  allowLarge?: boolean;
  /** Default: the limits of a desktop computer. */
  limits?: Readonly<ViewerLimits>;
  /** Give up when nothing has arrived for this long, ms. Default 30 seconds. */
  stallMs?: number;
  /** For tests: something to use instead of the browser's fetch. */
  fetch?: typeof fetch;
}

const DEFAULT_STALL_MS = 30_000;

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

function failure(kind: FetchFailureKind, id: string, detail: string, more: Partial<FetchFailure> = {}): FetchFailure {
  return { ok: false, kind, id, canShowAnyway: false, estimatedBytes: 0, detail, ...more };
}

export async function fetchStructure(rawId: string, options: FetchStructureOptions = {}): Promise<FetchStructureResult> {
  const entry = parsePdbId(rawId);
  if (entry === null) return failure('invalid-id', String(rawId ?? '').trim(), 'not a PDB id');
  const { id } = entry;
  const limits = options.limits ?? DESKTOP_LIMITS;
  const limit = options.allowLarge ? limits.maxBytes : Math.min(limits.askAboveBytes, limits.maxBytes);
  const doFetch = options.fetch ?? fetch;
  const outer = options.signal;
  if (outer?.aborted) throw new DOMException('The load was cancelled.', 'AbortError');

  // One controller for the request: it is cancelled by the caller, or by the stall timer below.
  const controller = new AbortController();
  const onOuterAbort = (): void => controller.abort();
  outer?.addEventListener('abort', onOuterAbort);
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stallMs = options.stallMs ?? DEFAULT_STALL_MS;
  const kick = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, stallMs);
  };

  try {
    kick();
    let response: Response;
    try {
      response = await doFetch(entry.fileUrl, { signal: controller.signal });
    } catch (error) {
      if (outer?.aborted) throw new DOMException('The load was cancelled.', 'AbortError');
      return failure('network', id, stalled ? `no answer within ${stallMs} ms` : `fetch failed: ${String(error)}`);
    }
    if (response.status === 404) return failure('not-found', id, 'HTTP 404');
    if (!response.ok) return failure('network', id, `HTTP ${response.status}`);

    const declared = Number(response.headers.get('content-length'));
    const estimate = (received: number): number => {
      const guess = Number.isFinite(declared) && declared > 0 ? Math.round(declared * TYPICAL_COMPRESSION) : 0;
      return guess > received ? guess : 0;
    };
    const tooLarge = (received: number): FetchFailure => {
      const estimatedBytes = estimate(received);
      // "Show anyway" only makes sense if the whole file would fit under the hard limit.
      const fits = estimatedBytes === 0 ? true : estimatedBytes <= limits.maxBytes;
      return failure('too-large', id, `more than ${limit} bytes`, { canShowAnyway: !options.allowLarge && limit < limits.maxBytes && fits, estimatedBytes });
    };

    let text = '';
    let bytes = 0;
    try {
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const pieces: string[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          kick();
          bytes += value.byteLength;
          if (bytes > limit) {
            // Stop the download here: nothing more is fetched.
            void reader.cancel().catch(() => undefined);
            controller.abort();
            return tooLarge(bytes);
          }
          pieces.push(decoder.decode(value, { stream: true }));
        }
        pieces.push(decoder.decode());
        text = pieces.join('');
      } else {
        text = await response.text();
        bytes = text.length;
        if (bytes > limit) return tooLarge(bytes);
      }
    } catch (error) {
      if (outer?.aborted) throw new DOMException('The load was cancelled.', 'AbortError');
      return failure('network', id, stalled ? `the download stopped for ${stallMs} ms` : `the download broke off: ${String(error)}`);
    }

    // A structure file starts with "data_" and has a table of atom positions.
    if (!/^\s*data_/.test(text.substring(0, 2000)) || !text.includes('_atom_site.')) {
      return failure('not-a-structure', id, 'the answer is not an mmCIF structure file');
    }
    let title = '';
    try {
      title = readMmcifEntry(text).title;
    } catch (error) {
      return failure('not-a-structure', id, String(error));
    }
    return { ok: true, id, text, title, bytes, pageUrl: entry.pageUrl };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}
