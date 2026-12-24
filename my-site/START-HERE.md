# Start here

Everything you edit is in this folder, `my-site`. You never need to open
any other folder, and you need nothing installed: you edit in your
browser on github.com.

- Saving a file republishes the site by itself. It takes a few
  minutes.
- If you make a mistake, the site that is online stays as it was, and
  GitHub tells you which file and which line to fix.
- Write `TODO` wherever you don't have something yet. Anything that says
  TODO is left off the public site.
- **The site hides things; GitHub does not.** The repository these files
  are in is public (a free GitHub account can only publish a public
  one). Anyone who looks there can read every file in this folder and
  every earlier version of it, including items still marked TODO and
  sections you have hidden. Never type or upload anything here that must
  stay private: your home address, your phone number, results or titles
  that are not published yet.

Use a computer rather than a phone: on a phone GitHub hides some of the
buttons named below.

## What is in this folder

| Where | What it is |
| --- | --- |
| `settings.yml` | Your name, bio, links, the menu, the big cards, widths, typeface, colours, the protein |
| `wording.yml` | Every button label and message on the site |
| `pages/` | The text of About, Contact and "About this simulation" |
| `projects/` | One file per research project or iGEM project |
| `publications/` | One file per publication |
| `talks-and-awards/` | One file per talk or award |
| `blog/` | One file per blog post |
| `images/` | Pictures. Any size: the site makes the small versions itself |
| `files/` | Your CV (`cv.pdf`) and any other file you link to |
| `_templates/` | A blank example of each kind of item, to copy |

## The four things you do on github.com

Every task below is made of these. Sign in at github.com, click your
picture (top right), click **Your repositories**, click the name of your
site's repository, then click the folder `my-site`.

### A. Change a file and save it

1. Click through the folders to the file and click its name.
2. Click the pencil at the top right of the file's text. (Hold the mouse
   over it: it says "Edit this file".)
3. Change the text. The numbers down the left side are the line numbers.
4. Click the green **Commit changes...** button, top right.
5. A small window opens. Click the green **Commit changes** button in
   it. "Commit" is GitHub's word for "save".

### B. Make a new file

1. Click through to the folder the file belongs in.
2. Click **Add file** (top right), then **Create new file**.
3. Type the file's name in the box that says "Name your file...". Small
   letters, hyphens instead of spaces, ending in `.md`. Example:
   `muscle-genetics.md`
4. Type or paste the text into the large box.
5. Click **Commit changes...**, then **Commit changes**.

### C. Upload a file (a picture, your CV)

1. Click through to the folder: `images` for pictures, `files` for
   everything else.
2. Click **Add file** (top right), then **Upload files**.
3. Drag the file from your computer onto the page, or click
   **choose your files** and pick it. Wait until its name appears below
   the box.
4. Click the green **Commit changes** button at the bottom.

A file with the same name as an old one replaces it. GitHub takes files
up to 25 MB this way.

### D. Rename or delete a file

- Rename: open the file, click the pencil, change the name in the box
  above the text, then **Commit changes...** and **Commit changes**.
- Delete: open the file, click the three dots (`...`) at the top right
  of the page, click **Delete file**, then **Commit changes...** and
  **Commit changes**.

## Fix a typo

1. Find the file the words are in. An item is in `projects`,
   `publications`, `talks-and-awards` or `blog`; About and Contact are in
   `pages`; your name and bio are in `settings.yml`; a button label is
   in `wording.yml`.
2. Do A: click the file, click the pencil, correct the word (Ctrl+F, on
   a Mac Cmd+F, finds it), **Commit changes...**, **Commit changes**.

Change only the words. Leave the name before a colon (`title:`,
`summary:`) and the spaces at the start of a line as they are. In
`wording.yml`, keep the words in curly brackets, such as `{count}`: the
site fills them in.

## Add a project

1. Open `_templates`, click `project.md` (for an iGEM project:
   `igem.md`).
2. Click the copy button at the top right of the file's text: two small
   overlapping squares. (Hold the mouse over it: "Copy raw file".)
