import { describe, expect, it } from 'vitest';
import type { GoModel } from '../types';
import { estimateSecondaryStructure, secondaryStructureAgreement } from './buildGoModel';
import { idealHelix } from './testHelpers';
import m1L2Y from '../data/1L2Y.json';
import m1YRF from '../data/1YRF.json';
import m1PGB from '../data/1PGB.json';
import m1UBQ from '../data/1UBQ.json';

const count = (s: string, c: string): number => s.split(c).length - 1;

/** Two flat, pleated strands side by side (4.8 Å apart, antiparallel), joined by a loose loop. */
function twoStrandSheet(): number[] {
  const ca: number[] = [];
  const strand = 7;
  for (let i = 0; i < strand; i++) ca.push(3.3 * i, i % 2 === 0 ? 0.9 : -0.9, 0);
  // Loop of three residues swinging out and back.
  ca.push(3.3 * strand, 0.5, 1.6, 3.3 * strand + 1.0, 0, 3.4 - 1.0, 3.3 * strand, -0.5, 3.2);
  for (let i = strand - 1; i >= 0; i--) ca.push(3.3 * i, i % 2 === 0 ? 0.9 : -0.9, 4.8);
  return ca;
}

describe('estimateSecondaryStructure on ideal shapes', () => {
  it('calls an ideal right-handed alpha helix a helix', () => {
    const ss = estimateSecondaryStructure(idealHelix(16));
    expect(ss).toHaveLength(16);
    expect(ss).toBe('H'.repeat(16));
  });

  it('does not call the mirror-image (left-handed) helix a helix', () => {
    const ss = estimateSecondaryStructure(idealHelix(16, -1));
    expect(count(ss, 'H')).toBe(0);
  });

  it('calls two strands lying side by side strands, and the loop between them not', () => {
    const ss = estimateSecondaryStructure(twoStrandSheet());
    expect(ss).toHaveLength(17);
    expect(count(ss, 'H')).toBe(0);
    expect(count(ss.slice(0, 7), 'E')).toBeGreaterThanOrEqual(5);
    expect(count(ss.slice(10), 'E')).toBeGreaterThanOrEqual(5);
    expect(ss[8]).toBe('C');
  });

  it('does not call a lone stretched-out chain a strand (a strand needs a partner)', () => {
    const ca: number[] = [];
    for (let i = 0; i < 12; i++) ca.push(3.3 * i, i % 2 === 0 ? 0.9 : -0.9, 0);
    expect(estimateSecondaryStructure(ca)).toBe('C'.repeat(12));
  });

  it('copes with very short chains', () => {
    expect(estimateSecondaryStructure([])).toBe('');
    expect(estimateSecondaryStructure(idealHelix(4))).toBe('CCCC');
  });

  it('does not depend on where the molecule sits or how it is turned', () => {
    const ca = idealHelix(12).concat(twoStrandSheet().map((v, k) => (k % 3 === 0 ? v + 30 : v)));
    const moved = ca.map((_, k) => {
      const i = k - (k % 3);
      const [x, y, z] = [ca[i], ca[i + 1], ca[i + 2]];
      // Rotate 90° about z, then shift.
      return [-y + 5, x - 7, z + 11][k % 3];
    });
    expect(estimateSecondaryStructure(moved)).toBe(estimateSecondaryStructure(ca));
  });
});

describe('estimateSecondaryStructure against the HELIX/SHEET records of the bundled proteins', () => {
  // The JSON `ss` strings come from the files' own HELIX/SHEET records; the
  // estimate sees only the C-alpha coordinates. The thresholds were tuned on
  // 17 OTHER proteins, not on these four, so this is a fair check.
  const models: GoModel[] = [m1L2Y, m1YRF, m1PGB, m1UBQ];
  const rows = models.map((m) => {
    const estimate = estimateSecondaryStructure(m.native);
    return { id: m.id, n: m.n, file: m.ss, estimate, agreement: secondaryStructureAgreement(m.ss, estimate) };
  });

  it('reports per-protein agreement', () => {
    const lines = rows.map(
      (r) => `${r.id}  n=${String(r.n).padEnd(3)} agreement ${(r.agreement * 100).toFixed(1)}%\n    file      ${r.file}\n    estimate  ${r.estimate}`,
    );
    const total = rows.reduce((s, r) => s + r.n, 0);
    const same = rows.reduce((s, r) => s + Math.round(r.agreement * r.n), 0);
    console.log(
      'Secondary structure: C-alpha estimate vs HELIX/SHEET records\n' +
        lines.join('\n') +
        `\noverall ${((same / total) * 100).toFixed(1)}% of ${total} residues`,
    );
    expect(rows).toHaveLength(4);
  });

  it('agrees with the file for most residues of every protein', () => {
    // Measured: 1L2Y 70.0%, 1YRF 85.7%, 1PGB 94.6%, 1UBQ 82.9%. Trp-cage is lowest because
    // residues 10-15 are a 3-10 helix in the file, which the estimate does not call a helix.
    for (const r of rows) {
      expect(r.estimate).toHaveLength(r.n);
      expect(r.agreement, r.id).toBeGreaterThanOrEqual(0.65);
    }
    const total = rows.reduce((s, r) => s + r.n, 0);
    const same = rows.reduce((s, r) => s + Math.round(r.agreement * r.n), 0);
    expect(same / total).toBeGreaterThanOrEqual(0.8);
  });

  it('gets the overall architecture right: which proteins have helices and which have sheets', () => {
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.estimate]));
    expect(count(byId['1L2Y'], 'E')).toBe(0);
    expect(count(byId['1YRF'], 'E')).toBe(0);
    expect(count(byId['1L2Y'], 'H')).toBeGreaterThanOrEqual(7);
    // Villin headpiece: three separate helices.
    expect(byId['1YRF'].split(/[^H]+/).filter((s) => s.length >= 4)).toHaveLength(3);
    // Protein G: four strands and one helix. Ubiquitin: a long helix and at least four strands.
    expect(byId['1PGB'].split(/[^E]+/).filter((s) => s.length >= 3)).toHaveLength(4);
    expect(byId['1PGB'].split(/[^H]+/).filter((s) => s.length >= 4)).toHaveLength(1);
    expect(byId['1UBQ'].split(/[^E]+/).filter((s) => s.length >= 3).length).toBeGreaterThanOrEqual(4);
    expect(count(byId['1UBQ'], 'H')).toBeGreaterThanOrEqual(10);
  });
});
