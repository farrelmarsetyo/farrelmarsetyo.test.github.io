import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NOT_FOUND_FILE, hasNotFoundPage, notFoundPage, notFoundPageProblem, startPageSource } from './notFoundPage.ts';

const folders: string[] = [];
function folder(): string {
  const made = mkdtempSync(join(tmpdir(), 'not-found-page-'));
  folders.push(made);
  return made;
}
afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

const PAGE = '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>';

describe('404.html, the page a static host serves for /view/1UBQ/', () => {
  it('is called what GitHub Pages looks for', () => {
    expect(NOT_FOUND_FILE).toBe('404.html');
  });

  it('takes the text of the finished start page', () => {
    expect(startPageSource({ 'index.html': { type: 'asset', source: PAGE } })).toBe(PAGE);
    expect(startPageSource({ 'index.html': { type: 'asset', source: new TextEncoder().encode(PAGE) } })).toBe(PAGE);
  });

  it('finds no start page when there is none, when it is empty, or when the name belongs to a script', () => {
    expect(startPageSource({})).toBeNull();
    expect(startPageSource({ 'index.html': { type: 'asset', source: '  \n' } })).toBeNull();
    expect(startPageSource({ 'index.html': { type: 'chunk' } })).toBeNull();
    expect(startPageSource({ 'other.html': { type: 'asset', source: PAGE } })).toBeNull();
  });

  it('the plugin puts a copy of the start page among the files, under the name 404.html', () => {
    const plugin = notFoundPage();
    const emitted: { type: string; fileName?: string; source?: unknown }[] = [];
    const context = {
      emitFile: (file: { type: string; fileName?: string; source?: unknown }) => emitted.push(file),
      error: (message: string): never => {
        throw new Error(message);
      },
    };
    const generateBundle = plugin.generateBundle as unknown as (this: typeof context, options: unknown, bundle: unknown) => void;
    generateBundle.call(context, {}, { 'index.html': { type: 'asset', source: PAGE }, 'assets/main.js': { type: 'chunk' } });
    expect(emitted).toEqual([{ type: 'asset', fileName: '404.html', source: PAGE }]);
    // It runs after Vite has finished index.html, and only when the site is built.
    expect(plugin.enforce).toBe('post');
    expect(plugin.apply).toBe('build');
  });

  it('the plugin stops the build with a plain message when there is no start page to copy', () => {
    const plugin = notFoundPage();
    const context = {
      emitFile: (): void => undefined,
      error: (message: string): never => {
        throw new Error(message);
      },
    };
    const generateBundle = plugin.generateBundle as unknown as (this: typeof context, options: unknown, bundle: unknown) => void;
    expect(() => generateBundle.call(context, {}, {})).toThrow(/THE BUILD STOPPED: I could not find the site's start page/);
  });

  it('the check after the build passes only when 404.html is there and not empty', () => {
    const dist = folder();
    expect(hasNotFoundPage(dist)).toBe(false);
    writeFileSync(join(dist, '404.html'), '');
    expect(hasNotFoundPage(dist)).toBe(false);
    writeFileSync(join(dist, '404.html'), PAGE);
    expect(hasNotFoundPage(dist)).toBe(true);
  });

  it('the plugin stops the build when the file did not reach the folder', () => {
    const plugin = notFoundPage();
    const dist = folder();
    const context = {
      error: (message: string): never => {
        throw new Error(message);
      },
    };
    const writeBundle = plugin.writeBundle as unknown as (this: typeof context, options: { dir?: string }) => void;
    expect(() => writeBundle.call(context, { dir: dist })).toThrow(/404\.html is missing or empty after the build/);
    writeFileSync(join(dist, '404.html'), PAGE);
    expect(() => writeBundle.call(context, { dir: dist })).not.toThrow();
  });

  it('says what is wrong, what it means and that my-site/ is not to blame, without a stack trace', () => {
    for (const what of ['no-start-page', 'not-written'] as const) {
      const text = notFoundPageProblem(what, 'dist');
      expect(text).toContain('THE BUILD STOPPED');
      expect(text).toContain('/view/1UBQ/');
      expect(text).toContain('not caused by anything in my-site/');
      expect(text).not.toMatch(/\bat .*\.ts:\d+/);
    }
  });
});
