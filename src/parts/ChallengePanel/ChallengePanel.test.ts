import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChallengePanel } from './ChallengePanel';

describe('ChallengePanel on the server', () => {
  it('renders without a browser as the start button', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(ChallengePanel));
    expect(html).toMatch(/<button[^>]*>Fold it yourself<\/button>/);
    expect(html).not.toContain('disabled');
    expect(html).not.toContain('Best');
  });

  it('can be switched off, and the slim version shows nothing before a game', () => {
    expect(renderToString(createElement(ChallengePanel, { disabled: true }))).toMatch(/<button[^>]*disabled[^>]*>Fold it yourself/);
    expect(renderToString(createElement(ChallengePanel, { variant: 'strip' }))).toBe('');
  });
});