3. Go back to `my-site`, open `projects`, and do B: **Add file**,
   **Create new file**, type a name such as `muscle-genetics.md`. The
   name becomes part of the web address, so don't change it later.
4. Click in the large box and paste (Ctrl+V, on a Mac Cmd+V).
5. Replace each `TODO` with the real thing: take the whole word out and
   put your text in its place. The lines that start with `#` say what
   each line is for.
   - `title:` and `date:` must be filled in, or the item stays hidden.
   - A date is written `2025-10-25`, `2025-10` or `2025`.
   - Leave the `type:` line as it is.
   - If the title contains a colon, put the whole title in double
     quotes: `title: "Gō models: a short introduction"`
   - What you leave as `TODO` stays off the site. A line you will never
     need can be deleted.
6. Below the second `---` line, replace the TODO paragraph with your
   text. Leave an empty line between paragraphs.
7. Click **Commit changes...**, then **Commit changes**.

The project appears in the menu under Research (an iGEM project under
iGEM), in the list on the start page, and has its own address:
`/research/muscle-genetics/`.

Three example files came with the site:
`projects/example-research-project.md`,
`talks-and-awards/example-talk.md` and `blog/example-post.md`. They stay
off the site while their title says TODO. Don't fill them in as they are, because the file
name becomes the address (`/research/example-research-project/`). Either
rename one first (D) and then fill it in, or delete them (D) once you
have seen how a file looks.

## Add a publication

Three publication files are already waiting in `publications`, one per
review. To finish one, open it and replace its TODOs (A). To add another:

1. Open `_templates`, click `publication.md`, click the copy button (two
   overlapping squares, top right of the text).
2. Go back to `my-site`, open `publications`, and do B: **Add file**,
   **Create new file**, type a name such as `dmd-review-2025.md`.
3. Paste. Replace each `TODO`: `title`, `date`, `authors` (as printed on
   the paper), `venue` (the journal), `summary` (one sentence), and
   under `links:` the DOI as a full address:
   `DOI: https://doi.org/10.1234/abcd`
4. Below the second `---` line, write a short paragraph, or delete the
   TODO paragraph.
5. Click **Commit changes...**, then **Commit changes**.

It appears under Publications at `/publications/dmd-review-2025/`.

A DOI on its own (`DOI: 10.1234/abcd`) is understood too. For a PDF you
uploaded to `files`, write the folder in front of its name on the PDF
line: `PDF: files/paper.pdf`

## Add a talk or an award

1. Open `_templates`, click `talk.md` (for an award: `award.md`), click
   the copy button (two overlapping squares, top right of the text).
2. Go back to `my-site`, open `talks-and-awards`, and do B: **Add file**,
   **Create new file**, type a name such as `genetics-meeting-2026.md`.
3. Paste. Replace each `TODO`: `title`, `date`, and `summary` (for a
   talk: the event and the city; for an award: who gave it and what
   for). Leave the `type:` line as it is.
4. Below the second `---` line, write a sentence or two, or delete the
   TODO paragraph.
5. Click **Commit changes...**, then **Commit changes**.

It appears under Talks & awards at
`/talks-and-awards/genetics-meeting-2026/`. The IISMA award is already
there as `iisma-award.md`: it only needs the year after `date:`.

## Write a blog post

1. Open `_templates`, click `blog-post.md`, click the copy button (two
   overlapping squares, top right of the text).
2. Go back to `my-site`, open `blog`, and do B: **Add file**,
   **Create new file**, type a name such as `why-proteins-fold.md`. The
   name becomes part of the web address, so don't change it later.
3. Paste. Replace each `TODO`: `title`, `date` (the day you publish it)
   and `summary` (one sentence). Leave the `type:` line as it is. For a
   picture, upload it to `images` first (C) and write its file name
   after `image:`; without one, delete the `image:` line.
4. Below the second `---` line, write the post. Leave an empty line
   between paragraphs. The text cheat sheet near the end of this page
   shows headings, bold, links and lists.
