import { describe, expect, it } from 'vitest';
import type { ModelSource, ResidueInput } from '../types';
import {
  GoModelError,
  buildGoModel,
  checkFoldable,
  checkFoldableChains,
  computeContacts,
  describeTrimmedEnds,
  estimateCalibration,
  trimUntracedEnds,
} from './buildGoModel';
import { pdbToGoModel } from './pdbToGoModel';
import { atomLine, backboneLines, toyHairpin, toyResidue } from './testHelpers';

const source: ModelSource = {
  pdbId: 'TOY',
  chain: 'A',
  modelNumber: 1,
  method: 'MADE UP FOR A TEST',
  title: 'TOY HAIRPIN',
  citation: '',
  notes: [],
};
const meta = { id: 'TOY', name: 'Toy hairpin', source };

function pairs(flat: number[]): string[] {
  const out: string[] = [];
  for (let k = 0; k < flat.length; k += 2) out.push(`${flat[k]}-${flat[k + 1]}`);
  return out;
}

function errorOf(fn: () => unknown): GoModelError {
  try {
    fn();
  } catch (e) {
    if (e instanceof GoModelError) return e;
    throw e;
  }
  throw new Error('expected a GoModelError, but nothing was thrown');
}

describe('computeContacts', () => {
  it('finds exactly the facing pairs of the toy hairpin, and skips pairs closer than 4 along the chain', () => {
    // Facing pairs are (5,6), (4,7), (3,8), (2,9), (1,10), (0,11), all 3.8 Å apart.
    // (5,6) and (4,7) are 1 and 3 apart along the chain, so they do not count.
    expect(pairs(computeContacts(toyHairpin()))).toEqual(['0-11', '1-10', '2-9', '3-8']);
  });

  it('applies the sequence-separation rule at exactly 4', () => {
    // Six residues piled up within 1 Å of each other: every pair touches.
    const blob: ResidueInput[] = [];
    for (let i = 0; i < 6; i++) blob.push(toyResidue(i, [0.2 * i, 0, 0]));
    expect(pairs(computeContacts(blob))).toEqual(['0-4', '0-5', '1-5']);
    expect(pairs(computeContacts(blob, 4.5, 3))).toEqual(['0-3', '0-4', '0-5', '1-4', '1-5', '2-5']);
  });

  it('applies the 4.5 Å rule to the closest pair of heavy atoms', () => {
    const at = (d: number): ResidueInput[] => [
      toyResidue(0, [0, 0, 0]),
      toyResidue(1, [100, 0, 0]),
      toyResidue(2, [200, 0, 0]),
      toyResidue(3, [300, 0, 0]),
      toyResidue(4, [d, 0, 0]),
    ];
    expect(pairs(computeContacts(at(4.4)))).toEqual(['0-4']);
    expect(pairs(computeContacts(at(4.5)))).toEqual(['0-4']);
    expect(pairs(computeContacts(at(4.6)))).toEqual([]);
  });

  it('counts a contact made by ANY heavy atoms, even when the C-alphas are far apart', () => {
    const residues = [
      toyResidue(0, [0, 0, 0], [{ name: 'CZ', element: 'C', at: [6, 0, 0] }]),
      toyResidue(1, [50, 0, 0]),
      toyResidue(2, [100, 0, 0]),
      toyResidue(3, [150, 0, 0]),
      toyResidue(4, [16, 0, 0], [{ name: 'OH', element: 'O', at: [10, 0, 0] }]),
    ];
    // C-alphas are 16 Å apart; the side-chain tips are 4.0 Å apart.
    expect(pairs(computeContacts(residues))).toEqual(['0-4']);
  });

  it('ignores hydrogens even if they were left in', () => {
    const residues = [
      toyResidue(0, [0, 0, 0], [{ name: 'HZ', element: 'H', at: [6, 0, 0] }]),
      toyResidue(1, [50, 0, 0]),
      toyResidue(2, [100, 0, 0]),
      toyResidue(3, [150, 0, 0]),
      toyResidue(4, [16, 0, 0], [{ name: 'HH', element: 'H', at: [8, 0, 0] }]),
    ];
    expect(computeContacts(residues)).toEqual([]);
  });

  it('returns pairs with i < j, sorted', () => {
    const flat = computeContacts(toyHairpin());
    for (let k = 0; k < flat.length; k += 2) {
      expect(flat[k]).toBeLessThan(flat[k + 1]);
      if (k >= 2) {
        const earlier = flat[k - 2] < flat[k] || (flat[k - 2] === flat[k] && flat[k - 1] < flat[k + 1]);
        expect(earlier).toBe(true);
      }
    }
  });
});

