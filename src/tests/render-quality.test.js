import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createAoGovernor, useComposer, composerTarget } from '../render-quality.js';

describe('createAoGovernor', () => {
  it('keeps ambient occlusion on while frames are fast', () => {
    const g = createAoGovernor({ budgetMs: 28, windowFrames: 30 });
    for (let i = 0; i < 300; i++) expect(g.sample(16)).toBe(true);
  });

  it('turns it off after two slow windows in a row and never turns it back on', () => {
    const g = createAoGovernor({ budgetMs: 28, windowFrames: 30 });
    for (let i = 0; i < 30; i++) g.sample(40);
    expect(g.sample(40)).toBe(true); // one slow window is not enough
    for (let i = 0; i < 30; i++) g.sample(40);
    expect(g.enabled).toBe(false);
    for (let i = 0; i < 300; i++) expect(g.sample(5)).toBe(false);
  });

  it('ignores a single hitch such as loading or a tab switch', () => {
    const g = createAoGovernor({ budgetMs: 28, windowFrames: 30 });
    for (let i = 0; i < 120; i++) g.sample(i % 30 === 0 ? 400 : 16);
    expect(g.enabled).toBe(true);
  });

  it('skips paused or throttled frames (hidden tab) instead of counting them as slow', () => {
    const g = createAoGovernor({ budgetMs: 28, windowFrames: 30 });
    for (let i = 0; i < 300; i++) g.sample(1000);
    expect(g.enabled).toBe(true);
  });
});

describe('post-processing path', () => {
  it('skips AO while a muscle is selected (the see-through muscles would cast crease shadows on it)', () => {
    expect(useComposer({ ao: true, selected: 'biceps_brachii', strain: null })).toBe(false);
    expect(useComposer({ ao: true, selected: null, strain: null })).toBe(true);
    expect(useComposer({ ao: true, selected: 'biceps_brachii', strain: {} })).toBe(true);
    expect(useComposer({ ao: false, selected: null, strain: null })).toBe(false);
  });
  it('renders the AO path multisampled so edges stay smooth', () => {
    const t = composerTarget(800, 600);
    expect(t.samples).toBe(4);
    expect(t.texture.type).toBe(THREE.HalfFloatType);
  });
});