5. Click **Commit changes...**, then **Commit changes**.

The post appears in the menu under Blog, in the list on the start page,
and has its own address: `/blog/why-proteins-fold/`. The Blog section
shows itself once the first post has a title and a date. Newest posts
come first. A post still being written can sit there safely: leave
`date: TODO` and it stays off the site (but remember the file itself can
be read on GitHub).

## Remove or hide an item

**Remove it for good:**

1. Open the item's file and delete it (D).
2. If the item was one of the big cards, open `settings.yml` (A), find
   `featured:` and delete the line with the file's name.

**Hide it for now, without deleting anything:**

1. Open the item's file (A).
2. On the `title:` line, write `TODO` and a space in front of the title:
   `title: TODO Muscle genetics`
3. **Commit changes...**, **Commit changes**.

The item is off the site and is listed under **Still to do** in the
report, so you won't forget it. To show it again, take the `TODO` out.
If the item is one of the big cards, the report also shows a warning
about it under **Warnings** until then; nothing is wrong.
(Hidden from visitors, not from GitHub: see the top of this page.)

## Add or replace your CV

1. On your computer, save your CV as a PDF and name it exactly `cv.pdf`.
   Check that it does not show your home address or phone number:
   everything you upload is public.
2. Open `files` and do C: **Add file**, **Upload files**, drag `cv.pdf`
   onto the page, **Commit changes**.

A **Download CV** button appears on the About page, a **CV** link under
your bio, and "Open CV" in the search box (Ctrl+K). To replace the CV
later, upload a new `cv.pdf` the same way. To take it off, delete it (D).

## Add a picture

1. Open `images` and do C to upload it. JPG, PNG or WebP, any size. A
   simple name without spaces, such as `gel-photo.jpg`, is easiest to
   type again without a slip.
2. Write that exact name (capital letters matter) where you want it:
   - **On an item:** open the item's file (A) and write it after
     `image:`, like this: `image: gel-photo.jpg`
   - **Your photo:** open `settings.yml` (A) and write it after
     `photo:`, like this: `photo: farrel.jpg`
   - **Inside a text:** on a line of its own, write
     `![What the picture shows](gel-photo.jpg)`
3. **Commit changes...**, **Commit changes**.

If the name does not match a file in `images`, the item shows a plain
grey box and the report (see "Check whether your change is live") tells
you. To take a picture off, write `TODO` instead of its name.

## Reorder, rename or hide a menu section

1. Open `settings.yml` (A) and find the line `menu:`.
2. Each section is a block of three lines. The first starts with a dash:

   ```
     - section: research
       name: Research
       show: yes
   ```

3. **Hide:** change `show: yes` to `show: no`.
4. **Rename:** change the word after `name:`.
5. **Reorder:** the menu follows the order of the blocks. To move one:
   click at the very start of its first line (before the spaces), hold
   Shift, and click at the very start of the line after its third line.
   The three lines are now selected. Cut them (Ctrl+X, on a Mac Cmd+X).
   Click at the very start of the first line of the block it should
   come before, and paste (Ctrl+V).
6. Never change the word after `section:`. Check that every block still
   has its three lines, with the same spaces in front as before.
7. **Commit changes...**, **Commit changes**.

A section with nothing finished in it hides itself and comes back when
there is something to show. The items of a section you hide have no page
until you show it again.

## Change colours

1. Open `settings.yml` (A) and find `colours-light:` (the light theme)
   and `colours-dark:` (the dark theme). Each has five lines:
   `background`, `text`, `muted` (small grey details), `line` (thin
   lines) and `accent` (links, the active menu entry, the selected part
   of the protein).
2. Pick a colour at https://htmlcolorcodes.com/color-picker/ and copy
   its code: a `#` and six characters, such as `#0b6e69`.
3. Replace the code on the line you want. Keep the double quotes:
   `accent: "#0b6e69"`
4. **Commit changes...**, **Commit changes**.

