// Machines and cable towers. The fixed frame is merged into one mesh per material (black powder-coated tube frame,
// upholstered pads with rounded edges, chrome guide rods, thin-plate weight stack); arms, pads and handles
// are placed from the joints every frame (placeMachine). The machine is built around the body from a spec derived from the movement's first pose.
import * as THREE from 'three';
import { gripFrom } from './hands.js';
import { framesOf, rollerOffset, KNEE_ROLLER_UP } from './envelope.js';
import { CHROME, STEEL, KNURL, FRAME, ARM, UPHOLSTERY, RUBBER, IRON, SLAB, PIN, CABLE_MAT } from './gear/mat.js';
import { HACK, TIB_HEEL_Y } from './machine-geom.js';

/** Lying leg curl: the top of the torso pad is this far (m) below the chest joint (equipment.js builds the handles from it). */
export const LYING_PAD_DROP = 0.11;

const _hq = new THREE.Quaternion(), _hp = new THREE.Vector3(), _bpF = new THREE.Vector3(), _bpU = new THREE.Vector3();
/**
 * Center of the side handle (world). If the handle is fixed to the machine, `at` is in world space; with `frame: 'chest'` it is in the chest joint's frame
 * (hack squat / standing calf: the handle slides with the shoulder pads). rigid.js puts the palms and machines.js the handle at this point.
 * @param {{ at: number[], axis: number[], frame?: 'chest' }} h @param {{ pos: Function, quat: Function }} J
 */
export function sideHandleAt(h, J, out = new THREE.Vector3()) {
  if (h.frame !== 'chest') return out.fromArray(h.at);
  return out.fromArray(h.at).applyQuaternion(J.quat('chest', _hq)).add(J.pos('chest', _hp));
}
/** Axis of the side handle (world, unit). */
export function sideHandleAxis(h, J, out = new THREE.Vector3()) {
  out.fromArray(h.axis).normalize();
  return h.frame === 'chest' ? out.applyQuaternion(J.quat('chest', _hq)) : out;
}
import { Batch, V, X, Y, Z, cyl, capsule, rbox, lathe, ring, plateParts, tube } from './gear/geo.js';

const vv = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

/** Horizontal facing direction (y removed). */
const flat = (v) => { const f = v.clone().setY(0); return f.lengthSq() > 1e-6 ? f.normalize() : vv(0, 0, 1); };
const _fx = new THREE.Vector3(), _fy = new THREE.Vector3(), _fz = new THREE.Vector3();
/** Rotation with local y = up and z = the component of fwd perpendicular to up (moving pads; no per-frame allocation). */
function orient(m, up, fwd) {
  _fy.copy(up).normalize();
  _fz.copy(fwd).addScaledVector(_fy, -fwd.dot(_fy)).normalize();
  _fx.crossVectors(_fy, _fz);
  m.quaternion.setFromRotationMatrix(_m.makeBasis(_fx, _fy, _fz));
}

// Shared unit geometries for moving tubes (radius is given by scale).
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const UNIT_BALL = new THREE.SphereGeometry(1, 12, 8);

/** Places the unit cylinder (y axis) between a→b with radius r. */
function stretch(m, a, b, r) {
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y, _c.subVectors(b, a).normalize());
  m.scale.set(r, Math.max(1e-4, a.distanceTo(b)), r);
  return m;
}
/** Moving arm: n tube segments + joint spheres (rounded corners); the points are given every frame with setArm. */
function armGroup(name, n, r, mat = ARM) {
  const g = new THREE.Group();
  g.name = name;
  g.userData.r = r;
  g.userData.tubes = Array.from({ length: n }, () => new THREE.Mesh(UNIT_CYL, mat));
  g.userData.balls = Array.from({ length: n + 1 }, () => new THREE.Mesh(UNIT_BALL, mat));
  g.add(...g.userData.tubes, ...g.userData.balls);
  return g;
}
function setArm(g, pts) {
  const r = g.userData.r;
  g.userData.tubes.forEach((t, i) => stretch(t, pts[i], pts[i + 1], r));
  g.userData.balls.forEach((s, i) => { s.position.copy(pts[i]); s.scale.setScalar(r * 1.15); });
}

/** Cable handle / machine handle: rubber grip + chrome caps, along x (the hand's thumb–little finger axis). */
function handleMesh(name) {
  const g = new THREE.Group(), b = new Batch();
  g.name = name;
  b.add(RUBBER, cyl(vv(-0.065), vv(0.065), 0.0165, 14));
  b.add(CHROME, cyl(vv(0.065), vv(0.075), 0.02, 14), cyl(vv(-0.075), vv(-0.065), 0.02, 14));
  return b.build(g);
}

/** Half length of the machine arm handle (rubber grip). */
const LEVER_GRIP = 0.075;
/**
 * Hand-held machine arm (press, pec deck): a one-piece rigid arm (black powder coat) with a handle at its end parallel to the arm's rotation axis.
 * The local frame has world axes with the pivot at the origin; the arm is built in its position in the movement's first (rest) pose and every frame
 * only rotates about the pivot axis; its shape does not change (placeMachine).
 * - 'drop' (pec deck, vertical axis): the arm runs horizontally from just below the pivot, curves down with a round elbow and drops to a vertical handle.
 * - 'axle' (presses, side axis): a short shaft from the pivot spindle to the plane of the handle's outer end, then a straight arm to the handle.
 * @param {{axis: number[], style: 'drop'|'axle', end: Record<'L'|'R', number[]>}} lever end: position of the handle center relative to the pivot (rest)
 */
function rigidLever(name, handleName, lever, side) {
  const g = new THREE.Group(), b = new Batch();
  g.name = name;
  const a = V(lever.axis).normalize(), e = V(lever.end[side]);
  const ax = e.dot(a), sg = Math.sign(ax) || -1, rad = e.clone().addScaledVector(a, -ax);
  const r = 0.024, at = (k, f = 1) => a.clone().multiplyScalar(k).addScaledVector(rad, f);
  if (lever.style === 'drop') {
    // An arm with a handle comes out just below the pivot bearing; an arm without one (pad) is level with the pivot (passes under the thigh).
    const off = lever.handle === false ? 0 : 0.06 * sg, bend = Math.min(0.07, rad.length() / 3), f = 1 - bend / rad.length();
    b.add(FRAME, cyl(at(off * 1.25, 0), at(off * 0.75, 0), 0.034, 18));
    b.add(FRAME, capsule(at(off, 0), at(off, f), r));
    b.add(FRAME, tube([at(off, f), at(off + sg * bend * 0.3, 1 - (bend * 0.3) / rad.length()), at(off + sg * bend, 1)], r, 12, 10));
    b.add(FRAME, capsule(at(off + sg * bend, 1), at(lever.handle === false ? ax : ax - sg * (LEVER_GRIP + 0.02), 1), r));
  } else {
    // The end of the handle near the pivot plane: the arm attaches there (the handle may be angled).
    const hd = lever.handle ? V(lever.handle[side]).normalize() : a;
    if (lever.handle === false) {
      // Arm without a handle (leg): a straight arm in the pivot plane up to the end's level, then a short shaft inward to the roller spindle.
      b.add(FRAME, capsule(at(0, 0), at(0, 1), r), cyl(at(0, 1), e, 0.016, 12));
    } else {
      const tip = [1, -1].map((u) => e.clone().addScaledVector(hd, u * (LEVER_GRIP + 0.012))).sort((p, q) => Math.abs(p.dot(a)) - Math.abs(q.dot(a)))[0];
      const k = tip.dot(a);
      b.add(FRAME, cyl(at(0, 0), at(k, 0), 0.02, 12), capsule(at(k, 0), tip, r));
    }
  }
  if (lever.handle === false) {
    // Leg arm: a short chrome socket at its end that the roller spindle goes into (the roller is in props.js).
    b.add(CHROME, cyl(e.clone().addScaledVector(a, -0.02), e.clone().addScaledVector(a, 0.02), 0.022, 14));
    b.build(g);
    g.userData.end = e;
    g.userData.axis = a;
    return g;
  }
  b.build(g);
  // Handle: at the end of the arm, parallel to the rotation axis; the palm grips it (the grip point is on the handle axis, in the middle).
  const h = new THREE.Group(), hb = new Batch();
  h.name = handleName;
  const hd = lever.handle ? V(lever.handle[side]).normalize() : a;
  const hp = (k) => hd.clone().multiplyScalar(k);
  hb.add(RUBBER, cyl(hp(-LEVER_GRIP), hp(LEVER_GRIP), 0.017, 14));
  hb.add(CHROME, cyl(hp(LEVER_GRIP), hp(LEVER_GRIP + 0.012), 0.021, 14), cyl(hp(-LEVER_GRIP - 0.012), hp(-LEVER_GRIP), 0.021, 14));
  hb.build(h);
  h.position.copy(e);
  g.add(h);
  g.userData.end = e;
  g.userData.axis = a;
  g.userData.handle = hd;
  return g;
}

// ---- Shared building blocks ----

/** Cross beam of the floor base + rubber feet. */
function crossFoot(b, x, z, w = 0.62) {
  b.add(FRAME, rbox([w, 0.05, 0.07], vv(x, 0.04, z), Y, Z, 0.012));
  for (const s of [-1, 1]) b.add(RUBBER, rbox([0.07, 0.016, 0.09], vv(x + s * (w / 2 - 0.03), 0.008, z), Y, Z, 0.005));
}
/** Lengthwise base beam (along z). */
const beam = (b, x, z0, z1, w = 0.1) => b.add(FRAME, rbox([w, 0.06, Math.abs(z1 - z0)], vv(x, 0.04, (z0 + z1) / 2), Y, Z, 0.015));
/** Round-ended post from the floor to a point. */
const upright = (b, x, z, top, r = 0.03) => b.add(FRAME, capsule(vv(x, 0.05, z), vv(x, top, z), r));
/** Pivot bearing: chrome body along x (or y), a bolt head on each side. */
function pivotHousing(b, p, axis = X, len = 0.08) {
  b.add(CHROME, cyl(p.clone().addScaledVector(axis, -len / 2), p.clone().addScaledVector(axis, len / 2), 0.036, 18));
  b.add(STEEL, cyl(p.clone().addScaledVector(axis, len / 2), p.clone().addScaledVector(axis, len / 2 + 0.012), 0.018, 8));
}
/** Pin adjustment: knurled chrome knob (seat / pad adjustment). */
function popPin(b, p, dir = X) {
  b.add(CHROME, cyl(p, p.clone().addScaledVector(dir, 0.05), 0.007, 8));
  b.add(KNURL, cyl(p.clone().addScaledVector(dir, 0.05), p.clone().addScaledVector(dir, 0.085), 0.017, 12));
}
/** Pulley: grooved steel wheel (axis `axis`). */
function sheave(b, c, axis, R = 0.05) {
  b.add(STEEL, lathe([[0.012, -0.012], [R, -0.012], [R + 0.002, -0.008], [R - 0.007, -0.002], [R - 0.007, 0.002], [R + 0.002, 0.008], [R, 0.012], [0.012, 0.012], [0.012, -0.012]], c, axis, 24));
  b.add(CHROME, cyl(c.clone().addScaledVector(axis, -0.02), c.clone().addScaledVector(axis, 0.02), 0.008, 10));
}

