// Upper arm helper bones (twist-bones.js): spread the rotation from shoulder to elbow, change nothing in an untwisted pose; the scene's
// three.js skeleton gives the same result as the tests' skin computation (helpers/body-model.js skinMatrices → withTwist).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BIND_POS, fk } from '../motion/fk.js';
import { quat, buildPose, JOINT_NAMES } from '../motion/pose.js';
import { TWIST_LEVELS, TWIST_JOINTS, TWIST_SPAN, twistJoint, twistLocals, twistShare, twistWeights, addTwistBones, poseTwistBones, baseJoint } from '../twist-bones.js';
import { skinMatrices, skin } from './helpers/body-model.js';

const D2R = Math.PI / 180;
const axis = new THREE.Vector3(...BIND_POS.forearm_L).sub(new THREE.Vector3(...BIND_POS.upperarm_L)).normalize();
const levels = () => TWIST_LEVELS.map(() => new THREE.Quaternion());
const along = (t) => new THREE.Vector3(...BIND_POS.upperarm_L).addScaledVector(axis, t * new THREE.Vector3(...BIND_POS.forearm_L).distanceTo(new THREE.Vector3(...BIND_POS.upperarm_L)));

describe('twist levels', () => {
  it('without axial rotation every helper bone follows the upper arm exactly (untwisted poses are unchanged)', () => {
    for (const e of [[0, 0, 70], [-90, 0, 0], [-40, 0, 60], [30, 0, -20]]) {
      const q = quat(e);
      // Poses where the arm direction changes but there is no axial rotation: y = 0 in XZY order is not axial rotation, and the decomposition is about the bone axis;
      // first strip the rotation and use only the direction (swing).
      const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
      const swing = q.clone().multiply(new THREE.Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w).normalize().invert());
      for (const l of twistLocals('upperarm_L', swing, levels())) expect(l.angleTo(swing), `${e}`).toBeLessThan(1e-6);
    }
  });
  it('a pure axial twist θ is shared 0, θ/3, 2θ/3 by the helper bones (the humerus keeps θ)', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(axis, 90 * D2R);
    const out = twistLocals('upperarm_L', q, levels());
    TWIST_LEVELS.forEach((f, k) => expect(out[k].angleTo(new THREE.Quaternion().setFromAxisAngle(axis, f * 90 * D2R)), `level ${k}`).toBeLessThan(1e-6));
  });
  it('with the arm overhead (axis > 160° from rest) the split is undefined, so the helpers follow the humerus', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -178 * D2R);
    for (const l of twistLocals('upperarm_L', q, levels())) expect(l.angleTo(q)).toBeLessThan(1e-6);
  });
});

describe('twist weights', () => {
  const J = ['clavicle_L', 'upperarm_L', 'forearm_L', ...TWIST_JOINTS];
  const one = (t, idx = [1, 0, 0, 0], w = [1, 0, 0, 0]) => {
    const p = along(t).toArray(), si = Uint16Array.from(idx), sw = Float32Array.from(w);
    twistWeights(p, si, sw, J);
    const share = {};
    for (let c = 0; c < 4; c++) if (sw[c]) share[J[si[c]]] = (share[J[si[c]]] ?? 0) + sw[c];
    return share;
  };
  it('the share follows the vertex down the humerus: none at the shoulder, all at the elbow', () => {
    expect(twistShare('upperarm_L', ...along(0).toArray())).toBe(0);
    expect(twistShare('upperarm_L', ...along(TWIST_SPAN[0]).toArray())).toBeCloseTo(0, 6);
    expect(twistShare('upperarm_L', ...along(1).toArray())).toBeCloseTo(1, 6);
    expect(twistShare('upperarm_L', ...along(-0.1).toArray())).toBe(0);
  });
  it('a vertex over the humeral head goes to the untwisted helper, one at the elbow stays on the humerus', () => {
    expect(one(0.05)).toEqual({ [twistJoint('upperarm_L', 0)]: 1 });
    expect(one(1)).toEqual({ upperarm_L: 1 });
  });
  it('a vertex between two levels is split between them; the other shares and the sum stay', () => {
    const t = TWIST_SPAN[0] + (TWIST_SPAN[1] - TWIST_SPAN[0]) * 0.5; // share 0.5: between 1/3 and 2/3, half and half
    const s = one(t, [0, 1, 0, 0], [0.4, 0.6, 0, 0]);
    expect(s.clavicle_L).toBeCloseTo(0.4, 6);
    expect(s[twistJoint('upperarm_L', 1)]).toBeCloseTo(0.3, 6);
    expect(s[twistJoint('upperarm_L', 2)]).toBeCloseTo(0.3, 6);
  });
  it('a vertex with no free slot takes the nearest level whole', () => {
    const t = TWIST_SPAN[0] + (TWIST_SPAN[1] - TWIST_SPAN[0]) * 0.4;
    const s = one(t, [0, 1, 2, 3], [0.25, 0.25, 0.25, 0.25]);
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(s[twistJoint('upperarm_L', 1)]).toBeCloseTo(0.25, 6);
  });
  it('without helper bones in the skeleton nothing changes', () => {
    const p = along(0.5).toArray(), si = Uint16Array.from([1, 0, 0, 0]), sw = Float32Array.from([1, 0, 0, 0]);
    expect(twistWeights(p, si, sw, ['clavicle_L', 'upperarm_L'])).toBe(0);
    expect([...sw]).toEqual([1, 0, 0, 0]);
  });
  it('baseJoint maps a helper to its humerus and leaves other joints alone', () => {
    expect(baseJoint(twistJoint('upperarm_R', 2))).toBe('upperarm_R');
    expect(baseJoint('forearm_L')).toBe('forearm_L');
  });
});

