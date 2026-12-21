import { describe, it, expect, vi } from 'vitest';
import { createState, parseMeshName } from '../state.js';

describe('createState', () => {
  it('selects a muscle', () => {
    const s = createState(['biceps_brachii_long', 'soleus']);
    s.select('biceps_brachii_long');
    expect(s.selected).toBe('biceps_brachii_long');
  });

  it('hiding the selected muscle clears the selection', () => {
    const s = createState(['biceps_brachii_long']);
    s.select('biceps_brachii_long');
    s.hide('biceps_brachii_long');
    expect(s.selected).toBeNull();
    expect(s.isHidden('biceps_brachii_long')).toBe(true);
  });

  it('showAll clears hidden muscles', () => {
    const s = createState(['a', 'b']);
    s.hide('a');
    s.hide('b');
    s.showAll();
    expect(s.hidden.size).toBe(0);
  });

  it('calls onChange once per change', () => {
    const s = createState(['a']);
    const fn = vi.fn();
    s.onChange(fn);
    s.select('a');
    s.hide('a');
    s.showAll();
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('ignores selecting an unknown or hidden key', () => {
    const s = createState(['a']);
    s.select('nope');
    expect(s.selected).toBeNull();
    s.hide('a');
    s.select('a');
    expect(s.selected).toBeNull();
  });
});

describe('reveal', () => {
  it('shows a hidden muscle and selects it in one change', () => {
    const s = createState(['a', 'b']);
    s.hide('a');
    const fn = vi.fn();
    s.onChange(fn);
    s.reveal('a');
    expect(s.isHidden('a')).toBe(false);
    expect(s.selected).toBe('a');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('selects a visible muscle like select', () => {
    const s = createState(['a']);
    s.reveal('a');
    expect(s.selected).toBe('a');
  });
});

describe('parseMeshName', () => {
  it('parses muscle names', () => {
    expect(parseMeshName('m__deltoid_anterior__L')).toEqual({ kind: 'muscle', key: 'deltoid_anterior', side: 'L' });
  });
  it('parses tendon names', () => {
    expect(parseMeshName('t__calcaneal_tendon__R')).toEqual({ kind: 'tendon', key: 'calcaneal_tendon', side: 'R' });
  });
  it('parses the skeleton', () => {
    expect(parseMeshName('b__skeleton')).toEqual({ kind: 'bone', id: 'skeleton' });
  });
  it('returns null for other names', () => {
    expect(parseMeshName('foo')).toBeNull();
  });
});
