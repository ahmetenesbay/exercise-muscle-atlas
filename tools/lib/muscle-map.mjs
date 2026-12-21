// Z-Anatomy mesh names → atlas muscle keys.
// Each row: [key, region, Z-Anatomy base names (without trailing l/r)].
// The criterion is not size but whether exercise can grow it: mimic muscles, platysma, larynx/tongue muscles, weakly evidenced deep muscles such as
// intercostals and rotatores, tendons, bursae and fasciae are left out.

const TABLE = [
  // Head (chewing muscles: thicken with hard gum/chewing training)
  ['masseter', 'Head', ['Superficial_part_of_masseter', 'Deep_part_of_masseter']],
  ['temporalis', 'Head', ['Temporalis_muscle']],
  // Neck
  ['sternocleidomastoid', 'Neck', ['Sternocleidomastoid_muscle']],
  ['splenius', 'Neck', ['Splenius_capitis_muscle', 'Splenius_colli_muscle']],
  ['levator_scapulae', 'Neck', ['Levator_scapulae']],
  ['scalenes', 'Neck', ['Scalenus_anterior_muscle', 'Scalenus_medius_muscle', 'Scalenus_posterior_muscle']],
  ['longus_colli', 'Neck', ['Longus_colli_muscle']],
  ['longus_capitis', 'Neck', ['Longus_capitis_muscle']],
  ['suboccipitals', 'Neck', ['Rectus_posterior_major_capitis_muscle', 'Rectus_posterior_minor_capitis_muscle', 'Obliquus_superior_capitis_muscle', 'Obliquus_inferior_capitis_muscle']],
  // Shoulder
  ['deltoid_anterior', 'Shoulders', ['Clavicular_part_of_deltoid_muscle']],
  ['deltoid_lateral', 'Shoulders', ['Acromial_part_of_deltoid_muscle']],
  ['deltoid_posterior', 'Shoulders', ['Scapular_spinal_part_of_deltoid_muscle']],
  ['supraspinatus', 'Shoulders', ['Supraspinatus_muscle']],
  ['infraspinatus', 'Shoulders', ['Infraspinatus_muscle']],
  ['teres_minor', 'Shoulders', ['Teres_minor_muscle']],
  ['subscapularis', 'Shoulders', ['Subscapularis_muscle']],
  ['teres_major', 'Shoulders', ['Teres_major_muscle']],
  // Chest
  ['pectoralis_major_clavicular', 'Chest', ['Clavicular_head_of_pectoralis_major_muscle']],
  ['pectoralis_major_sternal', 'Chest', ['Sternocostal_head_of_pectoralis_major_muscle', '(Abdominal_part_of_pectoralis_major_muscle)']],
  ['pectoralis_minor', 'Chest', ['Pectoralis_minor_muscle']],
  ['serratus_anterior', 'Chest', ['Serratus_anterior_muscle']],
  ['diaphragm', 'Chest', ['Diaphragm']],
  // Back
  // In Z-Anatomy the descending/ascending part names are reversed relative to the geometry: the "Ascending" part runs from the skull to the shoulder (upper trapezius),
  // the "Descending" part from mid back to the shoulder blade (lower trapezius). Matched by position.
  ['trapezius_upper', 'Back', ['Ascending_part_of_trapezius_muscle']],
  ['trapezius_middle', 'Back', ['Transverse_part_of_trapezius_muscle']],
  ['trapezius_lower', 'Back', ['Descending_part_of_trapezius_muscle']],
  ['latissimus_dorsi', 'Back', ['Latissimus_dorsi_muscle']],
  ['rhomboid_major', 'Back', ['Rhomboid_major_muscle']],
  ['rhomboid_minor', 'Back', ['Rhomboid_minor_muscle']],
  ['serratus_posterior_superior', 'Back', ['Serratus_posterior_superior_muscle']],
  ['serratus_posterior_inferior', 'Back', ['Serratus_posterior_inferior_muscle']],
  ['iliocostalis', 'Back', ['Iliocostalis_lumborum_muscle', 'Iliocostalis_thoracis_muscle', 'Iliocostalis_colli_muscle']],
  ['longissimus', 'Back', ['Longissimus_thoracis_muscle', 'Longissimus_colli_muscle', 'Longissimus_capitis_muscle']],
  ['spinalis', 'Back', ['Spinalis_thoracis_muscle', 'Spinalis_colli_muscle', 'Spinalis_capitis_muscle']],
  ['semispinalis', 'Back', ['Semispinalis_thoracis_muscle', 'Semispinalis_colli_muscle']],
  ['multifidus', 'Back', ['Multifidus_thoracis_muscle', 'Multifidus_lumborum_muscle', 'Multifidus_colli_muscle']],
  ['quadratus_lumborum', 'Back', ['Quadratus_lumborum_muscle']],
  // Abdomen
  ['rectus_abdominis', 'Core', ['Rectus_abdominis_muscle', 'Linea_alba']],
  ['external_oblique', 'Core', ['External_abdominal_oblique_muscle']],
  ['internal_oblique', 'Core', ['Internal_abdominal_oblique_muscle']],
  ['transversus_abdominis', 'Core', ['Transversus_abdominis_muscle']],
  ['pyramidalis', 'Core', ['Pyramidalis_muscle']],
  // Upper arm
  ['biceps_brachii_long', 'Upper arm', ['Long_head_of_biceps_brachii']],
  ['biceps_brachii_short', 'Upper arm', ['Short_head_of_biceps_brachii']],
  ['brachialis', 'Upper arm', ['Brachialis_muscle']],
  ['coracobrachialis', 'Upper arm', ['Coracobrachialis_muscle']],
  ['triceps_brachii_long', 'Upper arm', ['Long_head_of_triceps_brachii']],
  ['triceps_brachii_lateral', 'Upper arm', ['Lateral_head_of_triceps_brachii']],
  ['triceps_brachii_medial', 'Upper arm', ['Medial_head_of_triceps_brachii']],
  ['anconeus', 'Upper arm', ['Anconeus_muscle']],
  // Forearm
  ['brachioradialis', 'Forearm', ['Brachioradialis_muscle']],
  ['extensor_carpi_radialis_longus', 'Forearm', ['Extensor_carpi_radialis_longus']],
  ['extensor_carpi_radialis_brevis', 'Forearm', ['Extensor_carpi_radialis_brevis']],
  ['extensor_digitorum', 'Forearm', ['Extensor_digitorum']],
  ['extensor_digiti_minimi', 'Forearm', ['Extensor_digiti_minimi']],
  ['extensor_carpi_ulnaris', 'Forearm', ['Humeral_head_of_extensor_carpi_ulnaris', 'Ulnar_head_of_extensor_carpi_ulnaris']],
  ['abductor_pollicis_longus', 'Forearm', ['Abductor_pollicis_longus']],
  ['extensor_pollicis_longus', 'Forearm', ['Extensor_pollicis_longus']],
  ['extensor_pollicis_brevis', 'Forearm', ['Extensor_pollicis_brevis']],
  ['extensor_indicis', 'Forearm', ['Extensor_indicis']],
  ['supinator', 'Forearm', ['Supinator']],
  ['pronator_teres', 'Forearm', ['Superficial_head_of_pronator_teres', 'Deep_head_of_pronator_teres']],
  ['flexor_carpi_radialis', 'Forearm', ['Flexor_carpi_radialis']],
  ['palmaris_longus', 'Forearm', ['Palmaris_longus_muscle']],
  ['flexor_carpi_ulnaris', 'Forearm', ['Humeral_head_of_flexor_carpi_ulnaris', 'Ulnar_head_of_flexor_carpi_ulnaris']],
  ['flexor_digitorum_superficialis', 'Forearm', ['Humero-ulnar_head_of_flexor_digitorum_superficialis', 'Radial_head_of_flexor_digitorum_superficialis']],
  ['flexor_digitorum_profundus', 'Forearm', ['Flexor_digitorum_profundus']],
  ['flexor_pollicis_longus', 'Forearm', ['Flexor_pollicis_longus']],
  ['pronator_quadratus', 'Forearm', ['Pronator_quadratus']],
  // Hand
  ['abductor_pollicis_brevis', 'Hand', ['Abductor_pollicis_brevis']],
  ['flexor_pollicis_brevis', 'Hand', ['Superficial_head_of_flexor_pollicis_brevis', 'Deep_head_of_flexor_pollicis_brevis']],
  ['opponens_pollicis', 'Hand', ['Opponens_pollicis_muscle']],
  ['adductor_pollicis', 'Hand', ['Oblique_head_of_adductor_pollicis', 'Transverse_head_of_adductor_pollicis']],
  ['abductor_digiti_minimi_hand', 'Hand', ['Abductor_digiti_minimi_of_hand']],
  ['flexor_digiti_minimi_hand', 'Hand', ['Flexor_digiti_minimi_of_hand']],
  ['opponens_digiti_minimi', 'Hand', ['Opponens_digiti_minimi_muscle_of_hand']],
  ['dorsal_interossei_hand', 'Hand', ['Dorsal_interossei_muscles_of_hand']],
  ['palmar_interossei', 'Hand', ['Palmar_interossei_muscles']],
  ['lumbricals_hand', 'Hand', ['Lumbrical_muscles_of_hand']],
  // Hip
  ['gluteus_maximus', 'Hips', ['Gluteus_maximus_muscle']],
  ['gluteus_medius', 'Hips', ['Gluteus_medius_muscle']],
  ['gluteus_minimus', 'Hips', ['Gluteus_minimus_muscle']],
  ['tensor_fasciae_latae', 'Hips', ['Tensor_fasciae_latae']],
  ['piriformis', 'Hips', ['Piriformis_muscle']],
  ['gemelli', 'Hips', ['Superior_gemellus_muscle', 'Inferior_gemellus_muscle']],
  ['obturator_internus', 'Hips', ['Obturator_internus']],
  ['obturator_externus', 'Hips', ['Obturator_externus']],
  ['quadratus_femoris', 'Hips', ['Quadratus_femoris_muscle']],
  ['psoas_major', 'Hips', ['Psoas_major']],
  ['iliacus', 'Hips', ['Iliacus_muscle']],
  ['levator_ani', 'Hips', ['Pubococcygeus_muscle', 'Pubo-analis_muscle', 'Iliococcygeus_muscle']],
  // Thigh
  ['rectus_femoris', 'Thigh', ['Rectus_femoris_muscle']],
  ['vastus_lateralis', 'Thigh', ['Vastus_lateralis_muscle']],
  ['vastus_medialis', 'Thigh', ['Vastus_medialis_muscle']],
  ['vastus_intermedius', 'Thigh', ['Vastus_intermedius_muscle']],
  ['sartorius', 'Thigh', ['Sartorius_muscle']],
  ['gracilis', 'Thigh', ['Gracilis_muscle']],
  ['pectineus', 'Thigh', ['Pectineus_muscle']],
  ['adductor_longus', 'Thigh', ['Adductor_longus']],
  ['adductor_brevis', 'Thigh', ['Adductor_brevis']],
  ['adductor_magnus', 'Thigh', ['Adductor_magnus', '(Adductor_minimus)']],
  ['biceps_femoris_long', 'Thigh', ['Long_head_of_biceps_femoris']],
  ['biceps_femoris_short', 'Thigh', ['Short_head_of_biceps_femoris']],
  ['semitendinosus', 'Thigh', ['Semitendinosus_muscle']],
  ['semimembranosus', 'Thigh', ['Semimembranosus_muscle']],
  // Lower leg
  ['tibialis_anterior', 'Lower leg', ['Tibialis_anterior_muscle']],
  ['extensor_digitorum_longus', 'Lower leg', ['Extensor_digitorum_longus']],
  ['extensor_hallucis_longus', 'Lower leg', ['Extensor_hallucis_longus']],
  ['fibularis_tertius', 'Lower leg', ['Fibularis_tertius_muscle']],
  ['fibularis_longus', 'Lower leg', ['Fibularis_longus_muscle']],
  ['fibularis_brevis', 'Lower leg', ['Fibularis_brevis_muscle']],
  ['gastrocnemius_medial', 'Lower leg', ['Medial_head_of_gastrocnemius']],
  ['gastrocnemius_lateral', 'Lower leg', ['Lateral_head_of_gastrocnemius']],
  ['soleus', 'Lower leg', ['Soleus_muscle']],
  ['plantaris', 'Lower leg', ['Plantaris_muscle']],
  ['popliteus', 'Lower leg', ['Popliteus_muscle']],
  ['tibialis_posterior', 'Lower leg', ['Tibialis_posterior_muscle']],
  ['flexor_digitorum_longus', 'Lower leg', ['Flexor_digitorum_longus']],
  ['flexor_hallucis_longus', 'Lower leg', ['Flexor_hallucis_longus']],
  // Foot (intrinsic muscles: grow with short-foot, toe curl and single-leg balance work)
  ['abductor_hallucis', 'Foot', ['Abductor_hallucis']],
  ['flexor_digitorum_brevis', 'Foot', ['Flexor_digitorum_brevis']],
  ['abductor_digiti_minimi_foot', 'Foot', ['Abductor_digiti_minimi_of_foot']],
  ['quadratus_plantae', 'Foot', ['Quadratus_plantae_muscle']],
  ['flexor_hallucis_brevis', 'Foot', ['Medial_head_of_flexor_hallucis_brevis', 'Lateral_head_of_flexor_hallucis_brevis']],
  ['adductor_hallucis', 'Foot', ['Oblique_head_of_adductor_hallucis', 'Transverse_head_of_adductor_hallucis']],
  ['flexor_digiti_minimi_foot', 'Foot', ['Flexor_digiti_minimi_of_foot']],
  ['dorsal_interossei_foot', 'Foot', ['Dorsal_interossei_muscles_of_foot']],
  ['plantar_interossei', 'Foot', ['Plantar_interossei_muscles']],
  ['lumbricals_foot', 'Foot', ['Lumbrical_muscles_of_foot']],
  ['extensor_digitorum_brevis', 'Foot', ['Extensor_digitorum_brevis']],
  ['extensor_hallucis_brevis', 'Foot', ['Extensor_hallucis_brevis']],
];

