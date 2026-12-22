# Start here

This folder, `my-site`, is everything you edit. You never need to open
any other folder.

You can do all of it on github.com: open a file, press the pencil
("Edit this file"), change the text, then press the green
**Commit changes** button. That is the same as "save".

## What is in this folder

| Where | What it is |
| --- | --- |
| `settings.yml` | Your name, tagline, bio, links, the menu, the big cards, widths, typeface, colours, the protein |
| `wording.yml` | Every button label and message on the site |
| `pages/` | The text of About, Contact and "About this simulation" |
| `projects/` | One file per research project or iGEM project |
| `publications/` | One file per publication |
| `talks-and-awards/` | One file per talk or award |
| `images/` | Pictures. Any size: the site makes the small versions itself |
| `files/` | Your CV, and any other file you want to link to |
| `_templates/` | A blank example of each kind of item, to copy |

## Four rules that prevent almost every mistake

1. **A setting is a name, a colon, a space, then the value.**
   `tagline: Medical student`
2. **Keep the spaces at the start of a line as they are.** They show
   what belongs together. Use the space bar, never the Tab key.
3. **Write `TODO` for anything you don't have yet.** Whatever still
   says TODO is left off the public site, so a half-finished file never
   shows up half-finished. An item whose title or date is TODO is not
   shown at all.
4. **Put double quotes around a value that contains a colon followed by
   a space, or that starts with `#`, `[`, `{` or `"`.**
   `title: "Gō models: a short introduction"`
   A `#` in the middle of a value is fine without quotes
   (`title: Project #1 results`). A line that starts with `#` is a note
   for you; the site ignores it. A note always gets a line of its own:
   written after a value on the same line (`name: iGEM # competition`)
   it would be shown as part of the value. The build report tells you
   if that happens.

If something does go wrong, the site keeps showing the last version
that worked, and the build report (see the end of this page) tells you
which file and which line to fix.

## Change your name, tagline or bio

1. Open `settings.yml`.
2. Change the text after `name:` or `tagline:`.
3. The bio is the indented lines under `bio: >`. Change the words and
   keep the two spaces at the start of each line. Don't remove the `>`.

The site shows the first three lines of the bio. When it is longer, a
small "More" button under it opens the rest. So put what matters most
in the first sentence.

## Add your photo

1. Upload the picture to `images/` ("Add file", then "Upload files").
   Any size is fine. Use a simple file name without spaces, for example
   `farrel.jpg`.
2. Open `settings.yml` and write that name after `photo:`

   ```
   photo: farrel.jpg
   ```

The photo is shown small and square next to your tagline, so a picture
with your face near the middle works best. To take it off again, write
`photo: TODO`. If the name does not match a file in `images/`, no photo
is shown and the build report tells you.

## Add or remove a link (email, GitHub, ORCID …)

1. Open `settings.yml` and find `links:`.
2. Each link is one line, two spaces in: the word people see, a colon,
   the address.

   ```
   links:
     Email: you@example.com
     GitHub: https://github.com/your-name
   ```

3. For email, write only the address. For everything else, write the
   full address starting with `https://`.
4. To remove a link, delete its line. To hide it for now, write `TODO`
   as its address.

The links appear under your bio and on the Contact page.

## Rename, reorder or hide a menu section

1. Open `settings.yml` and find `menu:`.
2. Each section is a block of three lines that begins with a dash:

   ```
     - section: research
       name: Research
       show: yes
   ```

3. **Rename:** change the word after `name:`.
4. **Hide:** change `show: yes` to `show: no`. Nothing is deleted.
5. **Reorder:** move the whole block (all three lines) up or down.
6. Leave the word after `section:` alone: it tells the site which part
   this is.

A section with nothing finished in it hides itself, and comes back on
its own when there is something to show.

## Change colours, typeface or widths

All in `settings.yml`. Each setting has a note above it that says what
it does and which values are allowed.

- **Colours:** `colours-light` and `colours-dark`. Six-digit codes, and
  always keep the quotes: `accent: "#0b6e69"`. If a text colour is too
  faint to read on its background, the build report says so.
- **Typeface:** `font:` is one of `commit-mono`, `ibm-plex-mono`,
  `jetbrains-mono`.
- **Text size:** `text-size:` from 14 to 18.
- **Widths:** `menu-width` (220 to 420) and `content-width` (280 to 600).
- **Side of the menu:** `menu-side:` is `left` or `right`.

A value outside the allowed range is not used: the site takes the
built-in value instead, and the build report tells you.

**If a change seems to do nothing on your own screen:** your browser
remembers two things you did on the site: the width you dragged the
content column to, and the theme (Light, Dark, Auto) you pressed. Those
win over `content-width` and `theme` on your computer only. Double-click
the edge of the content column to go back to the width in the settings,
or open the site in a private window to see it as a new visitor does.

## Add a project, publication, talk or award

1. Open `_templates/` and pick the kind you need:
   `project.md`, `igem.md`, `publication.md`, `talk.md` or `award.md`.
2. Copy everything in it.
3. Go to the folder the template's first note names (`projects`,
   `publications` or `talks-and-awards`) and create a new file there
   ("Add file", then "Create new file"). Give it a short name in small
   letters without spaces that ends in `.md`, for example
   `muscle-genetics.md`. That name becomes part of the item's web
   address, so don't change it later.
4. Paste, then replace each `TODO` with the real thing. The notes in
   the file say what each line is for.
   - `title` and `date` are needed: without them the item is not shown.
   - Dates are written `2025-10-25`, `2025-10` or `2025`.
   - Leave the `type:` line as it is. It decides the menu section:
     `project` goes to Research, `igem` to iGEM, `publication` to
     Publications, `talk` and `award` to Talks & awards.
   - Anything you leave as `TODO` stays off the site. A line you don't
     need at all can be deleted.
