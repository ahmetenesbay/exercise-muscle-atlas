import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { JOINTS } from '../../tools/lib/rig.mjs';
import { JOINT_NAMES, EULER_ORDER, BIND, ease, lerpPose, samplePose, buildPose } from '../motion/pose.js';
import { PATTERNS } from '../motion/patterns.js';
import { createPlayer, BLEND_SECONDS } from '../motion/player.js';
import { createState } from '../state.js';

const rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg;
/** "Down" (segment) direction rotated by the joint's local angle. */
const seg = (e) => new THREE.Vector3(0, -1, 0).applyEuler(new THREE.Euler(rad(e[0]), rad(e[1]), rad(e[2]), EULER_ORDER));
/** Forward angle in the sagittal plane (degrees): + = the segment goes forward (+z). */
const forward = (e) => { const v = seg(e); return deg(Math.atan2(v.z, -v.y)); };
const elevation = (e) => deg(Math.acos(-seg(e).y));
/** Arm direction relative to the chest: clavicle (scapulohumeral rhythm) combined with the shoulder joint. */
const armSeg = (p, s) => new THREE.Vector3(0, -1, 0).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.joints[`clavicle_${s}`] ?? [0, 0, 0]).map(rad), EULER_ORDER))
  .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.joints[`upperarm_${s}`].map(rad), EULER_ORDER))));
const armElevation = (p, s) => deg(Math.acos(-armSeg(p, s).y));
const closePose = (a, b, eps = 1e-6) => JOINT_NAMES.every((j) => [0, 1, 2].every((i) => Math.abs((a.joints[j]?.[i] ?? 0) - (b.joints[j]?.[i] ?? 0)) < eps));

describe('pose', () => {
  it('uses exactly the joints of the model skeleton', () => {
    expect(JOINT_NAMES).toEqual(JOINTS.map((j) => j.name));
  });
  it('eases 0→0, 0.5→0.5, 1→1', () => {
    expect(ease(0)).toBe(0);
    expect(ease(0.5)).toBeCloseTo(0.5, 9);
    expect(ease(1)).toBe(1);
  });
  it('lerpPose returns the endpoints and the midpoint', () => {
    const a = { root: { pos: [0, 0, 0], rot: [0, 0, 0] }, joints: { shin_L: [0, 0, 0] } };
    const b = { root: { pos: [0, 0.2, 0], rot: [0, 0, 0] }, joints: { shin_L: [90, 0, 0] } };
    expect(lerpPose(a, b, 0).joints.shin_L[0]).toBeCloseTo(0, 6);
    expect(lerpPose(a, b, 1).joints.shin_L[0]).toBeCloseTo(90, 6);
    expect(lerpPose(a, b, 0.5).joints.shin_L[0]).toBeCloseTo(45, 6);
    expect(lerpPose(a, b, 0.5).root.pos[1]).toBeCloseTo(0.1, 9);
  });
  it('samplePose hits each key at its phase', () => {
    const k0 = { root: BIND.root, joints: { shin_L: [10, 0, 0] } };
    const k1 = { root: BIND.root, joints: { shin_L: [50, 0, 0] } };
    expect(samplePose([k0, k1], 0).joints.shin_L[0]).toBeCloseTo(10, 6);
    expect(samplePose([k0, k1], 0.5).joints.shin_L[0]).toBeCloseTo(50, 6);
    expect(samplePose([k0, k1], 0.999).joints.shin_L[0]).toBeCloseTo(10, 0);
  });
  it('buildPose aims a limb where it is told: hip flexion moves the thigh to +z, knee flexion moves the shin to -z', () => {
    const p = buildPose({ legs: { L: { thigh: [0, 0, 1], shin: [0, -1, 0] } } });
    expect(forward(p.joints.thigh_L)).toBeCloseTo(90, 3);
    expect(forward(p.joints.shin_L)).toBeCloseTo(-90, 3);
  });
  it('buildPose abducts the left arm toward +x', () => {
    const p = buildPose({ arms: { L: { upper: [1, 0, 0], fore: [1, 0, 0] } } });
    expect(armSeg(p, 'L').x).toBeCloseTo(1, 3);
  });
});