/** @type {Array<{key: string, region: string, sources: string[]}>} */
export const MUSCLES = TABLE.map(([key, region, sources]) => ({ key, region, sources }));

const BY_SOURCE = new Map();
for (const m of MUSCLES) for (const s of m.sources) BY_SOURCE.set(s, m);

/**
 * @param {string} meshName Z-Anatomy mesh name, e.g. "Latissimus_dorsi_muscler"
 * @returns {null | {key: string, side: 'L'|'R'|'C', region: string}}
 */
export function classifyMuscle(meshName) {
  const suffix = meshName.slice(-1);
  if (suffix === 'l' || suffix === 'r') {
    const m = BY_SOURCE.get(meshName.slice(0, -1));
    if (m) return { key: m.key, side: suffix === 'l' ? 'L' : 'R', region: m.region };
  }
  const c = BY_SOURCE.get(meshName);
  return c ? { key: c.key, side: 'C', region: c.region } : null;
}

// Non-clickable tendons and sheets: the white connective tissue at muscle ends completes the look.
export const TENDONS = [
  ['calcaneal_tendon', 'Calcaneal_tendon'],
  ['iliotibial_tract', 'Iliotibial_tract'],
].map(([key, source]) => ({ key, source }));
const TENDON_BY_SOURCE = new Map(TENDONS.map((t) => [t.source, t]));

