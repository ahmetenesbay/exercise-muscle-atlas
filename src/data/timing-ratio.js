// Maximum brightness of an unmeasured (no EMG) primary muscle relative to the exercise's measured primary muscle (k, per exercise).
// Rule (strain-view.js timingLevel): in every phase the unmeasured muscle's brightness ≤ the measured primary's current brightness × k.
// Default 1 (equal or less). User feedback, 2026-12-19: it should not look brighter than the measured one, only equal or less; in the 3
// examples given it should look 15% less bright than them → 0.85 for these three exercises.
export const TIMING_RATIO = {
  seated_cable_row: 0.85, // latissimus 30.1%; unmeasured rhomboid was 0.60
  machine_chest_press: 0.85, // pectoralis 28.5%; unmeasured triceps was 0.60
  glute_bridge: 0.85, // gluteus maximus 25%; unmeasured adductor magnus was 0.60
};
