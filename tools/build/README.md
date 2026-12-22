# tools/build

Farrel: **you do not need to open this folder.**

- `sizeCheck.ts`  runs at the end of `npm run build`. It adds up the JavaScript a
                  visitor downloads before the page works (the start file and
                  everything it imports directly; the 3D code is loaded later and
                  is not counted), compressed the way a web server sends it. If
                  that is more than 200 KB the build stops with a plain message.
