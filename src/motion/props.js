// Movement equipment (bar, dumbbell, bench): real dimensions, geometry merged per material + placed from the joints every frame.
// Sizes: olympic bar 2.2 m (shaft 28 mm, sleeves 50 mm / 41 cm), plate 450 mm, dumbbell handle ~15 cm, bench 43-45 cm.
import * as THREE from 'three';
import { gripFrom, GRIP_EXTENSION, ropeKnot, dumbbellRadius, PINCH_PLATE, RIM_PLATE, pinchedPlate } from './hands.js';
import { HEAD_PLATE, HEAD_GEAR, STRAP, HARNESS_DROP } from './head-gear.js';
import { createStation, createMachine, placeMachine, createRig } from './machines.js';
import { framesOf, boxSurface, padShift, envelopeDeepest, rollerOffset, KNEE_ROLLER_UP, padClear, PAD_BONES, PAD_SINK } from './envelope.js';
import { CHROME, STEEL, KNURL, FRAME, UPHOLSTERY, RUBBER, IRON, KETTLE, WOOD, BAND, LOOP_BAND, CABLE_MAT } from './gear/mat.js';
import { NORDIC_PAD } from './kit.js';
import { Batch, X, Y, Z, cyl, capsule, rbox, lathe, tube, ring, hexPrism, plateParts, put, orientQuat } from './gear/geo.js';

const vx = (x, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const AX = vx(1), AXN = vx(-1);

/** Adds parts mirrored on both sides: f(+1) and f(-1). */
const both = (f) => { f(1); f(-1); };

/** Olympic plate stack (bar / ez bar): face outward, axis x. */
function addPlate(b, x, R, t) {
  const s = Math.sign(x);
  const { iron, hub } = plateParts(R, t, vx(x), s > 0 ? AX : AXN);
  b.add(IRON, iron).add(CHROME, hub);
}
/** Spring lock collar: black body, chrome screw. */
function addCollar(b, x0, x1) {
  const s = Math.sign(x0), a = vx(x0), d = x1 - x0;
  b.add(FRAME, lathe([[0.0258, 0], [0.038, 0], [0.041, 0.004], [0.041, Math.abs(d) - 0.004], [0.038, Math.abs(d)], [0.0258, Math.abs(d)]], a, s > 0 ? AX : AXN, 20));
  b.add(CHROME, cyl(vx((x0 + x1) / 2, 0.036, 0), vx((x0 + x1) / 2, 0.052, 0), 0.008, 8));
}

function barbell() {
  const g = new THREE.Group(), b = new Batch();
  // Shaft: ±0.655 m of straight steel; knurl bands (rough) and power rings.
  b.add(CHROME, cyl(vx(-0.655), vx(0.655), 0.014, 16));
  both((s) => {
    b.add(KNURL, cyl(vx(s * 0.12), vx(s * 0.4), 0.01425, 16), cyl(vx(s * 0.44), vx(s * 0.585), 0.01425, 16));
    b.add(CHROME, cyl(vx(s * 0.405), vx(s * 0.435), 0.0155, 16));
    // Sleeve: shoulder flange + 50 mm sleeve (total 2.2 m: 0.655 + 0.445)
    b.add(STEEL, lathe([[0, 0], [0.031, 0], [0.031, 0.012], [0.0255, 0.017], [0.0255, 0.435], [0.0235, 0.445], [0, 0.445]], vx(s * 0.655), s > 0 ? AX : AXN, 20));
    addPlate(b, s * 0.723, 0.225, 0.046);
    addPlate(b, s * 0.76, 0.2, 0.028);
    addCollar(b, s * 0.776, s * 0.808);
  });
  return b.build(g);
}

/** Dumbbell: chrome handle + knurled middle band, hex cast heads (sized by weight). */
function dumbbell(spec) {
  const g = new THREE.Group(), b = new Batch();
  const kg = spec?.kg ?? 12;
  const R = dumbbellRadius(kg), t = 0.07;
  b.add(CHROME, cyl(vx(-0.16), vx(0.16), 0.0155, 14));
  b.add(KNURL, cyl(vx(-0.055), vx(0.055), 0.0158, 14));
  // spec.end: loaded at one end (weight on the thumb side only; right hand thumb -x): radial deviation, pronation / supination.
  const thumb = spec?.attach === 'hand_R' ? -1 : 1;
  both((s) => {
    if (spec?.end && s !== thumb) return;
    const c = vx(s * (0.08 + t / 2));
    b.add(IRON, hexPrism(c, AX, R, t, 0.006));
    b.add(CHROME, cyl(vx(s * 0.078), vx(s * 0.085), 0.026, 16), cyl(vx(s * (0.08 + t)), vx(s * (0.08 + t + 0.012)), 0.022, 16));
  });
  return b.build(g);
}

/** Handle: slanted bar on each side, standing on its base. */
function kettlebell() {
  const g = new THREE.Group(), b = new Batch();
  // Bell: sphere + flat bottom (center y=-0.19, radius 0.1), bottom y=-0.27.
  const prof = [[0, -0.27], [0.06, -0.27]];
  const phi0 = Math.acos(-0.8);
  for (let i = 0; i <= 14; i++) { const p = phi0 * (1 - i / 14); prof.push([0.1 * Math.sin(p), -0.19 + 0.1 * Math.cos(p)]); }
  b.add(KETTLE, lathe(prof, vx(0), Y, 32));
  // Handle: top at y=0 (the hand holds there), ends sunk into the bell; window = between bell and handle.
  const pts = [];
  for (let i = 0; i <= 18; i++) { const a = (Math.PI * i) / 18; pts.push(vx(-0.075 * Math.cos(a), -0.125 + 0.125 * Math.pow(Math.sin(a), 0.5), 0)); }
  b.add(KETTLE, tube(pts, 0.0135, 36, 10));
  return b.build(g);
}

/** Disc: axis is local z (face forward). 450 mm, 50 mm; for neck movements (head equipment) 5 kg, 260 mm, 30 mm. */
function plate(spec = {}) {
  const g = new THREE.Group(), b = new Batch();
  const P = spec.attach === 'head' ? HEAD_PLATE : spec.attach === 'hands' ? RIM_PLATE : PINCH_PLATE;
  const { iron, hub } = plateParts(P.r, P.t, vx(0), Z);
  b.add(IRON, iron).add(CHROME, hub);
  return b.build(g);
}

/** EZ bar with zigzag grips: 1.2 m; bends in the horizontal plane (z), deviating at most 1 cm from the grip line. */
function ezBar() {
  const g = new THREE.Group(), b = new Batch();
  const a = 0.01;
  const zig = [[-0.45, 0], [-0.3, 0], [-0.22, a], [-0.12, -a], [-0.05, 0], [0.05, 0], [0.12, -a], [0.22, a], [0.3, 0], [0.45, 0]];
  b.add(CHROME, tube(zig.map(([x, z]) => vx(x, 0, z)), 0.0135, 90, 10));
  both((s) => {
    b.add(KNURL, tube(zig.filter(([x]) => x * s >= 0.12 && x * s <= 0.3).map(([x, z]) => vx(x, 0, z)).sort((p, q) => p.x - q.x), 0.0142, 24, 10));
    b.add(STEEL, lathe([[0, 0], [0.0195, 0], [0.0125, 0.01], [0.0125, 0.15], [0, 0.15]], vx(s * 0.45), s > 0 ? AX : AXN, 14));
    addPlateSmall(b, s * 0.48, 0.13, 0.026);
    b.add(FRAME, lathe([[0.0125, 0], [0.026, 0], [0.026, 0.024], [0.0125, 0.024]], vx(s * 0.5), s > 0 ? AX : AXN, 14));
  });
  return b.build(g);
}
function addPlateSmall(b, x, R, t) {
  const s = Math.sign(x);
  b.add(IRON, lathe([[0.013, -t / 2], [R - 0.004, -t / 2], [R, -t / 2 + 0.004], [R, t / 2 - 0.004], [R - 0.004, t / 2], [0.013, t / 2], [0.013, -t / 2]], vx(x), s > 0 ? AX : AXN, 36));
}

/** Flat bench top (seat): upholstered pad + steel carrier + single-leg base; height set every frame. */
function bench() {
  const g = new THREE.Group();
  const top = new THREE.Group(), post = new THREE.Group(), foot = new THREE.Group();
  top.name = 'top'; post.name = 'post'; foot.name = 'foot';
  const bt = new Batch();
  bt.add(UPHOLSTERY, rbox([0.3, 0.07, 0.42], vx(0, 0.035, 0), Y, Z, 0.022, 3));
  bt.add(FRAME, rbox([0.24, 0.012, 0.34], vx(0, -0.004, 0), Y, Z, 0.004));
  bt.build(top);
  // Post: unit height (y is scaled), lower part on the floor.
  new Batch().add(FRAME, put(new THREE.BoxGeometry(0.06, 1, 0.06), vx(0, 0.5, 0))).build(post);
  const bf = new Batch();
  bf.add(FRAME, rbox([0.06, 0.035, 0.56], vx(0, 0.0175, 0), Y, Z, 0.01), rbox([0.4, 0.035, 0.06], vx(0, 0.0175, 0), Y, Z, 0.01));
  both((s) => bf.add(RUBBER, rbox([0.05, 0.012, 0.07], vx(0.2 * s, 0.006, 0), Y, Z, 0.004), rbox([0.07, 0.012, 0.05], vx(0, 0.006, 0.28 * s), Y, Z, 0.004)));
  bf.build(foot);
  g.add(top, post, foot);
  return g;
}

/** Lying bench pad: rounded upholstery, steel tray; single leg + base. spec.legHold: decline bench (see legHold). */
function pad(spec = {}) {
  const g = new THREE.Group();
  const top = new THREE.Group(), post = new THREE.Group(), foot = new THREE.Group();
  top.name = 'pad'; post.name = 'post'; foot.name = 'foot';
  // Contact face is local +y = +0.03 (same as the earlier placement); the body thickens downward.
  const bt = new Batch();
  bt.add(UPHOLSTERY, rbox([0.3, 0.08, 1.15], vx(0, -0.01, 0), Y, Z, 0.025, 3));
  bt.add(FRAME, rbox([0.2, 0.012, 1.0], vx(0, -0.056, 0), Y, Z, 0.004));
  bt.build(top);
  // Upholstery box (local; for tests and collision checks): size and center.
  top.userData.box = { size: [0.3, 0.08, 1.15], center: [0, -0.01, 0] };
  new Batch().add(FRAME, put(new THREE.BoxGeometry(0.06, 1, 0.06), vx(0, 0.5, 0))).build(post);
  const bf = new Batch();
  bf.add(FRAME, rbox([0.5, 0.035, 0.06], vx(0, 0.0175, 0), Y, Z, 0.01));
  both((s) => bf.add(RUBBER, rbox([0.07, 0.012, 0.05], vx(0.22 * s, 0.006, 0), Y, Z, 0.004)));
  bf.build(foot);
  g.add(top, post, foot);
  if (spec.legHold) legHold(g);
  if (spec.seat) inclineSeat(g);
  if (!spec.legHold && !spec.seat) hipSeat(g);
  return g;
}

/**
 * With the hips flexed (leg press, inclined bench: thigh > 45° from the torso axis) the back pad ends 5 cm past the hips and an angled
 * seat pad goes under the hips / thighs along the thigh (drops to the floor on its own post). Stays hidden with straight hips.
 */
function hipSeat(g) {
  const seat = new THREE.Group();
  seat.name = 'hipSeat';
  // Unit length (z), contact face local y = 0.
  new Batch().add(UPHOLSTERY, rbox([0.34, 0.08, 1], vx(0, -0.04, 0.5), Y, Z, 0.025, 3)).add(FRAME, rbox([0.22, 0.012, 0.9], vx(0, -0.086, 0.5), Y, Z, 0.004)).build(seat);
  seat.userData.box = { size: [0.34, 0.08, 1], center: [0, -0.04, 0.5] };
  const post = frameTube('hipSeatPost', 0.03);
  seat.visible = false;
  post.visible = false;
  g.add(seat, post);
}

/** If the thigh bends more than this (degrees) from the torso axis the seat pad is used. */
const HIP_SEAT_FLEX = 45;

/**
 * Seat of the inclined bench (chest-supported movements: spec.seat): low, narrow upholstery between the legs at the lower end of the back pad;
 * it has its own post and base, a floor beam joins the two posts. Real size; position set every frame.
 */
function inclineSeat(g) {
  const seat = new THREE.Group();
  seat.name = 'seat';
  // Contact face local y = 0.
  new Batch().add(UPHOLSTERY, rbox([0.22, 0.08, 0.32], vx(0, -0.04, 0), Y, Z, 0.025, 3)).add(FRAME, rbox([0.16, 0.012, 0.26], vx(0, -0.086, 0), Y, Z, 0.004)).build(seat);
  seat.userData.box = { size: [0.22, 0.08, 0.32], center: [0, -0.04, 0] };
  const tube = (name, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 12), FRAME);
    m.name = name;
    return m;
  };
  // spine: the body of the adjustable bench; runs from the lower end of the back pad to the front of the seat (pad and seat become one piece).
  g.add(seat, tube('seatPost', 0.03), tube('rail', 0.025), tube('spine', 0.03));
}