The protein takes its colours from the same lines, in the folding view
and in the molecule viewer. If a colour is too faint to read on its
background, the report warns you.

## Choose the theme visitors see first

1. Open `settings.yml` (A) and find `theme:`.
2. Write `system` (light or dark, whichever the visitor's own device is
   set to), `light` or `dark`.
3. **Commit changes...**, **Commit changes**.

A visitor who has pressed Light, Dark or Auto on the site keeps that
choice. So do you: to see the setting at work, open the site in a
private window.

## Change the typeface or the text size

1. Open `settings.yml` (A).
2. `font:` is one of `commit-mono`, `ibm-plex-mono`, `jetbrains-mono`.
3. `text-size:` is a whole number from 14 to 18.
4. **Commit changes...**, **Commit changes**.

## Change the column widths or swap the sides

1. Open `settings.yml` (A).
2. `menu-width:` is the menu column, from 220 to 420.
3. `content-width:` is the content column, from 280 to 600.
4. `menu-side:` is `left` or `right`. The content column takes the other
   side.
5. **Commit changes...**, **Commit changes**.

If a new `content-width` seems to do nothing on your own screen: your
browser remembers the width you once dragged that column to.
Double-click the column's edge to go back to the number in the settings.

## Choose the big cards on the start page

1. Open `settings.yml` (A) and find `featured:`.
2. Under it, write one line per card, in the order you want. Each line
   is two spaces, a dash, a space, then the folder and the file name:

   ```
   featured:
     - projects/igem-2025.md
     - projects/igem-2023.md
   ```

3. `featured-count:` is how many cards are shown at most (0 to 4).
4. **Commit changes...**, **Commit changes**.

An item that says `featured: yes` in its own file gets a card too if a
place is left after the ones listed here.

## Choose the protein, the heat and the challenge

1. Open `settings.yml` (A) and go to the end of the file.
2. `protein:` is the protein that folds when the site opens: `trp-cage`,
   `villin`, `protein-g` or `ubiquitin`.
3. `heat:` is where the heat slider starts, from 0 (cold, stays folded)
   to 100 (hot, falls apart). Keep it at 30 or lower: above that the
   protein may never finish folding, and visitors see a loose string.
4. `challenge:` is `yes` or `no`. `no` removes the "Fold it yourself"
   button.
5. **Commit changes...**, **Commit changes**.

## Show a protein structure with a project

1. Find the structure at https://www.rcsb.org and note its id: four
   characters that start with a digit, such as `1UBQ`.
2. Open the item's file (A). Between the two `---` lines, write the id
   after `pdbId:`, like this: `pdbId: 1UBQ` (add the line if it isn't there).
3. **Commit changes...**, **Commit changes**.

The item's page gets a **Show structure** button that opens the
structure in the middle of the site. To remove it, delete the line.

## Change your name, bio or links

1. Open `settings.yml` (A).
2. `name:`, `tagline:` and `affiliation:` (where you study or work) are
   one line each.
3. The bio is the indented lines under `bio: >`. Change the words; keep
   the `>` and the two spaces at the start of each line. The menu column
   shows the first sentences (whole ones, about 100 characters) and a
   **More** button for the rest, so put what matters most first.
4. Under `links:`, each line is two spaces, the word people see, a
   colon, a space, the address: `GitHub: https://github.com/your-name`.
   For email, write only the address. Delete a line to remove a link.
5. **Commit changes...**, **Commit changes**.

The text of About and Contact is in `pages/about.md` and
`pages/contact.md`, below the second `---` line. In About, a line that
starts with `## ` is a heading, and becomes a row in the menu.

The text of the small "About this simulation" window is in
`pages/about-this-simulation.md`. You can reword it, but keep what it
says true: one bead per residue, built from the known final structure
(it does not predict folding from the sequence), and its time is not
real time.

## Check whether your change is live

1. On your repository's page, click **Actions** (in the row of tabs at
   the top that starts with **Code**).
2. The list has one line for every time you saved, newest first. Its
   title is what you saved ("Update settings.yml"), and under the title
   it says **Publish the site**.
