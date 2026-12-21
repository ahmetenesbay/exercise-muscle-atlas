import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { QA_VIEWS, qaCamera } from '../qa-views.js';

const box = new THREE.Box3(new THREE.Vector3(-0.3, 0, -0.5), new THREE.Vector3(0.3, 1.8, 0.5));
describe('QA views (tester için 6 açı)', () => {
  it('has six named views: front, back, left, right, top, three-quarter', () => {
    expect(QA_VIEWS.map((v) => v.name)).toEqual(['on', 'arka', 'sol', 'sag', 'ust', 'capraz']);
  });
  it('places each camera on its own side of the body, looking at the box centre', () => {
    const c = box.getCenter(new THREE.Vector3());
    const at = (n) => qaCamera(box, QA_VIEWS.find((v) => v.name === n), 35);
    expect(at('on').position.z).toBeGreaterThan(box.max.z);
    expect(at('arka').position.z).toBeLessThan(box.min.z);
    expect(at('sol').position.x).toBeGreaterThan(box.max.x); // modelin sol tarafı +x
    expect(at('sag').position.x).toBeLessThan(box.min.x);
    expect(at('ust').position.y).toBeGreaterThan(box.max.y);
    for (const v of QA_VIEWS) expect(qaCamera(box, v, 35).target.distanceTo(c)).toBeLessThan(1e-9);
  });
  // Yatan vücut: 0.6 geniş, 0.4 yüksek, 2 m uzun (ab wheel, plank gibi).
  const lying = new THREE.Box3(new THREE.Vector3(-0.3, 0, -1), new THREE.Vector3(0.3, 0.4, 1));
  const project = (b, view) => {
    const { position, target } = qaCamera(b, view, 35);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
    cam.position.copy(position); cam.lookAt(target); cam.updateMatrixWorld();
    const pts = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push(new THREE.Vector3(x, y, z).project(cam));
    return pts;
  };
  it('keeps every corner of the box inside the frame from every view', () => {
    for (const b of [box, lying]) for (const v of QA_VIEWS) for (const p of project(b, v)) {
      expect(Math.abs(p.x), v.name).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y), v.name).toBeLessThanOrEqual(1);
    }
  });
  it('frames tightly: the box fills most of the frame from every view (no tiny figure)', () => {
    for (const b of [box, lying]) for (const v of QA_VIEWS) {
      const pts = project(b, v);
      const fill = Math.max(...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
      expect(fill, `${v.name}`).toBeGreaterThan(0.85);
    }
  });
});

import { QA_REGIONS } from '../qa-views.js';
import { JOINT_NAMES } from '../motion/pose.js';
describe('QA close-up regions', () => {
  it('only names real joints', () => {
    for (const joints of Object.values(QA_REGIONS)) for (const j of joints) expect(JOINT_NAMES).toContain(j);
  });
});