/**
 * High end of the decline bench: thigh pad (rises from the hips to the knees, knees bend down over its end), a front leg from the knee end of the pad
 * to the floor and an arm from this leg to the ankle roller (the roller does not float). Parts are unit length; stretched
 * from the joints every frame (placeProp 'under').
 */
function legHold(g) {
  const seat = new THREE.Group();
  seat.name = 'seat';
  // Unit length (z), contact face local y = 0; pad below.
  new Batch().add(UPHOLSTERY, rbox([0.28, 0.08, 1], vx(0, -0.04, 0.5), Y, Z, 0.025, 3)).add(FRAME, rbox([0.18, 0.012, 0.9], vx(0, -0.086, 0.5), Y, Z, 0.004)).build(seat);
  seat.userData.box = { size: [0.28, 0.08, 1], center: [0, -0.04, 0.5] };
  const tube = (name, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 12), FRAME);
    m.name = name;
    return m;
  };
  // leg: front leg (from the end of the thigh pad to the floor), arm: from the front leg to the roller spindle, brace: from under the pad to the front leg.
  const foot2 = new THREE.Group();
  foot2.name = 'foot2';
  const bf = new Batch();
  bf.add(FRAME, rbox([0.5, 0.035, 0.06], vx(0, 0.0175, 0), Y, Z, 0.01));
  both((s) => bf.add(RUBBER, rbox([0.07, 0.012, 0.05], vx(0.22 * s, 0.006, 0), Y, Z, 0.004)));
  bf.build(foot2);
  g.add(seat, tube('leg', 0.03), tube('arm', 0.022), tube('brace', 0.022), foot2);
}

/** Thickness (m) by which the non-slip rubber on the plyo / step box exceeds the box height: the stepping face is at h + CRATE_RUBBER. */
export const CRATE_RUBBER = 0.006;
/** Plyo / step box: real size (not scaled), rounded wood, non-slip rubber top, side hand slots. */
function crate(spec) {
  const [w, h, d] = spec.size ?? [0.4, 0.4, 0.4];
  const g = new THREE.Group(), b = new Batch();
  const r = Math.min(0.02, h / 3, w / 6, d / 6);
  if (spec.variant === 'bench') {
    // Bench: black steel body + upholstered pad (hand / knee / back support); not a plyo box.
    const t = Math.min(0.07, h * 0.4);
    b.add(FRAME, rbox([w * 0.92, h - t, d * 0.9], vx(0, (h - t) / 2, 0), Y, Z, 0.01, 2));
    b.add(UPHOLSTERY, rbox([w, t, d], vx(0, h - t / 2, 0), Y, Z, Math.min(0.025, t / 2.2), 3));
    b.build(g);
    g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    return g;
  }
  if (spec.variant === 'open_bench') {
    // Flat bench, open underneath: the pad sits on a frame with legs at both ends (long along local z). In the Copenhagen the lower leg passes under
    // the pad; it used to be a solid box and the lower shin was 3.7 cm inside it (collision scan 2026-12-18).
    const t = Math.min(0.07, h * 0.4), legZ = d / 2 - 0.05;
    b.add(UPHOLSTERY, rbox([w, t, d], vx(0, h - t / 2, 0), Y, Z, Math.min(0.025, t / 2.2), 3));
    b.add(FRAME, rbox([w * 0.6, 0.012, d * 0.92], vx(0, h - t - 0.006, 0), Y, Z, 0.004));
    both((s) => b.add(FRAME, rbox([0.05, h - t, 0.05], vx(0, (h - t) / 2, s * legZ), Y, Z, 0.01), rbox([w * 1.4, 0.035, 0.06], vx(0, 0.0175, s * legZ), Y, Z, 0.01)));
    b.build(g);
    g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    return g;
  }
  b.add(WOOD, rbox([w, h, d], vx(0, h / 2, 0), Y, Z, r, 2));
  b.add(RUBBER, rbox([w * 0.96, 0.008, d * 0.96], vx(0, h + CRATE_RUBBER - 0.004, 0), Y, Z, 0.003));
  if (h >= 0.3 && w >= 0.35) both((s) => b.add(FRAME, rbox([Math.min(0.16, w * 0.4), 0.05, 0.01], vx(0, h * 0.72, s * (d / 2 + 0.0005)), Y, Z, 0.004)));
  b.build(g);
  g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
  return g;
}

/** Hip pad of the hyperextension bench: spec.tilt is the angle of the pad face from vertical (degrees; parallel to the front of the thighs, ~42°
 *  on a 45° bench), center (pos.x, padY − 4 cm, pos.z). Returns { size [width, thickness (up), length (fw)], M, up (pad face), fw (up along
 *  the pad) }. */
export function hyperBox(spec) {
  const [px, , pz] = spec.pos, padY = spec.padY ?? 0.82;
  const t = ((spec.tilt ?? 25.5) * Math.PI) / 180;
  const up = vx(0, Math.cos(t), -Math.sin(t)), fw = vx(0, Math.sin(t), Math.cos(t));
  const mid = vx(px, padY - 0.04, pz), size = [0.34, 0.09, 0.44];
  return { size, mid, up, fw, M: new THREE.Matrix4().compose(mid, orientQuat(up, fw), _s1) };
}

/**
 * Hyperextension (Roman chair) bench, 45°: two-sided front and rear feet on the floor, two rails rising between them, hip pad (tilted forward),
 * posts carrying the ankle rollers. spec: pos [x,0,z] under the pad, padY pad height, ankle [z,y] ankle roller position.
 * Built in world coordinates (group at the origin).
 */
function hyperBench(spec) {
  const g = new THREE.Group(), b = new Batch();
  const [px, , pz] = spec.pos, padY = spec.padY ?? 0.82, [az, ay] = spec.ankle ?? [pz - 0.75, 0.37];
  const { size, mid, up, fw } = hyperBox(spec);
  b.add(UPHOLSTERY, rbox(size, mid, up, fw, 0.03, 3));
  b.add(FRAME, rbox([0.2, 0.012, 0.3], vx(px, padY - 0.1, pz), up, fw, 0.004));
  // Length ~1.27 m (Titan 1.25 m, Body-Solid 1.35 m; used to be 0.95 m): rear foot behind the foot plate, front foot in front of the pad.
  const rearZ = az - 0.33, frontZ = pz + 0.42;
  const railY = (z) => 0.05 + ((z - rearZ) / (pz - rearZ)) * (padY - 0.14 - 0.05);
  // Rails run outside the feet (x ±0.26): at ±0.19 the rail went through the feet at foot plate level (2.2 cm, collision
  // scan 2026-12-19).
  const RAIL = 0.26;
  both((s) => {
    const x = px + RAIL * s;
    b.add(FRAME, capsule(vx(x, 0.04, rearZ), vx(x, railY(pz), pz), 0.022), capsule(vx(x, 0.04, frontZ), vx(x, padY - 0.12, pz + 0.04), 0.022));
    // post carrying the ankle roller: from the rail up to roller height
    b.add(FRAME, capsule(vx(x + 0.02 * s, railY(az), az), vx(x + 0.02 * s, ay + 0.02, az), 0.018));
  });
  b.add(FRAME, capsule(vx(px - 0.3, 0.025, rearZ), vx(px + 0.3, 0.025, rearZ), 0.022), capsule(vx(px - 0.3, 0.025, frontZ), vx(px + 0.3, 0.025, frontZ), 0.022));
  b.add(FRAME, capsule(vx(px - RAIL, padY - 0.13, pz + 0.04), vx(px + RAIL, padY - 0.13, pz + 0.04), 0.02));
  both((s) => b.add(RUBBER, rbox([0.07, 0.014, 0.05], vx(px + 0.3 * s, 0.005, frontZ), Y, Z, 0.004), rbox([0.07, 0.014, 0.05], vx(px + 0.3 * s, 0.005, rearZ), Y, Z, 0.004)));
  if (spec.footPlate) {
    // Foot plate (0.46 × 0.34 m, Titan 45 × 34 cm): under the soles, rubber face toward the feet; arms on both sides down to the rails.
    const n = vx(...spec.footPlate.normal).normalize(), along = vx(1, 0, 0).cross(n).normalize();
    const c = vx(...spec.footPlate.point).addScaledVector(along, 0.03);
    b.add(FRAME, rbox([0.46, 0.02, 0.34], c.clone().addScaledVector(n, -0.014), n, along, 0.006));
    b.add(RUBBER, rbox([0.42, 0.004, 0.3], c.clone().addScaledVector(n, -0.002), n, along, 0.002));
    both((s) => {
      const x = px + RAIL * s, lo = c.clone().addScaledVector(n, -0.03).addScaledVector(along, -0.1).setX(x);
      const zr = Math.min(Math.max(lo.z, rearZ), pz);
      b.add(FRAME, capsule(lo, vx(x, railY(zr), zr), 0.018));
    });
  }
  return b.build(g);
}

/**
 * Box of the preacher pad: spec.a armpit end, spec.b elbow end (world; the line of the arm joints). The pad is under the arms,
 * parallel to the arm line; its top face is 3 cm below the line and it extends from 2 cm behind the armpit end to 8 cm past the elbow.
 * Returns { size [width, thickness (n), length (dir)], M local→world, n pad face (toward the arms), dir from armpit to elbow }.
 */
