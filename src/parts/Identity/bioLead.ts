// bioLead: decides how much of the bio the menu column shows before "More".
// The answer is always whole sentences: the first one, and the ones after it
// for as long as they fit in about 100 characters (about three lines of the
// menu column). Nothing is ever cut in the middle of a sentence, at any
// width, and nothing has to be measured on screen.
// Safe to change: LEAD_LENGTH below (more = more of the bio before "More").
// The bio itself is in my-site/settings.yml.

/** About how many characters of the bio are shown before "More". The first sentence is shown whole, however long. */
export const LEAD_LENGTH = 100;

/** A full stop after one of these is not the end of a sentence ("Dr. Sari", "e.g. this"). */
const NOT_AN_END = /(?:^|[\s(>])(?:Dr|Mr|Mrs|Ms|Prof|St|No|vs|etc|e\.g|i\.e|cf|approx|Fig|al|Jr|Sr|[A-Z])$/;

/** The bio (HTML from the content loader) cut into its sentences. Joined again, they are the bio, character for character. */
export function sentencesOf(html: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  /** How many elements (a link, bold) are open: a sentence never ends inside one. */
  let open = 0;
  for (let i = 0; i < html.length; i++) {
    const char = html[i];
    if (char === '<') {
      const end = html.indexOf('>', i);
      if (end < 0) break;
      const tag = html.slice(i, end + 1);
      if (tag.startsWith('</')) open = Math.max(0, open - 1);
      else if (!tag.endsWith('/>') && !/^<(br|img|hr)\b/i.test(tag)) open++;
      i = end;
      continue;
    }
    if (open > 0 || !'.!?'.includes(char)) continue;
    // The sentence ends here if a space follows, and after it a capital letter, a digit, a quote or a link.
    const after = /^[)\]"'\u201d\u2019]*(\s+)(?=[A-Z0-9<&"'(\[\u201c\u2018])/.exec(html.slice(i + 1));
    if (!after) continue;
    if (char === '.' && NOT_AN_END.test(html.slice(start, i))) continue;
    // The space goes with the sentence that follows, so that the first part ends on its full stop.
    const end = i + 1 + after[0].length - after[1].length;
    sentences.push(html.slice(start, end));
    start = end;
  }
  if (start < html.length) sentences.push(html.slice(start));
  return sentences;
}

/** What a visitor reads: the text without its tags. */
function visibleLength(html: string): number {
  return html.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, 'x').trim().length;
}

/**
 * The bio in two parts: `lead` is shown at once, `rest` after "More"
 * ('' when the whole bio is shown at once). lead + rest is the bio unchanged.
 */
export function leadOfBio(html: string, length = LEAD_LENGTH): { lead: string; rest: string } {
  const sentences = sentencesOf(html);
  let lead = sentences[0] ?? '';
  let taken = 1;
  while (taken < sentences.length && visibleLength(lead + sentences[taken]) <= length) {
    lead += sentences[taken];
    taken++;
  }
  return { lead, rest: sentences.slice(taken).join('') };
}
