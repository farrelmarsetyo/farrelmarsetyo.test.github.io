import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { FONTS } from '../content/fonts.ts';
import { loadSite } from '../content/loadSite.ts';
import { PROJECT, SETTINGS, loadTestSite } from '../content/testSite.ts';
import { backboneTrace, principalAxes } from './backbone.ts';
import { PICTURE_PANEL, PROTEIN_BOX, cardSvg, fitTitle, wrapText } from './ogCard.ts';
import { SMALLEST_CARD_PICTURE, cardKey, cardText, defaultProtein, makeOgPictures } from './ogImage.ts';
import { SYSTEM_FONT, outlineFont } from './outlineFont.ts';
import { OG_HEIGHT, OG_WIDTH } from './pageHead.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const COLOURS = { background: '#ffffff', text: '#16181d', muted: '#6a6f7a', line: '#e3e5e8', accent: '#0b6e69' };

describe('text on a preview picture', () => {
  it('breaks at spaces, cuts a word that is longer than a line, and ends in "…" when there is too much', () => {
    expect(wrapText('Farrel Alfaza Marsetyo', 15, 3)).toEqual(['Farrel Alfaza', 'Marsetyo']);
    expect(wrapText('  one   two  ', 20, 3)).toEqual(['one two']);
    expect(wrapText('', 20, 3)).toEqual([]);
    expect(wrapText('Pneumonoultramicroscopicsilicovolcanoconiosis today', 12, 9).join('')).toBe('Pneumonoultramicroscopicsilicovolcanoconiosistoday');
    const cut = wrapText('one two three four five six seven eight nine ten', 9, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1].endsWith('…')).toBe(true);
    for (const line of wrapText('one two three four five six seven eight nine ten eleven', 9, 3)) expect([...line].length).toBeLessThanOrEqual(9);
  });

  it('makes a long title smaller before it cuts it', () => {
    const short = fitTitle('Farrel Alfaza Marsetyo', 0.6);
    const long = fitTitle('A systematic review and meta-analysis of exon-skipping therapies in Duchenne muscular dystrophy', 0.6);
    expect(short.size).toBeGreaterThan(long.size);
    expect(short.lines).toEqual(['Farrel Alfaza', 'Marsetyo']);
    expect(long.lines.length).toBeLessThanOrEqual(4);
    expect(long.lines.join(' ')).toContain('Duchenne');
    const endless = fitTitle('word '.repeat(80), 0.6);
    expect(endless.lines).toHaveLength(4);
    expect(endless.lines[3].endsWith('…')).toBe(true);
  });

  it('draws the letters as shapes from the font files, for each typeface settings.yml can choose', () => {
    for (const id of Object.keys(FONTS) as (keyof typeof FONTS)[]) {
      const font = outlineFont(id, ROOT);
      expect(font.found).toBe(true);
      expect(font.advance).toBeGreaterThan(0.5);
      expect(font.advance).toBeLessThan(0.7);
      const svg = font.line('Farrel é · — 2025', 72, 200, 48, 700, '#16181d');
      expect(svg.startsWith('<path fill="#16181d" d="M')).toBe(true);
      // Shapes only: nothing that depends on a typeface being installed where the site is built.
      expect(svg).not.toContain('<text');
      expect(svg).not.toContain('font-family');
      expect(font.line('   ', 0, 0, 48, 400, '#000')).toBe('');
    }
  });

  it('falls back to plain text when the font files are missing, without failing', () => {
    const font = outlineFont('commit-mono', '/nowhere');
    expect(font).toBe(SYSTEM_FONT);
    expect(font.line('A <b> & "c"', 1, 2, 30, 400, '#000')).toContain('A &lt;b&gt; &amp; &quot;c&quot;');
  });
});