export function preacherBox(spec) {
  const a = vx(...spec.a), e = vx(...spec.b);
  const dir = e.clone().sub(a);
  const len = dir.length() + 0.1;
  dir.normalize();
  const n = Y.clone().addScaledVector(dir, -dir.dot(Y)).normalize();
  const mid = a.clone().add(e).multiplyScalar(0.5).addScaledVector(dir, 0.03).addScaledVector(n, -0.065);
  // The pad carries both elbows (elbows x ±0.25; commercial preacher pads 0.58–0.66 m; used to be 0.36 m with the elbows outside —
  // visual review, machine comparison M1).
  const size = [0.62, 0.07, len];
  return { size, mid, n, dir, M: new THREE.Matrix4().compose(mid, orientQuat(n, dir), _s1) };
}

/**
 * Preacher (Scott) bench: inclined pad the upper arms lie on + single center post and floor base (preacherBox). In world coordinates
 * (group at the origin).
 */
function preacherPad(spec) {
  const g = new THREE.Group(), b = new Batch();
  const e = vx(...spec.b);
  const { size, mid, n, dir } = preacherBox(spec), len = size[2];
  b.add(UPHOLSTERY, rbox(size, mid, n, dir, 0.03, 3));
  b.add(FRAME, rbox([0.3, 0.012, len * 0.8], mid.clone().addScaledVector(n, -0.04), n, dir, 0.004));
  // post: from the lower end of the pad to the floor; base cross tube
  // spec.baseZ: the base tube is in front of the toes (equipment.js seatFixedPads); a lengthwise floor tube from the foot of the post to it.
  const foot = vx(e.x, 0.03, spec.baseZ ?? e.z - 0.05), top = mid.clone().addScaledVector(n, -0.05).addScaledVector(dir, len * 0.3);
  b.add(FRAME, capsule(vx(top.x, 0.04, top.z), top, 0.03), capsule(vx(e.x - 0.3, 0.025, foot.z), vx(e.x + 0.3, 0.025, foot.z), 0.024));
  if (Math.abs(foot.z - top.z) > 0.03) b.add(FRAME, capsule(vx(top.x, 0.025, top.z), vx(top.x, 0.025, foot.z), 0.024));
  return b.build(g);
}

/** Pad boxes of fixed equipment (preacher, hyperextension): a list of { size, M }; the body rests on these (equipment.js seatFixedPads). */
export function fixedPadBoxes(spec) {
  if (spec.type === 'preacher') return [preacherBox(spec)];
  if (spec.type === 'hyper') return [hyperBox(spec)];
  return [];
}

/** Foot platform (leg press foot plate): real size, ribbed non-slip rubber. Surface is local +y. Matte black painted steel (used to be
 *  brushed steel: the large flat face reflected light and glared white, visual review, machine comparison M3). */
function footPlate() {
  const g = new THREE.Group(), b = new Batch();
  b.add(FRAME, rbox([0.7, 0.028, 0.45], vx(0, 0, 0), Y, Z, 0.008));
  for (let i = -4; i <= 4; i++) b.add(RUBBER, rbox([0.64, 0.006, 0.026], vx(0, 0.016, i * 0.045), Y, Z, 0.002));
  b.add(FRAME, rbox([0.7, 0.03, 0.03], vx(0, -0.012, -0.21), Y, Z, 0.008));
  return b.build(g);
}

/**
 * Cable row foot plate: inclined non-slip plate standing on the floor (fixed in the world; pull.js footPlateUnder). spec.pos is the surface center, spec.normal
 * the direction the surface faces (toward the feet), spec.size [width, length]. Two posts behind the plate go down to the floor, a cross base beam there.
 */
function footPlateStand(spec) {
  const g = new THREE.Group(), b = new Batch();
  const n = vx(...spec.normal).normalize(), along = vx(1, 0, 0).cross(n).normalize();
  const [w, h] = spec.size ?? [0.6, 0.4];
  const c = vx(...spec.pos).addScaledVector(n, -0.016); // rib tops on the surface
  // Full-face plate (matte black steel + rubber cover with ribs); it used to be spaced rods on brushed steel: it looked
  // like a grill (visual review, machine comparison C M2).
  b.add(FRAME, rbox([w, 0.028, h], c, n, along, 0.008));
  b.add(RUBBER, rbox([w - 0.04, 0.004, h - 0.04], c.clone().addScaledVector(n, 0.014), n, along, 0.002));
  for (let i = -3; i <= 3; i++) b.add(RUBBER, rbox([w - 0.06, 0.006, 0.026], c.clone().addScaledVector(n, 0.016).addScaledVector(along, (i * h) / 8), n, along, 0.002));
  const back = c.clone().addScaledVector(n, -0.04);
  for (const s of [-1, 1]) {
    const lo = back.clone().addScaledVector(along, -h * 0.4).add(vx(s * (w / 2 - 0.05)));
    const hi = back.clone().addScaledVector(along, h * 0.3).add(vx(s * (w / 2 - 0.05)));
    b.add(FRAME, capsule(lo, lo.clone().setY(0.025), 0.022), capsule(hi, hi.clone().setY(0.025).addScaledVector(n.clone().setY(0).normalize(), -0.12), 0.02));
  }
  const fz = back.clone().addScaledVector(along, -h * 0.4).z;
  b.add(FRAME, capsule(vx(-w / 2 + 0.03, 0.025, fz), vx(w / 2 - 0.03, 0.025, fz), 0.024));
  return b.build(g);
}

/** Ab wheel: rubber wheel + chrome hub, foam grips, steel axle (x). Placed below the hands so the wheel touches the floor. */
function abWheel() {
  const g = new THREE.Group(), b = new Batch();
  b.add(RUBBER, lathe([[0.045, -0.026], [0.074, -0.026], [0.09, -0.017], [0.09, 0.017], [0.074, 0.026], [0.045, 0.026], [0.045, -0.026]], vx(0), AX, 32));
  b.add(CHROME, lathe([[0, -0.029], [0.05, -0.029], [0.05, 0.029], [0, 0.029]], vx(0), AX, 20));
  b.add(STEEL, cyl(vx(-0.28), vx(0.28), 0.0095, 12));
  both((s) => {
    b.add(RUBBER, cyl(vx(s * 0.14), vx(s * 0.265), 0.0215, 14));
    b.add(CHROME, cyl(vx(s * 0.265), vx(s * 0.28), 0.0235, 14), cyl(vx(s * 0.034), vx(s * 0.045), 0.027, 14));
  });
  return b.build(g);
}

/** Machine roller (ankle / knee pad): rubber-covered foam cylinder + steel spindle, along x. */
function padRoller() {
  const g = new THREE.Group(), b = new Batch();
  b.add(UPHOLSTERY, lathe([[0, -0.15], [0.036, -0.15], [0.042, -0.142], [0.042, 0.142], [0.036, 0.15], [0, 0.15]], vx(0), AX, 24));
  b.add(CHROME, cyl(vx(-0.21), vx(0.21), 0.011, 12));
  both((s) => b.add(STEEL, cyl(vx(s * 0.15), vx(s * 0.165), 0.02, 14), cyl(vx(s * 0.2), vx(s * 0.215), 0.017, 14)));
  return b.build(g);
}

/** Unit length (y) steel tube: stretched between two points every frame (stretch). */
function frameTube(name, r, mat = FRAME) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 12), mat);
  m.name = name;
  return m;
}

/**
 * Nordic hamstring station (roller spec.variant 'nordic'): the roller holding the heels is joined to a floor base behind the feet by two short posts;
 * two rails run from the base to the knees, with a low knee pad under the knees. The group origin is the roller axis
 * (unrotated); post / rail / pad are stretched locally every frame.
 */
function nordicRoller() {
  const g = padRoller();
  const base = new THREE.Group(), knee = new THREE.Group();
  base.name = 'base'; knee.name = 'kneePad';
  const bb = new Batch();
  bb.add(FRAME, rbox([0.5, 0.035, 0.08], vx(0, 0.0175, 0), Y, Z, 0.01));
  both((s) => bb.add(RUBBER, rbox([0.07, 0.012, 0.09], vx(0.24 * s, 0.006, 0), Y, Z, 0.004)));
  bb.build(base);
  // Knee pad: NORDIC_PAD (2.5 cm) upholstery, seated on the floor; knees on it (kit.js onKnees).
  new Batch().add(UPHOLSTERY, rbox([0.46, NORDIC_PAD, 0.34], vx(0, NORDIC_PAD / 2, 0), Y, Z, 0.01, 2)).build(knee);
  g.add(base, knee, frameTube('post_L', 0.02), frameTube('post_R', 0.02), frameTube('rail_L', 0.018), frameTube('rail_R', 0.018));
  return g;
}

function placeNordic(obj, J) {
  const R = obj.position;
  obj.quaternion.identity();
  const floor = -R.y;
  const knee = J.pos('shin_L', new THREE.Vector3()).add(J.pos('shin_R', new THREE.Vector3())).multiplyScalar(0.5).sub(R);
  obj.getObjectByName('base').position.set(0, floor, 0);
  obj.getObjectByName('kneePad').position.set(knee.x, floor, knee.z);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    stretch(obj.getObjectByName(`post_${s}`), vx(0.205 * k, floor + 0.03, 0), vx(0.205 * k, 0, 0));
    stretch(obj.getObjectByName(`rail_${s}`), vx(0.2 * k, floor + 0.018, 0), vx(0.2 * k, floor + 0.018, knee.z));
  }
}

/** Floor mat (spec.type 'mat'): 1.8 × 0.6 m, 1 cm rubber; long side along z. */
function floorMat() {
  const g = new THREE.Group();
  new Batch().add(RUBBER, rbox([0.6, 0.01, 1.8], vx(0, 0.005, 0), Y, Z, 0.004)).build(g);
  return g;
}

/**
 * Floor mat placement: at spec.pos [x, z] (+ spec.yaw degrees) if given; otherwise at the projection of the pelvis in the first placement,
 * long side parallel to the horizontal projection of the pelvis→neck direction (z if the body is standing). The first position is stored: the mat does not move during the rep.
 */
function placeMat(obj, J) {
  const spec = obj.userData.spec;
  if (!obj.userData.matAt) {
    let x, z, yaw;
    if (spec.pos) [x, z] = spec.pos;
    else ({ x, z } = J.pos('pelvis', new THREE.Vector3()));
    if (spec.yaw !== undefined) yaw = spec.yaw * (Math.PI / 180);
    else {
      const d = J.pos('neck', new THREE.Vector3()).sub(J.pos('pelvis', new THREE.Vector3())).setY(0);
      yaw = d.lengthSq() > 0.01 ? Math.atan2(d.x, d.z) : 0;
    }
    obj.userData.matAt = { x, z, yaw };
  }
  const { x, z, yaw } = obj.userData.matAt;
  obj.position.set(x, 0, z);
  obj.quaternion.setFromAxisAngle(Y, yaw);
}

/** Number of segments of the jump rope (each a stretched thin cylinder). */
const ROPE_SEGS = 28;
/**
 * Jump rope: a handle in each hand (on the palm's thumb–little finger axis) and a rope loop from the handles. The loop rotates about the side axis
 * between the two handles; its angle comes from the circular motion of the wrists (placement in placeRope).
 */
