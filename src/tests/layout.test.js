import { describe, it, expect } from 'vitest';
import { layoutInsets } from '../layout.js';

describe('layoutInsets', () => {
  it('uses no inset when nothing is selected', () => {
    expect(layoutInsets({ selected: false, wide: true, panelHeight: 0 })).toEqual({ right: 0, bottom: 0 });
  });
  it('reserves the right panel width on wide screens', () => {
    expect(layoutInsets({ selected: true, wide: true, panelHeight: 700 })).toEqual({ right: 392, bottom: 0 });
  });
  it('reserves the measured bottom sheet height on narrow screens', () => {
    expect(layoutInsets({ selected: true, wide: false, panelHeight: 431 })).toEqual({ right: 0, bottom: 431 });
  });
});

describe('layoutInsets with the exercise list', () => {
  it('reserves the right side on wide screens while the exercise list is open', () => {
    expect(layoutInsets({ selected: false, exercises: true, wide: true, panelHeight: 0 })).toEqual({ right: 392, bottom: 0 });
  });
  it('reserves the sheet height on narrow screens while the exercise list is open', () => {
    expect(layoutInsets({ selected: false, exercises: true, wide: false, panelHeight: 300 })).toEqual({ right: 0, bottom: 300 });
  });
});
