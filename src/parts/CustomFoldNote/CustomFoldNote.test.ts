import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { wording } from '../../content';
import { proteinStore } from '../../state/proteinStore';
import { CustomFoldNote, CustomFoldNoteText } from './CustomFoldNote';

/** What the part writes for the state the store is in now (the server renders from the store's starting state). */
function render(): string {
  return renderToString(createElement(CustomFoldNote));
}

afterEach(() => {
  proteinStore.reset();
});

describe('CustomFoldNote', () => {
  it('shows nothing for the proteins that come with the site', () => {
    expect(render()).toBe('');
  });

  it('the store starts without an estimated protein and without an overrun', () => {
    expect(proteinStore.getServerState().estimated).toBe(false);
    expect(proteinStore.getServerState().foldStalled).toBe(false);
  });

  it('for a protein from the viewer says that its settings were estimated, and nothing more while all is well', () => {
    const html = renderToString(createElement(CustomFoldNoteText, { id: '1CRN', stalled: false, onTryAgain: () => undefined }));
    expect(html).toContain('Settings for 1CRN were estimated automatically, not checked by hand.');
    expect(html).toContain('role="status"');
    expect(html).not.toContain('<button');
    expect(html).not.toContain(wording.viewer.notFoldedYet);
  });

  it('says plainly when the fold has not completed, and offers to try again', () => {
    const html = renderToString(createElement(CustomFoldNoteText, { id: '1HHP', stalled: true, onTryAgain: () => undefined }));
    expect(html).toContain('This one has not folded yet. Automatic settings do not suit every protein. Try again or pick another.');
    expect(html).toContain('Settings for 1HHP were estimated automatically, not checked by hand.');
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Try again<\/button>/);
  });

  it('has its sentences in my-site/wording.yml, with the words the site promised', () => {
    const words = wording.viewer;
    expect(words.estimatedNote).toContain('{id}');
    expect(words.estimatedNote).toMatch(/estimated automatically/);
    expect(words.notFoldedYet).toMatch(/has not folded yet/);
    expect(words.notFoldedYet).toMatch(/Automatic settings do not suit every protein/);
    expect(words.foldTryAgain.length).toBeGreaterThan(0);
    expect(words.aboutEstimated).toMatch(/estimated automatically/);
    expect(words.aboutEstimated).toMatch(/checked them by hand/);
    // The protein is listed under its PDB id, so the small line under it gives the length and where it came from, not the id again.
    expect(words.fromViewerDetail).toContain('{n}');
    expect(words.fromViewerDetail).toMatch(/from the viewer/);
  });
});