function jumpRope() {
  const g = new THREE.Group();
  for (const s of ['L', 'R']) {
    const h = new THREE.Group(), b = new Batch();
    h.name = `handle_${s}`;
    b.add(WOOD, cyl(vx(-0.07), vx(0.07), 0.014, 12)).add(RUBBER, cyl(vx(-0.075), vx(-0.07), 0.016, 12), cyl(vx(0.07), vx(0.075), 0.016, 12));
    b.build(h);
    g.add(h);
  }
  const geo = new THREE.CylinderGeometry(0.0045, 0.0045, 1, 6);
  for (let i = 0; i < ROPE_SEGS; i++) {
    const m = new THREE.Mesh(geo, CABLE_MAT);
    m.name = `seg_${i}`;
    g.add(m);
  }
  return g;
}

const _rq = new THREE.Quaternion();
const ROPE_LOOP = 1.15;
/**
 * Rope loop angle: the tilt of the wrist's (hand relative to forearm; grip extension removed) finger direction in the forearm frame,
 * ψ = atan2(z, x) (x mirrored on the right hand). The pattern turns the wrists [30,0,0] → [0,0,30] → [-30,0,0] → [0,0,-30]: ψ = -90 → 0 → 90 → 180.
 * Loop direction θ = ψ + 90°: 0 overhead, 90 in front, 180 under the feet, 270 behind (one turn per jump; underneath while airborne).
 */
export function ropeAngle(J) {
  let sx = 0, sz = 0;
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const q = J.quat(`forearm_${s}`, new THREE.Quaternion()).invert().multiply(J.quat(`hand_${s}`, _rq));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(X, -GRIP_EXTENSION * (Math.PI / 180)));
    const d = vx(0, -1, 0).applyQuaternion(q);
    sx += d.x * k; sz += d.z;
  }
  return Math.atan2(sz, sx) + Math.PI / 2;
}

/**
 * Straight piece (m) of the rope leaving the handle end: [along the handle, outward (on the line of the two hands)]. The loop starts at these points. With 12 cm
 * of outward offset the rope went 1.3 cm into the forearm while coming up from behind (in a fine phase scan at 15 cm, 1.1 cm into the feet).
 */
const ROPE_LEAD = [0.05, 0.18];
function placeRope(obj, J, palm) {
  const ends = {}, tips = {};
  obj.userData.grips = [];
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const h = obj.getObjectByName(`handle_${s}`);
    palm(s, h.position);
    J.quat(`hand_${s}`, h.quaternion);
    const ax = vx(1, 0, 0).applyQuaternion(h.quaternion);
    // The rope leaves the little finger end of the handle (local -x on the left hand, +x on the right), extends ROPE_LEAD along the handle and outward, and the loop starts there.
    // The loop used to start at the handle end: with the rope behind, the first segments went back 1.6–2.5 cm into the forearm (collision
    // scan 2026-12-19). In reality the rope leaves the bearing at the handle end along the handle axis, then curves.
    tips[s] = h.position.clone().addScaledVector(ax, -0.075 * k);
    ends[s] = tips[s].clone().addScaledVector(ax, -ROPE_LEAD[0] * k);
    obj.userData.grips.push({ side: s, a: h.position.clone().addScaledVector(ax, -0.07), b: h.position.clone().addScaledVector(ax, 0.07) });
  }
  // ... and opens outward (along the line of the hands): the loop passes outside the forearm.
  const out = tips.L.clone().sub(tips.R).normalize();
  ends.L.addScaledVector(out, ROPE_LEAD[1]); ends.R.addScaledVector(out, -ROPE_LEAD[1]);
  const c = ends.L.clone().add(ends.R).multiplyScalar(0.5);
  const lat = ends.L.clone().sub(ends.R);
  const half = lat.length() / 2;
  lat.normalize();
  const fwd = vx(0, 0, 1).applyQuaternion(J.quat('pelvis', _rq)).setY(0);
  if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1);
  fwd.addScaledVector(lat, -fwd.dot(lat)).normalize();
  const up = new THREE.Vector3().crossVectors(fwd, lat).normalize();
  if (up.y < 0) up.negate();
  const th = ropeAngle(J);
  const d = up.clone().multiplyScalar(Math.cos(th)).addScaledVector(fwd, Math.sin(th));
  // Loop depth: 1.15 m above / at the sides (2.7 m rope, 1.75 m height); going down, only so much that it does not touch the floor (hand
  // height - 1 cm). Used to be 1 m: with elbows bent and hands slightly above the hips, the rope could not pass under the airborne feet.
  const R = d.y < 0 ? Math.min(ROPE_LOOP, (c.y - 0.01) / Math.max(1e-3, -d.y)) : ROPE_LOOP;
  // Side width: the hands at the ends, opening to 0.42 m toward the middle (the rope passes outside the legs), meeting in the middle at the bottom.
  const wide = Math.max(half, 0.42);
  const P = (u) => {
    const phi = Math.PI * u;
    const x = Math.cos(phi) * (half + (wide - half) * Math.sin(phi));
    return c.clone().addScaledVector(lat, x).addScaledVector(d, R * Math.sin(phi));
  };
  // The first and last segments go from the handle ends to the loop ends (ROPE_LEAD); the loop in between.
  stretch(obj.getObjectByName('seg_0'), tips.L, ends.L);
  stretch(obj.getObjectByName(`seg_${ROPE_SEGS - 1}`), ends.R, tips.R);
  const n = ROPE_SEGS - 2;
  let a = P(0);
  for (let i = 0; i < n; i++) {
    const b = P((i + 1) / n);
    stretch(obj.getObjectByName(`seg_${i + 1}`), a, b);
    a = b;
  }
  obj.userData.ropeAngle = th;
}

/** Horizontal rod inside a group: placement changes the group's rotation, the rod's own horizontality is kept. */
const grouped = (child) => new THREE.Group().add(child);

/** Pull-up bar: 1.3 m, chrome, knurl bands, wall flanges at the ends (along x). */
function pullupBar() {
  const g = new THREE.Group(), b = new Batch();
  b.add(CHROME, cyl(vx(-0.65), vx(0.65), 0.016, 16));
  both((s) => {
    b.add(KNURL, cyl(vx(s * 0.15), vx(s * 0.6), 0.0163, 16));
    b.add(FRAME, rbox([0.014, 0.08, 0.08], vx(s * 0.657), Y, Z, 0.008));
    b.add(CHROME, cyl(vx(s * 0.644), vx(s * 0.665), 0.021, 14));
  });
  return b.build(g);
}

/** Cable bar (lat / pushdown): chrome bar, knurl bands, middle eye (the cable attaches), rubber stoppers at the ends; half length `h`. */
function cableBar(h = 0.5) {
  const g = new THREE.Group(), b = new Batch();
  b.add(CHROME, cyl(vx(-h), vx(h), 0.014, 16));
  both((s) => {
    b.add(KNURL, cyl(vx(s * 0.12), vx(s * (h - 0.04)), 0.0145, 16));
    b.add(RUBBER, cyl(vx(s * (h - 0.04)), vx(s * (h - 0.005)), 0.0185, 14));
    b.add(CHROME, cyl(vx(s * (h - 0.005)), vx(s * h), 0.019, 14));
  });
  b.add(CHROME, ring(vx(0, 0.035, 0), Z, 0.022, 0.006, Math.PI * 2, 18), cyl(vx(0, 0.0, 0), vx(0, 0.015, 0), 0.016, 12));
  return b.build(g);
}

/** The dip bar axis is this far below the palm's grip point (0: bar in the palm, fingers wrapped; see hands.js gripDip). */
export const DIP_BAR_DROP = 0;
/**
 * Dip bars: steel cylinder + knurled middle band (along z); the legs are part of the 'rig' equipment. The rig posts end 5 cm below the bar
 * (equipment.js: grip point - 3 cm - 2 cm); welded feet at the bar ends (post line ±0.26 m) drop and sit on the posts.
 */
function dipBars() {
  const g = new THREE.Group();
  for (const s of ['L', 'R']) {
    const bar = new THREE.Group(), b = new Batch();
    b.add(CHROME, cyl(vx(0, 0, -0.32), vx(0, 0, 0.32), 0.0215, 16));
    b.add(KNURL, cyl(vx(0, 0, -0.2), vx(0, 0, 0.2), 0.022, 16));
    b.add(RUBBER, cyl(vx(0, 0, -0.335), vx(0, 0, -0.32), 0.024, 14), cyl(vx(0, 0, 0.32), vx(0, 0, 0.335), 0.024, 14));
    both((f) => b.add(FRAME, cyl(vx(0, -0.075, f * 0.26), vx(0, 0, f * 0.26), 0.026, 14)));
    b.build(bar);
    bar.name = s;
    g.add(bar);
  }
  return g;
}

const CABLE = CABLE_MAT;
/** Cable handle (along x): rubber grip, chrome caps; a clip facing the cable (direction set every frame). */
function handleGrip(name, len = HANDLE_LEN) {
  const g = new THREE.Group();
  g.name = name;
  const b = new Batch(), L = len / 2;
  b.add(RUBBER, cyl(vx(-L + 0.012), vx(L - 0.012), 0.0165, 14));
  b.add(CHROME, cyl(vx(-L), vx(-L + 0.012), 0.0185, 14), cyl(vx(L - 0.012), vx(L), 0.0185, 14));
  b.build(g);
  const clip = new THREE.Group(), bc = new Batch();
  clip.name = 'clip';
  bc.add(CHROME, cyl(vx(0, 0.012, 0), vx(0, 0.045, 0), 0.006, 8), ring(vx(0, 0.052, 0), Z, 0.011, 0.0035, Math.PI * 2, 16));
  bc.build(clip);
  g.add(clip);
  // Single-hand D handle: a frame from both ends of the handle encloses the hand, the cable leaves the ring (D_RING). Turned toward the cable like a clip.
  const frame = new THREE.Group(), bf = new Batch();
  frame.name = 'frame';
  const s = L - 0.006, k = D_RING - 0.045;
  both((f) => bf.add(CHROME, cyl(vx(f * s, 0, 0), vx(f * s, k, 0), 0.0045, 8), cyl(vx(f * s, k, 0), vx(f * 0.012, D_RING - 0.011, 0), 0.0045, 8)));
  bf.add(CHROME, ring(vx(0, D_RING, 0), Z, 0.011, 0.0035, Math.PI * 2, 16));
  bf.build(frame);
  frame.visible = false;
  g.add(frame);
  return g;
}
const HANDLE_LEN = 0.12;
/** Distance (m) of the V handle's ring from the middle of the handles. */
const V_ARM = 0.09;
/**
 * Distance (m) of the ring from the handle center on the single-hand D handle. The cable used to leave the middle of the handle (inside the fist), passing the back
 * of the hand in a push and between the fingers in a pull; the ring is outside the hand: palm + finger thickness ~5.5 cm, back of hand ~5.5 cm.
 */
export const D_RING = 0.11;
/** A single handle held by two hands side by side (woodchopper, pallof press): two palm widths + margin. */
export const SINGLE_HANDLE_LEN = 0.22;

