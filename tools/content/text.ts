// Small text helpers shared by the content loader.

/**
 * True when the text contains the word TODO (capitals, as a whole word), or
 * is nothing but that word in any letters ("todo", "Todo", "To do").
 * Inside a sentence only the capitals count: "what to do next" is real text.
 */
export function hasTodo(text: string): boolean {
  return /\bTODO\b/.test(text) || /^\s*to[ -]?do\s*[.:!]?\s*$/i.test(text);
}

/** True when the text is nothing but the word TODO (in any letters). */
export function isOnlyTodo(text: string): boolean {
  return /^\s*to[ -]?do\s*[.:!]?\s*$/i.test(text);
}

/**
 * "To do: write this" or "todo (my role)": a text that starts like a
 * placeholder, but only TODO in capitals keeps a text off the site. Callers
 * warn about these. ("my todo list" in the middle of a sentence is real text.)
 */
export function looksLikeTodo(text: string): boolean {
  if (hasTodo(text)) return false;
  return /^\s*to[ -]?do\s*[:(\u2013\u2014-]/i.test(text);
}

/** What to say about a text that looksLikeTodo. */
export const TODO_CAPITALS_HELP =
  'If it is a placeholder for something you have not written yet, write TODO in capital letters: only that keeps it off the site.';

/** Number of single-character edits (insert, delete, swap, replace) between two words. */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = [];
  for (let i = 0; i < rows; i++) {
    d.push(new Array<number>(cols).fill(0));
    d[i][0] = i;
  }
  for (let j = 0; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function squash(word: string): string {
  return word.toLowerCase().replace(/[\s_-]+/g, '');
}

/**
 * The candidate that looks most like `word`, or null when nothing is close.
 * Capitals, spaces, hyphens and underscores are ignored when comparing.
 */
export function closest(word: string, candidates: readonly string[]): string | null {
  const w = squash(word);
  if (w.length === 0) return null;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const c = squash(candidate);
    let distance = editDistance(w, c);
    // "colour" for "colours-light" or "width" for "menu-width" is still a useful hint.
    if (distance > 0 && w.length >= 4 && (c.startsWith(w) || c.endsWith(w))) {
      distance = Math.min(distance, 2);
    }
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  const allowed = Math.max(2, Math.floor(w.length / 3));
  return bestDistance <= allowed ? best : null;
}

/** " Did you mean "x"?" or an empty string. Starts with a space so it can be appended. */
export function didYouMean(word: string, candidates: readonly string[]): string {
  const guess = closest(word, candidates);
  return guess !== null && guess !== word ? ` Did you mean "${guess}"?` : '';
}

/** "a, b or c" */
export function orList(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/** "a, b and c" */
export function andList(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The first few words of a text, for pointing at a paragraph in a message. */
export function preview(text: string, max = 48): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** hide-sidebars -> hideSidebars */
export function kebabToCamel(key: string): string {
  return key.replace(/-+([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase());
}

/** hideSidebars -> hide-sidebars */
export function camelToKebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