3. Look at the sign in front of the title:
   - a yellow circle: still working. Wait; it takes a few minutes.
   - a green tick: your change is live.
   - a red cross: something was wrong, and the site was **not** changed.
     Go to "When it failed" below.
   - a grey sign (a circle with a line through it): you saved again
     before this one had started, so it was skipped. Nothing is lost:
     look at the newest line instead, it contains all your changes.
4. To read the report, click the title of the line and scroll down the
   page that opens. Under **The build passed** comes the
   **Content check**: **Warnings** if something was skipped or replaced,
   **Notes** (for your information; nothing to fix) and, under
   **Still to do**, everything that still says TODO. Under
   **The site was updated** is the address of your site.
5. Open your site and reload it with Ctrl+Shift+R (on a Mac
   Cmd+Shift+R), so the browser fetches the new version.

If that page has no report yet, the run is still working (yellow
circle): wait a minute and reload the page. A skipped run (grey sign)
never gets a report. The site is updated once **Put it online** has a
green tick.

**The very first time only.** GitHub has to be told once that this
repository publishes a site. Until then every run ends with a red cross,
and its report says so.

1. On your repository's page, click **Settings** (in the same row of
   tabs as **Actions**).
2. In the list on the left, click **Pages**.
3. Under *Build and deployment*, set **Source** to **GitHub Actions**.
   If there is no **Source** to choose and the page talks about
   upgrading instead, the repository is private, and a free GitHub
   account can only publish a public one. Make it public first: in the
   list on the left click **General**, scroll to the very bottom
   (*Danger Zone*), click **Change visibility**, choose
   **Change to public**, and go through the confirmations (the last
   button says **Make this repository public**). Then come back to
   **Pages**.
4. Click **Actions**, click the title of the **top** line with a red
   cross, click **Re-run jobs** (top right), choose **Re-run all jobs**,
   then click the green **Re-run jobs** button in the small window that
   opens.

## When it failed

1. Click **Actions**, then click the title of the top line with a red
   cross.
2. Scroll down to **The site was NOT updated**. The line that starts
   with **What to fix** says whether the trouble is in your files.
3. If it is, the list **Mistakes to fix** follows. Each line names a
   file in `my-site`, the line in that file, what is wrong and how to
   fix it. For example:

   ```
   projects/igem-2025.md, line 4: the date "Oct 25" isn't a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).
   ```

4. Open that file, click the pencil, go to that line number, fix it,
   **Commit changes...**, **Commit changes**.
5. Click **Actions** again and wait for the green tick.

If you can't fix it, undo your change (next section). If **What to fix**
says nothing is wrong in your files, do what it says there. Mostly that
is: on the top line of the list, click **Re-run jobs** (top right),
choose **Re-run all jobs**, then click the green **Re-run jobs** button
in the small window that opens. (Always the top line: running an older
one again would publish the site as it was then.) If it fails again,
paste the last example request at the end of this page into Claude Code.

GitHub also sends you an email when a run fails. Until you fix it,
visitors keep seeing the last version that worked.

## Undo a mistake

GitHub keeps every version of every file.

**A file you changed:**