5. Below the second `---` line, write the text. Leave an empty line
   between paragraphs.

A file put anywhere else (straight into `my-site`, or into a folder you
made yourself) is not read; the build report tells you if that happens.

### Add a picture to an item

1. Upload the picture to `images/` ("Add file", then "Upload files").
   Any size is fine. Use a simple file name without spaces, for example
   `gel-photo.jpg`.
2. In the item's file, write that name after `image:`

   ```
   image: gel-photo.jpg
   ```

If the name does not match a file in `images/`, the item gets a plain
grey placeholder and the build report tells you.

### Show a protein structure with an item

Any item can carry one structure from the Protein Data Bank
(rcsb.org). Its page then gets a "Show structure" button, which opens
the structure in the middle of the site, where the folding protein
normally is.

1. Find the structure's PDB id. It has exactly four characters and
   starts with a digit, for example `1UBQ`. It is in the address of the
   structure's page: `https://www.rcsb.org/structure/1UBQ`.
2. Open the item's file. Between the two `---` lines, add a line of
   its own (or fill in the one the template gave you):

   ```
   pdbId: 1UBQ
   ```

3. Commit. The item's page now shows "Show structure" with the id next
   to it.

Pressing the button shows the structure with its title and a link to
its page at the Protein Data Bank. The small "Fold" and "View" switch
in the corner goes back to the folding protein. Nothing is stored on
your site: the structure is fetched from the Protein Data Bank when a
visitor asks for it.

If the id is not four characters starting with a digit, the button is
left off and the build report tells you. To remove the button, delete
the `pdbId:` line.

To link to a structure from your text instead, write its address as
`/view/` and the id:

```
The fold is the same as in [ubiquitin](/view/1UBQ/).
```

If the id in such a link is not a PDB id, the build report tells you
which file and line.

### Link to a file of your own (a poster, a PDF)

1. Upload the file to `files/`. Use a name without spaces.
2. In the item, add a line under `links:`

   ```
   links:
     Poster: files/poster.pdf
   ```

### Link to another page of this site in your text

Write the words in square brackets and the address in round brackets:

```
See [the 2025 iGEM project](/igem/igem-2025/) for the wet-lab work.
```

The address of an item is its menu section and its file name without
`.md`: `projects/igem-2025.md` has `type: igem`, so it lives at
`/igem/igem-2025/`. The sections are `/research/`, `/publications/`,
`/igem/`, `/talks-and-awards/`, `/about/` and `/contact/`. If an
address leads nowhere, the build report tells you and suggests the
nearest one.

A link to another website is written the same way with the full
address (`https://...`); it opens in a new tab.

Always start the address of a page of this site with `/`. An address
like `igem-2025` or `../about/` leads nowhere; the build report tells
you and suggests the address you probably meant.

## Choose the big cards on the start page

The start page shows up to two big cards ("Featured"). There are two
ways to choose them, and they work together:

- **In `settings.yml`, under `featured:`**, list the folder and file
  name of each item, in the order you want:

  ```
  featured:
    - projects/igem-2025.md
    - projects/igem-2023.md
  ```

- **In an item's own file**, write `featured: yes`.

The items in the `settings.yml` list come first, in that order. After
them come the items that say `featured: yes`, newest first, until the
number in `featured-count` is reached. So if your list already fills
every place, an item with `featured: yes` does not get a card: put it in
the list, or raise `featured-count` (0 to 4). The build report tells you
when that happens.

To let `featured: yes` decide everything, write `featured: []` in
`settings.yml`.

## Add or replace your CV

1. Save your CV as a PDF called exactly `cv.pdf` (small letters).
2. Upload it to `files/`. To replace it later, upload a new `cv.pdf`
   the same way.

A "Download CV" button then appears on the About page and a "CV" link
under your bio. Before you upload, check that the PDF does not contain
your home address or phone number: everything in `files/` is public.

## Change the text of About or Contact

Open `pages/about.md` or `pages/contact.md` and write below the second
`---` line. In About, a line that starts with `## ` is a heading; each
heading also becomes a row in the menu under About.

`pages/about-this-simulation.md` is the text behind "About this
simulation". It has to keep saying what the simulation is and is not,
so change its facts only if the simulation itself has changed.

## Change a button label or a message

Open `wording.yml`. Change only the text to the right of the colon.
Words in curly brackets, like `{name}` or `{count}`, are filled in by
the site: keep them, and move them where they belong in your sentence.

## Choose the protein

In `settings.yml`: `protein:` is one of `trp-cage`, `villin`,
`protein-g`, `ubiquitin`. `heat:` is where the heat slider starts (0 to
100), and `challenge: no` removes the "Fold it yourself" button.

## The build report

Every time the site is built, it first checks this folder and writes a
report. It has four kinds of line:

- **MISTAKE:** something the site cannot read. The report names the
  file and the line and says how to fix it. The site is not updated
  until it is fixed; the last version that worked stays online.
- **Warning:** something was skipped or replaced by a built-in value
  (a picture that is missing, a number out of range, a link to a page
  that does not exist). The site is still built.
- **Still to do:** everything that says `TODO`. These are reminders,
  not mistakes.
- **Note:** for example a menu section that is hiding itself because it
  is still empty.

A line looks like this:

```
MISTAKE: projects/igem-2025.md, line 4: the date "Oct 25" isn't a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).
```

Open that file, go to that line, and do what it says.

Where to find the report on github.com: TODO (this is filled in when
the site is put online). On a computer that has the project, the report
is printed by the command `npm run check-content`.