/** @returns {null | {key: string, side: 'L'|'R'}} */
export function classifyTendon(meshName) {
  const suffix = meshName.slice(-1);
  if (suffix !== 'l' && suffix !== 'r') return null;
  const t = TENDON_BY_SOURCE.get(meshName.slice(0, -1));
  return t ? { key: t.key, side: suffix === 'l' ? 'L' : 'R' } : null;
}

// Stop-point list of the design. A muscle split into heads is satisfied by any key starting with `<name>_`.
export const REQUIRED_KEYS = [
  'pectoralis_major', 'deltoid', 'latissimus_dorsi', 'trapezius', 'rhomboid_major',
  'supraspinatus', 'infraspinatus', 'teres_minor', 'subscapularis',
  'biceps_brachii', 'triceps_brachii', 'brachialis', 'rectus_abdominis', 'external_oblique', 'erector_spinae',
  'gluteus_maximus', 'gluteus_medius', 'rectus_femoris', 'vastus_lateralis', 'vastus_medialis', 'vastus_intermedius',
  'biceps_femoris', 'semitendinosus', 'semimembranosus', 'adductor_magnus', 'gastrocnemius', 'soleus',
];

const ALIASES = { erector_spinae: ['iliocostalis', 'longissimus', 'spinalis'] };

/** @param {Set<string>} presentKeys @returns {string[]} missing required muscles */
export function requiredKeysMissing(presentKeys) {
  const keys = [...presentKeys];
  return REQUIRED_KEYS.filter((r) => {
    const names = ALIASES[r] ?? [r];
    return !names.some((n) => keys.some((k) => k === n || k.startsWith(n + '_')));
  });
}