/**
 * Weight stack: thin plates, two chrome guide rods, selector pin, top plate, base; two full-height side shroud panels and a top cap
 * (on real machines the stack is shrouded and is the tallest part of the machine; there used to be only four thin corner posts).
 * c = center on the floor, dir = front horizontal direction. No moving plates: the stack is static (small gap above the selected plate). Plates are visible
 * from front and back; the selector pin goes in from the front.
 */
export function weightStack(b, c, dir, H = 0.95, { slabs = H > 1.2 ? 20 : 14, pin = 5, rods = H } = {}) {
  const sd = vv(dir.z, 0, -dir.x), at = (sx, y, dz) => c.clone().addScaledVector(sd, sx).addScaledVector(dir, dz).setY(y);
  const top = 0.14 + slabs * 0.04;
  b.add(FRAME, rbox([0.36, 0.04, 0.2], at(0, 0.03, 0), Y, dir, 0.008));
  for (let i = 0; i < slabs; i++) b.add(SLAB, rbox([0.3, 0.034, 0.13], at(0, 0.14 + i * 0.04 + (i > pin ? 0.012 : 0), 0), Y, dir, 0.004, 1));
  b.add(FRAME, rbox([0.34, 0.024, 0.17], at(0, top + 0.03, 0), Y, dir, 0.006));
  for (const s of [-1, 1]) {
    b.add(CHROME, cyl(at(0.1 * s, 0.05, 0), at(0.1 * s, rods, 0), 0.0105, 10));
    if (H > top + 0.1) b.add(FRAME, rbox([0.018, H - 0.03, 0.24], at(0.19 * s, H / 2 + 0.02, 0), Y, dir, 0.006));
  }
  if (H > top + 0.1) b.add(FRAME, rbox([0.42, 0.035, 0.26], at(0, H + 0.01, 0), Y, dir, 0.01));
  // Selector pin: sticks out forward from inside the plate, red knob at its end
  const py = 0.14 + pin * 0.04 + 0.012;
  b.add(PIN, cyl(at(0, py, 0), at(0, py, 0.11), 0.007, 8), cyl(at(0, py, 0.085), at(0, py, 0.115), 0.016, 10));
}
/** Height (m) of the stack (shroud) on seated weight stack machines: real machines are 1.48–2.03 m (used to be 1.0–1.15). */
const STACK_H = 1.5;

/** Upholstered pad: contact face is local +z (forward). */
const pad = (b, size, c, up, fwd, r = 0.025) => b.add(UPHOLSTERY, rbox(size, c, up, fwd, r, 3));

// ---- Cable tower ----

/** Cable tower: vertical tower with a base, pulley (guided, with side plates), weight stack (if cable); a horizontal arm if the pulley is far. */
export function createStation(spec) {
  const g = new THREE.Group(), b = new Batch();
  const A = V(spec.anchor);
  const [cx, cz] = spec.column;
  const dir = vv(spec.dir[0], 0, spec.dir[1]);
  if (spec.landmine) {
    // Landmine: round base plate, post, joint ring through the bar (the bar end rotates here).
    b.add(FRAME, lathe([[0, 0], [0.14, 0], [0.14, 0.012], [0.05, 0.025], [0, 0.03]], vv(cx, 0, cz), Y, 28));
    b.add(RUBBER, ring(vv(cx, 0.014, cz), Y, 0.135, 0.008, Math.PI * 2, 28));
    b.add(FRAME, capsule(vv(cx, 0.03, cz), A, 0.025));
    b.add(CHROME, cyl(A.clone().addScaledVector(X, -0.045), A.clone().addScaledVector(X, 0.045), 0.03, 16), ring(A, Z, 0.034, 0.008, Math.PI * 2, 16));
    g.userData.pulley = A.clone();
    return b.build(g);
  }
  const H = spec.height;
  const side = vv(dir.z, 0, -dir.x);
  crossFoot(b, cx, cz, 0.56);
  if (spec.base) {
    // The machine's base beam: from the tower to behind the seat (cable row: seat and foot plate sit on it), cross foot at the end.
    const e = vv(spec.base[0], 0, spec.base[1]), c = vv(cx, 0, cz), along = e.clone().sub(c), len = along.length();
    along.normalize();
    b.add(FRAME, rbox([0.12, 0.06, len], c.clone().lerp(e, 0.5).setY(0.04), Y, along, 0.015));
    b.add(FRAME, rbox([0.62, 0.05, 0.07], e.clone().setY(0.04), Y, along, 0.012));
    for (const s of [-1, 1]) b.add(RUBBER, rbox([0.07, 0.016, 0.09], e.clone().addScaledVector(vv(along.z, 0, -along.x), s * 0.28).setY(0.008), Y, along, 0.005));
  }
  b.add(FRAME, rbox([0.55, 0.04, 0.55], vv(cx, 0.02, cz), Y, dir, 0.01));
  // Tower: rectangular profile, top cap, chrome guide strip on the front face
  b.add(FRAME, rbox([0.1, H, 0.1], vv(cx, H / 2, cz), Y, dir, 0.014));
  b.add(CHROME, rbox([0.012, H - 0.2, 0.012], vv(cx, H / 2, cz).addScaledVector(dir, -0.054), Y, dir, 0.003, 1));
  b.add(FRAME, rbox([0.13, 0.04, 0.13], vv(cx, H + 0.02, cz), Y, dir, 0.01));
  // Part of the arm between the tower and the pulley
  const atColumn = vv(cx, A.y, cz);
  if (atColumn.distanceTo(A) > 0.08) b.add(FRAME, capsule(atColumn, A, 0.024));
  // Pulley: side plates on both sides + bolt; its axis is horizontal, perpendicular to `dir`
  const axis = vv(-dir.z, 0, dir.x);
  sheave(b, A, axis, 0.05);
  for (const s of [-1, 1]) b.add(FRAME, rbox([0.014, 0.14, 0.12], A.clone().addScaledVector(axis, s * 0.026), axis, dir, 0.012));
  b.add(CHROME, cyl(A.clone().addScaledVector(axis, -0.036), A.clone().addScaledVector(axis, 0.036), 0.007, 8));
  b.add(STEEL, ring(A, axis, 0.058, 0.0035, Math.PI * 1.1, 20)); // cable guide
  if (spec.stack) {
    const s = vv(cx, 0, cz).addScaledVector(dir, 0.2);
    weightStack(b, s, dir, H - 0.1, { slabs: 15, pin: 6, rods: H - 0.1 });
    // Cable between the pulley at the top of the tower and the top of the stack
    const topPulley = vv(cx, H - 0.03, cz);
    sheave(b, topPulley, side, 0.04);
    b.add(CABLE_MAT, cyl(topPulley.clone().add(vv(0, 0.04, 0)), s.clone().setY(H - 0.06), 0.005, 6));
    b.add(CABLE_MAT, cyl(vv(cx, 0.2, cz).addScaledVector(dir, -0.045), vv(cx, H - 0.03, cz).addScaledVector(dir, -0.045), 0.005, 6));
  } else {
    // Hook for band / pulley: spring-gate carabiner
    b.add(CHROME, ring(A.clone().add(vv(0, 0.08, 0)), axis, 0.026, 0.0055, Math.PI * 2, 16), cyl(A.clone().add(vv(0, 0.03, 0)), A.clone().add(vv(0, 0.055, 0)), 0.007, 8));
  }
  g.userData.column = { base: vv(cx, 0, cz), top: vv(cx, H, cz) };
  g.userData.pulley = A.clone();
  return b.build(g);
}

/**
 * Pull-up / dip frame: uprights from the floor to the bar, base beams.
 * spec: { kind: 'pullup', center: [x, y, z], width } or { kind: 'dip', bars: [[x, y, z], [x, y, z]], len }.
 */
export function createRig(spec) {
  const g = new THREE.Group(), b = new Batch();
  if (spec.kind === 'pullup') {
    // top: center height of the top beam (rigid.js: stays above the head); the bar is attached to the uprights at its own height.
    const [cx, cy, cz] = spec.center;
    const top = spec.top ?? cy + 0.08;
    for (const s of [-1, 1]) {
      const x = cx + s * (spec.width / 2 + 0.05);
      b.add(FRAME, rbox([0.07, top - 0.02, 0.07], vv(x, (top - 0.02) / 2, cz), Y, Z, 0.014));
      b.add(FRAME, rbox([0.07, 0.04, 0.9], vv(x, 0.03, cz), Y, Z, 0.012));
      for (const f of [-1, 1]) b.add(RUBBER, rbox([0.08, 0.014, 0.09], vv(x, 0.007, cz + f * 0.4), Y, Z, 0.005));
      b.add(CHROME, cyl(vv(x - s * 0.05, cy, cz), vv(x - s * 0.035, cy, cz), 0.03, 14));
    }
    b.add(FRAME, rbox([spec.width + 0.17, 0.05, 0.07], vv(cx, top, cz), Y, Z, 0.014)); // top connecting beam
  } else {
    const len = spec.len ?? 0.6;
    for (const [x, y, z] of spec.bars) {
      for (const f of [-1, 1]) {
        b.add(FRAME, capsule(vv(x, 0.05, z + f * (len / 2 - 0.04)), vv(x, y - 0.02, z + f * (len / 2 - 0.04)), 0.03));
      }
      b.add(FRAME, rbox([0.07, 0.05, len + 0.5], vv(x, 0.03, z), Y, Z, 0.012));
      for (const f of [-1, 1]) b.add(RUBBER, rbox([0.09, 0.014, 0.1], vv(x, 0.007, z + f * (len / 2 + 0.2)), Y, Z, 0.005));
    }
    // The two sides are joined by cross beams on the floor at back and front (used to be back only).
    if (spec.bars.length === 2) for (const f of [-1, 1]) b.add(FRAME, rbox([Math.abs(spec.bars[0][0] - spec.bars[1][0]), 0.04, 0.06], vv((spec.bars[0][0] + spec.bars[1][0]) / 2, 0.05, spec.bars[0][2] + f * (len / 2 - 0.04)), Y, Z, 0.01));
  }
  g.userData.fixed = true;
  return b.build(g);
}

