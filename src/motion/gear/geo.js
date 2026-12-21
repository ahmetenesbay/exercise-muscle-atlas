// Equipment geometry helpers: they produce placed geometry (transformed into world / group space); Batch merges
// it into one mesh per material (many small parts = few draw calls). Corners are rounded:
// frame tube with capsule ends, pads RoundedBox, plate / dumbbell head LatheGeometry / ExtrudeGeometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const X = new THREE.Vector3(1, 0, 0);
export const Y = new THREE.Vector3(0, 1, 0);
export const Z = new THREE.Vector3(0, 0, 1);
export const V = (a) => new THREE.Vector3(...a);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

/** Rotation with local y = up and local z = the component of fwd perpendicular to up. */
export function orientQuat(up, fwd, out = new THREE.Quaternion()) {
  const u = _v.copy(up).normalize();
  const z = _w.copy(fwd).addScaledVector(u, -fwd.dot(u));
  if (z.lengthSq() < 1e-8) z.copy(Math.abs(u.z) < 0.9 ? Z : X).addScaledVector(u, -(Math.abs(u.z) < 0.9 ? u.z : u.x));
  z.normalize();
  const x = new THREE.Vector3().crossVectors(u, z);
  return out.setFromRotationMatrix(_m.makeBasis(x, u.clone(), z.clone()));
}
/** Moves the geometry into the (center, up, forward) frame. */
export function put(geo, center, up = Y, fwd = Z) {
  const q = orientQuat(up, fwd, _q);
  geo.applyMatrix4(_m.compose(center ?? _v.set(0, 0, 0), q, _s));
  return geo;
}
/** Moves a geometry lying along the y axis so that its axis is `axis`. */
export function along(geo, center, axis) {
  _q.setFromUnitVectors(Y, _w.copy(axis).normalize());
  geo.applyMatrix4(_m.compose(center ?? _v.set(0, 0, 0), _q, _s));
  return geo;
}

/** Cylinder a→b (radius rA at a, rB at b). */
export function cyl(a, b, rA, seg = 14, rB = rA) {
  const d = new THREE.Vector3().subVectors(b, a);
  return along(new THREE.CylinderGeometry(rB, rA, Math.max(1e-4, d.length()), seg, 1), new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), d);
}
/** Round-ended tube (frame tube): a→b, hemispherical end caps. */
export function capsule(a, b, r, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a);
  return along(new THREE.CapsuleGeometry(r, Math.max(0, d.length() - 2 * r), 3, seg), new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), d);
}
/** Rounded box: size [x, y, z] along local axes. */
export function rbox(size, center, up = Y, fwd = Z, radius = 0.01, seg = 2) {
  const r = Math.min(radius, Math.min(...size) / 2 - 1e-4);
  return put(new RoundedBoxGeometry(size[0], size[1], size[2], seg, r), center, up, fwd);
}
export function sphere(center, r, seg = 12) {
  return put(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)), center);
}
/** Profile (x = radius, y = height) revolved around the y axis; its axis then becomes `axis`. */
export function lathe(profile, center, axis = Y, seg = 24) {
  return along(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg), center, axis);
}
/** Smooth tube through the points (cable, curved bar, handle loop). */
export function tube(points, r, seg = 48, radial = 8, closed = false) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed, 'centripetal'), seg, r, radial, closed);
}
/** Ring: axis is `axis` (flat along the axis). */
export function ring(center, axis, R, r, arc = Math.PI * 2, seg = 24) {
  return put(new THREE.TorusGeometry(R, r, 8, seg, arc), center, axis.clone().cross(Math.abs(axis.y) < 0.9 ? Y : X).normalize(), axis);
}
/** Hexagonal prism (dumbbell head): thickness along the axis, chamfered edges. */
export function hexPrism(center, axis, R, thick, bevel = 0.006) {
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6, x = (R - bevel) * Math.cos(a), y = (R - bevel) * Math.sin(a);
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1 });
  g.translate(0, 0, -(thick - 2 * bevel) / 2);
  const dir = axis.clone().normalize();
  return put(g, center, Math.abs(dir.y) < 0.9 ? Y : X, dir);
}

/**
 * Olympic plate: axis y, centered. 50 mm hole, embossed hub ring, rim band and lettering rings.
 * Returns two parts: body (iron) and hub ring (steel).
 */
export function plateParts(R, t, center, axis, seg = 40) {
  const h = t / 2, fl = h - 0.004, rh = 0.0255, rim = Math.max(0.012, R * 0.08);
  const top = [[R, fl], [R - 0.003, h], [R - rim, h], [R - rim - 0.003, fl]];
  for (const rr of [0.17, 0.135]) if (rr < R - rim - 0.02) top.push([rr + 0.004, fl], [rr + 0.002, h - 0.001], [rr - 0.002, h - 0.001], [rr - 0.004, fl]);
  top.push([0.07, fl], [0.064, h - 0.002], [0.045, h - 0.002], [0.04, fl], [rh + 0.002, fl]);
  // Contour: bottom face (inside to outside) → outer edge → top face (outside to inside) → hole wall (faces point outward)
  const bottom = top.map(([r, y]) => [r, -y]).reverse();
  const outline = [...bottom, ...top, [rh, fl], [rh, -fl]];
  const hub = [[rh + 0.0005, -h - 0.003], [0.036, -h - 0.003], [0.036, h + 0.003], [rh + 0.0005, h + 0.003]];
  return {
    iron: lathe(outline, center, axis, seg),
    hub: lathe(hub, center, axis, 24),
  };
}

/** Per-material merger. */
export class Batch {
  constructor() { this.by = new Map(); }
  add(mat, ...geos) {
    const list = this.by.get(mat) ?? [];
    for (const g of geos) list.push(g.index ? g.toNonIndexed() : g);
    this.by.set(mat, list);
    return this;
  }
  /** Builds one mesh per material and adds it to `parent`. */
  build(parent = new THREE.Group()) {
    for (const [mat, list] of this.by) {
      for (const g of list) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      const merged = mergeGeometries(list, false);
      if (merged) parent.add(new THREE.Mesh(merged, mat));
    }
    return parent;
  }
}
