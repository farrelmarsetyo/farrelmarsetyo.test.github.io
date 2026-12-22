/**
 * viewMode: is the molecule viewer (View mode) on the site?
 *
 * It is. "?view=1UBQ" on any page and "/view/1UBQ/" show that PDB entry in the
 * middle column (src/parts/MoleculeView), and the page of an item with a
 * pdbId offers "Show structure" (src/parts/ItemDetail).
 *
 * Setting this to false takes every way into View mode off the site again
 * (the button on an item, the Fold / View switch, the commands). The addresses
 * themselves would still be read.
 */
export const VIEW_MODE_AVAILABLE: boolean = true;