describe('the protein on a preview picture', () => {
  const model = defaultProtein(ROOT, '1YRF');

  it('is the backbone of the model that ships with the site: one bead per residue, joined by lines', () => {
    expect(model).not.toBeNull();
    if (!model) return;
    const svg = backboneTrace(model, PROTEIN_BOX, { ink: '#111111', paper: '#ffffff' });
    expect(svg.match(/<circle /g)).toHaveLength(model.n);
    expect(svg.match(/stroke="#111111"/g)).toHaveLength(model.n - 1);
    // Everything stays inside its box.
    for (const match of svg.matchAll(/cx="([\d.]+)" cy="([\d.]+)"/g)) {
      const [x, y] = [Number(match[1]), Number(match[2])];
      expect(x).toBeGreaterThanOrEqual(PROTEIN_BOX.x);
      expect(x).toBeLessThanOrEqual(PROTEIN_BOX.x + PROTEIN_BOX.width);
      expect(y).toBeGreaterThanOrEqual(PROTEIN_BOX.y);
      expect(y).toBeLessThanOrEqual(PROTEIN_BOX.y + PROTEIN_BOX.height);
    }
    expect(svg).not.toContain('NaN');
  });

  it('turns the chain, never mirrors it', () => {
    if (!model) return;
    const [e1, e2, e3] = principalAxes(model.native, model.n);
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (let k = 0; k < 3; k++) expect(e3[k]).toBeCloseTo(cross[k], 9);
    for (const e of [e1, e2, e3]) expect(Math.hypot(e[0], e[1], e[2])).toBeCloseTo(1, 9);
    expect(e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]).toBeCloseTo(0, 9);
  });

  it('draws nothing rather than something wrong', () => {
    expect(backboneTrace({ n: 1, native: [0, 0, 0] }, PROTEIN_BOX, { ink: '#000', paper: '#fff' })).toBe('');
    expect(backboneTrace({ n: 3, native: [0, 0, 0, 1, Number.NaN, 0, 2, 0, 0] }, PROTEIN_BOX, { ink: '#000', paper: '#fff' })).toBe('');
    expect(backboneTrace({ n: 5, native: [0, 0, 0] }, PROTEIN_BOX, { ink: '#000', paper: '#fff' })).toBe('');
    expect(defaultProtein(ROOT, '9ZZZ')).toBeNull();
    expect(defaultProtein('/nowhere', '1YRF')).toBeNull();
  });
});

