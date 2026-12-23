import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { loadSite } from '../content/loadSite.ts';
import { SETTINGS, loadTestSite } from '../content/testSite.ts';
import { jsonLdTag, personData, personJsonLd } from './person.ts';

describe('the schema.org description of the person', () => {
  it('holds the facts of settings.yml and nothing else', async () => {
    const { site } = await loadTestSite();
    const person = personData(site, { address: 'https://name.github.io', base: '/' });
    expect(person).toEqual({
      '@type': 'Person',
      '@id': 'https://name.github.io/#person',
      name: 'Test Person',
      jobTitle: 'A tagline',
      description: 'A short bio.',
      affiliation: { '@type': 'Organization', name: 'Some University' },
      url: 'https://name.github.io/',
      sameAs: ['https://github.com/example'],
    });
  });

  it('never contains the email address, a link that says TODO, or anything it was not given', async () => {
    const settings = SETTINGS.replace('  GitHub: https://github.com/example', '  GitHub: https://github.com/example\n  ORCID: TODO\n  LinkedIn: https://www.linkedin.com/in/example');
    const { site } = await loadTestSite({ 'settings.yml': settings });
    const text = JSON.stringify(personJsonLd(site, { address: 'https://name.github.io', base: '/' }, 'home'));
    expect(text).not.toContain('person@example.com');
    expect(text).not.toContain('mailto');
    expect(text).not.toContain('TODO');
    expect(text).not.toContain('cv.pdf');
    for (const invented of ['alumniOf', 'birthDate', 'address', 'telephone', 'email', 'knowsAbout', 'award', 'image']) expect(text).not.toContain(`"${invented}"`);
    expect(personData(site, { address: null, base: '/' }).sameAs).toEqual(['https://github.com/example', 'https://www.linkedin.com/in/example']);
  });

  it('leaves out what is empty', async () => {
    const bare = SETTINGS.replace('tagline: A tagline', 'tagline: TODO').replace('bio: A short bio.', 'bio: TODO').replace('affiliation: Some University', 'affiliation: TODO').replace(/links:\n {2}Email: .*\n {2}GitHub: .*\n/, 'links:\n  GitHub: TODO\n');
    const { site } = await loadTestSite({ 'settings.yml': bare });
    expect(personData(site, { address: null, base: '/' })).toEqual({ '@type': 'Person', name: 'Test Person' });
  });

  it('has the photo only when there is one, with its full address', async () => {
    const photo = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#888888' } }).jpeg().toBuffer();
    const made = await loadTestSite({ 'settings.yml': SETTINGS.replace('photo: TODO', 'photo: me.jpg'), 'images/me.jpg': photo });
    // The same content as the site would have under a repository's address.
    const { site } = await loadSite(made.dir, { base: '/some-repo/', cacheDir: `${made.dir}/.image-cache` });
    const known = personData(site, { address: 'https://name.github.io/some-repo', base: '/some-repo/' });
    expect(known.image).toMatch(/^https:\/\/name\.github\.io\/some-repo\/img\/[^/]+\.webp$/);
    // Without the site's address a picture has no full address, so it waits.
    expect(personData(site, { address: null, base: '/some-repo/' }).image).toBeUndefined();
  });

  it('adds the site itself on the start page when the address is known', async () => {
    const { site } = await loadTestSite();
    const home = personJsonLd(site, { address: 'https://name.github.io', base: '/' }, 'home');
    expect(home['@context']).toBe('https://schema.org');
    const graph = home['@graph'] as Record<string, unknown>[];
    expect(graph.map((node) => node['@type'])).toEqual(['WebSite', 'Person']);
    expect(graph[0]).toMatchObject({ url: 'https://name.github.io/', name: 'Test Person', about: { '@id': 'https://name.github.io/#person' } });
    const about = personJsonLd(site, { address: 'https://name.github.io', base: '/' }, 'about');
    expect(about).toMatchObject({ '@context': 'https://schema.org', '@type': 'Person', name: 'Test Person' });
    const unknown = personJsonLd(site, { address: null, base: '/' }, 'home');
    expect(unknown).toMatchObject({ '@context': 'https://schema.org', '@type': 'Person' });
    expect(unknown.url).toBeUndefined();
    expect(unknown['@id']).toBeUndefined();
  });

  it('is written so that no text can end the script tag early', () => {
    const tag = jsonLdTag({ name: 'A </script> B & <b>' });
    expect(tag.startsWith('<script type="application/ld+json">')).toBe(true);
    expect(tag.match(/<\/script>/g)).toHaveLength(1);
    expect(JSON.parse(tag.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, ''))).toEqual({ name: 'A </script> B & <b>' });
  });
});
