// Extra equipment: jump rope, nordic station, floor mat.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp, ropeAngle } from '../motion/props.js';
import { gripPoint } from '../motion/hands.js';
import { FOOT_HULL, hullLow, hullPoints } from '../motion/hulls.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const V = () => new THREE.Vector3();
const ends = (mesh) => {
  const h = V().set(0, mesh.scale.y / 2, 0).applyQuaternion(mesh.quaternion);
  return [mesh.position.clone().sub(h), mesh.position.clone().add(h)];
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

describe('jump rope', () => {
  const m = motionOf('jump_rope');
  const spec = m.props.find((p) => p.type === 'rope');

  it('is a real rope prop (not the bench fallback) and places without errors in every phase', () => {
    expect(spec).toBeTruthy();
    const obj = createProp(spec);
    expect(obj.getObjectByName('handle_L')).toBeTruthy();
    expect(obj.getObjectByName('top'), 'no bench parts').toBeFalsy();
    for (let i = 0; i < 48; i++) {
      const F = fk(samplePose(m.keys, i / 48));
      expect(() => placeProp(obj, J(F))).not.toThrow();
      obj.traverse((o) => {
        for (const v of [o.position.x, o.position.y, o.position.z, o.scale.y]) expect(Number.isFinite(v)).toBe(true);
      });
      // The rope does not go below the floor; its two ends are at the handles.
      for (let k = 0; k < 28; k++) for (const p of ends(obj.getObjectByName(`seg_${k}`))) expect(p.y).toBeGreaterThan(-0.005);
    }
  });

  // Elbows bent beside the torso, hands at hip level; the arms used to be almost straight and out to the side (elbow 32°, hand 18 cm
  // outside the shoulder: visual review jump_rope #1).
  it('elbows bent at the sides of the trunk, hands about hip height', async () => {
    const { measure } = await import('../motion/anatomy.js');
    for (let i = 0; i < 16; i++) {
      const p = samplePose(m.keys, i / 16), F = fk(p), M = measure(p);
      for (const s of ['L', 'R']) {
        expect(M[`elbow_flex_${s}`], `phase ${i} ${s} elbow (°)`).toBeGreaterThan(45);
        expect(M[`elbow_flex_${s}`], `phase ${i} ${s} elbow (°)`).toBeLessThan(95);
        // Elbow beside the torso, slightly out to the side (re-review: bring it a bit forward/out; shoulder joint 16.5 cm from the midline).
        expect(Math.abs(F.pos[`forearm_${s}`].x - F.pos.pelvis.x), `phase ${i} ${s} elbow near the trunk (m)`).toBeLessThan(0.3);
        // Wrist joint at hip–waist level: in the neutral grip the grip (palm) is ~4 cm below the wrist; the grip's own height is in the test below.
        expect(F.pos[`hand_${s}`].y - F.pos.pelvis.y, `phase ${i} ${s} hand about hip height (m)`).toBeLessThan(0.2);
        expect(F.pos[`hand_${s}`].y - F.pos.pelvis.y).toBeGreaterThan(-0.1);
      }
    }
  });

  // Re-review (jump_rope.md, 2026-12-19) and the item left open in the 8a04755 note: the elbow was 12–15 cm behind the pelvis (upper arm ~20°
  // back). In reality the elbow is beside the torso, close to under the shoulder: the elbow joint is at most 7.5 cm behind the pelvis joint, at most 3 cm
  // in front of it (in the bind pose, arm hanging at the side, 3 cm behind).
  it('elbows beside the trunk, not behind it', () => {
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      const fwd = V().set(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
      for (const s of ['L', 'R']) {
        const dz = F.pos[`forearm_${s}`].clone().sub(F.pos.pelvis).dot(fwd);
        expect(dz, `phase ${i}/16 ${s} elbow ahead of the pelvis joint (m)`).toBeGreaterThan(-0.075);
        expect(dz, `phase ${i}/16 ${s} elbow ahead of the pelvis joint (m)`).toBeLessThan(0.03);
      }
    }
  });

  // Visual review #2: the hands were static, the rope only turned about the handle axis. The wrists turn the rope: the grip draws a ~5 cm circle in the
  // side plane of the chest frame and its place on the circle is in phase with the rope loop angle (0 up, 90° front, 180° down, 270° back).
  it('wrists turn the rope: each grip circles ~5 cm in step with the rope', () => {
    const N = 16;
    for (const s of ['L', 'R']) {
      const pts = [], ang = [];
      for (let i = 0; i < N; i++) {
        const F = fk(samplePose(m.keys, i / N));
        pts.push(gripPoint(F, s, V()).sub(F.pos[`upperarm_${s}`]).applyQuaternion(F.quat.chest.clone().invert()));
        ang.push(ropeAngle(J(F)));
      }
      const c = pts.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / N);
      for (let i = 0; i < N; i++) {
        const dy = pts[i].y - c.y, dz = pts[i].z - c.z;
        const r = Math.hypot(dy, dz);
        expect(r, `${s} phase ${i}/${N}: grip circle radius (m)`).toBeGreaterThan(0.035);
        expect(r, `${s} phase ${i}/${N}: grip circle radius (m)`).toBeLessThan(0.065);
        const lag = (wrap(Math.atan2(dz, dy) - ang[i]) * 180) / Math.PI;
        expect(Math.abs(lag), `${s} phase ${i}/${N}: grip on its circle vs rope angle (°)`).toBeLessThan(45);
      }
    }
  });

  // Visual review #3: the jump was 8 cm; then the toes never left the floor (only the heels rose 3 → 10 cm, the rope could not pass under the
  // toes). In reality one jumps just high enough for the rope: in the air the lowest point of the sole is 1.5–4 cm above the floor, the pelvis
  // moves 3–5 cm up and down.
  it('hops just high enough for the rope: soles 1.5–4 cm off the floor in the air, pelvis travels 3–5 cm', () => {
    const pel = [];
    for (let i = 0; i < 16; i++) pel.push(fk(samplePose(m.keys, i / 16)).pos.pelvis.y);
    expect(Math.max(...pel) - Math.min(...pel), 'pelvis travel (m)').toBeGreaterThan(0.03);
    expect(Math.max(...pel) - Math.min(...pel), 'pelvis travel (m)').toBeLessThan(0.05);
    const air = fk(samplePose(m.keys, 0.5));
    const sole = Math.min(hullLow(air, 'foot_L', FOOT_HULL), hullLow(air, 'foot_R', FOOT_HULL));
    expect(sole, 'in the air: lowest sole point above the floor (m)').toBeGreaterThan(0.015);
    expect(sole, 'in the air: lowest sole point above the floor (m)').toBeLessThan(0.04);
    // The rope passes under the soles (rope radius 4.5 mm).
    const obj = createProp(spec);
    placeProp(obj, J(air));
    const low = Math.min(...Array.from({ length: 28 }, (_, k) => obj.getObjectByName(`seg_${k}`).position.y));
    expect(low + 0.0045, 'rope top below the soles (m)').toBeLessThan(sole);
  });

  // Visual review #4: feet 30–36 cm apart, heels on the floor. In reality the feet are nearly together (ankles at most 1.15 times the hip joint
  // spacing), landing on the ball of the foot: at landing the toe is on the floor, the heel 0.8–4 cm above; the heel touches the floor at no phase.
  it('feet close together, landing on the balls of the feet', () => {
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      const gap = F.pos.foot_L.distanceTo(F.pos.foot_R), hips = F.pos.thigh_L.distanceTo(F.pos.thigh_R);
      expect(gap / hips, `phase ${i}/16: ankle gap / hip joint gap`).toBeLessThan(1.15);
      expect(gap, `phase ${i}/16: ankle gap (m), feet do not overlap`).toBeGreaterThan(0.1);
      for (const s of ['L', 'R']) {
        const heel = Math.min(...hullPoints(F, `foot_${s}`, FOOT_HULL).filter((p, k) => FOOT_HULL[k][2] < 0).map((p) => p.y));
        expect(heel, `phase ${i}/16 ${s}: heel off the floor (m)`).toBeGreaterThan(0.008);
      }
    }
    const land = fk(m.keys[0]);
    for (const s of ['L', 'R']) {
      const P = hullPoints(land, `foot_${s}`, FOOT_HULL);
      const heel = Math.min(...P.filter((p, k) => FOOT_HULL[k][2] < 0).map((p) => p.y));
      expect(Math.min(...P.map((p) => p.y)), `landing ${s}: ball of the foot on the floor (m)`).toBeLessThan(0.006);
      expect(heel, `landing ${s}: heel slightly up (m)`).toBeLessThan(0.04);
    }
  });

  // Re-review (jump_rope.md 2026-12-19, d1994cf): from the front the arms were splayed like a V, hands ~2 shoulder widths apart. The old
  // test only checked flexion (measure elbow_flex: rotation of the forearm bone relative to the upper arm, straight arm = 0); with 52° flexion the inner angle on the joint
  // line (shoulder–elbow–wrist, straight arm = 180°) was 114°, but since the forearm pointed outwards rather than forwards it looked straight from the front.
  // Here the joint line inner angle, the distance between the two grip points and the grip height relative to the hip joint are measured.
  // Inner angle at most 120° (8a04755 note: this criterion was to be relaxed to 120° once the elbow came to the torso's side): the wrist circle moves the forearm
  // by ±12°; flexion (measure) is ≥ 45° at every phase in the test above.
  it('elbow inner angle 80–120°, hands at most 1.3 × shoulder width apart, at hip to waist height', () => {
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      for (const s of ['L', 'R']) {
        const up = F.pos[`upperarm_${s}`].clone().sub(F.pos[`forearm_${s}`]);
        const lo = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]);
        const inner = (up.angleTo(lo) * 180) / Math.PI;
        expect(inner, `phase ${i}/24 ${s} elbow inner angle (°)`).toBeGreaterThan(80);
        expect(inner, `phase ${i}/24 ${s} elbow inner angle (°)`).toBeLessThan(120);
      }
      const gL = gripPoint(F, 'L', V()), gR = gripPoint(F, 'R', V());
      const shoulders = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
      expect(gL.distanceTo(gR) / shoulders, `phase ${i}/24 hands apart / shoulder width`).toBeLessThan(1.3);
      for (const [s, g] of [['L', gL], ['R', gR]]) {
        // Hip–waist level: 5 cm below to 17 cm above the hip joint (used to be ±10 cm; with the elbow beside the torso and inner angle ≤ 120°
        // the grip is 8–16 cm above the hip joint).
        expect(g.y - F.pos[`thigh_${s}`].y, `phase ${i}/24 ${s} hand vs hip height (m)`).toBeLessThan(0.17);
        expect(g.y - F.pos[`thigh_${s}`].y, `phase ${i}/24 ${s} hand vs hip height (m)`).toBeGreaterThan(-0.05);
      }
    }
  });

  // The rope turns at constant speed: no stopping at the keys. Each of the 4 key intervals used to be eased separately (the rope stopped
  // every quarter turn) and the wrist circle went through the chords of four points (radius ~70% on the diagonals).
  it('the rope turns at a steady speed (no stop at the keys)', () => {
    const N = 64, steps = [];
    let prev = ropeAngle(J(fk(samplePose(m.keys, 0))));
    for (let i = 1; i <= N; i++) {
      const a = ropeAngle(J(fk(samplePose(m.keys, i / N))));
      steps.push(wrap(a - prev));
      prev = a;
    }
    for (const d of steps) expect(d, 'rope turns forward').toBeGreaterThan(0);
    expect(Math.min(...steps) / Math.max(...steps), 'slowest / fastest rope step').toBeGreaterThan(0.6);
  });

  it('turns once per jump: overhead → front → under the feet (in the air) → behind', () => {
    const n = m.keys.length;
    m.keys.forEach((k, i) => {
      const a = ropeAngle(J(fk(k)));
      expect(Math.abs(wrap(a - (2 * Math.PI * i) / n)), `key ${i} loop angle ${(a * 180 / Math.PI).toFixed(0)}°`).toBeLessThan(0.35);
    });
    // In the air (half turn) the rope passes under the feet.
    const F = fk(samplePose(m.keys, 0.5));
    const obj = createProp(spec);
    placeProp(obj, J(F));
    const low = Math.min(...Array.from({ length: 28 }, (_, k) => obj.getObjectByName(`seg_${k}`).position.y));
    expect(low).toBeLessThan(Math.min(F.pos.foot_L.y, F.pos.foot_R.y) - 0.04);
  });
});

