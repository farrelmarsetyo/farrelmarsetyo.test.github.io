// No network here: every test hands fetchStructure() a stand-in for fetch.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchStructure, isAbortError } from './fetchStructure';
import type { ViewerLimits } from './limits';

const UBQ = readFileSync(new URL('../simulation/model/fixtures/1UBQ.cif', import.meta.url), 'utf8');
const DNA = readFileSync(new URL('../simulation/model/fixtures/1BNA.cif', import.meta.url), 'utf8');

/** A fetch that answers with `body`, in pieces of `pieceSize` characters, and notes what happened. */
function fakeFetch(body: string, init: { status?: number; headers?: Record<string, string>; pieceSize?: number } = {}) {
  const calls: string[] = [];
  let piecesRead = 0;
  let cancelled = false;
  const fetcher = ((input: RequestInfo | URL, options?: RequestInit) => {
    calls.push(String(input));
    const bytes = new TextEncoder().encode(body);
    const size = init.pieceSize ?? 16_384;
    let at = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (options?.signal?.aborted) {
          cancelled = true;
          controller.error(new DOMException('aborted', 'AbortError'));
          return;
        }
        if (at >= bytes.length) {
          controller.close();
          return;
        }
        piecesRead++;
        controller.enqueue(bytes.subarray(at, at + size));
        at += size;
      },
      cancel() {
        cancelled = true;
      },
    });
    return Promise.resolve(new Response(stream, { status: init.status ?? 200, headers: init.headers }));
  }) as typeof fetch;
  return { fetcher, calls, piecesRead: () => piecesRead, cancelled: () => cancelled };
}

const KB = 1024;
const SMALL: ViewerLimits = { askAboveBytes: 40 * KB, maxBytes: 400 * KB, simplifyAboveAtoms: 100_000 };