describe('the preview pictures', () => {
  it('a card uses the colours of settings.yml and nothing brighter', () => {
    const svg = cardSvg({ label: 'Award · 2024', title: 'A title', subtitle: 'A subtitle', footer: 'Test Person' }, { colours: COLOURS, font: outlineFont('commit-mono', ROOT), protein: defaultProtein(ROOT, '1YRF') });
    expect(svg).toContain(`viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}"`);
    const used = new Set([...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((match) => match[0].toLowerCase()));
    expect([...used].sort()).toEqual(Object.values(COLOURS).sort());
    expect(svg).not.toMatch(/gradient|filter|<image/i);
  });

  it('are 1200 x 630 PNG files, one for the site, one per section and one per item, kept between builds', async () => {
    const { site } = await loadTestSite();
    const cacheDir = mkdtempSync(join(tmpdir(), 'site-og-'));
    const cards = [{ kind: 'site' }, { kind: 'section', section: 'research' }, { kind: 'item', slug: 'a-project' }, { kind: 'site' }] as const;
    const options = { site, root: ROOT, font: outlineFont(site.settings.font, ROOT), host: 'name.github.io', pictureFiles: new Map<string, string>(), cacheDir };
    const first = await makeOgPictures(cards, options);
    expect([...first.keys()]).toEqual(['site', 'section-research', 'a-project']);
    for (const picture of first.values()) {
      const meta = await sharp(picture.bytes).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(['png', OG_WIDTH, OG_HEIGHT]);
      expect(picture.type).toBe('image/png');
      expect(picture.file).toMatch(/^og\/[a-z0-9-]+-[0-9a-f]{8}\.png$/);
      expect(picture.kept).toBe(false);
      // Small enough for every messenger's preview.
      expect(picture.bytes.length).toBeLessThan(300 * 1024);
      expect(picture.alt).not.toBe('');
    }
    const second = await makeOgPictures(cards, options);
    expect([...second.values()].every((picture) => picture.kept)).toBe(true);
    expect([...second.values()].map((picture) => picture.file)).toEqual([...first.values()].map((picture) => picture.file));
    // Other words give another picture under another name.
    const renamed = await makeOgPictures(cards, { ...options, site: { ...site, settings: { ...site.settings, name: 'Another Name' } } });
    expect(renamed.get('site')?.file).not.toBe(first.get('site')?.file);
    expect(renamed.get('site')?.kept).toBe(false);
  });

  it('say what the page is about', async () => {
    const { site } = await loadTestSite();
    expect(cardText({ kind: 'site' }, site, 'name.github.io').text).toEqual({ label: 'Some University', title: 'Test Person', subtitle: 'A tagline', footer: 'name.github.io' });
    expect(cardText({ kind: 'item', slug: 'a-project' }, site, '').text).toEqual({ label: 'Project · 25 October 2025', title: 'A project', subtitle: '', footer: 'Test Person' });
    expect(cardText({ kind: 'section', section: 'research' }, site, '').text).toEqual({ label: 'Test Person', title: 'Research', subtitle: '1 item', footer: '' });
    // Something that is not there falls back to the site's card.
    expect(cardText({ kind: 'item', slug: 'gone' }, site, '').text.title).toBe('Test Person');
    expect(cardKey({ kind: 'section', section: 'igem' })).toBe('section-igem');
  });

  it("use an item's own picture when it has one", async () => {
    const photo = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#3366aa' } }).jpeg().toBuffer();
    const made = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('summary: One sentence.', 'summary: One sentence.\nimage: lab.jpg'), 'images/lab.jpg': photo });
    const { site, assets } = await loadSite(made.dir, { base: '/some-repo/', cacheDir: join(made.dir, '.image-cache') });
    const pictures = await makeOgPictures([{ kind: 'item', slug: 'a-project' }], {
      site,
      root: ROOT,
      font: SYSTEM_FONT,
      host: '',
      pictureFiles: new Map(assets.map((asset) => [`/some-repo/${asset.to}`, asset.from])),
      cacheDir: mkdtempSync(join(tmpdir(), 'site-og-')),
    });
    const picture = pictures.get('a-project');
    expect(picture?.type).toBe('image/jpeg');
    expect(picture?.file).toMatch(/^og\/a-project-[0-9a-f]{8}\.jpg$/);
    const meta = await sharp(picture?.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', OG_WIDTH, OG_HEIGHT]);
    // The picture takes the right-hand side; the left keeps the card with the title and the name, so a
    // shared link still says what it is and whose site it is on.
    const { data, info } = await sharp(picture?.bytes).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number): number[] => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    const near = (pixel: number[], colour: number[]): boolean => pixel.every((value, i) => Math.abs(value - colour[i]) <= 12);
    expect(near(at(PICTURE_PANEL.x + 200, 300), [0x33, 0x66, 0xaa])).toBe(true);
    expect(near(at(OG_WIDTH - 5, OG_HEIGHT - 5), [0x33, 0x66, 0xaa])).toBe(true);
    expect(near(at(8, 8), [0xff, 0xff, 0xff])).toBe(true);
    // Something is written on the left (not one flat colour): some pixel there is dark.
    let dark = 0;
    for (let y = 60; y < 400; y += 2) for (let x = 40; x < PICTURE_PANEL.x - 40; x += 2) if (at(x, y)[0] < 100) dark++;
    expect(dark).toBeGreaterThan(50);
    expect(picture?.alt).toContain('A project');
  });

  it('a very small picture is not blown up: the item gets the drawn card', async () => {
    const tiny = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#222222' } }).png().toBuffer();
    const made = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('summary: One sentence.', 'summary: One sentence.\nimage: tiny.png'), 'images/tiny.png': tiny });
    const { site, assets } = await loadSite(made.dir, { base: '/', cacheDir: join(made.dir, '.image-cache') });
    expect(site.items[0].image?.kind).toBe('image');
    const pictures = await makeOgPictures([{ kind: 'item', slug: 'a-project' }], {
      site,
      root: ROOT,
      font: SYSTEM_FONT,
      host: '',
      pictureFiles: new Map(assets.map((asset) => [`/${asset.to}`, asset.from])),
      cacheDir: mkdtempSync(join(tmpdir(), 'site-og-')),
    });
    expect(pictures.get('a-project')?.type).toBe('image/png');
    expect(SMALLEST_CARD_PICTURE).toBeGreaterThan(96);
  });

  it('follow the theme the site opens in', async () => {
    const { site } = await loadTestSite({ 'settings.yml': SETTINGS.replace('theme: system', 'theme: dark') });
    const pictures = await makeOgPictures([{ kind: 'site' }], { site, root: ROOT, font: SYSTEM_FONT, host: '', pictureFiles: new Map(), cacheDir: mkdtempSync(join(tmpdir(), 'site-og-')) });
    const { data } = await sharp(pictures.get('site')?.bytes).raw().toBuffer({ resolveWithObject: true });
    // The corner pixel is the dark background (#0f1413).
    expect([data[0], data[1], data[2]]).toEqual([0x0f, 0x14, 0x13]);
  });

  it('the typeface files the pictures are drawn from are installed', () => {
    for (const font of Object.values(FONTS)) {
      for (const weight of [400, 700]) expect(readFileSync(resolve(ROOT, 'node_modules/@fontsource', font.folder, 'files', `${font.folder}-latin-${weight}-normal.woff`)).length).toBeGreaterThan(1000);
    }
  });
});
