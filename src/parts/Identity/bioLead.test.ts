import { describe, expect, it } from 'vitest';
import { LEAD_LENGTH, leadOfBio, sentencesOf } from './bioLead';

describe('how much of the bio is shown before "More"', () => {
  it('cuts a text into its sentences, and joined again they are the text', () => {
    const text = 'I study medicine. I also do research! Does it fold? Yes.';
    expect(sentencesOf(text)).toEqual(['I study medicine.', ' I also do research!', ' Does it fold?', ' Yes.']);
    expect(sentencesOf(text).join('')).toBe(text);
    expect(sentencesOf('One sentence without an end')).toEqual(['One sentence without an end']);
    expect(sentencesOf('')).toEqual([]);
  });

  it('does not end a sentence inside a link, after a title or an initial, or at a decimal point', () => {
    expect(sentencesOf('I work with Dr. Sari on this. It is new.')).toEqual(['I work with Dr. Sari on this.', ' It is new.']);
    expect(sentencesOf('Supervised by A. B. Smith. More soon.')).toEqual(['Supervised by A. B. Smith.', ' More soon.']);
    expect(sentencesOf('My GPA is 3.90 of 4.00. Good.')).toEqual(['My GPA is 3.90 of 4.00.', ' Good.']);
    expect(sentencesOf('See <a href="/about/">About me. And more</a> here. Then this.')).toEqual([
      'See <a href="/about/">About me. And more</a> here.',
      ' Then this.',
    ]);
    // A sentence may start with a link.
    expect(sentencesOf('First. <a href="/about/">About</a> is next.')).toEqual(['First.', ' <a href="/about/">About</a> is next.']);
    expect(sentencesOf('I used e.g. Mol* for this. Done.')).toEqual(['I used e.g. Mol* for this.', ' Done.']);
  });

  it('shows the first sentence whole, however long, and the next ones while they fit', () => {
    const first = `${'word '.repeat(60).trim()}.`;
    expect(first.length).toBeGreaterThan(LEAD_LENGTH);
    expect(leadOfBio(`${first} Second.`)).toEqual({ lead: first, rest: ' Second.' });
    expect(leadOfBio('Short one. Short two. Short three.')).toEqual({ lead: 'Short one. Short two. Short three.', rest: '' });
    expect(leadOfBio('Short one. Short two. Short three.', 12)).toEqual({ lead: 'Short one.', rest: ' Short two. Short three.' });
    expect(leadOfBio('Short one. Short two. Short three.', 21)).toEqual({ lead: 'Short one. Short two.', rest: ' Short three.' });
    expect(leadOfBio('')).toEqual({ lead: '', rest: '' });
  });

  it('counts what a visitor reads, not the address inside a link', () => {
    const bio = `I work at <a href="https://example.org/${'x'.repeat(300)}" target="_blank">the lab</a>. I like it.`;
    expect(leadOfBio(bio).rest).toBe('');
  });
});
