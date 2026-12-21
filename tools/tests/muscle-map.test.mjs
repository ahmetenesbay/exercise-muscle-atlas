import { describe, it, expect } from 'vitest';
import { classifyMuscle, classifyTendon, TENDONS, MUSCLES, REQUIRED_KEYS, requiredKeysMissing } from '../lib/muscle-map.mjs';

describe('classifyMuscle', () => {
  it('maps a left-side Z-Anatomy mesh to key, side and region', () => {
    expect(classifyMuscle('Long_head_of_biceps_brachiil')).toEqual({ key: 'biceps_brachii_long', side: 'L', region: 'Upper arm' });
  });

  it('maps the right side with suffix r', () => {
    expect(classifyMuscle('Latissimus_dorsi_muscler')).toEqual({ key: 'latissimus_dorsi', side: 'R', region: 'Back' });
  });

  it('maps deltoid parts to separate heads', () => {
    expect(classifyMuscle('Clavicular_part_of_deltoid_musclel').key).toBe('deltoid_anterior');
    expect(classifyMuscle('Acromial_part_of_deltoid_musclel').key).toBe('deltoid_lateral');
    expect(classifyMuscle('Scapular_spinal_part_of_deltoid_musclel').key).toBe('deltoid_posterior');
  });

  it('merges gym-irrelevant sub-parts into one key', () => {
    expect(classifyMuscle('(Abdominal_part_of_pectoralis_major_muscle)l').key).toBe('pectoralis_major_sternal');
    expect(classifyMuscle('Humeral_head_of_flexor_carpi_ulnarisr').key).toBe('flexor_carpi_ulnaris');
    expect(classifyMuscle('Ulnar_head_of_flexor_carpi_ulnarisr').key).toBe('flexor_carpi_ulnaris');
  });

  it('excludes facial expression muscles, tendons, bursae and rotatores', () => {
    for (const n of ['Orbicularis_oculi_musclel', 'Tendon_of_extensor_digitorum_longusr',
      'Suprapatellar_bursal', 'Rotatoresl', 'Iliotibial_tractl']) {
      expect(classifyMuscle(n)).toBeNull();
    }
  });

  it('maps the midline linea alba into rectus abdominis so the ray cannot pass between the recti', () => {
    expect(classifyMuscle('Linea_alba')).toEqual({ key: 'rectus_abdominis', side: 'C', region: 'Core' });
  });

  it('every table entry has a known region', () => {
    const regions = new Set(['Head', 'Neck', 'Shoulders', 'Chest', 'Back', 'Core', 'Upper arm', 'Forearm', 'Hand', 'Hips', 'Thigh', 'Lower leg', 'Foot']);
    for (const m of MUSCLES) expect(regions.has(m.region)).toBe(true);
  });
});

describe('REQUIRED_KEYS', () => {
  it('has 27 entries', () => {
    expect(REQUIRED_KEYS).toHaveLength(27);
  });

  it('treats a split muscle as present when any head is present', () => {
    const present = new Set(MUSCLES.map((m) => m.key));
    expect(requiredKeysMissing(present)).toEqual([]);
    present.delete('latissimus_dorsi');
    expect(requiredKeysMissing(present)).toEqual(['latissimus_dorsi']);
  });
});

describe('classifyTendon', () => {
  it('maps the Achilles tendon and IT band to non-clickable tendon keys', () => {
    expect(classifyTendon('Calcaneal_tendonl')).toEqual({ key: 'calcaneal_tendon', side: 'L' });
    expect(classifyTendon('Iliotibial_tractr')).toEqual({ key: 'iliotibial_tract', side: 'R' });
    // Palmar and plantar aponeuroses look like an opaque sheet covering the hand/foot muscles: not taken.
    expect(classifyTendon('Palmar_aponeurosisl')).toBeNull();
    expect(classifyTendon('Biceps_brachii_muscle')).toBeNull();
    expect(TENDONS.map((t) => t.key)).toEqual(['calcaneal_tendon', 'iliotibial_tract']);
  });

  it('never treats a tendon as a muscle', () => {
    for (const n of ['Calcaneal_tendonl', 'Iliotibial_tractl', 'Palmar_aponeurosisl', 'Plantar_aponeurosisl']) expect(classifyMuscle(n)).toBeNull();
  });
});

describe('trainable muscles added on 15 Dec', () => {
  it('maps the hand, foot, neck, jaw, breathing and pelvic floor muscles that exercise can grow', () => {
    expect(classifyMuscle('Abductor_pollicis_brevisl')).toEqual({ key: 'abductor_pollicis_brevis', side: 'L', region: 'Hand' });
    expect(classifyMuscle('Deep_head_of_flexor_pollicis_brevisr')).toEqual({ key: 'flexor_pollicis_brevis', side: 'R', region: 'Hand' });
    expect(classifyMuscle('Pronator_quadratusl')).toEqual({ key: 'pronator_quadratus', side: 'L', region: 'Forearm' });
    expect(classifyMuscle('Abductor_hallucisr')).toEqual({ key: 'abductor_hallucis', side: 'R', region: 'Foot' });
    expect(classifyMuscle('Transverse_head_of_adductor_hallucisl')).toEqual({ key: 'adductor_hallucis', side: 'L', region: 'Foot' });
    expect(classifyMuscle('Longus_colli_musclel')).toEqual({ key: 'longus_colli', side: 'L', region: 'Neck' });
    expect(classifyMuscle('Obliquus_inferior_capitis_muscler')).toEqual({ key: 'suboccipitals', side: 'R', region: 'Neck' });
    expect(classifyMuscle('Deep_part_of_masseterl')).toEqual({ key: 'masseter', side: 'L', region: 'Head' });
    expect(classifyMuscle('Temporalis_muscler')).toEqual({ key: 'temporalis', side: 'R', region: 'Head' });
    expect(classifyMuscle('Diaphragm')).toEqual({ key: 'diaphragm', side: 'C', region: 'Chest' });
    expect(classifyMuscle('Pubo-analis_musclel')).toEqual({ key: 'levator_ani', side: 'L', region: 'Hips' });
    expect(classifyMuscle('Pyramidalis_muscler')).toEqual({ key: 'pyramidalis', side: 'R', region: 'Core' });
  });

  it('leaves out muscles exercise does not grow (facial expression, platysma, throat)', () => {
    for (const n of ['Zygomaticus_major_musclel', 'Platysmal', 'Sternohyoid_musclel', 'Frontalis_musclel', 'Inferior_pharyngeal_constrictorl']) expect(classifyMuscle(n)).toBeNull();
  });
});
