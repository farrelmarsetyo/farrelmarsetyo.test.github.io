/**
 * pdbLinks: the web addresses of a Protein Data Bank entry and of a paper's DOI.
 * These are fixed addresses of two public services, not wording, so they are
 * here and not in my-site/wording.yml.
 */

/** The page of a PDB entry on rcsb.org, e.g. pdbEntryUrl('1UBQ'). */
export function pdbEntryUrl(id: string): string {
  return `https://www.rcsb.org/structure/${encodeURIComponent(id)}`;
}

/** The address a DOI resolves at, e.g. doiUrl('10.1016/0022-2836(87)90679-6'). */
export function doiUrl(doi: string): string {
  return `https://doi.org/${encodeURI(doi)}`;
}
