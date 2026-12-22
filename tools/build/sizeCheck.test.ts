import { describe, expect, it } from 'vitest';
import { INITIAL_JS_LIMIT_BYTES, measureInitialJs, sizeReport } from './sizeCheck.ts';
import type { ChunkInfo } from './sizeCheck.ts';

/** Text that does not compress: every character is needed. */
function noise(length: number): string {
  let seed = 12345;
  let out = '';
  while (out.length < length) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    out += seed.toString(36);
  }
  return out.slice(0, length);
}

const chunk = (fileName: string, code: string, imports: string[] = [], entry?: string): ChunkInfo => ({
  fileName,
  code,
  imports,
  isEntry: entry !== undefined,
  facadeModuleId: entry ?? null,
});

const isIndex = (c: ChunkInfo): boolean => (c.facadeModuleId ?? '').endsWith('/index.html');

describe('the size check of the initial JavaScript', () => {
  it('counts the start file and what it imports straight away, not what is loaded later', () => {
    const chunks = [
      chunk('assets/main.js', noise(4000), ['assets/shared.js'], '/site/index.html'),
      chunk('assets/shared.js', noise(2000), ['assets/deep.js']),
      chunk('assets/deep.js', noise(1000)),
      // Lazy: nothing imports it statically.
      chunk('assets/protein.js', noise(900_000), ['assets/shared.js']),
      // Another page's start file.
      chunk('assets/other.js', noise(50_000), [], '/site/fold-test.html'),
    ];
    const measured = measureInitialJs(chunks, isIndex);
    expect(measured?.files.map((f) => f.fileName).sort()).toEqual(['assets/deep.js', 'assets/main.js', 'assets/shared.js']);
    expect(measured?.totalGzipBytes).toBeGreaterThan(4000);
    expect(measured?.totalGzipBytes).toBeLessThan(8000);
  });

  it('copes with files that import each other', () => {
    const chunks = [chunk('a.js', 'a', ['b.js'], '/x/index.html'), chunk('b.js', 'b', ['a.js'])];
    expect(measureInitialJs(chunks, isIndex)?.files).toHaveLength(2);
  });

  it('says so when there is no start file', () => {
    expect(measureInitialJs([chunk('a.js', 'a')], isIndex)).toBeNull();
  });

  it('passes under the limit and prints the size', () => {
    const report = sizeReport({ files: [{ fileName: 'assets/main.js', gzipBytes: 90 * 1024 }], totalGzipBytes: 90 * 1024 });
    expect(report.ok).toBe(true);
    expect(report.text).toContain('90.0 KB compressed (the limit is 200.0 KB)');
    expect(report.text).toContain('assets/main.js');
  });

  it('stops above the limit with a plain message', () => {
    const total = INITIAL_JS_LIMIT_BYTES + 10 * 1024;
    const report = sizeReport({ files: [{ fileName: 'assets/main.js', gzipBytes: total }], totalGzipBytes: total, contentGzipBytes: 12 * 1024 });
    expect(report.ok).toBe(false);
    expect(report.text).toContain('THE BUILD STOPPED');
    expect(report.text).toContain('10.0 KB over the limit');
    // 12 KB of content, 198 KB of programme: the programme is what is too large.
    expect(report.text).toContain('About 12.0 KB of it is the text of my-site/');
    expect(report.text).toContain('The text of my-site/ is not what makes it too large');
    expect(report.text).toContain('a lazy import');
    expect(report.text).not.toMatch(/\bat .*\.ts:\d+/);
  });

  it('says so when it is the content that has grown, and does not blame the programme', () => {
    // 98 KB of programme and 224 KB of text: what a site with 150 long items measured.
    const total = 322 * 1024;
    const report = sizeReport({ files: [{ fileName: 'assets/main.js', gzipBytes: total }], totalGzipBytes: total, contentGzipBytes: 224 * 1024 });
    expect(report.ok).toBe(false);
    expect(report.text).toContain('THE BUILD STOPPED');
    expect(report.text).toContain('About 224.0 KB of it is the text of my-site/');
    expect(report.text).toContain('it is the amount of text in my-site/ that has grown');
    expect(report.text).toContain('Nothing is wrong with what was written');
    expect(report.text).not.toContain('not caused by anything in my-site/');
    expect(report.text).not.toContain('a lazy import');
  });

  it('does not guess when the content could not be measured', () => {
    const total = INITIAL_JS_LIMIT_BYTES + 1;
    const report = sizeReport({ files: [], totalGzipBytes: total });
    expect(report.text).toContain('most likely a programming change');
    expect(report.text).toContain('could not tell');
  });

  it('measures the content of my-site/ inside the start files, and only there', () => {
    const start: ChunkInfo = {
      ...chunk('assets/main.js', noise(9000), [], '/site/index.html'),
      modules: { '\0virtual:site-content': { code: noise(3000) }, '/site/src/main.tsx': { code: noise(6000) } },
    };
    const lazy: ChunkInfo = { ...chunk('assets/later.js', noise(5000)), modules: { '\0virtual:site-content?other': { code: noise(5000) } } };
    const measured = measureInitialJs([start, lazy], isIndex);
    expect(measured?.contentGzipBytes).toBeGreaterThan(1500);
    expect(measured?.contentGzipBytes).toBeLessThan(3000);
    expect(measureInitialJs([chunk('assets/main.js', noise(100), [], '/site/index.html')], isIndex)?.contentGzipBytes).toBeUndefined();
    const report = sizeReport(measured ?? { files: [], totalGzipBytes: 0 });
    expect(report.ok).toBe(true);
    expect(report.text).toMatch(/About \d+\.\d KB of it is the text of my-site\//);
  });

  it('allows exactly the limit', () => {
    expect(sizeReport({ files: [], totalGzipBytes: INITIAL_JS_LIMIT_BYTES }).ok).toBe(true);
    expect(sizeReport({ files: [], totalGzipBytes: INITIAL_JS_LIMIT_BYTES + 1 }).ok).toBe(false);
  });
});
