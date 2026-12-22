/**
 * testInput: made-up content and a made-up state of the site for the tests of
 * the command list. Nothing here is shown on the site.
 */
import type { MenuSection, SiteItem } from '../content';
import type { CommandActions, CommandInput } from './commands';

/** One made-up item. */
export function testItem(slug: string, more: Partial<SiteItem> = {}): SiteItem {
  return {
    slug,
    file: `projects/${slug}.md`,
    section: 'research',
    type: 'project',
    title: slug,
    date: { raw: '2025-10', year: 2025, month: 10, sortKey: 20251000, display: 'October 2025' },
    summary: null,
    role: null,
    authors: null,
    venue: null,
    links: [],
    image: null,
    pdbId: null,
    featured: false,
    html: '',
    path: `/research/${slug}`,
    ...more,
  };
}

function section(id: MenuSection['id'], name: string, path: string, count: number): MenuSection {
  return { id, name, visible: true, path, count };
}

export const TEST_ITEMS: SiteItem[] = [
  testItem('dystrophin', {
    title: 'Exon skipping in Duchenne muscular dystrophy',
    summary: 'A systematic review of antisense oligonucleotides.',
    role: 'First author',
    featured: true,
  }),
  testItem('go-model', {
    title: 'A Gō-model of villin, één bead per residue',
    date: { raw: '2024', year: 2024, sortKey: 20240000, display: '2024' },
  }),
  testItem('nanosystems', {
    title: 'Nanosystems for breast cancer: a meta-analysis',
    section: 'publications',
    type: 'publication',
    authors: 'Marsetyo FA, Example B',
    venue: 'Journal of Test Results',
    date: { raw: '2023-05-02', year: 2023, month: 5, day: 2, sortKey: 20230502, display: '2 May 2023' },
    path: '/publications/nanosystems',
  }),
  testItem('igem-2025', { title: 'iGEM 2025: Gold Medal', section: 'igem', type: 'igem', path: '/igem/igem-2025' }),
  testItem('poster', { title: 'Poster prize', section: 'talks-and-awards', type: 'award', path: '/talks-and-awards/poster' }),
];

/** A full site on a wide screen, the protein folded and running, light theme. */
export function testInput(more: Partial<CommandInput> = {}): CommandInput {
  return {
    sections: [
      section('home', 'Home', '/', 0),
      section('research', 'Research', '/research', 2),
      section('publications', 'Publications', '/publications', 1),
      section('igem', 'iGEM', '/igem', 1),
      section('talks-and-awards', 'Talks & awards', '/talks-and-awards', 1),
      section('about', 'About', '/about', 2),
      section('contact', 'Contact', '/contact', 2),
    ],
    aboutHeadings: [
      { id: 'bio', text: 'Bio' },
      { id: 'education', text: 'Education' },
    ],
    items: TEST_ITEMS,
    featured: [TEST_ITEMS[0]],
    links: [
      { name: 'Email', address: 'person@example.org', href: 'mailto:person@example.org', kind: 'email' },
      { name: 'GitHub', address: 'https://github.com/example', href: 'https://github.com/example', kind: 'web' },
    ],
    cv: { url: '/files/cv.pdf', fileName: 'cv.pdf' },
    proteins: [
      { id: '1L2Y', name: 'Trp-cage', n: 20 },
      { id: '1YRF', name: 'Villin headpiece', n: 35 },
      { id: '1UBQ', name: 'Ubiquitin', n: 76 },
    ],
    protein: { id: '1YRF', phase: 'folded', paused: false, live: true, challengeOffered: true, challengeActive: false },
    theme: { choice: 'system', shown: 'light' },
    sidebarsHidden: false,
    wide: true,
    contentSearch: true,
    aboutSimulation: true,
    singleKeys: true,
    viewer: { available: true, shown: false },
    ...more,
  };
}

/** Actions that only write down what was asked for: "go /about #education", "theme dark", ... */
export function recordingActions(): { actions: CommandActions; log: string[] } {
  const log: string[] = [];
  const note =
    (name: string) =>
    (...values: (string | boolean | undefined)[]): void => {
      log.push([name, ...values.filter((value) => value !== undefined)].join(' '));
    };
  const actions: CommandActions = {
    go: (path, hash) => note('go')(path, hash === undefined ? undefined : `#${hash}`),
    foldProtein: note('fold'),
    viewEntry: note('view'),
    viewMode: note('view-mode'),
    foldMode: note('fold-mode'),
    togglePause: note('pause'),
    unfold: note('unfold'),
    refold: note('refold'),
    resetView: note('reset-view'),
    playFolding: note('play'),
    startChallenge: note('challenge-start'),
    stopChallenge: note('challenge-stop'),
    chooseTheme: note('theme'),
    toggleSidebars: note('sidebars'),
    expandMenu: note('expand'),
    collapseMenu: note('collapse'),
    openTab: note('tab'),
    writeEmail: note('email'),
    searchContent: note('search'),
    aboutSimulation: note('about-simulation'),
    setSingleKeys: note('single-keys'),
  };
  return { actions, log };
}
