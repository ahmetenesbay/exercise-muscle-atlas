// Bütün makineler: mavi parça yok; bacak makinelerinin kolları sert ve çalışan eklemin ekseninde döner, ucu pedde / silindirde;
// elleri boşta kalan makinelerde yan tutamaklar avuçlarda.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { MACHINE_OF } from '../motion/equipment.js';
import { legPadCenter, hipPadLeverEnd, sideHandleAt } from '../motion/machines.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const frames = (m, n = 16) => Array.from({ length: n }, (_, f) => fk(samplePose(m.keys, f / n)));
const machineOf = (m) => m.props.find((p) => p.type === 'machine');

describe('no blue machine parts', () => {
  for (const id of Object.keys(MACHINE_OF)) {
    it(id, () => {
      const m = motionOf(id);
      const obj = createProp(machineOf(m));
      placeProp(obj, jointsOf(fk(m.keys[0])));
      obj.traverse((o) => {
        if (!o.isMesh) return;
        const { r, g, b } = o.material.color;
        // Doğrusal renk: eski mavi kol (#2d5a86) b/maks(r,g) ≈ 2,3; çerçeve / krom gibi nötr griler < 1,4.
        expect(b / Math.max(r, g, 1e-3), `${id} ${o.parent?.name ?? ''} is blue`).toBeLessThan(1.6);
      });
    });
  }
});

describe('leg machine levers are rigid and turn about the trained joint', () => {
  const ids = Object.keys(MACHINE_OF).filter((id) => ['leg_ext', 'leg_curl_seated', 'leg_curl_lying', 'calf_seated', 'tib', 'hip_ab'].includes(MACHINE_OF[id]));
  it('covers the leg machines', () => expect(ids.length).toBeGreaterThanOrEqual(7));
  for (const id of ids) {
    it(`${id}: the lever only turns about its fixed pivot axis and its end stays at the pad`, () => {
      const m = motionOf(id);
      const spec = machineOf(m);
      expect(spec.lever, 'rigid lever spec').toBeTruthy();
      const obj = createProp(spec);
      const ax = new THREE.Vector3(...spec.lever.axis);
      const ref = {};
      for (const [f, F] of frames(m).entries()) {
        placeProp(obj, jointsOf(F));
        for (const s of ['L', 'R']) {
          const lever = obj.getObjectByName(`lever_${s}`);
          // Dönme ekseni sabit (dünya x ya da y); konum pivotta.
          expect(ax.clone().applyQuaternion(lever.quaternion).dot(ax)).toBeCloseTo(1, 6);
          const p0 = ref[s]?.p ?? lever.position.clone();
          expect(lever.position.distanceTo(p0)).toBeLessThan(1e-9);
          const end = lever.userData.end.clone().applyQuaternion(lever.quaternion).add(lever.position);
          const r = end.distanceTo(lever.position);
          ref[s] ??= { p: p0, r };
          expect(r).toBeCloseTo(ref[s].r, 6);
          // Uç, pedin / silindirin yanında (silindir mili ±0,21 m; kalça makinesinde diz pedi).
          let pad;
          if (MACHINE_OF[id] === 'hip_ab') {
            // Kalça makinesi: uç diz pedinin dış yanında (dış ped) ya da pedin altında pivot hizasında (iç ped).
            pad = obj.getObjectByName(`kneepad_${s}`).position.clone();
            // Ped dizin yanında kalır.
            expect(Math.hypot(pad.x - F.pos[`shin_${s}`].x, pad.z - F.pos[`shin_${s}`].z) - spec.padOut, `f${f} ${s} knee pad off the knee`).toBeLessThan(0.03);
            const side = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.getObjectByName(`kneepad_${s}`).quaternion).multiplyScalar(s === 'L' ? 1 : -1);
            if (spec.pads === 'inside') side.negate();
            hipPadLeverEnd(pad, spec.pads === 'inside', s === 'L' ? 1 : -1, side);
          } else pad = legPadCenter(MACHINE_OF[id], jointsOf(F), new THREE.Vector3()).add(new THREE.Vector3(0.2 * (s === 'L' ? 1 : -1), 0, 0));
          expect(end.distanceTo(pad), `f${f} ${s} lever end → pad (m)`).toBeLessThan(0.015);
        }
      }
    });
  }
});

