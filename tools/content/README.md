# tools/content

Farrel: **you do not need to open this folder.** It reads the files you edit in
`my-site/`, checks them, and hands them to the site. If you make a mistake, the
messages you see are written here.

For programmers (or Claude Code):

- `loadSite.ts`   `loadSite(dir, { base, cacheDir })` → `{ site, messages, assets }`.
                  Never prints, never exits. `site` has the shape in `src/content/types.ts`.
- `defaults.ts`   the built-in value of every setting and every label, the allowed
                  ranges and choices. Keys are spelled as in `settings.yml`.
- `settings.ts`   reads `settings.yml`; anything missing or unusable falls back to
                  its default with a warning
- `wording.ts`    reads `wording.yml` (`like-this` in the file, `likeThis` in code)
- `items.ts`      reads one content file: the details between `---` lines, then the text
- `yamlRead.ts`   YAML with every value kept as text, line numbers, and the
                  plain-language diagnosis of files that cannot be read
- `markdown.ts`   Markdown → HTML; drops paragraphs and list items that say TODO
- `images.ts`     resizes pictures into `node_modules/.cache/site-images`
- `dates.ts`, `values.ts`, `text.ts`   small helpers (dates, yes/no, colours, links, "did you mean")
- `report.ts`     formats the messages for a person; GitHub annotations and summary page
- `vitePlugin.ts` provides `virtual:site-content`, reloads in dev, stops the build on a mistake
- `check.ts`      `npx tsx tools/content/check.ts [dir]` prints the report without building
- `testSite.ts`   builds throw-away content folders for the tests

Rules that the tests hold in place:

1. **A message is for Farrel.** It names the file and the line, says what is wrong
   and how to fix it, in one or two plain sentences. No YAML vocabulary, no stack
   trace. `likely-mistakes.test.ts` checks the wording of the common ones; if you
   change a message, change the test and keep it plain.
2. **Levels.** `error` stops the build (the published site stays as it was).
   `warning` means something was ignored or replaced by a default. `todo` means
   something says TODO and is left off the site. `note` needs no action.
3. **Nothing that says TODO reaches the site**, and it is never a mistake.
4. **Adding a setting:** `DEFAULT_SETTINGS` (+ range or choices) in `defaults.ts`,
   read it in `settings.ts`, put it in `SiteSettings`, and add it to
   `my-site/settings.yml` with a plain-language comment and its allowed values.
5. **Adding a label or a group of labels:** add it to `DEFAULT_WORDING` in
   `defaults.ts` and to `my-site/wording.yml`. `wording.test.ts` fails if the two
   differ. The type `Wording` follows automatically.
6. **The words of the report are quoted elsewhere.** `my-site/START-HERE.md` tells
   Farrel to look for the headings in `SUMMARY_HEADINGS` (`report.ts`), and
   `tools/build/publish-report.sh` recognises the report by two of them.
   `report.test.ts` fails if START-HERE, the workflow and the report disagree.

What a slip gives, so that a new check fits in with the others:

- **Stops the build (`error`)**: a file that cannot be read at all (a Tab, a line
  that does not line up, a colon in an unquoted title, a missing closing quote,
  a missing `---`, an empty file), a date that is not a date, an unknown `type`,
  a missing title. One such file stops the whole site on purpose: the red cross
  is how Farrel finds out.
- **Falls back (`warning`)**: every setting that is missing or has a value that
  is not allowed, a label that is missing, a picture that is not there (grey
  placeholder), a featured item that does not exist, curly quotes around a
  value (read without them), a CV that is not a PDF, a filled-in template.
- **Guessed and said (`todo` / `note`)**: a CV under another name or in another
  folder, a file whose ending is not `.md`, an item in a folder that does not
  match its `type`, a web address without `https://`.

`yamlRead.ts` first lets the YAML library try. When that fails, `diagnose()`
looks for the slips people really make (`knownSlip`: text under `bio: >` not
indented, a dash with no space after it, `title:A`, a list line without its
dash) before it falls back to describing the library's own complaint.