// A single dumbbell held with both hands (pullover, overhead triceps, sumo squat): the palms grip the upper plate, the handle lies along the forearms
// and turns with the arms. It used to be always vertical in the world: in the pullover the dumbbell stayed upright while the arms were horizontal behind the head
// (items left open after the 2026-12-19 collision fixes).
describe('two-hand dumbbell turns with the forearms', () => {
  const ids = Object.keys(catalog).filter((id) => PATTERNS[catalog[id].pattern]
    && motionOf(id).props?.some((p) => p.type === 'dumbbell' && p.attach === 'hands'));
  it('is used by pullover, overhead triceps extension and the sumo squat', () => {
    expect(ids).toEqual(expect.arrayContaining(['dumbbell_pullover', 'overhead_triceps_extension']));
  });
  it.each(ids)('%s: the handle stays within 20° of the forearms at every phase', (id) => {
    const m = motionOf(id);
    const obj = createProp(m.props.find((p) => p.type === 'dumbbell' && p.attach === 'hands'));
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      placeProp(obj, J(F));
      const ax = V().set(1, 0, 0).applyQuaternion(obj.quaternion);
      const f = V();
      for (const s of ['L', 'R']) f.add(F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize());
      f.normalize();
      const deg = (Math.acos(Math.min(1, Math.abs(ax.dot(f)))) * 180) / Math.PI;
      expect(deg, `phase ${i}/24 handle vs forearms (°)`).toBeLessThan(20);
    }
  });
});