/** Rope / band / landmine bar: unit length cylinder (y axis), stretched end to end; a handle per hand and a short rope joining the handle to the cable. */
function line(mat, radius, plates = false) {
  const g = new THREE.Group();
  const seg = (name, r, m) => {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 8), m);
    s.name = name;
    return s;
  };
  g.add(seg('line', radius, mat), seg('rope_L', 0.008, CABLE), seg('rope_R', 0.008, CABLE));
  for (const s of ['L', 'R']) g.add(handleGrip(`handle_${s}`));
  const single = handleGrip('handle_C', SINGLE_HANDLE_LEN);
  single.visible = false;
  g.add(single);
  if (plates) {
    // Landmine: plates loaded at the bar end (axis = bar direction = y).
    const pl = new THREE.Group(), b = new Batch();
    pl.name = 'plates';
    for (const [y, R, t] of [[0, 0.225, 0.046], [0.04, 0.2, 0.028]]) { const p = plateParts(R, t, vx(0, y, 0), Y); b.add(IRON, p.iron).add(CHROME, p.hub); }
    b.build(pl);
    g.add(pl);
  }
  return g;
}

/** Stretches the unit cylinder (y axis) from a to b. */
function stretch(mesh, a, b) {
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(Y, _c.subVectors(b, a).normalize());
  mesh.scale.set(1, Math.max(1e-4, a.distanceTo(b)), 1);
}

function strapRing(mat) {
  const pts = Array.from({ length: 32 }, (_, i) => { const a = (2 * Math.PI * i) / 32; return vx(STRAP.rx * Math.cos(a), 0, STRAP.rz * Math.sin(a)); });
  const m = new THREE.Mesh(tube(pts, 0.009, 64, 6, true), mat);
  m.name = 'strap';
  return m;
}
/** The band wraps the head, its other end stretched to the anchor point at the side. */
function headBand() {
  const g = new THREE.Group();
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 8), BAND);
  line.name = 'line';
  g.add(strapRing(BAND), line);
  return g;
}
/** Neck harness: strap around the head, chains dropping from both sides and a small plate hung on the chain. */
function harness() {
  const g = new THREE.Group();
  for (const s of ['L', 'R']) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 6), CHROME);
    c.name = `chain_${s}`;
    g.add(c);
  }
  const pl = new THREE.Group(), b = new Batch();
  pl.name = 'plate';
  const { iron, hub } = plateParts(HEAD_PLATE.r, HEAD_PLATE.t, vx(0), Z);
  b.add(IRON, iron).add(CHROME, hub).build(pl);
  g.add(strapRing(UPHOLSTERY), pl);
  return g;
}
/** Places head equipment according to the head position. */
function placeHeadGear(obj, J) {
  const spec = obj.userData.spec;
  const hq = J.quat('head', new THREE.Quaternion()), hp = J.pos('head', new THREE.Vector3());
  const at = (v, out = new THREE.Vector3()) => out.fromArray(v).applyQuaternion(hq).add(hp);
  if (spec.type === 'plate') {
    const g = HEAD_GEAR[spec.at ?? 'front'];
    at(g.pos, obj.position);
    obj.quaternion.copy(hq);
    if (g.normal === 'x') obj.quaternion.multiply(_q2.setFromUnitVectors(Z, X));
    return;
  }
  obj.position.set(0, 0, 0);
  obj.quaternion.identity();
  const strap = obj.getObjectByName('strap');
  at(STRAP.center, strap.position);
  strap.quaternion.copy(hq);
  const onStrap = (local) => {
    // Point of the ellipse in the `local` (y = 0) direction in the head frame.
    const k = 1 / Math.hypot(local.x / STRAP.rx, local.z / STRAP.rz);
    return local.multiplyScalar(k).applyQuaternion(hq).add(strap.position);
  };
  if (spec.type === 'band') {
    const anchor = new THREE.Vector3().fromArray(spec.anchor);
    const d = anchor.clone().sub(strap.position).applyQuaternion(hq.clone().invert());
    d.y = 0;
    stretch(obj.getObjectByName('line'), onStrap(d.normalize()), anchor);
    return;
  }
  // Harness: chains from both sides of the strap (temples) meet below; the plate hangs vertically from that point.
  const L = onStrap(new THREE.Vector3(1, 0, 0)), R = onStrap(new THREE.Vector3(-1, 0, 0));
  const hang = L.clone().add(R).multiplyScalar(0.5);
  hang.y -= HARNESS_DROP;
  stretch(obj.getObjectByName('chain_L'), L, hang);
  stretch(obj.getObjectByName('chain_R'), R, hang);
  const pl = obj.getObjectByName('plate');
  // The plate hole is at the chain end; its face points in the body's forward (horizontal) direction.
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(J.quat('chest', new THREE.Quaternion()));
  fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
  pl.quaternion.setFromUnitVectors(Z, fwd.normalize());
  pl.position.copy(hang);
}

/** Half length (along x) of the held part: for tests and hand placement. */
const GRIP_HALF = { barbell: 0.62, ez_bar: 0.42, pullup_bar: 0.65, handle_bar: 0.49, roller: 0.27, kettlebell: 0.085, dumbbell: 0.08 };
/**
 * Grippable section (distance from center, m) on short-handled two-hand equipment: rubber grips at 14–26.5 cm on the ab wheel. Hand spacing is chosen accordingly
 * (rigid.js); a hand takes up ±HAND_HALF. Hand spacing used to come from shoulder width and the hand stuck out past the end of the grip.
 */
export const GRIP_SPAN = { roller: [0.14, 0.265], single: [0, 0.09] };
/** Half width of the palm (index–little finger bases, m). */
export const HAND_HALF = 0.043;

const BUILD = {
  barbell, dumbbell, bench, ez_bar: ezBar, kettlebell, plate, pad,
  box: crate,
  hyper: hyperBench,
  preacher: preacherPad,
  pullup_bar: (spec) => grouped(spec.variant === 'lat' ? cableBar(0.65) : pullupBar()),
  handle_bar: () => grouped(cableBar()),
  dip_bars: dipBars,
  roller: (spec) => (spec.attach === 'hands' ? abWheel() : spec.variant === 'nordic' ? nordicRoller() : padRoller()),
  rope: jumpRope,
  mat: floorMat,
  platform: footPlate,
  foot_plate: footPlateStand,
  cable: () => line(CABLE, 0.006),
  landmine: () => line(STEEL, 0.02, true),
  band: (spec) => (spec.attach === 'head' ? headBand() : line(BAND, 0.01)),
  harness,
  loop_band: loopBand,
  finger_band: fingerBand,
  gripper,
};

/**
 * Finger band: a single loop around the middle–tip phalanges of the four fingers on each hand. Shape from the model's finger cross section (left hand, in the finger joint's
 * bind frame): `centre` the middle of the section (from the finger joint; fingertips 4.6 cm further), `axis` the tangent of the fingers at that level
 * (average of the 4 fingers), `across` the thumb–little finger direction; `profile` the convex hull of the section + band radius (mm; in the across, axis×across
 * plane). The right hand is the mirror image. As the fingers open (bend angle of the finger joint relative to the hand `closed` → `open`) the band
 * is stretched by the fingers spreading: in the model the fingers are one bone and cannot spread; the stretch is shown by the band lengthening
 * sideways by `spread`. It used to be a fixed ellipse 5 cm past the finger axis (its axis 40° off the finger direction, 2.6 cm outside the section, length
 * not changing; user feedback 2026-12-19). Rule test: finger-band.test.js.
 */
export const FINGER_BAND = {
  r: 0.004,
  centre: [0.0042, -0.0444, 0.022], axis: [0.1001, -0.7617, 0.6401], across: [0.995, 0.0767, -0.0644],
  profile: [[-48.8, 8.2], [-45.5, 2.4], [-39.3, 0], [-32.8, -2], [-26.3, -3.9], [-19.8, -5.9], [-13.3, -7.6], [-6.6, -8.5], [0.1, -9.4],
    [6.8, -10.4], [13.5, -11.3], [20.2, -12.2], [26.9, -13.1], [33.6, -14], [40.3, -14.5], [46.5, -12.2], [48.5, -6], [47.2, 0.5],
    [42.1, 4.4], [35.4, 5.3], [28.7, 6.3], [22, 7.3], [15.3, 8.2], [8.6, 9.1], [1.8, 9.9], [-4.9, 10.6], [-11.6, 11.4], [-18.3, 12.2],
    [-25.1, 12.9], [-31.8, 13.7], [-38.5, 14.5], [-45, 13.4]],
  closed: 60, open: -10, spread: 0.3,
};
/** Position and rotation of the band in the finger joint's frame (x mirrored on the right hand). */
function fingerBandFrame(side) {
  const m = side === 'R' ? -1 : 1;
  const ax = new THREE.Vector3(...FINGER_BAND.axis).setX(m * FINGER_BAND.axis[0]).normalize();
  const ac = new THREE.Vector3(...FINGER_BAND.across).setX(m * FINGER_BAND.across[0]);
  ac.addScaledVector(ax, -ac.dot(ax)).normalize();
  if (side === 'R') ac.negate();
  const z = new THREE.Vector3().crossVectors(ac, ax);
  return { pos: new THREE.Vector3(...FINGER_BAND.centre).setX(m * FINGER_BAND.centre[0]), quat: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ac, ax, z)) };
}
function fingerBand() {
  const g = new THREE.Group();
  for (const s of ['L', 'R']) {
    // The loop's local frame: x across, y finger tangent, z = x × y (opposite of the profile's second axis). On the right hand across flips and
    // the profile is mirrored in x: both hands have the same shape.
    const path = FINGER_BAND.profile.map(([u, v]) => vx((s === 'R' ? -u : u) / 1000, 0, -v / 1000));
    const holder = new THREE.Group();
    holder.name = `band_${s}`;
    const m = new THREE.Mesh(tube(path, FINGER_BAND.r, 64, 6, true), LOOP_BAND);
    m.name = `ring_${s}`;
    m.userData.path = path;
    const f = fingerBandFrame(s);
    m.position.copy(f.pos);
    m.quaternion.copy(f.quat);
    holder.add(m);
    g.add(holder);
  }
  return g;
}
const _fbq = new THREE.Quaternion();
function placeFingerBand(obj, J) {
  obj.position.set(0, 0, 0);
  obj.quaternion.identity();
  for (const s of ['L', 'R']) {
    const holder = obj.getObjectByName(`band_${s}`), ring = obj.getObjectByName(`ring_${s}`);
    J.pos(`fingers_${s}`, holder.position);
    J.quat(`fingers_${s}`, holder.quaternion);
    // Finger bend: angle of the finger direction (-y) toward the palm (+z) in the hand's frame.
    const e = _a.set(0, -1, 0).applyQuaternion(holder.quaternion).applyQuaternion(J.quat(`hand_${s}`, _fbq).invert());
    const flex = (Math.atan2(e.z, -e.y) * 180) / Math.PI;
    const k = THREE.MathUtils.clamp((FINGER_BAND.closed - flex) / (FINGER_BAND.closed - FINGER_BAND.open), 0, 1);
    ring.scale.set(1 + FINGER_BAND.spread * k, 1, 1);
  }
}