describe('squat', () => {
  const sq = PATTERNS.squat({ load: 'barbell', stance: 'shoulder', depth: 'full', body: 'standing' });
  const bottom = sq.keys[1];
  it('names only skeleton joints', () => {
    for (const k of sq.keys) for (const j of Object.keys(k.joints)) expect(JOINT_NAMES).toContain(j);
  });
  it('bottom has hip flexion ≥ 90 and knee flexion ≥ 90', () => {
    expect(forward(bottom.joints.thigh_L)).toBeGreaterThanOrEqual(90);
    expect(-forward(bottom.joints.shin_L)).toBeGreaterThanOrEqual(90);
  });
  it('effort peaks (≥ 0.9) on the way up and is ≤ 0.3 at the top', () => {
    let peak = 0;
    for (let p = 0.5; p < 1; p += 0.01) peak = Math.max(peak, sq.effort(p));
    expect(peak).toBeGreaterThanOrEqual(0.9);
    expect(sq.effort(0)).toBeLessThanOrEqual(0.3);
    expect(sq.effort(0.999)).toBeLessThanOrEqual(0.3);
  });
  it('carries a barbell', () => {
    expect(sq.props.map((p) => p.type)).toContain('barbell');
  });
});

describe('overhead press', () => {
  const op = PATTERNS.overhead_press({ load: 'barbell', body: 'standing', grip: 'pronated' });
  const top = op.keys.reduce((a, k) => (armElevation(k, 'L') > armElevation(a, 'L') ? k : a));
  it('starts with shoulder flexion ≤ 30', () => {
    expect(forward(op.keys[0].joints.upperarm_L)).toBeLessThanOrEqual(30);
  });
  // The bar is held at a fixed width (rigid.js, ~50 cm); the model's arm is angled ~9° outward in the bind pose, so
  // at lockout the bone axis is ~20° off vertical (grip wider than the shoulders). Threshold 155°.
  it('reaches shoulder flexion ≥ 155 at the top', () => {
    expect(armElevation(top, 'L')).toBeGreaterThanOrEqual(155);
    expect(armElevation(top, 'R')).toBeGreaterThanOrEqual(155);
  });
});

describe('scapulohumeral rhythm', () => {
  it('the shoulder girdle rises with an arm raised overhead, not with an arm at the side', () => {
    const up = buildPose({ arms: { L: { upper: [0, 1, 0], fore: [0, 1, 0] } } });
    const side = buildPose({ arms: { L: { upper: [0, -1, 0], fore: [0, -1, 0] } } });
    expect(up.joints.clavicle_L[2]).toBeGreaterThan(15);
    expect(side.joints.clavicle_L).toBeUndefined();
    expect(armSeg(up, 'L').y).toBeCloseTo(1, 3);
  });
  it('a pattern that sets the clavicle itself (shrug) keeps its own value', () => {
    const p = buildPose({ arms: { L: { upper: [0, 1, 0], fore: [0, 1, 0] } }, axial: { clavicle_L: [0, 0, 5] } });
    expect(p.joints.clavicle_L).toEqual([0, 0, 5]);
  });
});

describe('player', () => {
  const keyA = { root: BIND.root, joints: { shin_L: [80, 0, 0], thigh_L: [-80, 0, 0] } };
  const keyB = { root: BIND.root, joints: { upperarm_L: [-120, 0, 0] } };
  const patterns = {
    a: () => ({ keys: [keyA, { ...keyA, joints: { shin_L: [40, 0, 0], thigh_L: [-40, 0, 0] } }], effort: () => 1, camera: null, props: [{ type: 'barbell' }] }),
    b: () => ({ keys: [keyB, { ...keyB, joints: { upperarm_L: [-160, 0, 0] } }], effort: () => 1, camera: null, props: [] }),
  };
  function setup() {
    const log = { poses: [], props: [], effort: [] };
    const player = createPlayer({ applyPose: (p) => log.poses.push(p), setEffort: (e) => log.effort.push(e), setProps: (s) => log.props.push(s), patterns });
    return { player, log };
  }
  it('blends from the current pose when switching exercise, never snapping to standing', () => {
    const { player, log } = setup();
    player.play({ id: 'a', pattern: 'a', params: {} });
    for (let i = 0; i < 20; i++) player.update(0.05);
    log.poses.length = 0;
    player.play({ id: 'b', pattern: 'b', params: {} });
    for (let i = 0; i < 10; i++) player.update(0.05);
    expect(player.playing).toBe('b');
    expect(log.poses.length).toBe(10);
    for (const p of log.poses) expect(closePose(p, BIND, 1)).toBe(false);
    expect(log.props.at(-1)).toEqual([]);
  });
  it('seek(phase) jumps to that phase with no blend and holds it while paused', () => {
    const { player, log } = setup();
    player.play({ id: 'a', pattern: 'a', params: {} });
    player.seek(0.5);
    const held = log.poses.at(-1);
    expect(closePose(held, samplePose(patterns.a().keys, 0.5), 0.01)).toBe(true);
    player.paused = true;
    for (let i = 0; i < 10; i++) player.update(0.1);
    expect(closePose(log.poses.at(-1), held, 0.01)).toBe(true);
  });
  it('stop() reaches the standing pose after the blend time and clears props', () => {
    const { player, log } = setup();
    player.play({ id: 'a', pattern: 'a', params: {} });
    player.update(0.6);
    player.stop();
    player.update(BLEND_SECONDS / 2);
    expect(closePose(log.poses.at(-1), BIND, 1)).toBe(false);
    player.update(BLEND_SECONDS / 2 + 0.01);
    expect(closePose(log.poses.at(-1), BIND, 1e-6)).toBe(true);
    expect(log.props.at(-1)).toEqual([]);
    expect(player.playing).toBe(null);
  });
  it('fades effort to 0 when stopped', () => {
    const { player, log } = setup();
    player.play({ id: 'a', pattern: 'a', params: {} });
    player.update(0.1);
    player.stop();
    player.update(BLEND_SECONDS + 0.01);
    expect(log.effort.at(-1)).toBe(0);
  });
});

