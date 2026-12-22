/**
 * viewMode: is the molecule viewer (View mode) on the site yet?
 *
 * The addresses for it already work: "?view=1UBQ" on any page and "/view/1UBQ/"
 * are read, kept in every link and written back (routes.ts, router.ts), and
 * proteinStore.mode follows them. What is still missing is the viewer itself in
 * the middle column. Until it exists, nothing on the site offers a way into
 * View mode, because a button that changes only the address looks broken.
 *
 * When the viewer is built (src/viewer/, shown by Shell in place of the fold
 * view while proteinStore.mode is 'view'): set this to true. The "Show
 * structure" button of an item with a pdbId then appears (ItemDetail), and
 * my-site/START-HERE.md and my-site/wording.yml can drop their "not on the
 * site yet" notes.
 */
export const VIEW_MODE_AVAILABLE: boolean = false;