describe('buildGoModel', () => {
  const model = buildGoModel(toyHairpin(), meta);

  it('makes one bead per residue, centred on the origin', () => {
    expect(model.n).toBe(12);
    expect(model.native).toHaveLength(36);
    expect(model.sequence).toHaveLength(12);
    expect(model.resSeq).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (let d = 0; d < 3; d++) {
      let sum = 0;
      for (let i = 0; i < model.n; i++) sum += model.native[3 * i + d];
      expect(Math.abs(sum / model.n)).toBeLessThan(1e-9);
    }
    // Shape is unchanged by centring: first bond is still 3.8 Å along x.
    expect(model.native[3] - model.native[0]).toBeCloseTo(3.8, 9);
    expect(model.native[1]).toBeCloseTo(-1.9, 9);
  });

  it('carries contacts, source and a secondary-structure string of the right length', () => {
    expect(pairs(model.contacts)).toEqual(['0-11', '1-10', '2-9', '3-8']);
    expect(model.source).toBe(source);
    expect(model.ss).toHaveLength(12);
    expect(model.ss).toMatch(/^[HEC]+$/);
  });

  it('uses the secondary structure given with the residues when every residue has one', () => {
    const withSs = toyHairpin().map((r, i) => ({ ...r, ss: i < 6 ? ('E' as const) : ('C' as const) }));
    expect(buildGoModel(withSs, meta).ss).toBe('EEEEEECCCCCC');
  });

  it('uses the given calibration, or a placeholder when there is none', () => {
    const given = { dt: 0.004, friction: 0.2, tNative: 0.3, tFold: 0.5, tMelt: 0.7, tUnfold: 1.1 };
    expect(buildGoModel(toyHairpin(), { ...meta, calibration: given }).calibration).toEqual(given);
    expect(model.calibration).toEqual(estimateCalibration(model));
  });
});

describe('estimateCalibration', () => {
  it('gives positive numbers in a sensible order', () => {
    for (const [n, nContacts] of [
      [20, 20],
      [35, 52],
      [56, 112],
      [76, 159],
      [120, 400],
    ]) {
      const c = estimateCalibration({ n, contacts: new Array<number>(2 * nContacts).fill(0) });
      expect(c.dt).toBeGreaterThan(0);
      expect(c.dt).toBeLessThanOrEqual(0.02);
      expect(c.friction).toBeGreaterThan(0);
      expect(c.tNative).toBeGreaterThan(0);
      expect(c.tNative).toBeLessThan(c.tFold);
      expect(c.tFold).toBeLessThan(c.tMelt);
      expect(c.tMelt).toBeLessThan(c.tUnfold);
    }
  });

  it('reproduces the four melting temperatures it was fitted to (a guard on the formula, not evidence that it generalises)', () => {
    // Measured in src/simulation/calibration/melting.ts (results/melting-*.json). The estimate is a
    // straight line fitted to exactly these four points, so this passes by construction and only
    // guards against the fit being changed carelessly. Whether the estimate works on proteins it
    // was NOT fitted to is tested in calibration/heldout.test.ts (1CRN, 1SHG) and measured on 15
    // proteins by calibration/heldout.ts.
    for (const [n, nContacts, measured] of [
      [20, 20, 0.84],
      [35, 52, 0.93],
      [56, 112, 0.985],
      [76, 159, 1.0],
    ]) {
      const c = estimateCalibration({ n, contacts: new Array<number>(2 * nContacts).fill(0) });
      expect(Math.abs(c.tMelt - measured) / measured).toBeLessThan(0.03);
      expect(c.dt).toBe(0.02);
      expect(c.foldSteps).toBeGreaterThan(0);
    }
  });

  it('expects a protein with more contacts per residue to melt at a higher temperature', () => {
    const few = estimateCalibration({ n: 50, contacts: new Array<number>(2 * 50).fill(0) });
    const many = estimateCalibration({ n: 50, contacts: new Array<number>(2 * 120).fill(0) });
    expect(many.tMelt).toBeGreaterThan(few.tMelt);
  });
});