describe('scene skeleton (three.js) skins like the tests', () => {
  it('a three.js skinned mesh with the helper bones matches withTwist + skinMatrices', () => {
    // Like the model's skeleton: joints in a hierarchy, only translation in the bind pose, names j__<joint>.
    const root = new THREE.Group(), bones = new Map();
    for (const j of JOINT_NAMES) {
      const b = new THREE.Bone();
      b.name = `j__${j}`;
      const parentName = { spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', clavicle_L: 'chest', upperarm_L: 'clavicle_L', forearm_L: 'upperarm_L', hand_L: 'forearm_L', fingers_L: 'hand_L', clavicle_R: 'chest', upperarm_R: 'clavicle_R', forearm_R: 'upperarm_R', hand_R: 'forearm_R', fingers_R: 'hand_R', thigh_L: 'pelvis', shin_L: 'thigh_L', foot_L: 'shin_L', thigh_R: 'pelvis', shin_R: 'thigh_R', foot_R: 'shin_R' }[j];
      const p = BIND_POS[j], pp = parentName ? BIND_POS[parentName] : [0, 0, 0];
      b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
      (parentName ? bones.get(parentName) : root).add(b);
      bones.set(j, b);
    }
    root.updateMatrixWorld(true);
    const list = JOINT_NAMES.map((j) => bones.get(j));
    const skeleton = new THREE.Skeleton(list, list.map((b) => b.matrixWorld.clone().invert()));
    // Like the deltoid: vertices mixed between shoulder girdle and humerus, along the humerus; like the forearm muscles: vertices mixed between forearm and hand,
    // along the forearm.
    const ts = [-0.05, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
    const e = new THREE.Vector3(...BIND_POS.forearm_L), fa = new THREE.Vector3(...BIND_POS.hand_L).sub(e);
    const alongF = (t) => e.clone().addScaledVector(fa, t);
    const positions = new Float32Array([...ts.flatMap((t) => along(t).add(new THREE.Vector3(0.03, 0, 0.03)).toArray()), ...ts.flatMap((t) => alongF(t).add(new THREE.Vector3(0.02, 0, 0.025)).toArray())]);
    const J0 = JOINT_NAMES.indexOf('clavicle_L'), J1 = JOINT_NAMES.indexOf('upperarm_L'), J2 = JOINT_NAMES.indexOf('forearm_L'), J3 = JOINT_NAMES.indexOf('hand_L');
    const skinIndex = new Uint16Array([...ts.flatMap(() => [J0, J1, 0, 0]), ...ts.flatMap(() => [J2, J3, 0, 0])]);
    const skinWeight = new Float32Array([...ts.flatMap(() => [0.5, 0.5, 0, 0]), ...ts.flatMap((t) => [1 - t * 0.6, t * 0.6, 0, 0])]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex.slice(), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight.slice(), 4));
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());

    const chains = addTwistBones(root, [mesh]);
    expect(chains.map((c) => c.base)).toEqual(['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R']);
    const jointOf = mesh.skeleton.bones.map((b) => b.name.slice(3));
    expect(jointOf).toEqual([...JOINT_NAMES, ...TWIST_JOINTS]);
    // As in the scene's weight correction, the humerus share is split among the helpers.
    const si = skinIndex.slice(), sw = skinWeight.slice();
    expect(twistWeights(positions, si, sw, jointOf)).toBeGreaterThan(0);
    for (let i = 0; i < si.length; i++) { g.attributes.skinIndex.array[i] = si[i]; g.attributes.skinWeight.array[i] = sw[i]; }

    // Arms crossed on the chest (upper arm ~90° internally rotated), hand ~150° pronated on the forearm and wrist bent.
    const pose0 = buildPose({ arms: { L: { upper: [0.1, -0.8, 0.6], fore: [-1, 0.2, 0.1] } }, plant: null });
    const pose = { ...pose0, joints: { ...pose0.joints, hand_L: [25, -150, 15] } };
    for (const j of JOINT_NAMES) quat(pose.joints[j], bones.get(j).quaternion);
    poseTwistBones(chains);
    expect(chains[0].twist[0].quaternion.angleTo(bones.get('upperarm_L').quaternion) / D2R, 'the pose twists the upper arm (°)').toBeGreaterThan(60);
    expect(chains[2].twist.at(-1).quaternion.angleTo(new THREE.Quaternion()) / D2R, 'the pose pronates the forearm (°)').toBeGreaterThan(120);
    root.updateMatrixWorld(true);
    const want = skin({ positions, skinIndex: si, skinWeight: sw }, skinMatrices(fk(pose), jointOf));
    const v = new THREE.Vector3();
    for (let i = 0; i < 2 * ts.length; i++) {
      mesh.getVertexPosition(i, v);
      expect(v.distanceTo(new THREE.Vector3(want[i * 3], want[i * 3 + 1], want[i * 3 + 2])), `${i < ts.length ? 'upper arm' : 'forearm'} t=${ts[i % ts.length]}`).toBeLessThan(1e-5);
    }
  });
});