describe('nordic hamstring station', () => {
  const m = motionOf('nordic_hamstring_curl');
  const roller = { type: 'roller', attach: 'ankles', side: 'back', variant: 'nordic' };

  it('the heel roller stands on two uprights from a floor base; knees on a low pad', () => {
    const obj = createProp(roller);
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      placeProp(obj, J(F));
      obj.updateMatrixWorld(true);
      for (const s of ['L', 'R']) {
        const [a, b] = ends(obj.getObjectByName(`post_${s}`)).map((p) => p.applyMatrix4(obj.matrixWorld));
        expect(Math.min(a.y, b.y), 'upright reaches the floor base').toBeLessThan(0.04);
        expect(Math.max(a.y, b.y), 'upright reaches the roller axle').toBeCloseTo(obj.position.y, 2);
      }
      const pad = V().setFromMatrixPosition(obj.getObjectByName('kneePad').matrixWorld);
      expect(pad.y).toBeCloseTo(0, 3);
      const knee = F.pos.shin_L.clone().add(F.pos.shin_R).multiplyScalar(0.5);
      expect(Math.hypot(pad.x - knee.x, pad.z - knee.z), 'pad under the knees').toBeLessThan(0.01);
    }
  });

  it('plain ankle rollers keep their old shape', () => {
    const obj = createProp({ type: 'roller', attach: 'ankles' });
    expect(obj.getObjectByName('post_L')).toBeFalsy();
  });
});

