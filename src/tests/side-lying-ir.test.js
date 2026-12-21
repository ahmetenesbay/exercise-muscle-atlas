// Yan yatarak iç rotasyon: ALTTAKİ kol çalışır (denetim side_lying_internal_rotation #1, 2026-12-19: üstteki kol çalışıyordu, dambıl yer
// çekimi yönünde iniyordu; iç rotasyonun yükü yer çekimine karşı ancak alttaki kolda kalkar). Dirsek yere yakın 90° bükük, üst kol yerde
// gövdenin önünde; ön kol yerden karna doğru yukarı kalkar.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';

const id = 'side_lying_internal_rotation';
const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
const Fs = Array.from({ length: 16 }, (_, i) => fk(samplePose(m.keys, i / 16)));
const deg = (a, b) => (a.angleTo(b) * 180) / Math.PI;

describe('side-lying internal rotation: the bottom arm lifts the dumbbell against gravity', () => {
  it('the dumbbell is in the bottom (left) hand; the body lies on its left side', () => {
    expect(m.props.find((p) => p.type === 'dumbbell').attach).toBe('hand_L');
    expect(m.work?.arms).toBe('L');
    for (const F of Fs) expect(F.pos.upperarm_L.y, 'left shoulder below the right').toBeLessThan(F.pos.upperarm_R.y - 0.2);
  });
  it('the elbow stays near the floor, bent ~90°, the upper arm still (rotation about its own axis)', () => {
    const u0 = Fs[0].pos.forearm_L.clone().sub(Fs[0].pos.upperarm_L).normalize();
    for (const [i, F] of Fs.entries()) {
      const u = F.pos.forearm_L.clone().sub(F.pos.upperarm_L).normalize(), f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
      expect(F.pos.forearm_L.y, `${i} elbow near the floor`).toBeLessThan(0.12);
      // Modelde dirsek eklemi üst kolun kendi dönme ekseninin 1–2 cm dışında: eksen etrafında 90° dönüşte omuz→dirsek çizgisi ~6° oynar.
      expect(deg(u, u0), `${i} upper arm still`).toBeLessThan(8);
      expect(deg(u, f), `${i} elbow ~90°`).toBeGreaterThan(75);
      expect(deg(u, f), `${i} elbow ~90°`).toBeLessThan(105);
    }
  });
  it('the forearm starts on the floor pointing away from the body and rises toward the belly', () => {
    const at = (t) => fk(samplePose(m.keys, t));
    const a = at(0), b = at(0.5);
    const f0 = a.pos.hand_L.clone().sub(a.pos.forearm_L).normalize();
    expect(Math.abs(f0.y), 'start: forearm flat on the floor').toBeLessThan(0.35);
    expect(b.pos.hand_L.y - a.pos.hand_L.y, 'the hand rises').toBeGreaterThan(0.15);
    const belly = a.pos.spine.clone();
    expect(b.pos.hand_L.distanceTo(belly), 'end: the hand toward the belly').toBeLessThan(a.pos.hand_L.distanceTo(belly) - 0.08);
  });
});

describe('side-lying internal rotation: the idle top arm rests on the body', () => {
  // Yeniden denetim 2026-12-19 (a): üstteki sağ kol havada, gövde boyunca 30–40° kalkık görünüyordu (eklem çizgisinde 13° yukarı, el
  // kalçanın 14 cm üstünde). Gerçekte üstteki kol gövdenin yanında yatar, el kalçada / uylukta.
  it('the top hand lies on the hip or thigh and the top upper arm is not raised', async () => {
    const { zarfDeepest } = await import('../motion/zarf.js');
    const { handPoints } = await import('../motion/hulls.js');
    for (const [i, F] of Fs.entries()) {
      const d = zarfDeepest(F, handPoints(F, 'R'), ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R']);
      expect(d, `${i} top hand on the body (m)`).toBeGreaterThan(-0.02);
      const u = F.pos.forearm_R.clone().sub(F.pos.upperarm_R).normalize();
      expect((Math.asin(u.y) * 180) / Math.PI, `${i} top upper arm rise (°)`).toBeLessThan(8);
    }
  });
});
