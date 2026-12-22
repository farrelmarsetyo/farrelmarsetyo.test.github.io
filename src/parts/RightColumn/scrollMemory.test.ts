import { describe, expect, it } from 'vitest';
import { createScrollMemory } from './scrollMemory';

describe('how far the content column was scrolled', () => {
  it('brings a list back where it was left when the visitor comes back with Back', () => {
    const memory = createScrollMemory();
    memory.record('/research', 465);
    expect(memory.arrive('/research/a-project', 'push', false)).toBeNull();
    expect(memory.arrive('/research', 'pop', false)).toBe(465);
  });

  it('starts at the top for a page that was never scrolled', () => {
    expect(createScrollMemory().arrive('/about', 'pop', false)).toBe(0);
  });

  it('forgets an older visit when the page is opened afresh, so Back returns to the top it was left at', () => {
    const memory = createScrollMemory();
    // About, scrolled down; on to iGEM; About again from the menu (not scrolled: no scroll is reported); iGEM; Back.
    memory.record('/about', 300);
    expect(memory.arrive('/igem', 'push', false)).toBeNull();
    expect(memory.arrive('/about', 'push', false)).toBeNull();
    expect(memory.arrive('/igem', 'push', false)).toBeNull();
    expect(memory.arrive('/about', 'pop', false)).toBe(0);
  });

  it('keeps what was scrolled during the fresh visit', () => {
    const memory = createScrollMemory();
    memory.record('/about', 300);
    memory.arrive('/about', 'push', false);
    memory.record('/about', 120);
    memory.arrive('/igem', 'push', false);
    expect(memory.arrive('/about', 'pop', false)).toBe(120);
  });

  it('leaves the place to the heading when the address names one', () => {
    const memory = createScrollMemory();
    memory.record('/about', 300);
    expect(memory.arrive('/about', 'pop', true)).toBeNull();
  });
});
