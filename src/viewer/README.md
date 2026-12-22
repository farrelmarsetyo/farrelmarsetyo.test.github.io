# viewer/ — the molecule viewer (View mode)

Farrel: you do not need to open this folder. The words the viewer shows are in
`my-site/wording.yml`; its colours follow `my-site/settings.yml`.

This folder shows any entry of the Protein Data Bank in 3D, using
[Mol*](https://molstar.org) for the drawing. Nothing here uses React.

## What is in it

| File | What it does | Imports Mol*? |
| --- | --- | --- |
| `index.ts` | What the rest of the site imports. | no |
| `mountViewer.ts` | Puts the viewer into an element and connects it to `state/viewerStore`. | no |
| `session.ts` | `ViewerSession`: fetch, draw, state, cancelling. | types only |
| `fetchStructure.ts` | Gets `https://files.rcsb.org/download/<ID>.cif`; says clearly what went wrong. | no |
| `pdbId.ts` | What counts as a PDB id; the address of the file and of the entry page. | no |
| `limits.ts` | What "a very large structure" means, with the measurements behind the numbers. | no |
| `colour.ts` | Reads `--bg`, `--accent` and `--muted` so the canvas follows the theme. No colour is written in the viewer's own code. | no |
| `fit.ts` | How far back the camera goes so the structure stays clear of the text in the corner, and what happens when the 3D area changes size. | no |
| `pinch.ts` | Two fingers on a phone: the zoom that follows the fingers exactly. | no |
| `saveFile.ts` | Hands the screenshot to the visitor as a download. | no |
| `types.ts` | The shared types and the starting state. | no |
| `loadEngine.ts` | **The one dynamic import** of `engine/`. | no |
| `engine/MoleculeViewer.ts` | **The only file that imports Mol*.** | yes |

## The rule that keeps the site fast

Mol* is about 0.8 MB of compressed code. It must only be downloaded when
somebody opens View mode. So:

- Only `engine/MoleculeViewer.ts` may contain `from 'molstar/...'`.
- Only `loadEngine.ts` may import `engine/MoleculeViewer.ts` (other files:
  `import type` only).
- `npm run build` prints the size of the start file and fails above 200 KB.
  If Mol* ever leaks into it, that check fails by a wide margin.

## How a structure gets on screen

1. `viewerCommands.show('1UBQ')` (in `state/viewerStore.ts`).
2. `ViewerSession.show()` checks the id, then fetches the file and the Mol*
   code at the same time. The state says `loading` / `downloading`.
3. The title is read from the file itself and published straight away.
4. The state says `drawing`, the browser gets a moment to show that, and Mol*
   reads and draws the structure.
5. The site's own small mmCIF reader (`simulation/model/`) works out whether
   the structure could be folded here. The state says `ready`.

A newer `show()` cancels an older one at whichever step it is.

## When the viewer draws, and when it does nothing

Mol* has one frame loop (`plugin.animationLoop`). The engine uses only that
one (`applyPause()` in `engine/MoleculeViewer.ts`):

- shown: the loop runs and draws when something changed;
- busy (a structure, a style or a picture is being worked out): the loop
  runs but draws nothing;
- out of sight (Fold mode is shown, or the browser tab is in the
  background): the loop is stopped. Nothing runs at all.

Do not call `canvas3d.animate()`: it starts a second loop next to the first,
and every frame is then worked out and drawn twice (measured before this was
fixed: 120 callbacks a second instead of 60, and 60 a second while "paused").
Starting the loop again sets Mol*'s clock back to zero, so a camera glide
that is under way is finished first.

On a slow device Mol* lets its clock run slower than real time (at most
1/30 s per frame), so "spin" and the glide of "Reset view" take longer there
instead of jumping.

## Where the structure sits, and how it is zoomed

- The entry's name, title and numbers lie over the top left corner of the 3D
  area. `parts/MoleculeView` measures how much room they take and tells the
  viewer (`setCoveredCorner`). The camera then goes just far enough back that
  no atom is drawn under them (`fit.ts`). On most screens that is no change at
  all; it matters on a low area such as a phone on its side.
- When the 3D area changes size (a column is dragged, a phone is turned), the
  structure is fitted again, unless the visitor has zoomed or moved it: then
  it is left exactly as they put it. A structure they turned keeps its
  direction (`refitChoice` in `fit.ts`).
- Mol*'s own two-finger zoom adds up small steps, so moving the fingers apart
  and back did not end where it began. It is switched off
  (`gestureScaleFactor: 0`) and `pinch.ts` works out the zoom instead: fingers
  twice as far apart is twice as near, and back is back.

## Tests

`npx vitest run src/viewer src/state/viewerStore.test.ts`. They never use the
network or a browser: the network and Mol* are replaced by stand-ins.
The drawing itself can only be checked in a real browser.
