# Farrel Alfaza Marsetyo: portfolio site

A personal site in three columns around a protein that folds live in the
browser: a menu on the left, the folding simulation (or a molecule viewer)
in the middle, projects and publications on the right. It is a static site
(Vite, React, TypeScript, Three.js, Mol*) published with GitHub Pages.

## Changing what the site says

Open **[my-site/START-HERE.md](my-site/START-HERE.md)**. Everything you
would want to change (text, links, menu, colours, pictures, the CV) is in
the `my-site` folder, as plain text files you edit on github.com. Saving a
file there republishes the site by itself. Nothing needs to be installed.

## Running it on your own computer

Only needed for changing the programming. With [Node.js](https://nodejs.org) 22 installed:

```
npm install
npm run dev
npm run build
```

`npm run dev` shows the site at the address it prints and follows your
edits. `npm run build` checks the content, writes the finished site into
`dist/` and prints the report (mistakes, warnings and everything that still
says TODO). `npm test` runs the automatic tests.

## Where things are

| Folder | What it holds |
| --- | --- |
| `my-site/` | All content and settings. The only folder Farrel edits. |
| `src/parts/` | One folder per visible part of the page. |
| `src/simulation/` | The physics of the folding simulation (has its own README). |
| `tools/content/` | Reads `my-site/`, checks it and explains mistakes in plain language. |
| `tools/prerender/` | Writes every page as its own HTML file, with link previews. |
| `.github/workflows/` | `publish.yml` publishes on every save; `checks.yml` runs the tests. |

The rules for working on the code are in [CLAUDE.md](CLAUDE.md).