describe('friendly errors', () => {
  it('too few residues', () => {
    const e = errorOf(() => buildGoModel(toyHairpin().slice(0, 7), meta));
    expect(e.code).toBe('TOO_FEW_RESIDUES');
    expect(e.message).toBe('This chain has only 7 residues. At least 10 are needed to make a folding model.');
  });

  it('missing C-alpha, naming the residue', () => {
    // Inside the chain: a hole the chain cannot be traced through.
    const residues = toyHairpin();
    residues[5] = { name: 'GLY', resSeq: 6, iCode: '', atoms: [{ name: 'N', element: 'N', x: 0, y: 3.8, z: 0 }] };
    const e = errorOf(() => buildGoModel(residues, meta));
    expect(e.code).toBe('MISSING_CA');
    expect(e.message).toBe('Residue 6 (GLY) has no C-alpha atom, so the chain cannot be traced through it.');
  });

  it('a last (or first) residue without a C-alpha is left out, not a reason to refuse: the chain ends one residue earlier', () => {
    const whole = buildGoModel(toyHairpin(), meta);
    const residues = toyHairpin();
    residues[11] = { name: 'GLY', resSeq: 12, iCode: '', atoms: [{ name: 'N', element: 'N', x: 0, y: 3.8, z: 0 }] };
    const model = buildGoModel(residues, meta);
    expect(model.n).toBe(11);
    expect(Array.from(model.native)).toHaveLength(33);
    // The beads that are left are the same residues, in the same shape (only the centre moves with one bead fewer).
    for (let i = 0; i < 10; i++) {
      const d = (m: typeof model): number => Math.hypot(m.native[3 * i + 3] - m.native[3 * i], m.native[3 * i + 4] - m.native[3 * i + 1], m.native[3 * i + 5] - m.native[3 * i + 2]);
      expect(d(model)).toBeCloseTo(d(whole), 9);
    }
    // No contact points at the residue that is gone.
    for (const index of model.contacts) expect(index).toBeLessThan(11);
    expect(trimUntracedEnds(residues)).toMatchObject({ start: [], end: [{ resSeq: 12 }] });
    expect(describeTrimmedEnds(trimUntracedEnds(residues))).toBe('The residue GLY 12 at the end of the chain has no C-alpha atom in the file, so the model leaves it out.');
    expect(describeTrimmedEnds(trimUntracedEnds(toyHairpin()))).toBe('');
  });

  it('a chain in which no residue has a C-alpha is refused, naming the first one', () => {
    const none = toyHairpin().map((r) => ({ ...r, atoms: r.atoms.filter((a) => a.name !== 'CA') }));
    const e = errorOf(() => buildGoModel(none, meta));
    expect(e.code).toBe('MISSING_CA');
    expect(e.message).toContain(`Residue ${none[0].resSeq}`);
  });

  it('does not mistake a calcium ion called CA for a C-alpha', () => {
    const residues = toyHairpin();
    residues[3] = { ...residues[3], atoms: residues[3].atoms.map((a) => ({ ...a, element: 'CA' })) };
    expect(errorOf(() => buildGoModel(residues, meta)).code).toBe('MISSING_CA');
  });

  it('chain break, naming both residues and the distance', () => {
    const residues = toyHairpin().filter((_, i) => i !== 2); // residue 3 is missing
    const e = errorOf(() => buildGoModel(residues, meta));
    expect(e.code).toBe('CHAIN_BREAK');
    expect(e.message).toContain('There is a gap in the chain between residue 2 (ALA) and residue 4 (ALA)');
    expect(e.message).toContain('7.6 Å apart');
    expect(e.message).toContain('Some residues are probably missing from the file.');
  });

  it('accepts neighbour distances from 2.8 to 4.2 Å and rejects those outside', () => {
    // The toy hairpin with its two end bonds (1-2 and 11-12) changed to `spacing`; all others stay 3.8 Å.
    const line = (spacing: number): ResidueInput[] => {
      const r = toyHairpin();
      for (let i = 1; i < 6; i++) r[i].atoms[0].x = spacing + 3.8 * (i - 1);
      for (let i = 6; i < 11; i++) r[i].atoms[0].x = spacing + 3.8 * (10 - i);
      r[11].atoms[0].x = 0;
      return r;
    };
    expect(() => buildGoModel(line(3.0), meta)).not.toThrow();
    expect(() => buildGoModel(line(4.15), meta)).not.toThrow();
    expect(errorOf(() => buildGoModel(line(4.3), meta)).code).toBe('CHAIN_BREAK');
    const tooClose = errorOf(() => buildGoModel(line(2.0), meta));
    expect(tooClose.code).toBe('CHAIN_BREAK');
    expect(tooClose.message).toContain('are only 2.0 Å apart');
  });

  it('no contacts', () => {
    const straight: ResidueInput[] = [];
    for (let i = 0; i < 12; i++) straight.push(toyResidue(i, [3.8 * i, 0, 0]));
    const e = errorOf(() => buildGoModel(straight, meta));
    expect(e.code).toBe('NO_CONTACTS');
    expect(e.message).toMatch(/No two residues that are far apart along the chain touch each other/);
  });

  it('coordinates that are not numbers', () => {
    const residues = toyHairpin();
    residues[4].atoms[0].y = Number.NaN;
    expect(errorOf(() => buildGoModel(residues, meta)).code).toBe('BAD_COORDINATES');
  });

  it('messages avoid programmer jargon', () => {
    const cases: (() => unknown)[] = [
      () => buildGoModel([], meta),
      () => buildGoModel(toyHairpin().slice(0, 3), meta),
      () => buildGoModel(toyHairpin().filter((_, i) => i !== 5), meta),
    ];
    for (const c of cases) {
      const m = errorOf(c).message;
      expect(m).not.toMatch(/undefined|null|NaN|index|array|exception|\bCA\b/);
      expect(m.endsWith('.')).toBe(true);
    }
  });
});

