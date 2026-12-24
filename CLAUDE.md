# Rules for working on this site

This is Farrel Alfaza Marsetyo's portfolio: three columns around a protein that
folds live. **Farrel has close to zero coding experience and maintains the site
himself by editing plain text files on github.com.** Every change you make must
keep that possible. When a clever solution and an easy-to-edit one conflict,
choose the easy one. Only the simulation and the molecule viewer may be
complicated.

## The one-folder rule

Everything Farrel might edit lives in `my-site/`:

```
my-site/
  START-HERE.md       how to edit, in plain language
  settings.yml        name, bio, links, menu, layout, colours, font, protein
  wording.yml         every button label and message on the site
  pages/              about.md, contact.md, about-this-simulation.md
  projects/           one file per project (type: project or igem)
  publications/       one file per publication
  talks-and-awards/   one file per talk or award
  blog/               one file per blog post (type: post)
  images/             pictures (any size; the build resizes them)
  files/              cv.pdf
  _templates/         a blank example of each type to copy
```

- **Never hard-code** text, labels, menu names, links, colours, sizes or fonts
  anywhere else. Text comes from `wording.yml` or the content files; colours,
  widths and fonts come from `settings.yml` (exposed as CSS variables).
- Every setting in `settings.yml` has a plain-language comment above it saying
  what it does and which values are allowed. Keep that true when adding one.
- When you add a setting or a label, add it to the defaults in `tools/content/`
  too. A missing or invalid setting falls back to its default with a warning.
  It must never crash the build.
- If you add a feature Farrel will use, add its steps to `my-site/START-HERE.md`
  and test them literally, editing only files in `my-site/`.

## Content rules

- One Markdown file per item. Details at the top between `---` lines:
  `title, type, date, summary, role, links, image, pdbId, featured`
  (publications also `authors`, `venue`). Only `title`, `type`, `date` are required.
- `type` decides the menu section: `project` → Research, `igem` → iGEM,
  `publication` → Publications, `talk` / `award` → Talks & awards,
  `post` → Blog.
- Dates: `2025-10-25`, `2025-10` or `2025`.
- **Use only facts Farrel has given.** Write `TODO` where something is missing.
  Never invent publications, dates, links, results or quotes.
- Any field or paragraph containing `TODO` is hidden on the public site. An item
  whose title or date is `TODO` is hidden entirely. A menu section with nothing
  to show hides itself. All TODOs are listed in the build report.
- Never publish Farrel's home address, phone number or anything marked unpublished.
- Copy style: first person, plain and specific. No "passionate about", no
  "at the intersection of".

## Error messages are for Farrel, not for programmers

Content and settings mistakes must produce a message that says **which file,
which line if known, what is wrong and how to fix it**, e.g.
`projects/igem-2025.md: the date "Oct 25" isn't a date I can read. Write it like 2025-10-25.`
Never show a raw stack trace for a content mistake. Mistakes that must stay
friendly (they have tests in `tools/content/`): bad date, missing image
(placeholder + warning), broken indentation, colon in a title, missing quotes
around a colour, unknown setting (warning with "did you mean").

## Code layout