1. Open the file and click **History** (top right, with a small clock).
2. The list shows every saved version, newest first. Find the last one
   from before the mistake. At the right end of its line, click the
   button that looks like a page with `<>` on it ("View code at this
   point").
3. You now see the old version. Click the copy button (two overlapping
   squares, top right of the text).
4. Click your browser's Back button twice to return to the file as it
   is now. Click the pencil, select everything (Ctrl+A, on a Mac Cmd+A),
   paste (Ctrl+V), then **Commit changes...** and **Commit changes**.

**A file you added by mistake:** delete it (D).

**A picture or CV you replaced:** upload the right one again under the
same name (C).

**A file you deleted:**

1. Open the folder it was in and click **History** (top right).
2. Find the line that says you deleted it: it starts with "Delete" and
   ends with the file's name. In the line **below** it, click `<>` at
   the right end ("Browse repository at this point").
3. You now see the whole site as it was then. Click through to the file
   and click the copy button (two overlapping squares).
4. Click the repository's name at the top left to return to today's
   version. Open `my-site` and the folder, do B with the same file name,
   paste, and save.

## What TODO means, and what is still missing

`TODO` is a placeholder for something you haven't written yet. A line or
paragraph that contains it is left off the site. An item whose `title`
or `date` is TODO is not shown at all. A menu section with nothing to
show hides itself. So TODO never breaks anything.

Write it in capital letters, and nothing else on the line's value:
`role: TODO`. When you fill it in, take the whole word out.

TODO keeps a thing off the **site**. It does not keep it secret: the
file itself, and every earlier version of it, can be read by anyone on
github.com. Don't park anything private behind a TODO.

To see everything that is still missing: click **Actions**, click the
title of the newest line with a green tick, and scroll down to
**Still to do**.

## Cheat sheet: text (Markdown)

For the text below the second `---` line of an item, and for About and
Contact.

| You type | What it does |
| --- | --- |
| `## Results` | a heading: two `#` signs and a space |
| an empty line | starts a new paragraph |
| `**bold**` and `*italic*` | **bold** and *italic* |
| `- first point` | a list entry: a dash and a space |
| `1. first step` | a numbered entry |
| `[words to click](https://example.org)` | a link to another website |
| `[the 2025 project](/igem/igem-2025/)` | a link to a page of this site: section, then file name |
| `[my poster](files/poster.pdf)` | a link to a file you uploaded to `files` |
| `![what it shows](gel-photo.jpg)` | a picture you uploaded to `images` |
| `TODO` anywhere in a paragraph | keeps that paragraph off the site |

## Cheat sheet: settings and the top of each file

For `settings.yml`, `wording.yml` and the lines between the two `---`
lines of an item.

| You type | The rule |
| --- | --- |
| `title: My project` | a name, a colon, **one space**, then the value |
| `title: "Gō models: an intro"` | a colon inside the value? Put the value in double quotes |
| `accent: "#0b6e69"` | a colour always has double quotes |
| `date: 2025-10-25` | or `2025-10`, or `2025`: year first, with hyphens |
| `show: yes` | `yes` or `no` |
| two spaces, then `GitHub: https://github.com/me` | a line under a group (`links:`) starts with two spaces |
| two spaces, then `- projects/igem-2025.md` | a line of a list starts with a dash and a space |
| `# a note for yourself` | a line that starts with `#` is ignored by the site |
| `image: TODO` | not there yet: it is left off the site |
| the spaces at the start of a line | they matter: space bar, never the Tab key |

Type quotes on github.com itself. Quotes pasted from Word are curly
(“ ”) and are not understood.

## Bigger changes: ask Claude Code

For anything this page does not cover, open the repository in Claude
Code and paste a request. Say what you want and give the facts; these
examples show the shape:

1. `Add a publication: <paste the full citation and the DOI>. Use only what I gave you and write TODO for anything missing.`
2. `Here is my CV (my-site/files/cv.pdf). Fill the TODOs in my-site from it. List anything that conflicts with what the site says now instead of choosing. Leave out my address and phone number.`
3. `Add a project called "<title>", date <year-month>, my role: <role>. Two sentences: <what it was>. The picture is my-site/images/<file name>.`
4. `Add a new menu section called "Teaching" for items of a new type "course". Keep it editable from my-site/ and add its steps to START-HERE.md.`
5. `The light theme feels too cold. Suggest three accent colours that pass the contrast check, show me each one, then put the one I pick into my-site/settings.yml.`
6. `On my phone the bottom sheet covers the protein's controls. Find out why and fix it. Check it at 390px wide in both themes.`
7. `Add ubiquitin-like protein <PDB id> to the proteins that can fold on the site, and tell me how reliably it folds before you add it.`
8. `The last run of "Publish the site" failed and the summary shows no content mistake. Read the log of the failed run, tell me in plain words what went wrong, and fix it.`
