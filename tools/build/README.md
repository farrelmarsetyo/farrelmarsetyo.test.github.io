# tools/build

Farrel: **you do not need to open this folder.**

- `sizeCheck.ts`  runs at the end of `npm run build`. It adds up the JavaScript a
                  visitor downloads before the page works (the start file and
                  everything it imports directly; the 3D code is loaded later and
                  is not counted), compressed the way a web server sends it. If
                  that is more than 200 KB the build stops with a plain message.
- `notFoundPage.ts` writes `404.html` into the built site: a copy of the start
                  page. GitHub Pages shows that file for every address it has no
                  file for, which is how a link such as `/view/1UBQ/` (the molecule
                  viewer with an entry) opens the site instead of an error page.
                  The build stops with a plain message if the file is missing.
                  The prerenderer (`tools/prerender/`) then gives the file its own
                  title and, inside `<noscript>`, the "page not found" text for
                  browsers without JavaScript (`undrawnPageHtml`).
- `publish-report.sh` writes the page Farrel reads on github.com after every
                  publishing run (Actions tab, newest run, scroll down): first the
                  verdict ("The build passed" or "The site was NOT updated" with
                  what to fix), then the content report from `tools/content/`.
                  It is called by `.github/workflows/publish.yml`. Its headings are
                  quoted in `my-site/START-HERE.md`; change them in both places
                  (`tools/content/report.test.ts` and `publishReport.test.ts` check).