describe('state playback', () => {
  const keys = ['gluteus_maximus', 'biceps_brachii_long'];
  it('Escape while playing stops playback and keeps the selection; the next Escape deselects', () => {
    const s = createState(keys);
    s.select('gluteus_maximus');
    s.play('barbell_back_squat');
    s.escape();
    expect(s.playing).toBe(null);
    expect(s.selected).toBe('gluteus_maximus');
    s.escape();
    expect(s.selected).toBe(null);
  });
  it('hiding a muscle or showing all does not stop playback', () => {
    const s = createState(keys);
    s.play('barbell_back_squat');
    s.hide('biceps_brachii_long');
    s.showAll();
    expect(s.playing).toBe('barbell_back_squat');
  });
  it('playing the same exercise again stops it (toggle)', () => {
    const s = createState(keys);
    s.play('x');
    s.play('x');
    expect(s.playing).toBe(null);
  });
});

// ---- Whole catalog ----
import catalog from '../data/exercises.json';
import { PATTERN_IDS } from '../catalog.js';
import { FOREARM } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';

const SIDE_JOINTS = ['clavicle_L', 'upperarm_L', 'forearm_L', 'hand_L'];
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/**
 * Position of the left palm in the chest frame: the model's forward kinematics, palm 7.5 cm from the wrist along the forearm (same as kit.js reach).
 * Bones used to be taken as straight (shoulder + arm directions × length); the model's arm bones are slanted, so this was off by 10–15 cm.
 */
function palmL(pose) {
  const F = fk(pose);
  const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
  return F.pos.hand_L.clone().addScaledVector(f, FOREARM - 0.253).sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
}

describe('every catalogue exercise animates', () => {
  it('has a pattern for every pattern id', () => {
    expect(PATTERN_IDS.filter((p) => !PATTERNS[p])).toEqual([]);
  });
  for (const id of Object.keys(catalog)) {
    it(`${id}: ≥ 2 keys, finite angles, known joints, effort in [0,1]`, () => {
      const m = motionOf(id);
      expect(m.keys.length).toBeGreaterThanOrEqual(2);
      for (const k of m.keys) {
        for (const [j, e] of Object.entries(k.joints)) {
          expect(JOINT_NAMES).toContain(j);
          for (const v of e) expect(Number.isFinite(v)).toBe(true);
        }
        for (const v of [...k.root.pos, ...k.root.rot]) expect(Number.isFinite(v)).toBe(true);
      }
      for (let p = 0; p < 1; p += 0.05) {
        const e = m.effort(p);
        expect(e).toBeGreaterThanOrEqual(0);
        expect(e).toBeLessThanOrEqual(1);
      }
      expect(Array.isArray(m.props)).toBe(true);
    });
  }
  // Excluding the free arm that swings as in running or hangs towards the floor as the torso bends.
  const ARM_SWING = new Set(['cable_knee_drive', 'single_leg_romanian_deadlift', 'dumbbell_side_bend']);
  it('unilateral exercises keep the resting (left) arm still', () => {
    for (const [id, e] of Object.entries(catalog)) {
      if (!e.params.unilateral || ARM_SWING.has(id)) continue; // movements where the arm swings as in running are excluded
      const m = motionOf(id), keys = m.keys;
      // The resting arm is the other one from the working arm (side_lying_internal_rotation: the bottom left arm works, the right rests).
      const rest = m.work?.arms === 'L' ? 'R' : 'L';
      for (const j of SIDE_JOINTS.map((x) => x.replace(/_L$/, `_${rest}`))) for (const k of keys) {
        const a = keys[0].joints[j] ?? [0, 0, 0], b = k.joints[j] ?? [0, 0, 0];
        for (let i = 0; i < 3; i++) expect(Math.abs(a[i] - b[i]), `${id} ${j}`).toBeLessThan(1e-6);
      }
    }
  });
});

