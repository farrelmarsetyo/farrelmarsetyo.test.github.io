// The report Farrel reads in the build log.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Message } from './messages.ts';
import { formatMarkdownReport, formatReport, githubAnnotations, printReport } from './report.ts';

const MESSAGES: Message[] = [
  { level: 'todo', file: 'settings.yml', line: 40, field: 'photo', text: '"photo" still says TODO, so no photo is shown.' },
  { level: 'warning', file: 'settings.yml', line: 12, text: '"menu-width" is 9000, but it has to be a whole number from 220 to 420. Using 300 for now.' },
  { level: 'note', file: 'settings.yml', line: 5, text: 'a note.' },
  { level: 'error', file: 'projects/igem-2025.md', line: 4, text: 'the date "Oct 25" isn\'t a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).' },
  { level: 'error', file: 'publications/a.md', text: 'there is no title. Add one, 100% sure.' },
];

describe('the report', () => {
  it('groups by file, mistakes first, each as "file, line N: text"', () => {
    const report = formatReport(MESSAGES);
    const lines = report.split('\n');
    expect(lines[0]).toBe('Content check of my-site/');
    expect(report).toContain(
      '  MISTAKE: projects/igem-2025.md, line 4: the date "Oct 25" isn\'t a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).',
    );
    expect(report).toContain('  MISTAKE: publications/a.md: there is no title.');
    expect(report).toContain('  Warning: settings.yml, line 12: "menu-width" is 9000');
    // Files with mistakes come before files with only warnings.
    expect(report.indexOf('projects/igem-2025.md')).toBeLessThan(report.indexOf('\nsettings.yml'));
    // Within a file: warning before note.
    expect(report.indexOf('Warning: settings.yml')).toBeLessThan(report.indexOf('Note: settings.yml'));
  });

  it('ends with the list of TODOs and a one-line summary', () => {
    const lines = formatReport(MESSAGES).split('\n');
    const start = lines.findIndex((l) => l.startsWith('Still to do'));
    expect(start).toBeGreaterThan(0);
    expect(lines[start + 1]).toBe('  - settings.yml, line 40: "photo" still says TODO, so no photo is shown.');
    expect(lines[lines.length - 1]).toBe(
      'Summary: 2 mistakes to fix, 1 warning, 1 thing still to do. The site was NOT updated: fix the mistakes above and it will build again.',
    );
  });

  it('says so when there is nothing to report', () => {
    const report = formatReport([]);
    expect(report).toContain('No mistakes and no warnings.');
    expect(report).toContain('Summary: 0 mistakes to fix, 0 warnings, 0 things still to do. The site can be built.');
  });

  it('never contains a stack trace', () => {
    expect(formatReport(MESSAGES)).not.toMatch(/\n\s+at .+:\d+:\d+|Error:|node_modules/);
  });

  it('marks mistakes and warnings on their files for GitHub', () => {
    expect(githubAnnotations(MESSAGES, 'my-site')).toEqual([
      '::warning file=my-site/settings.yml,line=12::settings.yml, line 12: "menu-width" is 9000, but it has to be a whole number from 220 to 420. Using 300 for now.',
      '::error file=my-site/projects/igem-2025.md,line=4::projects/igem-2025.md, line 4: the date "Oct 25" isn\'t a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).',
      '::error file=my-site/publications/a.md::publications/a.md: there is no title. Add one, 100%25 sure.',
    ]);
  });

  it('writes a Markdown version to the GitHub summary page', () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-report-'));
    const summary = join(dir, 'summary.md');
    const printed: string[] = [];
    printReport(
      MESSAGES,
      undefined,
      join(dir, 'my-site'),
      { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: dir, GITHUB_STEP_SUMMARY: summary },
      (text) => printed.push(text),
    );
    expect(printed[0]).toContain('Content check of my-site/');
    expect(printed.filter((l) => l.startsWith('::error file=my-site/'))).toHaveLength(2);
    expect(printed.filter((l) => l.startsWith('::warning file=my-site/'))).toHaveLength(1);
    const markdown = readFileSync(summary, 'utf8');
    expect(markdown).toContain('## The site was not updated');
    expect(markdown).toContain('### Mistakes to fix');
    expect(markdown).toContain('- **projects/igem-2025.md, line 4**: the date "Oct 25"');
    expect(markdown).toContain('### Still to do');
    expect(markdown).toBe(`${formatMarkdownReport(MESSAGES)}\n`);
  });

  it('prints only the plain report outside GitHub', () => {
    const printed: string[] = [];
    printReport(MESSAGES, undefined, '/somewhere/my-site', {}, (text) => printed.push(text));
    expect(printed).toHaveLength(1);
  });

  it('names the folder that was read: "my-site" for the site\'s own, the whole path for a copy somewhere else', () => {
    const heading = (contentDir: string): string => {
      const printed: string[] = [];
      printReport(MESSAGES, undefined, contentDir, {}, (text) => printed.push(text));
      return printed[0].split('\n')[0];
    };
    expect(heading(join(process.cwd(), 'my-site'))).toBe('Content check of my-site/');
    const elsewhere = join(tmpdir(), 'a-test-copy', 'site-a');
    expect(heading(elsewhere)).toBe(`Content check of ${elsewhere.split('\\').join('/')}/`);
  });
});