/**
 * Hand gripper: two handles joined in a V at a spring head. The local frame is the hand's: x thumb–little finger axis, y toward the
 * fingers (-), z palm direction. The fixed handle is inside the palm (spring on the thumb side), the moving handle inside the fingers: its angle changes with
 * finger curl (placeGripper).
 */
export const GRIPPER = { len: 0.1, r: 0.011, spring: 0.014, palm: -0.012 };
function gripper(spec) {
  const g = new THREE.Group(), b = new Batch();
  const t = spec.attach === 'hand_R' ? -1 : 1, a = GRIPPER.len / 2, z = GRIPPER.palm;
  // Spring on the thumb side (x = t·a), axis y (perpendicular to the V's plane); fixed handle in the palm.
  b.add(CHROME, ring(vx(t * (a + GRIPPER.spring), 0, z), Y, GRIPPER.spring, 0.003));
  b.add(KNURL, capsule(vx(-t * a, 0, z), vx(t * a, 0, z), GRIPPER.r));
  b.build(g);
  const mov = new THREE.Group(), mb = new Batch();
  mov.name = 'lever';
  mov.position.set(t * a, 0, z);
  mb.add(KNURL, capsule(vx(-t * GRIPPER.len, 0, 0), vx(0, 0, 0), GRIPPER.r));
  mb.build(mov);
  g.add(mov);
  return g;
}
/** The moving handle closes with the fingers: opening from finger curl (25° open → 28°, 105° closed → 4°). */
function placeGripper(obj, J, side) {
  const hq = J.quat(`hand_${side}`, new THREE.Quaternion()), fq = J.quat(`fingers_${side}`, new THREE.Quaternion());
  const curl = (_a.set(0, -1, 0).applyQuaternion(hq).angleTo(_b.set(0, -1, 0).applyQuaternion(fq)) * 180) / Math.PI;
  const open = Math.max(4, Math.min(28, 28 - 0.3 * (curl - 25)));
  obj.getObjectByName('lever').rotation.y = (side === 'R' ? -1 : 1) * open * (Math.PI / 180);
}

/** Mini band: flat loop around both thighs just above the knees, stretched between them (rebuilt every frame). */
const LOOP = { at: 0.8, radius: 0.075, width: 0.045, n: 72 };
function loopBand() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BufferGeometry(), LOOP_BAND);
  m.name = 'loop';
  m.frustumCulled = false;
  g.add(m);
  return g;
}
function placeLoopBand(obj, J) {
  obj.position.set(0, 0, 0);
  obj.quaternion.identity();
  const c = {}, ax = {};
  for (const s of ['L', 'R']) {
    const hip = J.pos(`thigh_${s}`, new THREE.Vector3()), knee = J.pos(`shin_${s}`, new THREE.Vector3());
    ax[s] = knee.clone().sub(hip).normalize();
    c[s] = hip.lerp(knee, LOOP.at);
  }
  const n = ax.L.clone().add(ax.R).normalize();
  const mid = c.L.clone().add(c.R).multiplyScalar(0.5);
  const proj = (p) => p.clone().addScaledVector(n, -p.clone().sub(mid).dot(n));
  const a = proj(c.L), b = proj(c.R);
  const u = a.clone().sub(b);
  if (u.lengthSq() < 1e-8) u.set(1, 0, 0);
  u.normalize();
  const w = new THREE.Vector3().crossVectors(n, u).normalize();
  // Stadium curve: outer semicircle of the left thigh, straight part in front, outer semicircle of the right thigh, straight part behind.
  const pts = [], half = LOOP.n / 2, r = LOOP.radius;
  for (let i = 0; i < half; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / (half - 1);
    pts.push(a.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(w, Math.sin(t) * r));
  }
  for (let i = 0; i < half; i++) {
    const t = Math.PI / 2 + (Math.PI * i) / (half - 1);
    pts.push(b.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(w, Math.sin(t) * r));
  }
  const pos = new Float32Array(pts.length * 6), idx = [];
  pts.forEach((p, i) => {
    p.clone().addScaledVector(n, -LOOP.width / 2).toArray(pos, i * 6);
    p.clone().addScaledVector(n, LOOP.width / 2).toArray(pos, i * 6 + 3);
    const j = (i + 1) % pts.length;
    idx.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
  });
  const geo = obj.getObjectByName('loop').geometry;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
}

/**
 * @param {import('./patterns.js').PropSpec} spec
 * @returns {THREE.Object3D}
 */
export function createProp(spec) {
  if (spec.type === 'station' || spec.type === 'machine' || spec.type === 'rig') {
    const g = spec.type === 'station' ? createStation(spec) : spec.type === 'rig' ? createRig(spec) : createMachine(spec);
    g.userData.spec = spec;
    return g;
  }
  const obj = (BUILD[spec.type] ?? bench)(spec);
  obj.userData.spec = spec;
  if (spec.attach === 'fixed' && !['box', 'hyper', 'preacher', 'foot_plate'].includes(spec.type)) {
    // Outer box standing on the floor: pos is the center of the bottom face, size [width, height, depth].
    const [w, h, d] = spec.size ?? [0.4, 0.4, 0.4];
    obj.scale.set(w, h, d);
    obj.position.set(spec.pos[0], spec.pos[1] + h / 2, spec.pos[2]);
  }
  obj.traverse((o) => { o.raycast = () => {}; }); // equipment does not block clicks
  return obj;
}

/** Distance (m) of the end from the neck joint when the back pad ends at the head (spec.end 'head'): top of the head ~0.31 m, 2 cm margin. */
const PAD_HEAD_END = 0.33;
/** Dumbbell held with two hands: while the forearms are within this (degrees) of vertical the dumbbell hangs plumb (sumo squat). */
const HANG_DB = 30;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s1 = new THREE.Vector3(1, 1, 1);
/** Leg bones: seat and thigh pads rest against these. */
const LEG_BONES = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R'];

/**
 * Center and rotation of the bar on the back (axis: chest x): on the traps, slightly below and behind C7 level, parallel to the shoulder line.
 * rigid.js solves the arms to this bar (grip pockets on the bar axis).
 */
export function backBarAt(J, out = new THREE.Vector3(), q = new THREE.Quaternion()) {
  J.quat('chest', q);
  return J.pos('neck', out).add(_a.set(0, -0.03, -0.075).applyQuaternion(q));
}

/** Turns the cable handle's clip toward the cable (world direction). */
function aimClip(h, toward) {
  const clip = h.getObjectByName('clip');
  if (!clip) return;
  _d.copy(toward).sub(h.position).normalize().applyQuaternion(_q2.copy(h.quaternion).invert());
  clip.quaternion.setFromUnitVectors(Y, _d);
  const frame = h.getObjectByName('frame');
  if (frame) frame.quaternion.copy(clip.quaternion);
}

/**
 * Places the equipment from the joints' world positions.
 * @param {THREE.Object3D} obj
 * @param {{ pos: (joint: string, out: THREE.Vector3) => THREE.Vector3, quat: (joint: string, out: THREE.Quaternion) => THREE.Quaternion }} J
 */