```
src/
  parts/        one folder per visible part, named for what it is
                (LeftColumn, RightColumn, ProjectCard, MobileSheet, ...).
                Each .tsx starts with a short comment: what it shows and what is
                safe to change. Its styles sit next to it in a .css file and use
                the shared CSS variables (--bg, --text, --muted, --line, --accent,
                --menu-width, --content-width, --font, --text-size).
                Signs such as [+] and <- are drawn by parts/shared/Glyph.tsx from
                the `signs` group in wording.yml.
  content/      typed access to what tools/content generated from my-site/
                (the Fold mode labels are read in content/foldWording.ts)
  commands/     the list of things the Ctrl+K palette can do
  routing/      URL <-> what is shown. Every item has its own URL.
                ?view=<PDB id> and /view/<PDB id>/ open the molecule viewer.
  state/        small stores (theme, layout, protein, viewer)
  protein/      Three.js fold view. Lazy chunk. Only this and viewer/ import three.
  viewer/       Mol* viewer. Lazy chunk, loaded when View mode is first opened.
                engine/MoleculeViewer.ts is the only file that imports molstar.
  simulation/   the physics. Has its own README: Farrel does not need to open it.
                model/ also reads mmCIF files to build a model for "Fold this
                one"; the settings for such a protein are estimated, and
                calibration/results/foldthisone.json records how well that works.
tools/
  content/      reads my-site/, validates, writes friendly messages, resizes images
  build/        checks the size of the JavaScript needed to open the site,
                writes 404.html (a copy of the start page) so that any address
                opens on GitHub Pages, and writes the plain-language report of
                a publishing run (publish-report.sh)
  prerender/    writes an HTML file for every route, with its title,
                description, link-preview picture and schema.org Person
  structures/   builds the bundled protein models from PDB files
```

- Vite, React, TypeScript strict, Three.js, Mol*. Static output for GitHub
  Pages. No backend, no tracking, no cookies (localStorage for theme, column
  width and challenge best time only).
- Publishing: `.github/workflows/publish.yml` ("Publish the site") builds on
  every push to main and deploys `dist/`; `checks.yml` runs the tests on pull
  requests only. A failed build must never deploy. The site must work at `/`
  and under a repository path: the base path is `SITE_BASE_PATH` and the
  address is `SITE_ADDRESS`, both given by GitHub Pages in the workflow.
- `START-HERE.md` quotes the headings of the publishing report ("The site was
  updated", "The site was NOT updated", "What to fix", "Mistakes to fix",
  "Warnings", "Still to do"). They come from `tools/build/publish-report.sh`
  and `tools/content/report.ts`; change them together.
- The repository is public. TODO hides a thing from the site, not from GitHub;
  `START-HERE.md` says so and must keep saying it.
- The menu column shows whole sentences of the bio, about three lines
  (`src/parts/Identity/bioLead.ts`), with "More" for the rest. Never cut it in
  the middle of a sentence.
- A link the build knows is dead is never published (`settleLinks` in
  `tools/content/markdown.ts`); the warning says what was done instead.
- View mode takes its colours from `src/viewer/colour.ts`, never from Mol*'s
  own palettes. Ask `src/state/webgl.ts` before importing any 3D chunk.
- Name, bio and content render before any 3D code loads. Initial JavaScript
  (without the lazy 3D chunks) stays under 200 KB gzipped. `npm run build`
  checks this.
- The protein canvas never remounts on navigation.
- Honesty: Fold mode is a real Cα Gō-model simulation. Never replace it with a
  canned animation or add hidden steering forces. The fold view may hold a
  status word on screen for a moment, but never changes the simulation to do
  so. "Fold this one" must keep saying its settings were estimated, and must
  say so plainly when a protein does not fold. The "About this simulation"
  text must keep saying: one bead per residue, built from the known final
  structure (does not predict folding from sequence), time is not real time,
  with the PDB entries cited.
- Visual direction: quiet and typographic, like a well-made lab instrument.
  One accent colour. No gradients, glassmorphism, glow, DNA-helix stock imagery,
  skill bars, typewriter effects or scroll-triggered fade-ins.
- Accessibility: keyboard navigation everywhere, visible focus, WCAG AA
  contrast, skip link, text description of the canvas, `prefers-reduced-motion`
  respected, static picture when WebGL is missing.

## Before you say a change is done

1. `npm test` and `npm run build` pass.
2. Look at the site in a real browser at 1440px, 1100px and 390px wide, in both
   themes.
3. If you touched content handling, re-run the "likely mistakes" tests.
4. Follow any `START-HERE.md` step you changed, literally.
5. Tell Farrel which TODOs remain (the build prints the list).
