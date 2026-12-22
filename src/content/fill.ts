// Fills the {curly} words of a label. Kept apart from index.ts so that code
// without the site's content (the route table, the tests) can use it too.

/**
 *     fillLabel('Fold {protein}', { protein: 'Ubiquitin' })  ->  'Fold Ubiquitin'
 * A word with no value is left as it is.
 */
export function fillLabel(label: string, values: Readonly<Record<string, string | number>> = {}): string {
  return label.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : whole,
  );
}