describe('floor mat', () => {
  it('lies flat on the floor under the body of the first placement and stays there', () => {
    const m = motionOf('crunch');
    const obj = createProp({ type: 'mat', attach: 'floor' });
    const F0 = fk(m.keys[0]);
    placeProp(obj, J(F0));
    const p0 = obj.position.clone();
    expect(p0.y).toBe(0);
    expect(Math.hypot(p0.x - F0.pos.pelvis.x, p0.z - F0.pos.pelvis.z)).toBeLessThan(0.01);
    // The long side along the body.
    const long = V().set(0, 0, 1).applyQuaternion(obj.quaternion);
    const body = F0.pos.neck.clone().sub(F0.pos.pelvis).setY(0).normalize();
    expect(Math.abs(long.dot(body))).toBeGreaterThan(0.95);
    placeProp(obj, J(fk(m.keys[1])));
    expect(obj.position.distanceTo(p0)).toBeLessThan(1e-9);
    const box = new THREE.Box3().setFromObject(obj);
    expect(box.max.y).toBeLessThan(0.012);
    expect(box.getSize(V()).z + box.getSize(V()).x).toBeGreaterThan(2.3);
  });
});

describe('floor mat of a catalogue exercise', () => {
  // The mat is under the movement's own body even while the player transitions from the previous movement (first placement in another pose).
  for (const id of ['side_lying_external_rotation', 'crunch', 'bird_dog']) {
    it(`${id}: the mat is under the body whatever the first placement pose is`, () => {
      const m = motionOf(id);
      const spec = m.props.find((p) => p.type === 'mat');
      expect(spec, id).toBeTruthy();
      const obj = createProp(spec);
      placeProp(obj, J(fk({ root: { pos: [0, 0, 0] }, joints: {} }))); // standing (transition) pose
      const long = V().set(0, 0, 1).applyQuaternion(obj.quaternion);
      const side = V().set(1, 0, 0).applyQuaternion(obj.quaternion);
      for (let i = 0; i < 8; i++) {
        const F = fk(samplePose(m.keys, i / 8));
        for (const j of ['pelvis', 'chest', 'neck', 'shin_L', 'shin_R']) {
          const d = F.pos[j].clone().sub(obj.position).setY(0);
          expect(Math.abs(d.dot(long)), `${id} ${j} along`).toBeLessThan(0.9);
          expect(Math.abs(d.dot(side)), `${id} ${j} across`).toBeLessThan(0.3);
        }
      }
    });
  }
});