describe('pattern sanity', () => {
  it('inverted row: the bar and the heels stay put while the body pivots on the heels', async () => {
    const { fk } = await import('../motion/fk.js');
    const { gripFrom } = await import('../motion/hands.js');
    const m = motionOf('inverted_row');
    expect(m.props.find((p) => p.type === 'pullup_bar').fixed).toBe(true);
    const at = (i) => { const F = fk(samplePose(m.keys, i / 16)); const J = { pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) }; return { g: gripFrom(J, 'L', new THREE.Vector3()), f: F.pos.foot_L.clone() }; };
    const a = at(0);
    for (let i = 1; i < 16; i++) {
      const b = at(i);
      expect(b.g.distanceTo(a.g), `grip ${i}`).toBeLessThan(0.01);
      expect(b.f.distanceTo(a.f), `heel ${i}`).toBeLessThan(0.03);
    }
  });
  // It used to require "hands above the head at all times" (0.45 m above the chest joint): that forced the chin to stay 10 cm below the bar
  // at the top. At a correct top the bar is at chin level, the palm ~10 cm above the shoulder (back-pull.test.js); at the bottom the arms are fully overhead.
  it('pull-up keeps the hands above the shoulders throughout, overhead in the hang', () => {
    const keys = motionOf('pull_up').keys;
    for (const k of keys) expect(palmL(k).y).toBeGreaterThan(0.3);
    expect(palmL(keys[0]).y).toBeGreaterThan(0.7);
  });
  it('bench press lies on the back', () => {
    for (const k of motionOf('barbell_bench_press').keys) expect(k.root.rot[0]).toBeCloseTo(-90, 0);
  });
  it('bent-over row hinges the torso ≥ 30°', () => {
    for (const k of motionOf('barbell_bent_over_row').keys) {
      const lean = ['pelvis', 'spine', 'chest'].reduce((s, j) => s + (k.joints[j]?.[0] ?? 0), 0);
      expect(lean).toBeGreaterThanOrEqual(30);
    }
  });
  it('curl bends the elbow ≥ 120° at the top', () => {
    const keys = motionOf('barbell_curl').keys;
    expect(Math.max(...keys.map((k) => -(k.joints.forearm_L?.[0] ?? 0)))).toBeGreaterThanOrEqual(120);
  });
  it('calf raise plantarflexes the ankle ≥ 20° at the top', () => {
    const keys = motionOf('standing_calf_raise').keys;
    expect(Math.max(...keys.map((k) => k.joints.foot_L?.[0] ?? 0))).toBeGreaterThanOrEqual(20);
  });
});

describe('limb twist', () => {
  it('a nearly straight leg is not twisted about its own axis', () => {
    // Bug: in the standing pose the thigh was rotated 90° about its own axis (the knee bent sideways).
    for (const k of PATTERNS.squat({ load: 'barbell' }).keys) {
      expect(Math.abs(k.joints.thigh_L[1])).toBeLessThan(25);
      expect(Math.abs(k.joints.thigh_R[1])).toBeLessThan(25);
    }
  });
});