describe('fetchStructure', () => {
  it('fetches the file of the cleaned-up id and reads the title from it', async () => {
    const { fetcher, calls } = fakeFetch(UBQ);
    const result = await fetchStructure(' 1ubq ', { fetch: fetcher });
    expect(calls).toEqual(['https://files.rcsb.org/download/1UBQ.cif']);
    expect(result).toMatchObject({
      ok: true,
      id: '1UBQ',
      title: 'STRUCTURE OF UBIQUITIN REFINED AT 1.8 ANGSTROMS RESOLUTION',
      bytes: Buffer.byteLength(UBQ),
      pageUrl: 'https://www.rcsb.org/structure/1UBQ',
    });
    expect(result.ok && result.text).toBe(UBQ);
  });

  it('accepts the long form of an id and asks for the short one', async () => {
    const { fetcher, calls } = fakeFetch(UBQ);
    const result = await fetchStructure('pdb_00001ubq', { fetch: fetcher });
    expect(calls).toEqual(['https://files.rcsb.org/download/1UBQ.cif']);
    expect(result.ok).toBe(true);
  });

  it('invalid id: says so without fetching anything', async () => {
    const { fetcher, calls } = fakeFetch(UBQ);
    for (const bad of ['', 'ubiquitin', '1UB', 'UBQ1', '1UBQ/../x']) {
      const result = await fetchStructure(bad, { fetch: fetcher });
      expect(result).toMatchObject({ ok: false, kind: 'invalid-id', id: bad.trim(), canShowAnyway: false });
    }
    expect(calls).toEqual([]);
  });

  it('404: not-found', async () => {
    const { fetcher } = fakeFetch('<html><body>404 Not Found</body></html>', { status: 404 });
    expect(await fetchStructure('1AAA', { fetch: fetcher })).toMatchObject({ ok: false, kind: 'not-found', id: '1AAA' });
  });

  it('any other bad answer from the server: network', async () => {
    for (const status of [500, 502, 503, 403, 429]) {
      const { fetcher } = fakeFetch('oops', { status });
      expect(await fetchStructure('1UBQ', { fetch: fetcher }), String(status)).toMatchObject({ ok: false, kind: 'network', detail: `HTTP ${status}` });
    }
  });

  it('no connection: network', async () => {
    const fetcher = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
    expect(await fetchStructure('1UBQ', { fetch: fetcher })).toMatchObject({ ok: false, kind: 'network', id: '1UBQ' });
  });

  it('the connection breaks in the middle of the file: network', async () => {
    const fetcher = (() => {
      let sent = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (!sent) {
            sent = true;
            controller.enqueue(new TextEncoder().encode(UBQ.slice(0, 5000)));
          } else {
            controller.error(new TypeError('network error'));
          }
        },
      });
      return Promise.resolve(new Response(stream));
    }) as typeof fetch;
    expect(await fetchStructure('1UBQ', { fetch: fetcher })).toMatchObject({ ok: false, kind: 'network' });
  });

  it('the server stops answering: gives up after the waiting time, as network', async () => {
    const never = ((_input: RequestInfo | URL, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    const started = Date.now();
    const result = await fetchStructure('1UBQ', { fetch: never, stallMs: 30 });
    expect(result).toMatchObject({ ok: false, kind: 'network' });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('a slow but steady download is not cut off: the waiting time starts again with every piece that arrives', async () => {
    // Six pieces, 25 ms apart: 150 ms in all, with a waiting time of 80 ms.
    const bytes = new TextEncoder().encode(UBQ);
    const size = Math.ceil(bytes.length / 6);
    let at = 0;
    const slow = ((_input: RequestInfo | URL, options?: RequestInit) => {
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 25));
          if (options?.signal?.aborted) {
            controller.error(new DOMException('aborted', 'AbortError'));
            return;
          }
          if (at >= bytes.length) {
            controller.close();
            return;
          }
          controller.enqueue(bytes.subarray(at, at + size));
          at += size;
        },
      });
      return Promise.resolve(new Response(stream));
    }) as typeof fetch;
    const started = Date.now();
    const result = await fetchStructure('1UBQ', { fetch: slow, stallMs: 80 });
    expect(Date.now() - started).toBeGreaterThan(100);
    expect(result).toMatchObject({ ok: true, id: '1UBQ', bytes: bytes.length });
  });

  it('stops listening to the caller\'s "cancel" once it has finished, however it finished', async () => {
    const listening = (): { signal: AbortSignal; count: () => number } => {
      const controller = new AbortController();
      let count = 0;
      const add = controller.signal.addEventListener.bind(controller.signal);
      const remove = controller.signal.removeEventListener.bind(controller.signal);
      controller.signal.addEventListener = ((...args: Parameters<typeof add>) => {
        if (args[0] === 'abort') count++;
        add(...args);
      }) as typeof add;
      controller.signal.removeEventListener = ((...args: Parameters<typeof remove>) => {
        if (args[0] === 'abort') count--;
        remove(...args);
      }) as typeof remove;
      return { signal: controller.signal, count: () => count };
    };
    const good = listening();
    expect(await fetchStructure('1UBQ', { fetch: fakeFetch(UBQ).fetcher, signal: good.signal })).toMatchObject({ ok: true });
    expect(good.count()).toBe(0);
    const missing = listening();
    expect(await fetchStructure('9ZZZ', { fetch: fakeFetch('', { status: 404 }).fetcher, signal: missing.signal })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(missing.count()).toBe(0);
  });

  it('something that is not a structure file: not-a-structure', async () => {
    const cases = [
      '<!DOCTYPE html><html><body>Service temporarily unavailable</body></html>',
      '',
      'HEADER    CHROMOSOMAL PROTEIN                     02-JAN-87   1UBQ\nATOM      1  N   MET A   1      27.340  24.430   2.614  1.00  9.67           N\n',
      'data_1UBQ\n_entry.id 1UBQ\n_struct.title "A file without any atoms"\n',
    ];
    for (const body of cases) {
      const { fetcher } = fakeFetch(body);
      expect(await fetchStructure('1UBQ', { fetch: fetcher }), body.slice(0, 30)).toMatchObject({ ok: false, kind: 'not-a-structure' });
    }
  });

  it('a structure without protein is still a structure', async () => {
    const { fetcher } = fakeFetch(DNA);
    expect(await fetchStructure('1BNA', { fetch: fetcher })).toMatchObject({ ok: true, id: '1BNA', title: 'STRUCTURE OF A B-DNA DODECAMER. CONFORMATION AND DYNAMICS' });
  });

  it('too large: stops downloading at the limit and offers "show anyway"', async () => {
    const fake = fakeFetch(UBQ, { pieceSize: 8 * KB, headers: { 'content-length': '26915' } });
    const result = await fetchStructure('1UBQ', { fetch: fake.fetcher, limits: SMALL });
    // 26,915 compressed bytes are about 121,000 uncompressed: under the hard limit of 400 KB.
    expect(result).toMatchObject({ ok: false, kind: 'too-large', id: '1UBQ', canShowAnyway: true, estimatedBytes: Math.round(26915 * 4.5) });
    // 40 KB limit, 8 KB pieces: the 6th piece crosses it. The rest of the 101 KB is never read.
    expect(fake.piecesRead()).toBeLessThanOrEqual(7);
    expect(fake.cancelled()).toBe(true);
  });

  it('"show anyway" fetches the whole file', async () => {
    const fake = fakeFetch(UBQ, { pieceSize: 8 * KB });
    const result = await fetchStructure('1UBQ', { fetch: fake.fetcher, limits: SMALL, allowLarge: true });
    expect(result).toMatchObject({ ok: true, bytes: Buffer.byteLength(UBQ) });
  });

  it('beyond the hard limit there is no "show anyway", before or after trying', async () => {
    const tiny: ViewerLimits = { askAboveBytes: 20 * KB, maxBytes: 60 * KB, simplifyAboveAtoms: 100_000 };
    // The server says 26,915 compressed bytes: about 121 KB, more than the hard limit of 60 KB.
    const first = await fetchStructure('1UBQ', { fetch: fakeFetch(UBQ, { headers: { 'content-length': '26915' } }).fetcher, limits: tiny });
    expect(first).toMatchObject({ ok: false, kind: 'too-large', canShowAnyway: false });
    // The server says nothing about the size: "show anyway" is offered, and then turns out not to fit.
    const unknown = await fetchStructure('1UBQ', { fetch: fakeFetch(UBQ).fetcher, limits: tiny });
    expect(unknown).toMatchObject({ ok: false, kind: 'too-large', canShowAnyway: true, estimatedBytes: 0 });
    const second = await fetchStructure('1UBQ', { fetch: fakeFetch(UBQ).fetcher, limits: tiny, allowLarge: true });
    expect(second).toMatchObject({ ok: false, kind: 'too-large', canShowAnyway: false });
  });

  it('cancelled before it starts: rejects with an AbortError and fetches nothing', async () => {
    const { fetcher, calls } = fakeFetch(UBQ);
    const abort = new AbortController();
    abort.abort();
    const error = await fetchStructure('1UBQ', { fetch: fetcher, signal: abort.signal }).catch((e: unknown) => e);
    expect(isAbortError(error)).toBe(true);
    expect(calls).toEqual([]);
  });

  it('cancelled while downloading: rejects with an AbortError', async () => {
    const abort = new AbortController();
    const fetcher = ((_input: RequestInfo | URL, options?: RequestInit) => {
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (options?.signal?.aborted) {
            controller.error(new DOMException('aborted', 'AbortError'));
            return;
          }
          controller.enqueue(new TextEncoder().encode(UBQ.slice(sent, sent + 4000)));
          sent += 4000;
          if (sent === 8000) abort.abort();
        },
      });
      return Promise.resolve(new Response(stream));
    }) as typeof fetch;
    const error = await fetchStructure('1UBQ', { fetch: fetcher, signal: abort.signal }).catch((e: unknown) => e);
    expect(isAbortError(error)).toBe(true);
  });

  it('cancelled while waiting for the server: rejects with an AbortError, not "network"', async () => {
    const abort = new AbortController();
    const never = ((_input: RequestInfo | URL, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    const pending = fetchStructure('1UBQ', { fetch: never, signal: abort.signal }).catch((e: unknown) => e);
    abort.abort();
    expect(isAbortError(await pending)).toBe(true);
  });
});
