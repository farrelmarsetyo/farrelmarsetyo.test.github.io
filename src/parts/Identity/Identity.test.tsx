import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { settings, site, wording } from '../../content';
import type { SiteImage, SiteLink } from '../../content';
import { RouterProvider, routes } from '../../routing';
import { IdentityDetails, IdentityDetailsView, IdentityName } from './Identity';
import type { IdentityDetailsViewProps } from './Identity';
import { LEAD_LENGTH, leadOfBio } from './bioLead';

const at = (path: string, element: ReactElement): string => renderToString(<RouterProvider initialPath={path}>{element}</RouterProvider>);

const LINKS: SiteLink[] = [
  { name: 'Email', address: 'person@example.org', href: 'mailto:person@example.org', kind: 'email' },
  { name: 'GitHub', address: 'https://github.com/example', href: 'https://github.com/example', kind: 'web' },
];

const PHOTO: SiteImage = {
  kind: 'image',
  alt: 'Test Person',
  width: 640,
  height: 640,
  variants: [
    { width: 112, height: 112, url: '/images/p-112.jpg' },
    { width: 640, height: 640, url: '/images/p-640.jpg' },
  ],
};

const details = (props: Partial<IdentityDetailsViewProps>): string =>
  renderToString(<IdentityDetailsView photo={null} line="" bioHtml="" links={[]} cvUrl={null} {...props} />);

describe('IdentityName', () => {
  it('is the name, as a link to the start page', () => {
    const html = at('/about/', <IdentityName />);
    expect(html).toContain('class="identity__name"');
    expect(html).toContain(`href="${routes.hrefFor({ path: '/' })}"`);
    expect(html).toContain(`>${settings.name}</a>`);
    expect(html).not.toContain('<img');
  });
});

