import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { REQUIRED_KEYS, requiredKeysMissing } from '../lib/muscle-map.mjs';

const manifest = JSON.parse(readFileSync('public/model/manifest.json', 'utf8'));

describe('build output', () => {
  it('contains every required gym muscle', () => {
    expect(REQUIRED_KEYS.length).toBe(27);
    expect(requiredKeysMissing(new Set(manifest.muscles.map((m) => m.key)))).toEqual([]);
  });

  it('keeps muscles at the full source resolution', () => {
    expect(manifest.stats.muscleRatio).toBe(1);
    expect(manifest.stats.boneRatio).toBeGreaterThanOrEqual(0.6);
  });

  it('keeps the published model (body.gltf.json) under 10 MB', () => {
    expect(manifest.stats.jsonBytes).toBeLessThan(10 * 1024 * 1024);
  });

  it('embeds every buffer in body.gltf.json so the page never fetches another file', () => {
    const json = JSON.parse(readFileSync('public/model/body.gltf.json', 'utf8'));
    for (const b of json.buffers) if (b.uri) expect(b.uri.startsWith('data:')).toBe(true);
  });

  it('has well-formed mesh names and both sides for paired muscles', async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read('public/model/body.glb');
    const names = doc.getRoot().listNodes().map((n) => n.getName());
    const muscleNames = names.filter((n) => n.startsWith('m__'));
    for (const n of muscleNames) expect(n).toMatch(/^m__[a-z0-9_]+__(L|R|C)$/);
    expect(names).toContain('b__skeleton');
    const tendonNames = names.filter((n) => n.startsWith('t__'));
    for (const n of tendonNames) expect(n).toMatch(/^t__[a-z0-9_]+__(L|R)$/);
    for (const t of ['calcaneal_tendon', 'iliotibial_tract']) {
      expect(tendonNames).toContain(`t__${t}__L`);
      expect(tendonNames).toContain(`t__${t}__R`);
    }
    expect(manifest.tendons).toEqual(['calcaneal_tendon', 'iliotibial_tract']);
    for (const m of manifest.muscles) {
      if (m.sides.includes('C')) continue;
      expect(m.sides).toEqual(['L', 'R']);
      expect(muscleNames).toContain(`m__${m.key}__L`);
      expect(muscleNames).toContain(`m__${m.key}__R`);
    }
  });

  it('names the trapezius parts by where they sit: upper at the neck, lower down the back', async () => {
    // In Z-Anatomy the "Descending part" / "Ascending part" names are reversed with respect to the geometry: the part in the neck carries the name "Ascending".
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read('public/model/body.glb');
    const span = (name) => {
      const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
      // Decoding of the compressed positions (bind-space.js dequantMatrix): world matrix of the first joint × inverse bind matrix.
      const skin = node.getSkin(), ibm = skin.getInverseBindMatrices().getElement(0, []), J = skin.listJoints()[0].getWorldMatrix();
      const m = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = [0, 1, 2, 3].reduce((a, k) => a + J[k * 4 + r] * ibm[c * 4 + k], 0);
      const P = node.getMesh().listPrimitives()[0].getAttribute('POSITION'), el = [];
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, el);
        const y = m[1] * el[0] + m[5] * el[1] + m[9] * el[2] + m[13];
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return { lo, hi };
    };
    for (const s of ['L', 'R']) {
      const up = span(`m__trapezius_upper__${s}`), mid = span(`m__trapezius_middle__${s}`), low = span(`m__trapezius_lower__${s}`);
      expect(up.hi).toBeGreaterThan(mid.hi);
      expect(mid.lo).toBeGreaterThan(low.lo);
      expect(up.lo).toBeGreaterThan(low.lo);
    }
  });

  it('puts every muscle part where its name says (side, upper/lower, front/back, medial/lateral)', async () => {
    // Z-Anatomy names are not always reliable (trapezius upper/lower came out reversed): instead of the name, measure the centroid in the bind
    // pose. The model faces +z, the body's left is +x; "inner" is close to the midline (small |x|).
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read('public/model/body.glb');
    const center = new Map();
    for (const node of doc.getRoot().listNodes()) {
      if (!/^m__/.test(node.getName())) continue;
      const skin = node.getSkin(), ibm = skin.getInverseBindMatrices().getElement(0, []), J = skin.listJoints()[0].getWorldMatrix();
      const m = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = [0, 1, 2, 3].reduce((a, k) => a + J[k * 4 + r] * ibm[c * 4 + k], 0);
      const P = node.getMesh().listPrimitives()[0].getAttribute('POSITION'), el = [], c = [0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, el);
        for (let k = 0; k < 3; k++) c[k] += m[k] * el[0] + m[4 + k] * el[1] + m[8 + k] * el[2] + m[12 + k];
      }
      center.set(node.getName(), c.map((v) => v / P.getCount()));
    }
    // Side: the left part is at +x, the right part is its mirror (within 1 cm).
    for (const [name, c] of center) {
      const side = name.slice(-1);
      if (side === 'C') continue;
      expect(side === 'L' ? c[0] : -c[0], name).toBeGreaterThan(0);
      const twin = center.get(name.slice(0, -1) + (side === 'L' ? 'R' : 'L'));
      expect(Math.hypot(c[0] + twin[0], c[1] - twin[1], c[2] - twin[2]), name).toBeLessThan(0.01);
    }
    const up = (k) => center.get(`m__${k}__L`)[1], front = (k) => center.get(`m__${k}__L`)[2], out = (k) => center.get(`m__${k}__L`)[0];
    const above = [['pectoralis_major_clavicular', 'pectoralis_major_sternal'], ['rhomboid_minor', 'rhomboid_major'],
      ['serratus_posterior_superior', 'serratus_posterior_inferior'], ['supraspinatus', 'infraspinatus'], ['infraspinatus', 'teres_major'],
      ['teres_minor', 'teres_major'], ['triceps_brachii_long', 'triceps_brachii_medial'], ['triceps_brachii_lateral', 'triceps_brachii_medial'],
      ['biceps_femoris_long', 'biceps_femoris_short'], ['fibularis_longus', 'fibularis_brevis'], ['gluteus_medius', 'gluteus_maximus'],
      ['piriformis', 'gemelli'], ['gemelli', 'quadratus_femoris'], ['pronator_teres', 'pronator_quadratus'], ['longus_capitis', 'longus_colli'],
      ['extensor_digitorum_brevis', 'flexor_digitorum_brevis']];
    const ahead = [['deltoid_anterior', 'deltoid_lateral'], ['deltoid_lateral', 'deltoid_posterior'], ['subscapularis', 'infraspinatus'],
      ['biceps_brachii_long', 'triceps_brachii_long'], ['biceps_brachii_short', 'triceps_brachii_long'], ['brachialis', 'triceps_brachii_lateral'],
      ['flexor_carpi_radialis', 'extensor_carpi_radialis_longus'], ['flexor_digitorum_superficialis', 'extensor_digitorum'],
      ['rectus_femoris', 'biceps_femoris_long'], ['adductor_longus', 'adductor_brevis'], ['adductor_brevis', 'adductor_magnus_adductor'],
      ['adductor_magnus_adductor', 'adductor_magnus_hamstring'], ['tibialis_anterior', 'soleus'], ['soleus', 'gastrocnemius_medial'],
      ['gluteus_medius', 'gluteus_maximus'], ['sternocleidomastoid', 'splenius']];
    const outside = [['deltoid_lateral', 'deltoid_anterior'], ['deltoid_lateral', 'deltoid_posterior'], ['biceps_brachii_long', 'biceps_brachii_short'],
      ['triceps_brachii_lateral', 'triceps_brachii_long'], ['vastus_lateralis', 'vastus_medialis'], ['biceps_femoris_long', 'semitendinosus'],
      ['biceps_femoris_long', 'semimembranosus'], ['gastrocnemius_lateral', 'gastrocnemius_medial'], ['extensor_carpi_radialis_longus', 'extensor_carpi_ulnaris'],
      ['flexor_carpi_radialis', 'flexor_carpi_ulnaris'], ['abductor_pollicis_brevis', 'abductor_digiti_minimi_hand'], ['abductor_digiti_minimi_foot', 'abductor_hallucis']];
    for (const [a, b] of above) expect(up(a), `${a} above ${b}`).toBeGreaterThan(up(b));
    for (const [a, b] of ahead) expect(front(a), `${a} in front of ${b}`).toBeGreaterThan(front(b));
    for (const [a, b] of outside) expect(out(a), `${a} lateral to ${b}`).toBeGreaterThan(out(b));
  });

  it('skins every mesh to the same 21-joint skeleton with valid weights', async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read('public/model/body.glb');
    // Compression (quantize) writes each mesh its own copy of the skin; all must use the same 19 joint nodes.
    const skins = doc.getRoot().listSkins();
    expect(manifest.joints).toHaveLength(21);
    const jointNodes = skins[0].listJoints();
    expect(jointNodes.map((j) => j.getName())).toEqual(manifest.joints.map((j) => `j__${j}`));
    for (const s of skins) expect(s.listJoints()).toEqual(jointNodes);
    for (const node of doc.getRoot().listNodes().filter((n) => n.getMesh())) {
      expect(node.getSkin()).toBeTruthy();
      for (const prim of node.getMesh().listPrimitives()) {
        const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
        expect(J && W).toBeTruthy();
        // Sum of vertex weights ≈ 1 (8-bit compression tolerance).
        const el = [];
        for (const i of [0, Math.floor(W.getCount() / 2), W.getCount() - 1]) {
          W.getElement(i, el);
          expect(el.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
        }
      }
    }
  });
});
