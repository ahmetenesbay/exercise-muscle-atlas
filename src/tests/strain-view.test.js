import { describe, it, expect } from 'vitest';
import { muscleLook, participates, PLAY_COLORS, COVER_OPACITY, TIMING_LEVEL, loadWorkingSetting, saveWorkingSetting, safeStorage } from '../strain-view.js';

import * as THREE from 'three';

const base = new THREE.Color('#c0392b');
const look = (o) => muscleLook({ playing: false, participating: false, selected: false, hovered: false, base, load: 0, ...o });
const hex = (c) => '#' + c.getHexString();

describe('muscleLook', () => {
  it('while an exercise plays, every muscle it does not use is the same dark red', () => {
    const a = look({ playing: true, base: new THREE.Color('#d24a3a') });
    const b = look({ playing: true, base: new THREE.Color('#9a2c24') });
    expect(hex(a.color)).toBe(PLAY_COLORS.rest);
    expect(hex(b.color)).toBe(PLAY_COLORS.rest);
    expect(hex(a.emissive)).toBe('#000000');
  });

  it('a working muscle is coloured by how hard it works: 0% looks like a resting muscle, 100% is full orange', () => {
    const idle = look({ playing: true, participating: true, load: 0 });
    const light = look({ playing: true, participating: true, load: 0.1 });
    const mid = look({ playing: true, participating: true, load: 0.5 });
    const hard = look({ playing: true, participating: true, load: 1 });
    expect(hex(idle.color)).toBe(PLAY_COLORS.rest);
    expect(hex(idle.emissive)).toBe('#000000');
    expect(hex(hard.color)).toBe(PLAY_COLORS.hot);
    expect(hex(hard.emissive)).toBe(PLAY_COLORS.glow);
    // A lightly working muscle (e.g. 10% abs) stays close to a resting one, does not glow.
    const dist = (a, b) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
    const rest = new THREE.Color(PLAY_COLORS.rest), hot = new THREE.Color(PLAY_COLORS.hot);
    expect(dist(light.color, rest)).toBeLessThan(dist(light.color, hot) / 4);
    expect(dist(mid.color, rest)).toBeGreaterThan(dist(light.color, rest) * 3);
  });

  // 2026-12-18: a prime mover without measurement glows with the load profile; orange at the user's request, at most TIMING_LEVEL (timing-glow.test.js).
  it('a working muscle that no study measured glows orange up to the middle level, never the full orange; idle or outside playback it is not lit', () => {
    const u = look({ playing: true, participating: true, timing: true, load: 1 });
    const mid = look({ playing: true, participating: true, load: TIMING_LEVEL });
    expect(hex(u.color)).toBe(hex(mid.color));
    expect(hex(u.color)).not.toBe(PLAY_COLORS.hot);
    expect(hex(u.color)).not.toBe(PLAY_COLORS.rest);
    expect(hex(look({ playing: true, timing: true }).color)).toBe(PLAY_COLORS.rest);
    expect(hex(look({ timing: true }).color)).toBe(hex(base));
  });

  it('the selected muscle contracts like the rest while playing, instead of staying flat green', () => {
    const sel = look({ playing: true, participating: true, selected: true, load: 1 });
    expect(hex(sel.color)).toBe(PLAY_COLORS.hot);
  });

  it('while playing, a resting muscle that hides a working deep one turns see-through (no depth write); outside playback it is solid again', () => {
    const cover = look({ playing: true, covering: true });
    expect(cover.opacity).toBe(COVER_OPACITY);
    expect(cover.transparent).toBe(true);
    expect(cover.depthWrite).toBe(false);
    expect(COVER_OPACITY).toBeGreaterThanOrEqual(0.2);
    expect(COVER_OPACITY).toBeLessThanOrEqual(0.4);
    for (const solid of [look({ playing: true }), look({ covering: true }), look({ selected: true, covering: true })]) {
      expect(solid.opacity).toBe(1);
      expect(solid.transparent).toBe(false);
      expect(solid.depthWrite).toBe(true);
    }
  });

  it('outside playback: selected is green, hovered is lifted, others keep their anatomical shade', () => {
    expect(hex(look({ selected: true }).color)).toBe('#35d07f');
    expect(hex(look({}).color)).toBe(hex(base));
    expect(look({ hovered: true }).color.getHSL({}).l).toBeGreaterThan(base.getHSL({}).l);
  });
});

describe('participates', () => {
  it('with the setting on, every muscle of the exercise; with it off, only the selected one', () => {
    expect(participates('soleus', { working: true, selected: 'gluteus_maximus' })).toBe(true);
    expect(participates('soleus', { working: false, selected: 'gluteus_maximus' })).toBe(false);
    expect(participates('gluteus_maximus', { working: false, selected: 'gluteus_maximus' })).toBe(true);
  });
});

describe('working-muscles setting', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

  it('is on by default and remembers the last choice', () => {
    const s = store();
    expect(loadWorkingSetting(s)).toBe(true);
    saveWorkingSetting(s, false);
    expect(loadWorkingSetting(s)).toBe(false);
    saveWorkingSetting(s, true);
    expect(loadWorkingSetting(s)).toBe(true);
  });

  it('survives a browser that refuses access to storage altogether (blocked site data, sandboxed frame)', () => {
    const win = { get localStorage() { throw new Error('SecurityError'); } };
    const s = safeStorage(win);
    expect(s).toBeNull();
    expect(loadWorkingSetting(s)).toBe(true);
    expect(() => saveWorkingSetting(s, false)).not.toThrow();
    const ok = { localStorage: { getItem: () => '0', setItem() {} } };
    expect(loadWorkingSetting(safeStorage(ok))).toBe(false);
  });

  it('falls back to on when storage is unavailable', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(loadWorkingSetting(broken)).toBe(true);
    expect(() => saveWorkingSetting(broken, false)).not.toThrow();
  });
});
