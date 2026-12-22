import { describe, expect, it } from 'vitest';
import { BUNDLED_MODELS } from '../simulation/data';
import { proteinName, proteinNames, wording } from './index';

describe('the names of the proteins', () => {
  it('come from the wording (my-site/wording.yml, group "proteins"), one for every bundled protein', () => {
    const names = proteinNames();
    expect(Object.keys(names).sort()).toEqual(BUNDLED_MODELS.map((model) => model.id as string).sort());
    expect(Object.values(names).sort()).toEqual(Object.values(wording.proteins).sort());
    for (const name of Object.values(names)) expect(name.trim()).not.toBe('');
  });

  it('look a protein up by its PDB id, in capitals or not', () => {
    expect(proteinName('1UBQ')).toBe(wording.proteins.ubiquitin);
    expect(proteinName('1ubq')).toBe(wording.proteins.ubiquitin);
    expect(proteinName('1YRF')).toBe(wording.proteins.villin);
  });

  it('fall back to the given name, or the id, for a protein the wording does not name', () => {
    expect(proteinName('9ZZZ', 'Some protein')).toBe('Some protein');
    expect(proteinName('9ZZZ')).toBe('9ZZZ');
  });
});