describe('IdentityDetailsView', () => {
  it('shows nothing at all when nothing is filled in', () => {
    expect(details({})).toBe('');
  });

  it('shows only what is filled in', () => {
    const bioOnly = details({ bioHtml: 'A <em>short</em> bio.' });
    expect(bioOnly).toContain('A <em>short</em> bio.');
    expect(bioOnly).not.toContain('identity__links');
    expect(bioOnly).not.toContain('identity__lead');
    expect(bioOnly).not.toContain('<img');
    const lineOnly = details({ line: 'Medical student' });
    expect(lineOnly).toContain('>Medical student</p>');
    expect(lineOnly).not.toContain('identity__bio');
  });

  it('offers "More" under a long bio, closed at first, and nothing under a short one', () => {
    const long = details({ bioHtml: `${'A sentence about my work. '.repeat(12)}<a href="/about/">More about me</a>.` });
    const button = /<button[^>]*class="identity__more"[^>]*>[^<]*<\/button>/.exec(long)?.[0] ?? '';
    expect(button).toContain(`>${wording.menu.bioMore}</button>`);
    expect(button).toContain('aria-expanded="false"');
    // The button says which text it opens, and the whole bio is in the page either way.
    const id = /aria-controls="([^"]+)"/.exec(button)?.[1];
    expect(long).toContain(`id="${id}"`);
    expect(long).toContain('data-open="false"');
    expect(long).toContain('More about me');
    expect(details({ bioHtml: 'A <em>short</em> bio.' })).not.toContain('<button');
  });

  it('shows whole sentences before "More", never a piece of one', () => {
    const bio =
      'I work on genomics, structural biology, and clinical and neuromuscular genetics. ' +
      'With iGEM UGM I won Gold Medals in 2023 and 2025, and I have been the team\'s Wet Lab Leader. ' +
      'I\'m a medical student at Universitas Gadjah Mada in Indonesia.';
    const html = details({ bioHtml: bio });
    const spans = [...html.matchAll(/<span class="rich-text[^"]*">([\s\S]*?)<\/span>/g)];
    expect(spans).toHaveLength(2);
    // Shown at once: the first sentence (about three lines), ending on its full stop.
    expect(spans[0][0]).toContain('class="rich-text"');
    expect(spans[0][1]).toBe(
      'I work on genomics, structural biology, and clinical and neuromuscular genetics.',
    );
    // After "More": the rest, whole sentences, in the page from the start.
    expect(spans[1][0]).toContain('class="rich-text identity__bio-rest"');
    expect(spans[1][1]).toBe(
      ' With iGEM UGM I won Gold Medals in 2023 and 2025, and I have been the team\'s Wet Lab Leader. I\'m a medical student at Universitas Gadjah Mada in Indonesia.',
    );
    // Nothing is cut by counting lines any more.
    expect(html).not.toContain('line-clamp');
  });
  it('makes email a mailto link that stays in the same tab', () => {
    const html = details({ links: LINKS });
    expect(html).toContain('<a href="mailto:person@example.org">Email</a>');
  });

  it('opens other sites in a new tab, safely, and says so to screen readers', () => {
    const html = details({ links: LINKS });
    const github = /<a[^>]*href="https:\/\/github.com\/example"[^>]*>.*?<\/a>/.exec(html.replace(/<!-- -->/g, ''))?.[0] ?? '';
    expect(github).toContain('target="_blank"');
    expect(github).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(github).toContain(`(${wording.accessibility.externalLink})`);
    expect(html).toContain(`aria-label="${wording.content.links}"`);
  });

  it('adds the CV after the links when there is one', () => {
    const html = details({ links: LINKS, cvUrl: '/files/cv.pdf' });
    expect(html).toMatch(new RegExp(`<a href="/files/cv.pdf"[^>]*>${wording.menu.cv}<`));
    expect(html.indexOf('/files/cv.pdf')).toBeGreaterThan(html.indexOf('github.com'));
    expect(details({ cvUrl: '/files/cv.pdf' })).toContain('identity__links');
    expect(details({ links: LINKS })).not.toContain(wording.menu.cv + '<');
  });

  it('shows the photo small, with its description and the sizes the browser can choose from', () => {
    const html = details({ photo: PHOTO, line: 'Medical student' });
    expect(html).toContain('src="/images/p-112.jpg"');
    expect(html).toContain('srcSet="/images/p-112.jpg 112w, /images/p-640.jpg 640w"');
    expect(html).toContain('alt="Test Person"');
    expect(html).toMatch(/width="64"[^>]*height="64"/);
  });

  it('leaves out a photo whose file was not found', () => {
    const html = details({ photo: { kind: 'placeholder', alt: 'No picture yet' }, line: 'Medical student' });
    expect(html).not.toContain('<img');
    expect(html).toContain('Medical student');
  });
});

describe("IdentityDetails with today's my-site/", () => {
  const html = renderToString(<IdentityDetails />);

  it('shows the bio exactly as the content loader prepared it, in one or two parts', () => {
    if (settings.bioHtml === '') return;
    const { lead, rest } = leadOfBio(settings.bioHtml);
    expect(lead + rest).toBe(settings.bioHtml);
    expect(html).toContain(`<span class="rich-text">${lead}</span>`);
    if (rest !== '') expect(html).toContain(`<span class="rich-text identity__bio-rest">${rest}</span>`);
  });

  it('shows the first part of the shipped bio without cutting a sentence: it ends on a full stop', () => {
    if (settings.bioHtml === '') return;
    const { lead } = leadOfBio(settings.bioHtml);
    expect(lead.trim()).toMatch(/[.!?]$/);
    // About the three lines the menu column should give the bio.
    expect(lead.replace(/<[^>]*>/g, '').length).toBeLessThanOrEqual(LEAD_LENGTH);
  });

  it('shows the tagline, or the affiliation when there is no tagline', () => {
    const line = settings.tagline !== '' ? settings.tagline : settings.affiliation;
    if (line !== '') expect(html).toContain(`>${line}</p>`);
    if (settings.tagline !== '' && settings.affiliation !== '' && !settings.bio.includes(settings.affiliation)) {
      expect(html).not.toContain(settings.affiliation);
    }
  });

  it('lists exactly the links that are filled in', () => {
    for (const link of settings.links) expect(html).toContain(`href="${link.href}"`);
    expect(html.match(/<li/g)?.length ?? 0).toBe(settings.links.length + (site.cv ? 1 : 0));
  });
});