export function placeProp(obj, J) {
  const { attach, type } = obj.userData.spec;
  if (type === 'station' || type === 'rig') return; // tower / frame stays in place
  if (type === 'machine') return placeMachine(obj, J);
  const palm = (side, out) => gripFrom(J, side, out);
  obj.userData.grips = [];
  if (type === 'rope') return placeRope(obj, J, palm);
  if (type === 'mat') return placeMat(obj, J);
  if (type === 'loop_band') return placeLoopBand(obj, J);
  if (type === 'finger_band') return placeFingerBand(obj, J);
  if (attach === 'head') return placeHeadGear(obj, J);
  if (attach === 'back') backBarAt(J, obj.position, obj.quaternion);
  else if (attach === 'hands') {
    palm('L', _a);
    palm('R', _b);
    obj.position.addVectors(_a, _b).multiplyScalar(0.5);
    const type = obj.userData.spec.type;
    if (type === 'dumbbell') {
      // Single dumbbell in two hands (pullover, overhead triceps, sumo squat): palms cup the plate, the handle stays along the forearms and
      // rotates with the arm. With the arms hanging down (forearms ≤ HANG_DB from vertical) the dumbbell hangs plumb by gravity. It used to always be
      // upright in the world: in the pullover it stayed upright while the arms were horizontal behind the head.
      const f = J.pos('hand_L', _c).sub(J.pos('forearm_L', _d)).normalize();
      f.add(J.pos('hand_R', _d).sub(J.pos('forearm_R', _e)).normalize());
      const hang = f.lengthSq() < 1e-6 || f.normalize().y < -Math.cos(HANG_DB * (Math.PI / 180));
      obj.quaternion.setFromUnitVectors(X, hang ? Y : f);
    }
    else if (type === 'plate') {
      // By its two side edges: grip points on the edge (center midway between them), the plate plane contains the line joining the hands and the torso's
      // up direction (face toward the front of the chest).
      const x = _d.subVectors(_a, _b).normalize();
      const n = _e.set(0, 0, 1).applyQuaternion(J.quat('chest', _q));
      n.addScaledVector(x, -n.dot(x)).normalize();
      obj.quaternion.setFromRotationMatrix(_m.makeBasis(x, _c.crossVectors(n, x), n));
    }
    else if (type === 'kettlebell') {
      // Handle between the hands, the bell hangs in the direction the fingers point.
      const d = _d.subVectors(_a, _b).normalize();
      const down = J.quat('hand_L', _q) && _e.set(0, -1, 0).applyQuaternion(_q).add(_c.set(0, -1, 0).applyQuaternion(J.quat('hand_R', _q)));
      down.addScaledVector(d, -down.dot(d)).normalize();
      obj.quaternion.setFromRotationMatrix(_m.makeBasis(d, down.negate(), _c.crossVectors(d, down)));
    } else obj.quaternion.setFromUnitVectors(X, _a.sub(_b).normalize());
  } else if (attach === 'hand_L' || attach === 'hand_R') {
    const side = attach.slice(-1);
    palm(side, obj.position);
    const type = obj.userData.spec.type;
    const hq = J.quat(`hand_${side}`, _q);
    if (type === 'kettlebell') {
      // Handle in the palm, bell hangs toward the floor.
      const x = _d.set(1, 0, 0).applyQuaternion(hq);
      const up = _e.set(0, 1, 0).addScaledVector(x, -x.y).normalize();
      obj.quaternion.setFromRotationMatrix(_m.makeBasis(x, up, _c.crossVectors(x, up)));
    } else if (type === 'plate') {
      // Plate pinched by the edge, hanging vertically: face parallel to the thigh, center below the palm (hands.js pinchedPlate).
      pinchedPlate(J.pos(`hand_${side}`, _e), hq, obj.position, obj.quaternion);
    } else if (type === 'gripper') {
      obj.quaternion.copy(hq);
      placeGripper(obj, J, side);
    } else obj.quaternion.copy(hq); // dumbbell: handle on the palm's thumb–little finger axis
  } else if (attach === 'seat') {
    // Seat: pad under the hips, a single post to the floor.
    const hip = J.pos('pelvis', _a);
    const top = Math.max(0.1, hip.y - 0.09);
    obj.position.set(hip.x, 0, hip.z - 0.08);
    obj.getObjectByName('top').position.y = top - 0.07;
    obj.getObjectByName('post').scale.y = Math.max(0.02, top - 0.07 - 0.035);
    obj.getObjectByName('post').position.y = 0.035;
  } else if (attach === 'under') {
    // Pad under the torso (back or chest side), its leg drops vertically to the floor.
    const q = J.quat('chest', _q);
    // side: front (chest down), back (back down), left / right (side lying: that side down).
    const lateral = { left: 1, right: -1 }[obj.userData.spec.side];
    const n = lateral ? _c.set(lateral, 0, 0).applyQuaternion(q) : _c.set(0, 0, obj.userData.spec.side === 'front' ? 1 : -1).applyQuaternion(q);
    const pelvis = J.pos('pelvis', _a), neck = J.pos('neck', _b);
    const along = _d.subVectors(neck, pelvis).normalize();
    // Are the hips flexed: angle between the average thigh direction and the torso's foot direction.
    const hipJ = J.pos('thigh_L', new THREE.Vector3()).add(J.pos('thigh_R', new THREE.Vector3())).multiplyScalar(0.5);
    const kneeJ = J.pos('shin_L', new THREE.Vector3()).add(J.pos('shin_R', new THREE.Vector3())).multiplyScalar(0.5);
    const thighU = kneeJ.clone().sub(hipJ).normalize();
    const toShoulders = obj.userData.spec.end === 'shoulders';
    // spec.hipSeat: the inclined bench always has a seat (independent of hip angle; in the 30° incline the thighs stayed almost in line with the back
    // pad, so the seat was hidden and the hips and legs seemed to float).
    const hipSeatOn = !toShoulders && !!obj.getObjectByName('hipSeat') && (!!obj.userData.spec.hipSeat || thighU.angleTo(along.clone().negate()) > HIP_SEAT_FLEX * (Math.PI / 180));
    // Decline (legHold): the back pad ends 8 cm past the hips; the thigh pad rises from there. With flexed hips it ends 5 cm past and
    // a seat goes under the hips (the pad used to extend 16 cm past the hips and cut through the hips / thighs).
    // Contact face is 12 cm from the joint line on the back, 14 cm on the chest side (the chest joint is close to the spine; the front face is farther).
    // Side lying: contact face (side of the ribs) is 17 cm from the joint line.
    const off = (lateral ? 0.17 : obj.userData.spec.side === 'front' ? 0.14 : 0.12) + 0.03;
    // end: 'shoulders': the pad ends at shoulder level, head and neck free (neck movements).
    // The pad plane passes through the chest joint (independent of spine curvature), its end 3 cm below the neck joint.
    const flat = along.clone().addScaledVector(n, -along.dot(n)).normalize();
    const chestJ = J.pos('chest', new THREE.Vector3());
    const mid = toShoulders ? chestJ.clone().addScaledVector(n, off).addScaledVector(flat, neck.clone().sub(chestJ).dot(flat) - 0.575 - 0.03)
      : obj.userData.spec.legHold ? pelvis.addScaledVector(along, 0.575 - 0.08).addScaledVector(n, off)
      : hipSeatOn ? pelvis.addScaledVector(along, 0.575 - 0.05).addScaledVector(n, off)
      // end: 'head': the pad ends at the top of the head (pullover: arms and dumbbell go down behind the head past the bench end; the pad used to
      // extend 9–10 cm past the head and the dumbbell, rotating with the forearms, went into the end of the bench from below).
      : obj.userData.spec.end === 'head' ? neck.clone().addScaledVector(along, PAD_HEAD_END - 0.575).addScaledVector(n, off)
      : pelvis.add(neck).multiplyScalar(0.5).addScaledVector(n, off).addScaledVector(along, 0.12);
    const top = obj.getObjectByName('pad'), post = obj.getObjectByName('post');
    // Right-handed orthogonal basis (x = y × z): x = n × along was left-handed before; setFromRotationMatrix gave a non-unit rotation
    // and left the pad horizontal regardless of the incline (decline / incline bench looked flat).
    const zAx = along.clone().addScaledVector(n, -along.dot(n)).normalize(), yAx = n.clone().negate();
    top.quaternion.setFromRotationMatrix(_m.makeBasis(_e.crossVectors(yAx, zAx).normalize(), yAx, zAx));
    // The pad rests on the outermost part of the body (envelope.js padShift): a fixed distance from the joint left the shoulder blade on the back, the lower shoulder in side lying,
    // and the chest on the chest side 2–5 cm inside the pad, and the back 3 cm in the air on the inclined bench. On the chest-supported bench (with seat) the pad first slides toward the head: its lower
    // end should not cut the flexed thighs (on a real bench the pad ends at the groin). With flexed hips the pelvis hull is ignored (buttock flesh turns with the thigh,
    // a hull turning with the pelvis hangs down into the seat).
    const F = framesOf(J);
    const bones = hipSeatOn || obj.userData.spec.legHold || obj.userData.spec.seat ? PAD_BONES.filter((b) => b !== 'pelvis') : PAD_BONES;
    const surface = () => boxSurface(top.userData.box, _m.compose(mid, top.quaternion, _s1));
    if (obj.userData.spec.seat) {
      mid.addScaledVector(zAx, padShift([F], surface(), zAx, LEG_BONES, { out: true }));
    }
    mid.addScaledVector(n, padShift([F], surface(), n, bones));
    top.position.copy(mid);
    post.position.set(mid.x, 0.035, mid.z);
    post.scale.y = Math.max(0.01, mid.y - 0.035 - 0.06);
    obj.getObjectByName('foot').position.set(mid.x, 0, mid.z);
    if (obj.userData.spec.legHold) placeLegHold(obj, J, n);
    const hs = obj.getObjectByName('hipSeat');
    if (hs) {
      hs.visible = hipSeatOn;
      obj.getObjectByName('hipSeatPost').visible = hipSeatOn;
      if (hipSeatOn) placeHipSeat(obj, J, hipJ, kneeJ, thighU);
    }
    if (obj.userData.spec.seat) {
      // Seat: under the pelvis, a little below the knees (stays between the legs), parallel to the floor; its post drops to the floor,
      // a beam joins the bases of the two posts.
      const pel = J.pos('pelvis', new THREE.Vector3());
      const kneeY = Math.min(J.pos('shin_L', new THREE.Vector3()).y, J.pos('shin_R', new THREE.Vector3()).y);
      const seat = obj.getObjectByName('seat');
      seat.position.set(pel.x, kneeY - 0.04, pel.z);
      seat.quaternion.identity();
      stretch(obj.getObjectByName('seatPost'), new THREE.Vector3(pel.x, 0.035, pel.z), new THREE.Vector3(pel.x, kneeY - 0.13, pel.z));
      stretch(obj.getObjectByName('rail'), new THREE.Vector3(pel.x, 0.03, pel.z), new THREE.Vector3(post.position.x, 0.03, post.position.z));
      // From under the lower end of the pad (upholstery thickness + steel tray) to under the pad-side edge of the seat.
      const low = mid.clone().addScaledVector(zAx, -0.5).addScaledVector(n, 0.07);
      const toPad = new THREE.Vector3(low.x - pel.x, 0, low.z - pel.z);
      const edge = toPad.lengthSq() > 1e-6 ? toPad.normalize().multiplyScalar(0.13) : toPad;
      stretch(obj.getObjectByName('spine'), low, new THREE.Vector3(pel.x + edge.x, kneeY - 0.13, pel.z + edge.z));
    }
  } else if (attach === 'fixed') {
    // stays in place
  } else if (attach === 'dip') {
    // The bar passes through the palm's grip point, parallel to the body's forward direction (z).
    for (const s of ['L', 'R']) {
      const p = palm(s, obj.getObjectByName(s).position);
      p.y -= DIP_BAR_DROP;
      obj.userData.grips.push({ side: s, a: p.clone().add(vx(0, 0, -0.3)), b: p.clone().add(vx(0, 0, 0.3)) });
    }
  } else if (attach === 'ankles' || attach === 'knees') {
    rollerAt(J, attach, obj.userData.spec.side, obj.position);
    if (obj.userData.spec.variant === 'nordic') placeNordic(obj, J);
  } else if (attach === 'feet') {
    // Leg press platform: under the soles; face perpendicular to the average normal of the two soles, width along the pelvis side axis (symmetric for
    // both feet: it used to take only the left foot's angle). The patterns put the two soles in the same plane (kit.js flatSoles).
    const y = _b.set(0, 1, 0).applyQuaternion(J.quat('foot_L', _q)).add(_c.set(0, 1, 0).applyQuaternion(J.quat('foot_R', _q2))).normalize();
    const x = _d.set(1, 0, 0).applyQuaternion(J.quat('pelvis', _q)).projectOnPlane(y).normalize();
    obj.quaternion.setFromRotationMatrix(_m.makeBasis(x, y, _e.crossVectors(x, y)));
    J.pos('foot_L', obj.position).add(J.pos('foot_R', _a)).multiplyScalar(0.5);
    obj.position.add(_a.set(0, -0.075, 0.06).applyQuaternion(obj.quaternion));
    // The top of the rubber ribs (local y 0.019) rests against the soles (envelope.js padShift): with the feet turned out and slightly tilted, the outer
    // edge of the sole dropped below the average plane (3.3 cm inside the platform; collision scan 2026-12-19).
    const pts = [];
    for (let i = 0; i <= 32; i++) for (let k = 0; k <= 20; k++) pts.push(new THREE.Vector3(-0.32 + i * 0.02, 0.019, -0.2 + k * 0.02).applyQuaternion(obj.quaternion).add(obj.position));
    const down = _b.set(0, -1, 0).applyQuaternion(obj.quaternion);
    obj.position.addScaledVector(down, padClear([framesOf(J)], pts, down, ['foot_L', 'foot_R']));
  } else if (attach === 'head') {
    J.quat('head', obj.quaternion);
    J.pos('head', obj.position).add(_a.set(0, 0.07, 0.12).applyQuaternion(obj.quaternion));
  }
  const spec = obj.userData.spec;
  const kneeBand = spec.type === 'band' && attach === 'knees';
  if (spec.anchor || kneeBand) {
    // Cable / band: taut line from the grip point to the fixed anchor (or to the other knee).
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    const to = kneeBand ? J.pos('shin_R', _b) : _b.fromArray(spec.anchor);
    const from = attachPoint(attach, J, palm, _a);
    if (BODY_ATTACH[attach]) {
      // Ankle / head strap: the line leaves the limb's surface (on the side facing the anchor), not the joint center. It used to leave
      // the ankle joint: the cable went 2.5–4 cm into the foot and 1–1.5 cm into the calf (collision scan 2026-12-18).
      const F = framesOf(J), d = _c.subVectors(to, from).normalize(), p = new THREE.Vector3();
      let t = 0;
      while (t < 0.2 && envelopeDeepest(F, [p.copy(from).addScaledVector(d, t)], BODY_ATTACH[attach]) > 0) t += 0.005;
      from.addScaledVector(d, t);
    }
    const hands = attach === 'hands' ? ['L', 'R'] : attach === 'hand_L' || attach === 'hand_R' ? [attach.slice(-1)] : [];
    // Must be boolean: three.js only skips objects with `visible === false`; 0 drew the handle at the origin (on the floor) (looked like a pole in band movements).
    const own = hands.length > 0 && spec.type === 'cable' && !spec.toBar; // the cable's own handle(s)
    const single = own && hands.length === 2 && spec.grip === 'single';
    if (own && hands.length === 2 && spec.grip === 'rope') {
      // Triceps rope: the knot is the strands' length ahead of the middle of the fists toward the pulley (hands.js ropeKnot). The knot used to be
      // 9 cm past the middle of the fists: with the hands beside the head the knot was inside the skull and the cable passed through the head.
      ropeKnot(palm('L', new THREE.Vector3()), palm('R', new THREE.Vector3()), spec.anchor, from);
    } else if (own && hands.length === 2 && !single) {
      // V handle: a handle in each palm, two short arms join from the middle of the handles to the ring. The ring is 9 cm from the middle of the line between the handles,
      // perpendicular to it (in the direction closest to the cable): arm length fixed, handle rigid. The ring used to be 9 cm along the cable direction; as the cable
      // came in at a slant to the hand line the arms lengthened and shortened and the handle changed shape with the phase.
      const across = _e.subVectors(palm('L', new THREE.Vector3()), palm('R', new THREE.Vector3())).normalize();
      const out = _c.subVectors(to, from);
      out.addScaledVector(across, -out.dot(across));
      from.addScaledVector(out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 0, 1), V_ARM);
    } else if (own && hands.length === 1) {
      // Single-hand D handle: the cable leaves the handle's ring (outside the hand).
      from.addScaledVector(_c.subVectors(to, from).normalize(), D_RING);
    }
    const hc = obj.getObjectByName('handle_C');
    if (hc) hc.visible = single;
    if (single) {
      // A single handle runs through both palms; the cable goes from the clip in the middle of the handle to the pulley.
      const across = palm('L', new THREE.Vector3()).sub(from).normalize();
      hc.position.copy(from);
      hc.quaternion.setFromUnitVectors(X, across);
      aimClip(hc, to);
      const half = across.clone().multiplyScalar(SINGLE_HANDLE_LEN / 2);
      for (const s of hands) obj.userData.grips.push({ side: s, a: hc.position.clone().sub(half), b: hc.position.clone().add(half) });
      from.addScaledVector(_c.subVectors(to, from).normalize(), 0.052);
    }
    for (const s of ['L', 'R']) {
      const h = obj.getObjectByName(`handle_${s}`), r = obj.getObjectByName(`rope_${s}`);
      if (!h) { if (r) r.visible = false; continue; } // so the unit rope cylinder does not show at the origin on a line without a handle (band)
      const on = own && !single && hands.includes(s);
      h.visible = on;
      r.visible = on && hands.length === 2;
      h.getObjectByName('frame').visible = on && hands.length === 1;
      h.getObjectByName('clip').visible = !(on && hands.length === 1);
      if (!on) continue;
      palm(s, h.position);
      J.quat(`hand_${s}`, h.quaternion);
      aimClip(h, from);
      if (r.visible) stretch(r, h.position, from);
      const half = _d.set(HANDLE_LEN / 2, 0, 0).applyQuaternion(h.quaternion);
      obj.userData.grips.push({ side: s, a: h.position.clone().sub(half), b: h.position.clone().add(half) });
    }
    stretch(obj.getObjectByName('line'), from, to);
    const plates = obj.getObjectByName('plates');
    if (plates) {
      // Landmine: the hand holds the sleeve end, plates 20 cm ahead (along the bar). At 13 cm the edge of the 45 cm plate was 4.7 cm inside the chest at the bottom
      // (collision scan 2026-12-19).
      _c.subVectors(to, from).normalize();
      plates.quaternion.setFromUnitVectors(Y, _c);
      plates.position.copy(from).addScaledVector(_c, 0.2);
    }
    return;
  }
  // Axis of the held bar / handle: along x, GRIP_HALF long.
  const half = GRIP_HALF[spec.type];
  const sides = attach === 'hands' ? ['L', 'R'] : attach === 'hand_L' || attach === 'hand_R' ? [attach.slice(-1)] : [];
  if (half && sides.length && !(spec.type === 'dumbbell' && attach === 'hands')) {
    const h = _d.set(half, 0, 0).applyQuaternion(obj.quaternion);
    const span = GRIP_SPAN[spec.type];
    // Short-handled equipment: a separate handle per hand (left hand on the +x side).
    const at = (k) => obj.position.clone().addScaledVector(h, k / half);
    for (const s of sides) obj.userData.grips.push(span ? { side: s, a: at((s === 'L' ? 1 : -1) * span[0]), b: at((s === 'L' ? 1 : -1) * span[1]) } : { side: s, a: obj.position.clone().sub(h), b: obj.position.clone().add(h) });
  }
}