describe('checkFoldable', () => {
  it('accepts a single unbroken chain', () => {
    expect(checkFoldable(toyHairpin())).toEqual({ ok: true });
  });

  it('rejects a gap, a missing C-alpha and a chain that is too short, with a reason', () => {
    const gap = checkFoldable(toyHairpin().filter((_, i) => i !== 2));
    expect(gap.ok).toBe(false);
    expect(gap.reason).toContain('gap in the chain');

    const short = checkFoldable(toyHairpin().slice(0, 5));
    expect(short.ok).toBe(false);
    expect(short.reason).toContain('only 5 residues');

    const noCa = toyHairpin();
    noCa[4] = { ...noCa[4], atoms: [] };
    expect(checkFoldable(noCa).reason).toContain('has no C-alpha atom');

    // At an end it is not a hole: the same answer as buildGoModel(), which leaves that residue out.
    const frayed = toyHairpin();
    frayed[0] = { ...frayed[0], atoms: [] };
    expect(checkFoldable(frayed)).toEqual({ ok: true });
    expect(buildGoModel(frayed, meta).n).toBe(11);
  });

  it('accepts 120 residues and rejects 121', () => {
    // A long zig-zag sheet: rows of 6 residues, 3.8 Å apart in both directions.
    const serpentine = (n: number): ResidueInput[] => {
      const out: ResidueInput[] = [];
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / 6);
        const col = row % 2 === 0 ? i % 6 : 5 - (i % 6);
        out.push(toyResidue(i, [3.8 * col, 3.8 * row, 0]));
      }
      return out;
    };
    expect(checkFoldable(serpentine(120))).toEqual({ ok: true });
    const tooLong = checkFoldable(serpentine(121));
    expect(tooLong.ok).toBe(false);
    expect(tooLong.reason).toContain('121 residues');
    expect(tooLong.reason).toContain('up to 120');
  });

  it('whole file: needs exactly one protein chain', () => {
    expect(checkFoldableChains([{ id: 'A', residues: toyHairpin() }])).toEqual({ ok: true });
    const two = checkFoldableChains([
      { id: 'A', residues: toyHairpin() },
      { id: 'B', residues: toyHairpin() },
    ]);
    expect(two.ok).toBe(false);
    expect(two.reason).toContain('2 protein chains (A, B)');
    expect(checkFoldableChains([]).reason).toBe('No protein chain was found in this file.');
  });
});

describe('pdbToGoModel', () => {
  // The toy hairpin written out as a PDB file, with a second copy as chain B.
  const hairpinLines = (chain: string, dy: number): string[] => {
    const lines: string[] = [];
    toyHairpin().forEach((r, i) => {
      const ca = r.atoms[0];
      lines.push(...backboneLines('ALA', i + 1, ca.x, ca.y + dy, ca.z + (i % 2), { chain }));
    });
    lines.push('TER');
    return lines;
  };
  const head = [
    'HEADER    TOY                                     01-JAN-00   9TOY              ',
    'TITLE     A TOY HAIRPIN                                                         ',
    'EXPDTA    THEORETICAL MODEL                                                     ',
  ];

  it('goes from PDB text to a model and records where it came from', () => {
    const text = [...head, ...hairpinLines('A', 0), atomLine({ het: true, name: 'O', resName: 'HOH', resSeq: 99, x: 50, y: 50, z: 50 })].join('\n');
    const { model, ssSource } = pdbToGoModel(text, { name: 'Toy' });
    expect(model.id).toBe('9TOY');
    expect(model.name).toBe('Toy');
    expect(model.n).toBe(12);
    expect(model.source).toMatchObject({
      pdbId: '9TOY',
      chain: 'A',
      modelNumber: 1,
      method: 'THEORETICAL MODEL',
      title: 'A TOY HAIRPIN',
      citation: '',
    });
    expect(model.source.doi).toBeUndefined();
    expect(ssSource).toBe('estimated');
    expect(model.source.notes).toContain('1 water molecule was left out.');
    expect(model.source.notes.some((n) => n.includes('estimated from the shape of the chain'))).toBe(true);
    expect(model.contacts.length).toBeGreaterThan(0);
  });

  it('asks for a choice when the file has several protein chains', () => {
    const text = [...head, ...hairpinLines('A', 0), ...hairpinLines('B', 40)].join('\n');
    const e = errorOf(() => pdbToGoModel(text));
    expect(e.code).toBe('MULTIPLE_CHAINS');
    expect(e.message).toContain('2 protein chains (A, B)');
    expect(pdbToGoModel(text, { chain: 'B' }).model.source.chain).toBe('B');
  });
});
