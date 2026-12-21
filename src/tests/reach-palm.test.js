// Rule: the patterns' arm inverse kinematics reach(palm, pole) puts the palm at the requested point. It used to be closed form and took the bones as straight;
// the model's arm bones are slanted in the bind pose (shoulder→elbow 9°, elbow→wrist 12° outward), so the palm landed 10–15 cm
// from the target (in 83 movements of the catalog: bar at the clavicle in the bench, hands below the bar on the back, hand in the wrong place on cable handles).
// Palm: 7.5 cm from the wrist along the forearm (kit.js FOREARM = 0.253 + 0.075; equipment attaches to the palm). Measurements are in the chest frame.
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';

/** Every reach call made while the catalog is built: { id, palm, pole, arm }. */
const calls = [];
let current = null;
vi.mock('../motion/kit.js', async (importOriginal) => {
  const kit = await importOriginal();
  return { ...kit, reach: (palm, pole) => { const arm = kit.reach(palm, pole); calls.push({ id: current, palm, pole, arm }); return arm; } };
});

/** The real module without recording (so the workspace tests do not mix into the catalog record). */
const kit = await vi.importActual('../motion/kit.js');
const { buildPose } = await import('../motion/pose.js');
const { fk } = await import('../motion/fk.js');
const { PATTERNS } = await import('../motion/patterns.js');
const catalog = (await import('../data/exercises.json')).default;

/** Left arm palm and shoulder joint in the chest frame (same definition as kit.js, but from the real model's forward kinematics). */
function armOf(arm) {
  const F = fk(buildPose({ arms: { L: arm } }));
  const chest = (v) => v.sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
  const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
  return { palm: chest(F.pos.hand_L.clone().addScaledVector(f, 0.075)), shoulder: chest(F.pos.upperarm_L.clone()) };
}
const palmOf = (arm) => armOf(arm).palm;
const S = new THREE.Vector3(...kit.SHOULDER_L);
/** Distance of the palm from the shoulder with the arm straight (~0.625 m): a farther target cannot be reached, the arm extends towards it. */
const REACH_MAX = (({ palm, shoulder }) => palm.distanceTo(shoulder))(armOf({ upper: [0, -1, 0], fore: [0, -1, 0], hint: [0, 0, 1] }));
/** Miss tolerance: ≤ 1 mm in the bench; 5 mm for the elbow not locking fully at unreachable targets (4 mm) and rounding. */
const TOL = 0.005;
/**
 * Distance of the palm from the target, minus the unreachable part. The shoulder joint rises with the arm (clavicle, shoulder rhythm): range is from the shoulder at that moment.
 */
const miss = (c) => {
  const t = new THREE.Vector3(...c.palm), { palm, shoulder } = armOf(c.arm);
  return palm.distanceTo(t) - Math.max(0, t.distanceTo(shoulder) - REACH_MAX);
};

describe('reach(): the palm lands on its target anywhere in the arm\'s workspace', () => {
  const poles = [[1, -1, 0], [1, 0, -0.5], [0.3, -1, -0.3], [0, 0, -1], [0, -1, 0.3]];
  const targets = [];
  for (const x of [0.05, 0.2, 0.4]) for (const y of [-0.3, 0, 0.25, 0.55, 0.85]) for (const z of [-0.05, 0.15, 0.4]) {
    const d = new THREE.Vector3(x, y, z).distanceTo(S);
    if (d > 0.2 && d < REACH_MAX - 0.02) targets.push([x, y, z]);
  }
  it(`covers the workspace (${targets.length} targets × ${poles.length} elbow poles)`, () => expect(targets.length).toBeGreaterThan(20));
  // If the pole is parallel to the target direction (|cos| > 0.9) the elbow plane is undefined: those pairs are not tested (none in the catalog, the test below checks).
  const posed = (t, pole) => Math.abs(new THREE.Vector3(...t).sub(S).normalize().dot(new THREE.Vector3(...pole).normalize())) < 0.9;
  for (const pole of poles) it(`elbow pole ${pole}`, () => {
    const worst = Math.max(...targets.filter((t) => posed(t, pole)).map((t) => palmOf(kit.reach(t, pole)).distanceTo(new THREE.Vector3(...t))));
    expect(worst, 'largest palm miss (m)').toBeLessThan(TOL);
  });
  it('an out-of-reach target: the straight arm points at it', () => {
    const t = new THREE.Vector3(0.9, 0.3, 0.4);
    const { palm: p, shoulder: sh } = armOf(kit.reach(t.toArray(), [0, -1, 0]));
    expect(p.clone().sub(sh).normalize().angleTo(t.clone().sub(sh).normalize()) * 180 / Math.PI, 'aim error (deg)').toBeLessThan(1);
    expect(p.distanceTo(S), 'arm straight').toBeGreaterThan(REACH_MAX - TOL);
    expect(p.distanceTo(S), 'arm straight').toBeLessThan(REACH_MAX + 1e-4);
  });
});

describe('catalog: every palm target asked of reach() while building a motion is met', () => {
  for (const id of Object.keys(catalog)) { current = id; PATTERNS[catalog[id].pattern](catalog[id].params, id); }
  current = null;
  const ids = [...new Set(calls.map((c) => c.id ?? "(pattern module constants)"))];
  it('the kit is instrumented (most motions place a palm with reach)', () => expect(ids.length).toBeGreaterThan(70));
  for (const id of ids) it(id, () => {
    const own = calls.filter((c) => (c.id ?? "(pattern module constants)") === id);
    const worst = own.reduce((w, c) => { const m = miss(c); return m > w.m ? { m, c } : w; }, { m: -1 });
    expect(worst.m, `palm miss (m) at target ${worst.c.palm.map((v) => v.toFixed(3))} pole ${worst.c.pole}`).toBeLessThan(TOL);
  });
});
