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