describe('poses respect the floor', () => {
  it('no joint of any exercise key goes below the floor', async () => {
    const { fk } = await import('../motion/fk.js');
    const bad = [];
    for (const id of Object.keys(catalog)) {
      motionOf(id).keys.forEach((k, i) => {
        for (const [j, p] of Object.entries(fk(k).pos)) if (p.y < -0.005) bad.push(`${id} k${i} ${j} ${p.y.toFixed(2)}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it('fk agrees with planted feet: standing squat keeps the ankles at bind height', async () => {
    const { fk, BIND_POS } = await import('../motion/fk.js');
    for (const k of PATTERNS.squat({ load: 'barbell' }).keys) expect(fk(k).pos.foot_L.y).toBeCloseTo(BIND_POS.foot_L[1], 3);
  });
});

describe('props', () => {
  it('every prop of every exercise builds and places without errors', async () => {
    const { fk } = await import('../motion/fk.js');
    const { createProp, placeProp } = await import('../motion/props.js');
    for (const id of Object.keys(catalog)) {
      const m = motionOf(id);
      const F = fk(m.keys[0]);
      const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
      for (const spec of m.props) {
        const obj = createProp(spec);
        placeProp(obj, J);
        obj.updateMatrixWorld(true);
        obj.traverse((o) => {
          for (const v of [...o.position.toArray(), ...o.scale.toArray()]) expect(Number.isFinite(v), `${id} ${spec.type}`).toBe(true);
        });
      }
    }
  }, 20000);
});

describe('bar props stay horizontal in the hands', () => {
  it('pull-up bar lies along the line between the palms', async () => {
    const THREE = await import('three');
    const { fk } = await import('../motion/fk.js');
    const { createProp, placeProp } = await import('../motion/props.js');
    const k = motionOf('pull_up').keys[0];
    const F = fk(k);
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    const bar = createProp({ type: 'pullup_bar', attach: 'hands' });
    placeProp(bar, J);
    bar.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(bar);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(1.0); // 1.3 m horizontally (along x)
    expect(size.y).toBeLessThan(0.1);
  });
});

describe('squat variants differ', () => {
  it('front squat racks the bar in front, back squat on the back', () => {
    expect(motionOf('front_squat').props[0].attach).toBe('hands');
    expect(motionOf('barbell_back_squat').props[0].attach).toBe('back');
  });
  it('front squat keeps the torso more upright than back squat', () => {
    const lean = (id) => motionOf(id).keys[1].joints.pelvis[0];
    expect(lean('front_squat')).toBeLessThan(lean('barbell_back_squat') - 8);
  });
  it('sissy squat leans the torso back and lifts the heels', () => {
    const bottom = motionOf('sissy_squat').keys[1];
    expect(bottom.joints.pelvis[0]).toBeLessThan(-20);
  });
});

describe('blend continuity', () => {
  it('moving from standing to a lying exercise has no jump mid-blend', async () => {
    const { fk } = await import('../motion/fk.js');
    const poses = [];
    const p = createPlayer({ applyPose: (x) => poses.push(x), setEffort: () => {}, setProps: () => {} });
    p.play({ id: 'barbell_bench_press', ...catalog.barbell_bench_press });
    for (let i = 0; i < 30; i++) p.update(1 / 60);
    p.stop();
    for (let i = 0; i < 30; i++) p.update(1 / 60);
    let maxStep = 0;
    for (let i = 1; i < poses.length; i++) maxStep = Math.max(maxStep, fk(poses[i]).pos.pelvis.distanceTo(fk(poses[i - 1]).pos.pelvis));
    expect(maxStep).toBeLessThan(0.06);
  });
});

describe('switching exercises never teleports a limb', () => {
  // A fast but smooth transition grows and shrinks the steps like a bell curve; a jump is a step suddenly growing
  // within one frame. To tell them apart, the difference between two consecutive steps is checked.
  it('per-frame step of every joint changes smoothly across many A→B switches', async () => {
    const { fk } = await import('../motion/fk.js');
    const ids = Object.keys(catalog);
    let rnd = 12345;
    const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pairs = [['hanging_leg_raise', 'glute_bridge'], ['dumbbell_radial_deviation', 'chin_up'], ['cable_knee_drive', 'pull_up']];
    for (let i = 0; i < 60; i++) pairs.push([ids[Math.floor(rand() * ids.length)], ids[Math.floor(rand() * ids.length)]]);
    let worst = { jerk: 0 };
    for (const [a, b] of pairs) {
      let prev = null; let prevStep = null; let recording = false;
      const p = createPlayer({ applyPose: (x) => {
        const P = fk(x).pos;
        const step = {};
        if (prev) for (const j in P) step[j] = P[j].distanceTo(prev[j]);
        if (recording && prevStep) for (const j in step) {
          const jerk = Math.abs(step[j] - prevStep[j]);
          if (jerk > worst.jerk) worst = { jerk, step: step[j], a, b, j };
        }
        prev = P; prevStep = prev && Object.keys(step).length ? step : null;
      }, setEffort: () => {}, setProps: () => {} });
      p.play({ id: a, ...catalog[a] });
      const warm = Math.floor(rand() * 150) + 30;
      for (let f = 0; f < warm; f++) p.update(1 / 60);
      recording = true;
      p.play({ id: b, ...catalog[b] });
      for (let f = 0; f < 40; f++) p.update(1 / 60);
    }
    expect(worst.jerk, JSON.stringify(worst)).toBeLessThan(0.05);
  });
});