/** Center of the machine roller: midway between the two joints, in front of or behind the leg (the decline leg hold uses it too). */
function rollerAt(J, attach, side, out) {
  const j = attach === 'ankles' ? 'foot' : 'shin';
  const a = J.pos(`${j}_L`, out).add(J.pos(`${j}_R`, new THREE.Vector3())).multiplyScalar(0.5);
  const q = J.quat(attach === 'ankles' ? 'shin_L' : 'thigh_L', new THREE.Quaternion());
  a.add(new THREE.Vector3(0, attach === 'ankles' ? 0.08 : -KNEE_ROLLER_UP, 0).applyQuaternion(q));
  // Front / back of the leg: the upholstery rests against the leg (envelope.js rollerOffset; same as machines.js legPadCenter).
  const d = new THREE.Vector3(0, 0, side === 'back' ? -1 : 1).applyQuaternion(q);
  return a.addScaledVector(d, rollerOffset(framesOf(J), a, d));
}

/**
 * Distance (m) of the seat's top face below the hip–knee line. The back of the thigh is 9 cm, the seated buttock flesh (below the ischium) ~10 cm:
 * at 9 cm the hips were 2 cm inside the seat on the inclined bench (incline press) (collision scan 2026-12-18).
 */
const HIP_SEAT_DROP = 0.098;
/**
 * Hip seat: from 8 cm behind the hips to 55% of the thigh length, along the thigh axis; top face tangent to the buttock flesh
 * (HIP_SEAT_DROP below the hip–knee line). The back of the thigh is the femur's local -z (the back of the body in the bind pose).
 */
function placeHipSeat(obj, J, hip, knee, u) {
  const back = vx(0, 0, -1).applyQuaternion(J.quat('thigh_L', new THREE.Quaternion())).add(vx(0, 0, -1).applyQuaternion(J.quat('thigh_R', new THREE.Quaternion())));
  const nt = back.addScaledVector(u, -back.dot(u)).normalize();
  const len = hip.distanceTo(knee) * 0.55 + 0.08;
  const start = hip.clone().addScaledVector(nt, HIP_SEAT_DROP).addScaledVector(u, -0.08);
  start.x = 0.5 * (J.pos('pelvis', new THREE.Vector3()).x + start.x);
  const seat = obj.getObjectByName('hipSeat');
  seat.position.copy(start);
  const yAx = nt.clone().negate();
  seat.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(yAx, u).normalize(), yAx, u));
  seat.scale.set(1, 1, len);
  // Post: from under the middle of the seat (steel tray) to the floor.
  const midS = start.clone().addScaledVector(u, len / 2).addScaledVector(nt, 0.09);
  stretch(obj.getObjectByName('hipSeatPost'), vx(midS.x, 0.035, midS.z), midS);
}

/** Placement of the decline bench leg hold: thigh pad under the thighs, front leg from under the knee to the floor, arm to the roller. */
function placeLegHold(obj, J, n) {
  const hip = J.pos('thigh_L', new THREE.Vector3()).add(J.pos('thigh_R', new THREE.Vector3())).multiplyScalar(0.5);
  const knee = J.pos('shin_L', new THREE.Vector3()).add(J.pos('shin_R', new THREE.Vector3())).multiplyScalar(0.5);
  const u = knee.clone().sub(hip);
  let len = u.length() - 0.05; // bends down from the knee end of the pad
  u.normalize();
  const nt = n.clone().addScaledVector(u, -n.dot(u)).normalize(); // back of the thigh (pad side)
  // The back of the thigh is ~7.5 cm from the bone axis. The head of the pad does not cut the buttock flesh, nor its knee end the calf hanging down (envelope.js): it used to
  // extend from 6 cm behind the hips to 5 cm in front of the knee; the buttock flesh was 3.6 cm inside its head, the calf 3 cm inside its end (collision scan
  // 2026-12-18). It starts with the head 6 cm behind the hips and the end 5 cm in front of the knee and shortens in 1 cm steps.
  const seat = obj.getObjectByName('seat');
  seat.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(nt.clone().negate(), u).normalize(), nt.clone().negate(), u));
  const F = framesOf(J), base = hip.clone().addScaledVector(nt, 0.075);
  const sinks = (a, b, bones) => envelopeDeepest(F, boxSurface(seat.userData.box, _m.compose(base.clone().addScaledVector(u, a), seat.quaternion, _s1.set(1, 1, b - a))), bones) > PAD_SINK;
  let s0 = -0.06;
  while (s0 < 0.12 && sinks(s0, len, ['pelvis'])) s0 += 0.01;
  while (len > s0 + 0.15 && sinks(s0, len, ['shin_L', 'shin_R'])) len -= 0.01;
  _s1.set(1, 1, 1);
  const start = base.addScaledVector(u, s0);
  seat.position.copy(start);
  seat.scale.set(1, 1, len - s0);
  // Front leg: from under the knee end of the pad (steel tray) straight down to the floor.
  const end = start.clone().addScaledVector(u, len - s0 - 0.04).addScaledVector(nt, 0.09);
  end.x = 0;
  const floor = new THREE.Vector3(end.x, 0.035, end.z);
  stretch(obj.getObjectByName('leg'), floor, end);
  obj.getObjectByName('foot2').position.set(end.x, 0, end.z);
  // Arm: from the front leg to the ankle roller spindle (between the legs, x = 0).
  const roller = rollerAt(J, 'ankles', undefined, new THREE.Vector3());
  stretch(obj.getObjectByName('arm'), new THREE.Vector3(end.x, Math.min(end.y, roller.y), end.z), new THREE.Vector3(end.x, roller.y, roller.z));
  // Brace: from under the back pad (top of the post) to the front leg; the bench becomes a one-piece frame.
  const p = obj.getObjectByName('post');
  stretch(obj.getObjectByName('brace'), new THREE.Vector3(0, p.position.y + p.scale.y, p.position.z), end);
  obj.userData.rollerMount = new THREE.Vector3(end.x, roller.y, roller.z);
}

/** Limb bones from which a line strapped to the body (cable, band) leaves. */
const BODY_ATTACH = { foot_L: ['foot_L', 'shin_L'], foot_R: ['foot_R', 'shin_R'], head: ['head', 'neck'] };
/** Body end of the cable. */
function attachPoint(attach, J, palm, out) {
  if (attach === 'hands') return palm('L', out).add(palm('R', _d)).multiplyScalar(0.5);
  if (attach === 'hand_L' || attach === 'hand_R') return palm(attach.slice(-1), out);
  if (attach === 'knees') return J.pos('shin_L', out);
  if (attach === 'head') return J.pos('head', out);
  return J.pos(attach, out); // e.g. foot_R
}