// ---- Machines ----

/** The front edge of the seat ends this far (m) behind the knee (knee joint): the back of the knee is free, the thigh is on the pad. */
const SEAT_KNEE_GAP = 0.1;
/** In the seated leg curl at full flexion (shin ~30° behind vertical) the calf goes under the front of the seat, 14.5 cm behind the knee axis: front edge 15 cm back (~10 cm behind the back of the knee). */
const SEAT_KNEE_GAP_CURL = 0.15;
/** Leg press rails: from the pelvis projection on the sled direction to the lower and upper ends (m, along the sled). */
const LEG_PRESS_RAILS = [0.178, 1.478];
const BACKREST = new Set(['chest_press', 'shoulder_press', 'pec_deck', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated']);
const SEATED = new Set(['chest_press', 'shoulder_press', 'pec_deck', 'rear_delt', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated', 'tib', 'pulldown']);

/** The machine's fixed body + moving parts (named). */
export function createMachine(spec) {
  const g = new THREE.Group(), b = new Batch();
  const { kind } = spec;
  const fwd = V(spec.fwd), up = V(spec.up), side = V(spec.side);
  const yaw = flat(fwd);
  const P = (k) => V(spec[k]);
  const pelvis = P('pelvis'), knee = P('knees'), foot = P('feet');
  const seatTop = vv(0, pelvis.y - 0.085, pelvis.z - 0.08);
  const bk = P('backrest');
  g.userData.parts = {};

  // Seat: upholstered cushion, guide tube under it, adjustment pin; a single post down to the base.
  // The seat's back edge is 30 cm behind the hips (under the back pad); its front edge SEAT_KNEE_GAP behind the knee: the thigh is on the pad up to the knee
  // (the pad used to be 0.44 m deep, centered 8 cm behind the hips and ended ~30 cm before the knee; visual review, machine comparison M1/M3).
  const seat = (w = 0.4) => {
    const u0 = seatTop.dot(yaw), back = u0 - 0.22;
    const front = spec.kneeReach != null ? Math.max(u0 + 0.22, spec.kneeReach - (kind === 'leg_curl_seated' ? SEAT_KNEE_GAP_CURL : SEAT_KNEE_GAP)) : u0 + 0.22;
    const c = seatTop.clone().addScaledVector(yaw, (back + front) / 2 - u0), depth = front - back;
    g.userData.seat = { fwd: yaw.toArray(), front, back, top: seatTop.y, width: w };
    pad(b, [w, 0.08, depth], c.clone().add(vv(0, -0.04, 0)), Y, yaw, 0.03);
    b.add(FRAME, rbox([0.3, 0.016, depth - 0.1], c.clone().add(vv(0, -0.088, 0)), Y, yaw, 0.005));
    b.add(FRAME, capsule(vv(0, 0.05, seatTop.z), vv(0, seatTop.y - 0.09, seatTop.z), 0.037));
    b.add(CHROME, cyl(vv(0, seatTop.y - 0.22, seatTop.z), vv(0, seatTop.y - 0.2, seatTop.z), 0.043, 16));
    popPin(b, vv(0.037, seatTop.y - 0.2, seatTop.z), X);
  };
  // Back pad + support tube behind it, diagonal brace down to the base
  const backPad = (len = 0.62, wd = 0.36, brace = true) => {
    pad(b, [wd, len, 0.07], bk.clone().addScaledVector(fwd, -0.005), up, fwd, 0.03);
    g.userData.backrest = { point: bk.clone().addScaledVector(fwd, 0.03), normal: fwd.clone() };
    const lo = bk.clone().addScaledVector(fwd, -0.075).addScaledVector(up, -len / 2 + 0.04), hi = bk.clone().addScaledVector(fwd, -0.075).addScaledVector(up, len / 2 - 0.02);
    b.add(FRAME, capsule(lo, hi, 0.03));
    if (brace) b.add(FRAME, capsule(vv(0, 0.07, lo.z - 0.28), lo, 0.028));
    popPin(b, lo.clone().add(vv(0.03, 0.1, 0)), X);
  };
  // Closed base: lengthwise beam + two cross feet
  const base = (z0, z1) => {
    beam(b, 0, z0, z1);
    crossFoot(b, 0, z0 + 0.06);
    crossFoot(b, 0, z1 - 0.06);
  };
  const rearZ = Math.min(seatTop.z - 0.55, bk.z - 0.4);
  // Rigid arms of the leg machines (pivot on the knee / ankle axis); without spec.lever (old spec) a stretching tube.
  const legLevers = () => {
    for (const s of ['L', 'R']) g.add(spec.lever ? rigidLever(`lever_${s}`, null, spec.lever, s) : armGroup(`lever_${s}`, 1, 0.026));
  };

  if (BACKREST.has(kind)) backPad();

  if (['chest_press', 'shoulder_press', 'pec_deck'].includes(kind)) {
    // Seated presses: weight stack behind, pivots sit on the post behind the back pad.
    seat();
    const colZ = Math.min(spec.pivots.L[2], bk.z) - 0.12;
    const topY = Math.max(spec.pivots.L[1], spec.pivots.R[1]);
    base(Math.min(rearZ, colZ - 0.5), Math.max(foot.z - 0.1, seatTop.z + 0.4));
    // Twin posts and top beam: the pivot bearings are attached to this beam
    for (const s of [-1, 1]) {
      b.add(FRAME, capsule(vv(0.28 * s, 0.05, colZ), vv(0.28 * s, topY, colZ), 0.03));
      pivotHousing(b, V(spec.pivots[s > 0 ? 'L' : 'R']), kind === 'pec_deck' ? Y : X, 0.1);
      b.add(FRAME, capsule(vv(0.28 * s, topY, colZ), V(spec.pivots[s > 0 ? 'L' : 'R']).add(vv(0, kind === 'pec_deck' ? 0.045 : 0, 0.0)), 0.026));
    }
    b.add(FRAME, capsule(vv(-0.28, topY, colZ), vv(0.28, topY, colZ), 0.03));
    weightStack(b, vv(0, 0, colZ - 0.3), yaw, STACK_H, { pin: 4 });
    // Cable down to the stack (from behind the pivot)
    b.add(CABLE_MAT, cyl(vv(0, STACK_H + 0.03, colZ - 0.3), vv(0, topY, colZ), 0.005, 6));
  }
  if (kind === 'rear_delt') {
    // Reverse pec deck: the torso faces the machine; chest pad in front, feet to the sides. Seat + column in front of the machine.
    seat();
    const c = P('chestPad');
    // Height: below the arms, above the thighs (equipment.js seatMachinePads).
    const ch = spec.chestPadH ?? 0.46;
    pad(b, [0.34, ch, 0.07], c.clone().addScaledVector(fwd, 0.005), up, fwd.clone().negate(), 0.03);
    g.userData.chestpad = { point: c.clone().addScaledVector(fwd, -0.03), normal: fwd.clone().negate(), height: ch };
    // The column stands beyond the legs (knees); an arm passing over the legs carries the chest pad.
    const colZ = Math.max(foot.z, knee.z) + 0.3;
    const topY = Math.max(spec.pivots.L[1], spec.pivots.R[1]) + 0.03;
    const armY = c.y - 0.2;
    base(Math.min(seatTop.z - 0.55, bk.z - 0.3), colZ + 0.45);
    b.add(FRAME, capsule(vv(0, 0.05, colZ), vv(0, topY, colZ), 0.04));
    b.add(FRAME, capsule(vv(0, armY, colZ), vv(0, armY, c.z + 0.1), 0.028));
    b.add(FRAME, capsule(vv(0, armY, c.z + 0.1), c.clone().addScaledVector(fwd, 0.07), 0.028));
    for (const s of [-1, 1]) {
      pivotHousing(b, V(spec.pivots[s > 0 ? 'L' : 'R']), Y, 0.1);
      b.add(FRAME, capsule(vv(0, topY, colZ), V(spec.pivots[s > 0 ? 'L' : 'R']).add(vv(0, 0.04, 0)), 0.026));
    }
    weightStack(b, vv(0, 0, colZ + 0.3), yaw.clone().negate(), STACK_H, { pin: 4 });
  }
  if (spec.pivots) {
    for (const s of ['L', 'R']) {
      if (kind === 'hip_ab') {
        const p = V(spec.pivots[s]);
        pivotHousing(b, p, Y, 0.06);
        g.add(spec.lever ? rigidLever(`lever_${s}`, null, spec.lever, s) : armGroup(`lever_${s}`, 2, 0.025));
        const kg = new THREE.Group(), kb = new Batch();
        kg.name = `kneepad_${s}`;
        kb.add(UPHOLSTERY, rbox([0.07, 0.22, 0.16], vv(), Y, Z, 0.03, 3));
        kb.add(FRAME, rbox([0.014, 0.12, 0.1], vv(0.04 * (s === 'L' ? 1 : -1), 0, 0), Y, Z, 0.005));
        kb.build(kg);
        g.add(kg);
      } else {
        if (spec.lever) g.add(rigidLever(`lever_${s}`, `handle_${s}`, spec.lever, s));
        else g.add(armGroup(`lever_${s}`, 1, 0.026), handleMesh(`handle_${s}`));
      }
    }
  }
  if (kind === 'hip_ab') {
    seat(0.42);
    const fp = spec.footPlate;
    if (fp) {
      // Foot plate: steel sheet + rubber cover (top face fp.top), seated on a wide cross foot in front and on the foot at the end of the base beam behind.
      const d = fp.z1 - fp.z0, zc = (fp.z0 + fp.z1) / 2;
      b.add(FRAME, rbox([fp.halfX * 2, 0.012, d], vv(0, fp.top - 0.006 - 0.006, zc), Y, Z, 0.004));
      b.add(RUBBER, rbox([fp.halfX * 2 - 0.03, 0.006, d - 0.03], vv(0, fp.top - 0.003, zc), Y, Z, 0.002));
      b.add(FRAME, rbox([fp.halfX * 2 + 0.02, 0.03, 0.03], vv(0, fp.top - 0.003, fp.z1 + 0.012), Y, Z, 0.008));
      crossFoot(b, 0, fp.z1 - 0.06, fp.halfX * 2 - 0.1);
      g.userData.footPlate = { ...fp };
    }
    base(rearZ, fp ? fp.z0 + 0.12 : Math.max(foot.z + 0.05, seatTop.z + 0.5));
    const colZ = seatTop.z - 0.45;
    b.add(FRAME, capsule(vv(0, 0.05, colZ), vv(0, 0.75, colZ), 0.035));
    // Selection lever / adjustment knob and stack
    weightStack(b, vv(0, 0, colZ - 0.28), yaw, STACK_H, { pin: 4 });
    // Leg spread indicator plate (front, adjustable); the body the arm pivots sit in
    b.add(FRAME, rbox([0.46, 0.09, 0.16], vv(0, spec.pivots.L[1] - 0.03, spec.pivots.L[2] - 0.02), Y, Z, 0.02));
    b.add(FRAME, capsule(vv(0, 0.05, spec.pivots.L[2]), vv(0, spec.pivots.L[1] - 0.03, spec.pivots.L[2]), 0.04));
  }
  if (['leg_ext', 'leg_curl_seated', 'calf_seated'].includes(kind)) {
    seat();
    const lp = P('leverPivot');
    base(rearZ, Math.max(lp.z + 0.1, foot.z + 0.05));
    // Double pivot post holding the adjustment lever (on the knee axis)
    for (const s of [-1, 1]) {
      const p = vv(lp.x * s, lp.y, lp.z);
      b.add(FRAME, capsule(vv(p.x, 0.05, p.z), p, 0.033));
      pivotHousing(b, p, X, 0.1);
      b.add(FRAME, capsule(vv(p.x, 0.05, p.z), vv(0.06 * s, 0.06, bk.z - 0.1), 0.025));
    }
    crossFoot(b, 0, lp.z, 0.62);
    weightStack(b, vv(0, 0, rearZ - 0.05 - (kind === 'calf_seated' ? 0 : 0.1)), yaw, kind === 'calf_seated' ? 1.0 : STACK_H, { pin: 5 });
    legLevers();
  }
  if (kind === 'leg_curl_seated' || kind === 'pulldown') {
    // Upholstered roller holding the thigh: attached to an adjustable frame by side arms.
    const c = P('thighPad');
    const r = 0.05;
    b.add(UPHOLSTERY, lathe([[0, -0.22], [r - 0.012, -0.22], [r, -0.21], [r, 0.21], [r - 0.012, 0.22], [0, 0.22]], c, X, 24));
    for (const s of [-1, 1]) {
      b.add(CHROME, cyl(c.clone().addScaledVector(X, 0.22 * s), c.clone().addScaledVector(X, 0.27 * s), 0.014, 10));
      const post = c.clone().addScaledVector(X, 0.27 * s);
      b.add(FRAME, capsule(vv(post.x, 0.05, post.z), post, 0.028));
      popPin(b, vv(post.x, post.y - 0.18, post.z).addScaledVector(X, 0.025 * s), X.clone().multiplyScalar(s));
    }
  }
  if (kind === 'calf_seated') {
    // Foot step (spec.footStep): the ball of the foot on top, the heel hangs free behind the back edge. Non-slip rubber surface, toe stop
    // in front. It used to be a flat plate on the floor (visual review, machine comparison B M3).
    const st = spec.footStep, D = 0.26, zc = st.z0 + D / 2;
    b.add(FRAME, rbox([0.52, st.top - 0.006, D], vv(0, (st.top - 0.006) / 2, zc), Y, Z, 0.012));
    for (let i = -2; i <= 2; i++) b.add(RUBBER, rbox([0.48, 0.006, 0.035], vv(0, st.top - 0.003, zc + i * 0.05), Y, Z, 0.002));
    b.add(FRAME, rbox([0.52, 0.05, 0.03], vv(0, st.top + 0.02, st.z0 + D + 0.015), Y, Z, 0.01));
    g.userData.footStep = { ...st };
  }
  if (kind === 'leg_curl_lying') {
    // Lying leg curl: one machine. Torso pad and thigh pad (under the body, touching it), the frame carrying them; knees just past the end
    // of the pad, the arm's pivot on the knee axis (both sides); the ankle roller on the arm (props.js). Two side handles in front of the bench;
    // the weight stack is attached to the frame at the head end, its cable goes under the bench to the arm.
    const lp = P('leverPivot'), neck = P('neck'), chest = P('chest');
    // Pad faces rest against the body (equipment.js seatMachinePads: spec.padTop, spec.thighTop); in an old spec a fixed distance from the joint.
    const top = spec.padTop ?? chest.y - LYING_PAD_DROP;
    const thighTop = spec.thighTop ?? (pelvis.y + knee.y) / 2 - 0.08;
    const padSeg = (z0, z1, y0, y1, w) => {
      const a = vv(0, y0, z0), c = vv(0, y1, z1), d = c.clone().sub(a), len = d.length();
      d.normalize();
      const n = vv(0, d.z, -d.y).multiplyScalar(d.z < 0 ? -1 : 1); // upward normal
      pad(b, [w, 0.07, len], a.clone().lerp(c, 0.5).addScaledVector(n, -0.035), n, d, 0.03);
      return { a: a.addScaledVector(n, -0.07), c: c.addScaledVector(n, -0.07) };
    };
    const torso = padSeg(pelvis.z + 0.04, neck.z - 0.02, Math.min(top, thighTop + 0.01), top, 0.34);
    const thigh = padSeg(knee.z + 0.07, pelvis.z + 0.04, thighTop, Math.min(top, thighTop + 0.01), 0.3);
    // Spine and feet under the pads
    b.add(FRAME, capsule(thigh.a.clone().add(vv(0, -0.02, 0)), torso.c.clone().add(vv(0, -0.02, 0)), 0.035));
    for (const e of [thigh.a, torso.c]) b.add(FRAME, capsule(vv(0, 0.05, e.z), e.clone().add(vv(0, -0.02, 0)), 0.035));
    // Length close to the real machine (Life Fitness 1.59 m): the frame ends just in front of the head, the weight stack is beside the head rather than at its end,
    // turned sideways (it used to be 0.65 m in front of the head: machine 2.15 m; visual review, machine comparison B M5).
    const zFront = neck.z + 0.3, zBack = lp.z - 0.25, stackZ = neck.z, stackX = 0.5;
    beam(b, 0, zBack, zFront + 0.1, 0.1);
    crossFoot(b, 0, zBack + 0.05, 0.7);
    crossFoot(b, 0, zFront + 0.05, 0.7);
    crossFoot(b, stackX / 2, stackZ, stackX + 0.3);
    // Knee pivot: posts rising from the floor on both sides, cross beam below
    for (const s of [-1, 1]) {
      const p = vv(lp.x * s, lp.y, lp.z);
      b.add(FRAME, capsule(vv(p.x, 0.05, p.z), p, 0.033));
      pivotHousing(b, p, X, 0.1);
    }
    b.add(FRAME, capsule(vv(-lp.x, 0.3, lp.z), vv(lp.x, 0.3, lp.z), 0.03));
    // Front handles: posts from the floor, rubber handles along x on top (spec.sideHandles: the palm positions)
    // Weight stack at the head end; cable from the stack under the bench to the knee pivot beam
    weightStack(b, vv(stackX, 0, stackZ), vv(1, 0, 0), 0.95, { pin: 5 });
    b.add(CABLE_MAT, cyl(vv(stackX - 0.12, 0.95, stackZ), vv(stackX - 0.12, 0.3, stackZ - 0.2), 0.005, 6), cyl(vv(stackX - 0.12, 0.3, stackZ - 0.2), vv(lp.x, 0.3, lp.z), 0.005, 6));
    legLevers();
  }
  if (kind === 'tib') {
    seat();
    const lp = P('leverPivot');
    const f = foot.clone();
    base(rearZ, f.z + 0.35);
    crossFoot(b, 0, f.z + 0.2, 0.62);
    for (const s of [-1, 1]) {
      const p = vv(lp.x * s, lp.y, lp.z);
      b.add(FRAME, capsule(vv(p.x, 0.05, p.z), p, 0.03));
      pivotHousing(b, p, X, 0.09);
    }
    // Heel plate (feet fixed): heels on a slightly raised rubber plate
    b.add(FRAME, rbox([0.5, TIB_HEEL_Y - 0.006, 0.3], vv(f.x, (TIB_HEEL_Y - 0.006) / 2, f.z - 0.02), Y, Z, 0.01));
    b.add(RUBBER, rbox([0.46, 0.008, 0.26], vv(f.x, TIB_HEEL_Y - 0.004, f.z - 0.02), Y, Z, 0.003));
    weightStack(b, vv(0, 0, rearZ - 0.1), yaw, 1.0, { pin: 4 });
    legLevers();
    const tp = new THREE.Group(), tb = new Batch();
    tp.name = 'tibpad';
    tb.add(UPHOLSTERY, rbox([0.36, 0.06, 0.12], vv(), Y, Z, 0.025, 3));
    tb.add(CHROME, cyl(vv(-0.2), vv(0.2), 0.012, 10));
    tb.build(tp);
    g.add(tp);
  }
  if (kind === 'pulldown') {
    // Lat pulldown: one-piece frame. The person faces the tower: the tower (two posts, weight stack between them) is in front of the knees; a short
    // horizontal beam runs back from its top to just above the front of the head; the top pulley is there and the cable drops vertically to the bar (props.js).
    // The cable goes through the beam to a second pulley at the top of the tower and from there to the stack. Seat and thigh pad are attached to the floor beam.
    seat(0.4);
    const pul = spec.pulley ? V(spec.pulley) : vv(0, 2.45, knee.z - 0.4);
    const towerZ = Math.max(foot.z, knee.z) + 0.42;
    const topY = pul.y + 0.1;
    base(seatTop.z - 0.3, towerZ + 0.3);
    crossFoot(b, 0, towerZ, 0.7);
    for (const s of [-1, 1]) {
      b.add(FRAME, capsule(vv(0.22 * s, 0.05, towerZ), vv(0.22 * s, topY, towerZ), 0.035));
    }
    b.add(FRAME, capsule(vv(-0.22, topY, towerZ), vv(0.22, topY, towerZ), 0.035));
    weightStack(b, vv(0, 0, towerZ), yaw.clone().negate(), 1.25, { pin: 6 });
    // Top beam: from the tower top to above the pulley; the pulley hangs in a forked bracket under the beam (axis x)
    const beamEnd = vv(pul.x, topY, pul.z - 0.08);
    b.add(FRAME, capsule(vv(0, topY, towerZ), beamEnd, 0.035));
    for (const s of [-1, 1]) b.add(FRAME, rbox([0.012, topY - pul.y + 0.02, 0.08], vv(pul.x + 0.03 * s, (topY + pul.y) / 2, pul.z), Y, Z, 0.003));
    sheave(b, pul, X, 0.045);
    // Pulley at the tower top and the cable down to the stack; the cable passing through the top beam
    const back = vv(0, topY - 0.07, towerZ);
    sheave(b, back, X, 0.045);
    b.add(CABLE_MAT, cyl(pul.clone().add(vv(0, 0.045, 0)), back.clone().add(vv(0, 0.045, 0)), 0.005, 6));
    b.add(CABLE_MAT, cyl(back.clone().add(vv(0, 0, 0.045)), vv(0, 1.25 + 0.03, towerZ + 0.045), 0.005, 6));
    // Cross foot connecting the thigh pad posts to the base
    const thigh = P('thighPad');
    b.add(FRAME, capsule(vv(-0.27, 0.05, thigh.z), vv(0.27, 0.05, thigh.z), 0.028));
  }
  if (kind === 'ghd') {
    // Glute-ham developer: foot plate behind, thigh / knee pad below, ankle roller above (props roller).
    const f = foot.clone(), t = P('thighPad');
    const along = flat(f.clone().sub(t)); // knee → foot direction (horizontal)
    const sd = vv(along.z, 0, -along.x);
    // Base and tilted foot plate
    for (const s of [-1, 1]) beam(b, 0.3 * s, Math.min(f.z, t.z) - 0.35, Math.max(f.z, t.z) + 0.35, 0.07);
    crossFoot(b, 0, Math.min(f.z, t.z) - 0.35, 0.7);
    crossFoot(b, 0, Math.max(f.z, t.z) + 0.35, 0.7);
    // Foot plate: vertical plate against the soles. Toes point down (shin flat, going back): the sole is ~6 cm behind the ankle,
    // the toes reach ~18 cm below the ankle. The rubber face touches the sole; the plate runs from 12 cm above the ankle to below the toes.
    // (The plate used to be 14 cm behind the ankle and higher: feet unsupported, toes stuck out below the plate; visual review #3.)
    const plate = vv(f.x, f.y - 0.06, f.z).addScaledVector(along, spec.plateShift ?? 0);
    b.add(FRAME, rbox([0.46, 0.36, 0.03], plate.clone().addScaledVector(along, 0.081), Y, along, 0.01));
    b.add(RUBBER, rbox([0.42, 0.32, 0.012], plate.clone().addScaledVector(along, 0.06), Y, along, 0.004));
    const pz = plate.z + along.z * 0.081;
    for (const s of [-1, 1]) b.add(FRAME, capsule(vv(0.23 * s, 0.05, pz), vv(0.23 * s, plate.y + 0.18, pz), 0.027));
    // The ankle roller (props roller) is behind (above) the ankles: the two ends of its axis are attached to short arms
    // extending from the plate's uprights.
    if (spec.ankleRoller) {
      const r = P('ankleRoller');
      for (const s of [-1, 1]) b.add(FRAME, capsule(vv(0.23 * s, plate.y + 0.18, pz), vv(0.225 * s, r.y, r.z), 0.022));
    }
    // Thigh / hip pad: half-cylinder cushion with side supports
    pad(b, [0.44, 0.1, 0.26], t.clone(), Y, along, 0.04);
    for (const s of [-1, 1]) b.add(FRAME, capsule(vv(0.25 * s, 0.05, t.z), vv(0.25 * s, t.y - 0.03, t.z), 0.03));
    b.add(FRAME, capsule(vv(-0.25, 0.06, t.z + 0.15), vv(0.25, 0.06, t.z + 0.15), 0.028));
    void sd;
  }
  if (kind === 'leg_press') {
    // Plate-loaded 45° leg press: rails, base, seat fixed; the sled + plates (carriage) slide with the feet every frame.
    const r = V(spec.rail), at = P('railAt'), lat = new THREE.Vector3().crossVectors(r, Y).normalize();
    // The lower / upper ends of the rails are fixed relative to the seat (LEG_PRESS_RAILS from the pelvis projection on the sled direction): the same machine has the same
    // length in the leg press and the calf raise. The ends used to be measured from the feet in the first pose: in the calf raise the legs are straight, the rails ended
    // 37 cm higher and the machine came out 1.78 m tall (leg press 1.41; visual review, machine comparison leg_press_calf_raise M2).
    const hip = at.clone().addScaledVector(r, pelvis.clone().sub(at).dot(r));
    const low = hip.clone().addScaledVector(r, LEG_PRESS_RAILS[0]), high = hip.clone().addScaledVector(r, LEG_PRESS_RAILS[1]);
    // Top face of the seat: against the hips (equipment.js seatMachinePads spec.seatY); in an old spec 9 cm below the pelvis joint.
    const seatC = pelvis.clone().add(vv(0, -0.09, -0.08));
    if (spec.seatY !== undefined) seatC.y = spec.seatY;
    pad(b, [0.4, 0.09, 0.44], seatC.clone().add(vv(0, -0.045, 0)), Y, yaw, 0.03);
    g.userData.backrest = { point: bk.clone().addScaledVector(fwd, 0.03), normal: fwd.clone() };
    pad(b, [0.4, 0.72, 0.075], bk.clone().addScaledVector(fwd, -0.005).addScaledVector(up, -0.02), up, fwd, 0.03);
    for (const k of [-1, 1]) {
      const o = lat.clone().multiplyScalar(0.3 * k);
      const a = low.clone().add(o), c = high.clone().add(o);
      b.add(CHROME, cyl(a, c, 0.022, 14));
      // Carrier under the rails: posts down to the floor from both ends, lower beam
      for (const e of [a, c]) b.add(FRAME, capsule(vv(e.x, 0.05, e.z), e, 0.03));
      b.add(FRAME, capsule(vv(a.x, 0.05, a.z), vv(c.x, 0.05, c.z), 0.03));
      // Safety stops: orange blocks near the lower end
      b.add(PIN, rbox([0.07, 0.06, 0.07], a.clone().addScaledVector(r, 0.08).addScaledVector(Y, 0.055), Y, r, 0.01));
    }
    // Frame carrying the seat: rear post + body spine
    b.add(FRAME, capsule(vv(0, 0.05, bk.z - 0.3), bk.clone().addScaledVector(fwd, -0.09).addScaledVector(up, -0.3), 0.032));
    b.add(FRAME, capsule(vv(0, 0.05, seatC.z + 0.1), seatC.clone().add(vv(0, -0.1, 0)), 0.035));
    beam(b, 0, bk.z - 0.45, Math.max(seatC.z + 0.35, low.z), 0.1);
    crossFoot(b, 0, bk.z - 0.4, 0.8);
    crossFoot(b, 0, low.z, 0.8);
    // Side handles: the generic side handle drawing (spec.sideHandles, where the palms are).
    g.userData.rail = r.clone();
    // Moving sled: horizontal beam behind the foot plate, blocks riding the rails, plate holders (horns) and plates
    const car = new THREE.Group(), cb = new Batch();
    car.name = 'carriage';
    // Sled blocks are outside the feet (±0.36; at ±0.30 the edge of the turned-out soles went 2.8 cm into the block, 2026-12-19).
    for (const k of [-1, 1]) {
      const o = lat.clone().multiplyScalar(0.36 * k);
      const c = at.clone().add(o);
      cb.add(FRAME, rbox([0.1, 0.09, 0.2], c, Y, r, 0.015));
      cb.add(FRAME, capsule(c, c.clone().addScaledVector(lat, 0.14 * k), 0.026));
      const h0 = c.clone().addScaledVector(lat, 0.14 * k), h1 = c.clone().addScaledVector(lat, 0.52 * k);
      cb.add(CHROME, cyl(h0, h1, 0.025, 14));
      for (const [dx, R, t] of [[0.18, 0.225, 0.046], [0.23, 0.225, 0.046], [0.275, 0.2, 0.028]]) {
        const pc = c.clone().addScaledVector(lat, (0.14 + dx) * k), pp = plateParts(R, t, pc, lat.clone().multiplyScalar(k));
        cb.add(IRON, pp.iron).add(CHROME, pp.hub);
      }
      cb.add(FRAME, cyl(c.clone().addScaledVector(lat, 0.48 * k), c.clone().addScaledVector(lat, 0.52 * k), 0.04, 14));
    }
    cb.add(FRAME, capsule(at.clone().addScaledVector(lat, -0.36), at.clone().addScaledVector(lat, 0.36), 0.03));
    cb.build(car);
    g.add(car);
  }
  if (kind === 'hack_squat' || kind === 'calf_frame') {
    // Shoulder pads slide on rails: the rails are behind the shoulders, along the movement direction. Pads and slide blocks move.
    const r = V(spec.rail);
    const rails = [];
    for (const s of ['L', 'R']) {
      const at = V(spec.railAt[s]);
      // Hack squat: the sled is behind the shoulders, extends down by the pelvis travel, a post from its lower end to the floor; its upper end is 0.55 m
      // past the shoulder (machine ~1.4 m). Standing calf: vertical rail from the floor.
      const down = kind === 'hack_squat' ? HACK.travel + 0.3 : r.y > 0.05 ? at.y / r.y : 1.2;
      const a = at.clone().addScaledVector(r, -down), c = at.clone().addScaledVector(r, kind === 'hack_squat' ? 0.55 : 0.8);
      b.add(CHROME, cyl(a, c, 0.022, 14));
      // Rail mounting: base bracket on the floor, connection at the top
      b.add(FRAME, capsule(a.clone().setY(Math.max(0.05, a.y)), c, 0.032));
      rails.push([a, c]);
      b.add(PIN, rbox([0.07, 0.06, 0.06], a.clone().addScaledVector(r, 0.25), Y, r, 0.01)); // lower stop
      g.add(armGroup(`slide_${s}`, 1, 0.03));
      g.add(handleMesh(`grip_${s}`));
      g.add(armGroup(`gripArm_${s}`, 3, 0.018));
      g.add((() => { const m = new THREE.Group(), mb = new Batch(); m.name = `shoulder_${s}`; mb.add(UPHOLSTERY, rbox([0.12, 0.07, 0.22], vv(), Y, Z, 0.03, 3)); mb.add(FRAME, rbox([0.1, 0.012, 0.16], vv(0, -0.04, 0), Y, Z, 0.004)); return mb.build(m); })());
    }
    const [r0, r1] = [rails[0], rails[1]];
    for (const [a] of [r0, r1]) b.add(FRAME, capsule(a.clone().setY(0.05), a, 0.03));
    b.add(FRAME, capsule(r0[0].clone().setY(0.05), r1[0].clone().setY(0.05), 0.032));
    b.add(FRAME, capsule(r0[1], r1[1], 0.028));
    g.userData.rail = r.clone();
    // Plate holder (horn) + plates: behind the sled, sliding on the rail with the shoulder pads.
    const car = new THREE.Group(), cb = new Batch();
    car.name = 'carriage';
    const hy = kind === 'hack_squat' ? r0[0].y + 0.06 : Math.max(0.5, pelvis.y - 0.25);
    let hz = 0;
    for (const s of [-1, 1]) {
      const at = V(spec.railAt[s > 0 ? 'L' : 'R']);
      const P = at.clone().addScaledVector(r, r.y > 0.05 ? (hy - at.y) / r.y : 0);
      const H0 = vv(0.3 * s, hy, P.z - 0.28);
      hz = H0.z;
      cb.add(FRAME, rbox([0.09, 0.1, 0.16], P, r, Z, 0.015));
      cb.add(FRAME, capsule(P, H0, 0.028));
      cb.add(CHROME, cyl(H0, H0.clone().add(vv(0.32 * s, 0, 0)), 0.025, 14));
      cb.add(FRAME, cyl(H0.clone().add(vv(0.3 * s, 0, 0)), H0.clone().add(vv(0.34 * s, 0, 0)), 0.038, 14));
      for (const [dx, R, t] of [[0.07, 0.225, 0.046], [0.12, 0.225, 0.046], [0.165, 0.2, 0.028]]) {
        const pp = plateParts(R, t, H0.clone().add(vv(dx * s, 0, 0)), vv(s, 0, 0));
        cb.add(IRON, pp.iron).add(CHROME, pp.hub);
      }
    }
    cb.add(FRAME, capsule(vv(-0.3, hy, hz), vv(0.3, hy, hz), 0.028));
    cb.build(car);
    g.add(car);
    const f = foot.clone();
    if (spec.footPlate) {
      // Hack squat: angled platform in front (0.66 × 0.5 m, toe side up); rubber top face at the soles, four posts to the floor.
      const n = V(spec.footPlate.normal), c0 = V(spec.footPlate.point), al = vv(0, n.z, -n.y).multiplyScalar(n.y > 0 ? -1 : 1);
      const c = c0.clone().addScaledVector(al, 0.05);
      b.add(FRAME, rbox([0.66, 0.024, 0.5], c.clone().addScaledVector(n, -0.016), n, al, 0.006));
      for (let i = -5; i <= 5; i++) b.add(RUBBER, rbox([0.62, 0.004, 0.02], c.clone().addScaledVector(n, -0.002).addScaledVector(al, i * 0.044), n, al, 0.001));
      for (const e of [-0.2, 0.2]) for (const sx of [-0.26, 0.26]) {
        const p = c.clone().addScaledVector(al, e).addScaledVector(n, -0.03).setX(sx);
        b.add(FRAME, capsule(vv(sx, 0.05, p.z), p, 0.022));
      }
      g.userData.footPlate = { point: c0.toArray(), normal: n.toArray() };
    } else {
      // Standing calf: non-slip plate on the floor
      b.add(FRAME, rbox([0.6, 0.014, 0.42], vv(f.x * 0, 0.007, f.z + 0.12), Y, Z, 0.005));
      for (let i = -4; i <= 4; i++) b.add(RUBBER, rbox([0.56, 0.004, 0.02], vv(0, 0.015, f.z + 0.12 + i * 0.042), Y, Z, 0.001));
    }
    // Base: the beam ends behind the feet (does not pass under them), the front cross beam is beyond the feet
    crossFoot(b, 0, r0[0].z - 0.05, 0.7);
    crossFoot(b, 0, f.z + 0.4, 0.7);
    beam(b, 0, r0[0].z - 0.05, f.z - 0.22, 0.09);
    for (const s of [-1, 1]) b.add(FRAME, rbox([0.06, 0.04, Math.abs(f.z + 0.4 - (f.z - 0.2))], vv(0.3 * s, 0.03, f.z + 0.1), Y, Z, 0.01));
    if (kind === 'hack_squat') {
      const bp = new THREE.Group(), pb = new Batch();
      bp.name = 'backpad';
      // In the local frame (y is the pad's length, z its front face): placeMachine rotates the pad with the torso (it used to be built in world directions and
      // rotated once more; with an upright torso it made no difference).
      pb.add(UPHOLSTERY, rbox([0.36, 0.62, 0.07], vv(), Y, Z, 0.03, 3));
      pb.add(FRAME, rbox([0.12, 0.5, 0.025], vv(0, 0, -0.05), Y, Z, 0.006));
      pb.build(bp);
      g.add(bp);
      g.add(armGroup('slide_B', 1, 0.034));
    }
  }
  if (spec.sideHandles && typeof spec.sideHandles === 'object' && spec.sideHandles.L.frame !== 'chest') {
    // Side handles where the palms are (rigid.js), along the palm's thumb axis: rubber handle, chrome caps; a post down from the handle's
    // outer end to the floor and a foot joined to the base (does not float apart from the seat or bench).
    for (const s of ['L', 'R']) {
      const h = spec.sideHandles[s], c = V(h.at), ax = V(h.axis).normalize();
      const e1 = c.clone().addScaledVector(ax, 0.065), e2 = c.clone().addScaledVector(ax, -0.065);
      b.add(RUBBER, cyl(e1, e2, 0.017, 14));
      // The post drops from the end of the handle farthest (outer) from the body; on a forward-reaching handle (leg press) from the front end: the forearm comes to it from behind.
      const out = Math.abs(ax.x) < 0.5 ? e1 : Math.abs(e1.x) > Math.abs(e2.x) ? e1 : e2;
      const cap = out.clone().addScaledVector(out === e1 ? ax : ax.clone().negate(), 0.02);
      b.add(CHROME, cyl(out, cap, 0.021, 14));
      // The post goes out to the side first (outside the legs), then down to the floor: it does not pass over / through the thighs.
      const sx = Math.sign(cap.x) || 1, outX = sx * Math.max(Math.abs(cap.x) + 0.04, 0.36);
      const elbow = vv(outX, cap.y, cap.z), foot0 = vv(outX, 0.05, cap.z);
      b.add(FRAME, capsule(cap, elbow, 0.02), capsule(elbow, foot0, 0.024));
      b.add(RUBBER, rbox([0.08, 0.016, 0.1], vv(foot0.x, 0.008, foot0.z), Y, Z, 0.005));
      b.add(FRAME, capsule(foot0, vv(0, 0.05, foot0.z), 0.02));
    }
  }
  if (kind === 'torso_rot') {
    // Seated torso rotation machine: seat and ankle roller are fixed (hips and legs stay); a beam from the post behind reaches over the head
    // with a vertical-axis bearing at its end (the axis passes through the pelvis). The moving yoke drops from the bearing to the back, behind the
    // shoulders; its two arms reach forward over the shoulders to the vertical handles held by the hands. The weight stack is behind the post.
    seat(0.42);
    const top = P('axisTop');
    const colZ = top.z - 0.62;
    const frontZ = Math.max(foot.z + 0.3, seatTop.z + 0.4);
    base(colZ - 0.45, frontZ);
    upright(b, 0, colZ, top.y + 0.04, 0.04);
    b.add(FRAME, capsule(vv(0, top.y + 0.04, colZ), vv(top.x, top.y + 0.04, top.z), 0.035));
    pivotHousing(b, top, Y, 0.1);
    weightStack(b, vv(0, 0, colZ - 0.3), yaw, STACK_H, { pin: 4 });
    b.add(CABLE_MAT, cyl(vv(0, STACK_H + 0.03, colZ - 0.3), vv(0, top.y, colZ - 0.05), 0.005, 6));
    // Ankle roller: in front of the lower end of the shins (feet behind the roller), two posts to the floor.
    const r = 0.045, c = vv(foot.x, foot.y + 0.13, foot.z + 0.042 + r + 0.012);
    b.add(UPHOLSTERY, lathe([[0, -0.2], [r - 0.012, -0.2], [r, -0.19], [r, 0.19], [r - 0.012, 0.2], [0, 0.2]], c, X, 24));
    for (const s of [-1, 1]) {
      const end = c.clone().setX(c.x + 0.25 * s);
      b.add(CHROME, cyl(c.clone().setX(c.x + 0.2 * s), end, 0.014, 10));
      b.add(FRAME, capsule(vv(end.x, 0.03, end.z), end, 0.026));
      // Lengthwise floor tube from the bottom of the post to the front base foot (passes beside the feet). The posts used to go down to a cross foot
      // under the roller: the feet stood on that foot and the soles went 4 cm into it (collision scan 2026-12-19).
      b.add(FRAME, capsule(vv(end.x, 0.03, end.z), vv(end.x, 0.03, frontZ - 0.06), 0.024));
    }
    // The yoke is built in a local frame (origin at the bearing, +z forward); every frame it rotates with the chest's horizontal direction (placeMachine).
    const yk = new THREE.Group(), yb = new Batch();
    yk.name = 'yoke';
    const low = spec.shoulderY + TORSO_YOKE_UP - top.y;
    yb.add(FRAME, capsule(vv(0, -0.04, 0), vv(0, -0.04, -TORSO_YOKE_BACK), 0.03), capsule(vv(0, -0.04, -TORSO_YOKE_BACK), vv(0, low, -TORSO_YOKE_BACK), 0.03));
    yb.add(FRAME, capsule(vv(-TORSO_YOKE_X, low, -TORSO_YOKE_BACK), vv(TORSO_YOKE_X, low, -TORSO_YOKE_BACK), 0.028));
    yb.build(yk);
    g.add(yk);
    for (const s of ['L', 'R']) g.add(armGroup(`lever_${s}`, 2, 0.022), handleMesh(`handle_${s}`));
  }
  if (kind === 't_bar' && spec.barPivot) {
    // T-bar row: landmine joint on the floor (base plate, rubber ring, horizontal pin between two cheeks); bar, plates and V-handle move.
    const pv = V(spec.barPivot);
    b.add(FRAME, lathe([[0, 0], [0.16, 0], [0.16, 0.012], [0.06, 0.02], [0, 0.022]], vv(pv.x, 0, pv.z), Y, 28));
    b.add(RUBBER, ring(vv(pv.x, 0.012, pv.z), Y, 0.155, 0.008, Math.PI * 2, 28));
    for (const s of [-1, 1]) b.add(FRAME, rbox([0.014, pv.y + 0.03, 0.08], vv(pv.x + 0.04 * s, (pv.y + 0.03) / 2 + 0.01, pv.z), Y, Z, 0.004));
    b.add(CHROME, cyl(vv(pv.x - 0.055, pv.y, pv.z), vv(pv.x + 0.055, pv.y, pv.z), 0.009, 10));
    // Bar (fixed length: pivot to palm midpoint + the plate sleeve at the front end), plates, V-handle
    g.add(armGroup('tbar', 1, 0.014, STEEL));
    const pl = new THREE.Group(), pb = new Batch();
    pl.name = 'plates';
    for (const [y, R, t] of [[0, TBAR_PLATE, 0.04], [0.045, TBAR_PLATE - 0.03, 0.03]]) { const q = plateParts(R, t, vv(0, y, 0), Y); pb.add(IRON, q.iron).add(CHROME, q.hub); }
    pb.add(CHROME, cyl(vv(0, 0.07, 0), vv(0, 0.09, 0), 0.03, 14));
    pb.build(pl);
    g.add(pl, handleMesh('handle_L'), handleMesh('handle_R'), armGroup('handle_V', 1, 0.011, CHROME));
  }
  b.build(g);
  // Moving (named) meshes are already added to the group; they should not block clicks.
  g.traverse((o) => { o.raycast = () => {}; });
  return g;
}

/** Radius of the T-bar plates and their distance from the palm midpoint to the front end (m): plates just in front of the hands, not touching the torso. */
const TBAR_PLATE = 0.16, TBAR_AHEAD = 0.27;

const SGN = { L: 1, R: -1 };
/** Torso rotation yoke: its beam is this far (m) behind the axis, this far above shoulder level, and its half length. */
const TORSO_YOKE_BACK = 0.3, TORSO_YOKE_UP = 0.12, TORSO_YOKE_X = 0.32;
const _ya = new THREE.Vector3(), _yb = new THREE.Vector3(), _yc = new THREE.Vector3(), _yq = new THREE.Quaternion(), _yi = new THREE.Quaternion();
/** The end of a leg machine arm is this far (m) to the side of the roller / pad center (roller spindle ±0.21 m). */
const LEG_LEVER_X = 0.2;
const _tq = new THREE.Quaternion();
/**
 * Rotates the rigid arm (rigidLever) at its pivot, about its axis, by the angle that makes the axis-perpendicular component of its rest end face that of `target`.
 * The arm's shape does not change; the end lands on the target's arc about the axis.
 */
function turnLever(lever, p, target) {
  const ax = lever.userData.axis, e = lever.userData.end;
  const t = _d.copy(target).sub(p);
  t.addScaledVector(ax, -t.dot(ax));
  const e0 = _tv.copy(e).addScaledVector(ax, -e.dot(ax));
  const ang = Math.atan2(_tw.crossVectors(e0, t).dot(ax), e0.dot(t));
  lever.position.copy(p);
  lever.quaternion.copy(_tq.setFromAxisAngle(ax, ang));
  lever.updateMatrix();
}
const _tv = new THREE.Vector3(), _tw = new THREE.Vector3();

/**
 * Center (world) of a leg machine's moving pad / roller: ankle roller (leg extension / curl), knee pad
 * (seated calf), top-of-foot pad (tibialis). Same place as the props.js roller. q: pad orientation (the foot's rotation for tibialis).
 * @param {string} kind
 * @param {{pos: Function, quat: Function}} J
 */
export function legPadCenter(kind, J, out, q = new THREE.Quaternion()) {
  const t = new THREE.Vector3();
  if (kind === 'tib') {
    J.pos('foot_L', out).add(J.pos('foot_R', t)).multiplyScalar(0.5);
    // The pad is on the forefoot (8–20 cm from the ankle): at 10 cm its back edge was 3.6 cm inside the shin in dorsiflexion (2026-12-19).
    return out.add(t.set(0, 0.055, 0.14).applyQuaternion(J.quat('foot_L', q)));
  }
  const j = kind === 'calf_seated' ? 'shin' : 'foot';
  J.pos(`${j}_L`, out).add(J.pos(`${j}_R`, t)).multiplyScalar(0.5);
  J.quat(kind === 'calf_seated' ? 'thigh_L' : 'shin_L', q);
  const back = kind === 'leg_ext' ? 1 : -1;
  out.add(t.set(0, kind === 'calf_seated' ? -KNEE_ROLLER_UP : 0.08, 0).applyQuaternion(q));
  // The roller rests against the leg (envelope.js rollerOffset; same place as props.js rollerAt).
  const d = t.set(0, 0, kind === 'calf_seated' ? 1 : back).applyQuaternion(q);
  return out.addScaledVector(d, rollerOffset(framesOf(J), out, d));
}
/**
 * Hip machine knee pad: beside the knee, `off` away horizontally perpendicular to the arm from pivot to knee (thigh direction) (outward for the
 * outer pad, inward for the inner pad), rotating with the arm (local z along the arm). The pad used to be 8 cm to the side in world x and always straight: when the thigh
 * opened, the pad's back corner was 5–7 cm inside the thigh (collision scan 2026-12-18). `side`: the pad's sideways direction from the knee (unit).
 */
export function kneePadPose(knee, pivot, inside, sg, off, pos, quat, side = new THREE.Vector3()) {
  const rx = knee.x - pivot.x, rz = knee.z - pivot.z, L = Math.hypot(rx, rz) || 1;
  side.set(rz / L, 0, -rx / L);
  if (side.x * sg < 0) side.negate();
  if (inside) side.negate();
  pos.copy(knee).addScaledVector(side, off).add(_kp.set(0, 0.02, 0));
  quat.setFromAxisAngle(Y, Math.atan2(rx, rz));
  return side;
}
const _kp = new THREE.Vector3();
/** End of the hip machine arm relative to the knee pad center: the pad's outer side for the outer pad, under it for the inner pad. `pad` changes; side: kneePadPose. */
export function hipPadLeverEnd(pad, inside, sg, side = new THREE.Vector3(sg, 0, 0)) {
  return inside ? pad.add(new THREE.Vector3(0, -0.12, 0)) : pad.addScaledVector(side, 0.05);
}
/** Rest end of the leg arm (relative to the pivot), from the movement's first pose: for equipment.js spec.lever.end. */
export function legLeverEnd(kind, J, pivot, side) {
  const c = legPadCenter(kind, J, new THREE.Vector3());
  return c.add(new THREE.Vector3(LEG_LEVER_X * SGN[side], 0, 0)).sub(pivot);
}
const _k = new THREE.Vector3(), _e = new THREE.Vector3(), _pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/** Points of the tube segments: the array is reused (no per-frame allocation). */
const path = (...p) => { p.forEach((v, i) => _pts[i].copy(v)); return _pts; };
/** spec vectors are converted to Vector3 once (placeMachine is called every frame). */
function cached(obj) {
  if (obj.userData.k) return obj.userData.k;
  const spec = obj.userData.spec, o = (a) => (a ? V(a) : null), pair = (m) => (m ? { L: V(m.L), R: V(m.R) } : null);
  return (obj.userData.k = {
    pivots: pair(spec.pivots), railAt: Array.isArray(spec.railAt) ? V(spec.railAt) : pair(spec.railAt), leverPivot: o(spec.leverPivot), rail: o(spec.rail), feet: o(spec.feet), pelvis: o(spec.pelvis), side: V(spec.side),
    railMid: spec.railAt && !Array.isArray(spec.railAt) ? V(spec.railAt.L).lerp(V(spec.railAt.R), 0.5) : null,
  });
}

/** Moving parts: handles to the hands, pads to the knees / shoulders, arms from the pivots to these. */
export function placeMachine(obj, J) {
  const spec = obj.userData.spec;
  const { kind } = spec;
  const K = cached(obj);
  obj.userData.grips = [];
  if (spec.pivots) {
    for (const s of ['L', 'R']) {
      const p = K.pivots[s];
      const lever = obj.getObjectByName(`lever_${s}`);
      if (kind === 'hip_ab') {
        const pad = obj.getObjectByName(`kneepad_${s}`);
        const inside = spec.pads === 'inside';
        const side = kneePadPose(J.pos(`shin_${s}`, _a), p, inside, SGN[s], spec.padOut ?? 0.08, pad.position, pad.quaternion, _e);
        // Arm: horizontal from the pivot (under the seat), rising to the pad's outer side (outer pad) or underside (inner pad). The rigid arm rotates to the knee's arc;
        // the pad is carried at the end of the arm (the knee arc is not a perfect circle about the pivot axis: the pad slides ~1–2 cm on the knee, the arm does not bend).
        const e = hipPadLeverEnd(_b.copy(pad.position), inside, SGN[s], side);
        if (lever.userData.end) {
          turnLever(lever, p, e);
          const tip = _c.copy(lever.userData.end).applyQuaternion(lever.quaternion).add(p);
          pad.position.copy(tip).sub(hipPadLeverEnd(_d.set(0, 0, 0), inside, SGN[s], side));
        } else setArm(lever, path(p, _k.set(e.x, p.y, e.z), e));
      } else {
        if (spec.lever) {
          // Rigid arm: only rotates about the pivot axis (from the rest position, by the palm's angle about the axis);
          // the handle center is in the palm (the pattern seats the palm on this arc, rigid.js).
          turnLever(lever, p, gripFrom(J, s, _b));
          const e = lever.userData.end;
          const c = _c.copy(e).applyMatrix4(lever.matrix);
          const half = _a.copy(lever.userData.handle).applyQuaternion(lever.quaternion).multiplyScalar(LEVER_GRIP - 0.01);
          obj.userData.grips.push({ side: s, a: c.clone().sub(half), b: c.clone().add(half) });
          continue;
        }
        const h = obj.getObjectByName(`handle_${s}`);
        gripFrom(J, s, h.position);
        J.quat(`hand_${s}`, h.quaternion);
        const half = _a.set(0.065, 0, 0).applyQuaternion(h.quaternion);
        obj.userData.grips.push({ side: s, a: h.position.clone().sub(half), b: h.position.clone().add(half) });
        // The arm attaches to the outer end of the handle, not through the palm.
        const end = _b.copy(h.position).addScaledVector(half, (_c.copy(h.position).sub(p).dot(half) > 0 ? -1 : 1));
        setArm(lever, path(p, end));
      }
    }
  }
  if (kind === 'torso_rot') {
    // The yoke rotates about the axis with the chest's horizontal direction; handles in the palms (vertical), arms from the beam ends over the
    // shoulders forward, to the top ends of the handles.
    const top = (K.axisTop ??= V(spec.axisTop));
    const yk = obj.getObjectByName('yoke');
    _ya.set(0, 0, 1).applyQuaternion(J.quat('chest', _yq)).setY(0);
    yk.position.copy(top);
    yk.quaternion.setFromAxisAngle(Y, Math.atan2(_ya.x, _ya.z));
    _yi.copy(yk.quaternion).invert();
    const low = spec.shoulderY + TORSO_YOKE_UP - top.y;
    for (const s of ['L', 'R']) {
      const h = obj.getObjectByName(`handle_${s}`);
      gripFrom(J, s, h.position);
      J.quat(`hand_${s}`, h.quaternion);
      const half = _a.set(0.065, 0, 0).applyQuaternion(h.quaternion);
      obj.userData.grips.push({ side: s, a: h.position.clone().sub(half), b: h.position.clone().add(half) });
      const tip = _yb.copy(h.position).addScaledVector(half, (half.y >= 0 ? 1 : -1) * (0.085 / 0.065));
      const z = _yc.copy(tip).sub(top).applyQuaternion(_yi).z;
      const end = _k.set(SGN[s] * TORSO_YOKE_X, low, -TORSO_YOKE_BACK).applyQuaternion(yk.quaternion).add(top);
      const corner = _e.set(SGN[s] * TORSO_YOKE_X, low, z).applyQuaternion(yk.quaternion).add(top);
      setArm(obj.getObjectByName(`lever_${s}`), path(end, corner, tip));
    }
  }
  if (kind === 't_bar' && spec.barPivot) {
    // The bar runs from the pivot through the palm midpoint (fixed length: rigid.js seats the palms on the arc); plates at the front end, V-handle in the hands.
    const pv = K.barPivot ??= V(spec.barPivot);
    for (const s of ['L', 'R']) {
      const h = obj.getObjectByName(`handle_${s}`);
      gripFrom(J, s, h.position);
      J.quat(`hand_${s}`, h.quaternion);
      const half = _a.set(0.065, 0, 0).applyQuaternion(h.quaternion);
      obj.userData.grips.push({ side: s, a: h.position.clone().sub(half), b: h.position.clone().add(half) });
    }
    const hl = obj.getObjectByName('handle_L').position, hr = obj.getObjectByName('handle_R').position;
    const mid = _b.addVectors(hl, hr).multiplyScalar(0.5);
    const d = _c.subVectors(mid, pv).normalize();
    const tip = _e.copy(pv).addScaledVector(d, spec.barLen + TBAR_AHEAD + 0.12);
    setArm(obj.getObjectByName('tbar'), path(pv, tip));
    const pl = obj.getObjectByName('plates');
    pl.position.copy(pv).addScaledVector(d, spec.barLen + TBAR_AHEAD);
    pl.quaternion.setFromUnitVectors(Y, d);
    setArm(obj.getObjectByName('handle_V'), path(hl, hr));
  }
  if (spec.leverPivot) {
    // Leg machine arm: rigid arm rotating about the pivot on the knee (ankle for tibialis) axis; its end is beside the roller / pad.
    const lp = K.leverPivot;
    const c = legPadCenter(kind, J, _e, _q);
    if (kind === 'tib') {
      const pad = obj.getObjectByName('tibpad');
      pad.position.copy(c);
      pad.quaternion.copy(_q);
    }
    for (const s of ['L', 'R']) {
      const sg = SGN[s];
      const lever = obj.getObjectByName(`lever_${s}`);
      const p = _k.set(lp.x * sg, lp.y, lp.z);
      if (lever.userData.end) turnLever(lever, p, _b.set(LEG_LEVER_X * sg + c.x, c.y, c.z));
      else setArm(lever, path(p, _b.set(LEG_LEVER_X * sg + c.x, c.y, c.z)));
    }
  }
  if (kind === 'leg_press') {
    const f = J.pos('foot_L', _a).add(J.pos('foot_R', _b)).multiplyScalar(0.5);
    obj.getObjectByName('carriage').position.copy(K.rail).multiplyScalar(_c.subVectors(f, K.feet).dot(K.rail));
  }
  if (kind === 'hack_squat' || kind === 'calf_frame') {
    const fwd = _c.set(0, 0, 1).applyQuaternion(J.quat('chest', _q));
    const r = K.rail;
    // The plate carrier slides on the rail with the torso (advance along the rail direction from the starting pelvis).
    obj.getObjectByName('carriage').position.copy(r).multiplyScalar(J.pos('pelvis', _d).sub(K.pelvis).dot(r));
    for (const s of ['L', 'R']) {
      const pad = obj.getObjectByName(`shoulder_${s}`);
      // The pad is above the shoulder, relative to the torso (toward the top of the chest): in the 45° leaning hack squat, world up fell behind the shoulder.
      J.pos(`upperarm_${s}`, pad.position).add(_a.set(0, 0.075, 0).applyQuaternion(J.quat('chest', _q))).addScaledVector(K.side, -SGN[s] * 0.03);
      J.quat('chest', pad.quaternion);
      // Slide arm connecting the pad to its rail: the pad's level along the rail direction.
      const at = K.railAt[s];
      const t = _d.copy(pad.position).sub(at).dot(r);
      const rp = _k.copy(at).addScaledVector(r, t);
      setArm(obj.getObjectByName(`slide_${s}`), path(rp, pad.position));
      // The handle is outside the pad and slides with it (position in the chest frame: rigid.js); attached to the pad by a short arm. The palm holds it.
      // The handle used to be put wherever the hand was every frame (a floating handle following the hand, visual review hack_squat #1).
      const grip = obj.getObjectByName(`grip_${s}`), h = spec.sideHandles?.[s];
      if (h) {
        sideHandleAt(h, J, grip.position);
        grip.quaternion.setFromUnitVectors(_e.set(1, 0, 0), sideHandleAxis(h, J, _k));
        // The link passes clear of the arm: out from the pad, down outside the arm to handle level, into the front end of the handle (the forearm comes to the handle from below).
        const back = _a.copy(grip.position).addScaledVector(_k, _k.dot(fwd) >= 0 ? 0.075 : -0.075);
        const outX = grip.position.x + SGN[s] * 0.07;
        setArm(obj.getObjectByName(`gripArm_${s}`), path(pad.position, _b.set(outX, pad.position.y, pad.position.z), _d.set(outX, back.y, back.z), back));
      } else {
        gripFrom(J, s, grip.position);
        J.quat(`hand_${s}`, grip.quaternion);
      }
    }
    const bp = obj.getObjectByName('backpad');
    if (bp) {
      // Hack squat: pad parallel to the sled (length along the rail, front face perpendicular to the rail facing forward) and against the back: its front face is
      // 11 cm behind the pelvis–neck line (rearmost point of the back ~10.5 cm). The neck–pelvis direction and the chest front used to be used;
      // when the torso leaned 45° the pad turned sideways (visual review, machine comparison B M1).
      const pf = _bpF.set(0, 0, 1).applyQuaternion(J.quat('chest', _q));
      const pu = _bpU.copy(J.pos('neck', _a)).sub(J.pos('pelvis', _b)).normalize();
      if (kind === 'hack_squat') { pu.copy(r); pf.set(0, -r.z, r.y); }
      J.pos('pelvis', bp.position).lerp(J.pos('neck', _b), 0.5).addScaledVector(pf.addScaledVector(pu, -pf.dot(pu)).normalize(), kind === 'hack_squat' ? -0.145 : -0.13);
      orient(bp, pu, pf);
      const fwd = pf;
      const rp = _k.copy(K.railMid).addScaledVector(r, _d.copy(bp.position).sub(K.railMid).dot(r));
      // The arm attaches ~2.5 cm behind the pad's back face: the front value (4 cm) made the tube go 1 mm into the back in the middle of the rep.
      setArm(obj.getObjectByName('slide_B'), path(rp, _d.copy(bp.position).addScaledVector(fwd, -0.06)));
    }
  }
}
