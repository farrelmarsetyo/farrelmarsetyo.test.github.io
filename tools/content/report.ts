// Turns the loader's messages into something a person can read.
//
// The report is grouped by file with the mistakes that stop the build first,
// then a "Still to do" list of everything that says TODO, then one summary
// line. It never contains a stack trace.

import { appendFileSync } from 'node:fs';
import { isAbsolute, posix, relative, sep } from 'node:path';
import type { SiteContent } from '../../src/content/types.ts';
import type { Message, MessageLevel } from './messages.ts';
import { plural } from './text.ts';

const ORDER: MessageLevel[] = ['error', 'warning', 'note', 'todo'];
const LABEL: Record<MessageLevel, string> = {
  error: 'MISTAKE',
  warning: 'Warning',
  note: 'Note',
  todo: 'To do',
};

export interface ReportOptions {
  /** How the content folder is named in the heading, e.g. "my-site". */
  folderName?: string;
}

export function countMessages(messages: Message[]): Record<MessageLevel, number> {
  const counts: Record<MessageLevel, number> = { error: 0, warning: 0, todo: 0, note: 0 };
  for (const m of messages) counts[m.level]++;
  return counts;
}

/** "projects/igem-2025.md, line 4" */
export function where(message: Message): string {
  return message.line === undefined ? message.file : `${message.file}, line ${message.line}`;
}

function byFile(messages: Message[]): Map<string, Message[]> {
  const groups = new Map<string, Message[]>();
  for (const m of messages) {
    const list = groups.get(m.file) ?? [];
    list.push(m);
    groups.set(m.file, list);
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level) || (a.line ?? 0) - (b.line ?? 0),
    );
  }
  // Files with mistakes first, then files with warnings, then the rest.
  const rank = (list: Message[]) => Math.min(...list.map((m) => ORDER.indexOf(m.level)));
  return new Map([...groups.entries()].sort((a, b) => rank(a[1]) - rank(b[1])));
}

/** The TODOs, file by file in the order the files were read, top to bottom. */
function sortedTodos(messages: Message[]): Message[] {
  const todos = messages.filter((m) => m.level === 'todo');
  const files = [...new Set(todos.map((m) => m.file))];
  return todos.sort(
    (a, b) => files.indexOf(a.file) - files.indexOf(b.file) || (a.line ?? 0) - (b.line ?? 0),
  );
}

export function summaryLine(messages: Message[], site?: SiteContent): string {
  const counts = countMessages(messages);
  const parts = [
    plural(counts.error, 'mistake to fix', 'mistakes to fix'),
    plural(counts.warning, 'warning', 'warnings'),
    plural(counts.todo, 'thing still to do', 'things still to do'),
  ];
  const published = site ? ` ${plural(site.items.length, 'item is', 'items are')} ready to show.` : '';
  const verdict =
    counts.error > 0
      ? 'The site was NOT updated: fix the mistakes above and it will build again.'
      : 'The site can be built.';
  return `Summary: ${parts.join(', ')}.${published} ${verdict}`;
}

/** The report as plain text, for the terminal and the build log. */
export function formatReport(
  messages: Message[],
  site?: SiteContent,
  options: ReportOptions = {},
): string {
  const folder = options.folderName ?? 'my-site';
  const out: string[] = [`Content check of ${folder}/`, ''];

  const problems = messages.filter((m) => m.level !== 'todo');
  if (problems.length === 0) {
    out.push('No mistakes and no warnings.', '');
  } else {
    for (const [file, list] of byFile(problems)) {
      out.push(file);
      for (const m of list) out.push(`  ${LABEL[m.level]}: ${where(m)}: ${m.text}`);
      out.push('');
    }
  }

  const todos = sortedTodos(messages);
  if (todos.length > 0) {
    out.push('Still to do (these say TODO, so they are left off the site for now):');
    for (const m of todos) out.push(`  - ${where(m)}: ${m.text}`);
    out.push('');
  }

  out.push(summaryLine(messages, site));
  return out.join('\n');
}

/**
 * The headings of the report on the summary page of a publishing run.
 * my-site/START-HERE.md tells Farrel to look for these words, and
 * tools/build/publish-report.sh (which puts the verdict above this report)
 * recognises the report by "## The site was not updated" on its first line
 * and by "### Mistakes to fix". Change them in all three places or in none.
 */
export const SUMMARY_HEADINGS = {
  ok: 'Content check',
  failed: 'The site was not updated',
  error: 'Mistakes to fix',
  warning: 'Warnings',
  note: 'Notes',
  todo: 'Still to do',
} as const;

/** The same report as Markdown, for the summary page of a GitHub build. */
export function formatMarkdownReport(messages: Message[], site?: SiteContent): string {
  const counts = countMessages(messages);
  const out: string[] = [
    `## ${counts.error > 0 ? SUMMARY_HEADINGS.failed : SUMMARY_HEADINGS.ok}`,
    '',
    // On this page the list comes after the summary line, not before it.
    summaryLine(messages, site).replace(/^Summary: /, '').replace('the mistakes above', 'the mistakes below'),
    '',
  ];
  const section = (title: string, level: MessageLevel) => {
    const list = messages.filter((m) => m.level === level);
    if (list.length === 0) return;
    out.push(`### ${title}`, '');
    for (const m of list) out.push(`- **${where(m)}**: ${m.text.replace(/([<>|])/g, '\\$1')}`);
    out.push('');
  };
  section(SUMMARY_HEADINGS.error, 'error');
  section(SUMMARY_HEADINGS.warning, 'warning');
  section(SUMMARY_HEADINGS.note, 'note');
  section(SUMMARY_HEADINGS.todo, 'todo');
  return out.join('\n');
}

function escapeData(text: string): string {
  return text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(text: string): string {
  return escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * Lines that make GitHub mark the mistake on the file itself.
 * `folderPath` is the content folder relative to the repository, e.g. "my-site".
 */
export function githubAnnotations(messages: Message[], folderPath: string): string[] {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.level !== 'error' && m.level !== 'warning') continue;
    const file = posix.join(folderPath.split(sep).join('/'), m.file);
    const properties = [`file=${escapeProperty(file)}`];
    if (m.line !== undefined) properties.push(`line=${m.line}`);
    lines.push(`::${m.level} ${properties.join(',')}::${escapeData(`${where(m)}: ${m.text}`)}`);
  }
  return lines;
}

/**
 * Prints the report. On GitHub it also marks each mistake on its file and
 * adds the report to the build's summary page.
 */
export function printReport(
  messages: Message[],
  site: SiteContent | undefined,
  contentDir: string,
  env: NodeJS.ProcessEnv = process.env,
  print: (text: string) => void = (text) => console.log(text),
): void {
  const root = env.GITHUB_WORKSPACE ?? process.cwd();
  // The heading names the folder that was read: "my-site" for the site's own, the whole path for a
  // folder somewhere else (a test copy), so nobody takes one report for the other.
  const inside = relative(root, contentDir);
  const folderName = (inside === '' || inside.startsWith('..') || isAbsolute(inside) ? contentDir : inside).split(sep).join('/').replace(/\/+$/, '');
  print(formatReport(messages, site, { folderName }));
  if (!env.GITHUB_ACTIONS) return;
  for (const line of githubAnnotations(messages, relative(root, contentDir) || '.')) print(line);
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(env.GITHUB_STEP_SUMMARY, `${formatMarkdownReport(messages, site)}\n`);
    } catch {
      // The summary page is a convenience; the report above is already printed.
    }
  }
}