describe('idle hands hold side handles', () => {
  const ids = Object.keys(MACHINE_OF).filter((id) => {
    const spec = machineOf(motionOf(id));
    return spec?.sideHandles && typeof spec.sideHandles === 'object';
  });
  it('lying leg curl has front handles', () => expect(ids).toContain('lying_leg_curl'));
  // Tutamaklı makinelerde iki el tutamakta: leg press'te koltuğun yan tutamakları, hack squat / ayakta calf'ta omuz pedlerinin
  // tutamakları (pedlerle birlikte kayar). Eskiden leg press'te eller dizde / kalça yanında havadaydı (tutamak boş), hack squat'ta
  // tutamak eli izleyen yüzen bir saptı (denetim leg_press #2, hack_squat #1).
  it('every machine with handles has the hands on them', () => {
    expect(ids).toEqual(expect.arrayContaining(['leg_press', 'leg_press_calf_raise', 'hack_squat', 'standing_calf_raise', 'lying_leg_curl']));
  });
  for (const id of ids) {
    it(`${id}: the palms stay on the handles through the rep`, () => {
      const m = motionOf(id);
      const h = machineOf(m).sideHandles;
      for (const [f, F] of frames(m).entries()) for (const s of ['L', 'R']) {
        const at = sideHandleAt(h[s], jointsOf(F), new THREE.Vector3());
        expect(gripPoint(F, s, new THREE.Vector3()).distanceTo(at), `f${f} ${s} palm → handle (m)`).toBeLessThan(0.015);
      }
    });
    // Tutamağı tutan kol gövdenin yanında: üst kol göğsün orta düzleminden en çok 40° yana açılır. Eskiden yatarak leg curl'de kollar
    // 62° "kanat gibi" açıktı (denetim lying_leg_curl #1).
    it(`${id}: the elbows stay by the body (no winged arms)`, () => {
      const m = motionOf(id);
      for (const [f, F] of frames(m).entries()) for (const s of ['L', 'R']) {
        const u = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]).applyQuaternion(F.quat.chest.clone().invert()).normalize();
        expect(THREE.MathUtils.radToDeg(Math.asin(Math.abs(u.x))), `f${f} ${s} upper arm out to the side (°)`).toBeLessThanOrEqual(40);
      }
    });
  }
});

describe('lying leg curl machine', () => {
  it('the body lies on the machine pads, knees just past the pad end, the lever pivots at the knees', () => {
    const m = motionOf('lying_leg_curl');
    expect(m.props.some((p) => p.type === 'pad')).toBe(false);
    const spec = machineOf(m);
    const F = fk(m.keys[0]);
    const lp = new THREE.Vector3(...spec.leverPivot);
    expect(Math.abs(lp.y - F.pos.shin_L.y)).toBeLessThan(0.02);
    expect(Math.abs(lp.z - F.pos.shin_L.z)).toBeLessThan(0.02);
    const obj = createProp(spec);
    placeProp(obj, jointsOf(F));
    // Pedler (döşeme): gövdenin hemen altında, dizlerin ötesine taşmaz.
    const box = new THREE.Box3();
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { if (o.isMesh && o.material.name === '' && o.material.roughness === 0.85) box.expandByObject(o); });
    expect(box.max.y).toBeLessThan(F.pos.chest.y - 0.08);
    expect(box.max.y).toBeGreaterThan(F.pos.chest.y - 0.16);
    expect(box.min.z).toBeGreaterThan(F.pos.shin_L.z);
  });
});
