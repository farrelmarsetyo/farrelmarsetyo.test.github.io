// Reads the dates Farrel writes: 2025-10-25, 2025-10 or 2025.

import type { ItemDate } from '../../src/content/types.ts';
import { MONTH_KEYS } from './defaults.ts';
import type { Wording } from './defaults.ts';

const ENGLISH_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const HOW = 'Write it like 2025-10-25 (or 2025-10, or just 2025).';

export type DateResult = { ok: true; date: ItemDate } | { ok: false; problem: string };

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function fill(pattern: string, values: Record<string, string | number>): string {
  return pattern.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

export function parseDate(rawText: string, wording: Wording): DateResult {
  const raw = rawText.trim();
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(raw);
  if (!m) {
    return { ok: false, problem: `the date "${raw}" isn't a date I can read. ${HOW}` };
  }
  const year = Number(m[1]);
  const month = m[2] === undefined ? undefined : Number(m[2]);
  const day = m[3] === undefined ? undefined : Number(m[3]);

  if (year < 1900 || year > 2100) {
    return {
      ok: false,
      problem: `the date "${raw}" has the year ${year}, which looks like a typing mistake. ${HOW}`,
    };
  }
  if (month !== undefined && (month < 1 || month > 12)) {
    return {
      ok: false,
      problem: `the date "${raw}" has month ${month}, but months go from 01 to 12. The order is year-month-day: ${HOW.toLowerCase()}`,
    };
  }
  if (month !== undefined && day !== undefined) {
    const last = daysInMonth(year, month);
    if (day < 1 || day > last) {
      return {
        ok: false,
        problem: `the date "${raw}" doesn't exist: ${ENGLISH_MONTHS[month - 1]} ${year} has ${last} days. ${HOW}`,
      };
    }
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const normalised =
    month === undefined ? `${year}` : day === undefined ? `${year}-${pad(month)}` : `${year}-${pad(month)}-${pad(day)}`;

  let display = String(year);
  if (month !== undefined) {
    const monthName = wording.months[MONTH_KEYS[month - 1]];
    display =
      day === undefined
        ? fill(wording.dates.monthYear, { month: monthName, year })
        : fill(wording.dates.dayMonthYear, { day, month: monthName, year });
  }

  const date: ItemDate = {
    raw: normalised,
    year,
    sortKey: year * 10000 + (month ?? 0) * 100 + (day ?? 0),
    display,
  };
  if (month !== undefined) date.month = month;
  if (day !== undefined) date.day = day;
  return { ok: true, date };
}
