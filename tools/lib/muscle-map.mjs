// Z-Anatomy mesh adları → atlas kas anahtarları.
// Her satır: [key, region, Z-Anatomy taban adları (sondaki l/r olmadan)].
// Ölçüt boyut değil, egzersizle büyütülebilmesi: mimik kasları, platysma, gırtlak/dil kasları, kaburga arası ve
// rotatores gibi kanıtı zayıf derin kaslar, tendon, bursa ve fasyalar dışarıda kalır.

const TABLE = [
  // Baş (çiğneme kasları: sert sakız/çiğneme antrenmanıyla kalınlaşır)
  ['masseter', 'Baş', ['Superficial_part_of_masseter', 'Deep_part_of_masseter']],
  ['temporalis', 'Baş', ['Temporalis_muscle']],
  // Boyun
  ['sternocleidomastoid', 'Boyun', ['Sternocleidomastoid_muscle']],
  ['splenius', 'Boyun', ['Splenius_capitis_muscle', 'Splenius_colli_muscle']],
  ['levator_scapulae', 'Boyun', ['Levator_scapulae']],
  ['scalenes', 'Boyun', ['Scalenus_anterior_muscle', 'Scalenus_medius_muscle', 'Scalenus_posterior_muscle']],
  ['longus_colli', 'Boyun', ['Longus_colli_muscle']],
  ['longus_capitis', 'Boyun', ['Longus_capitis_muscle']],
  ['suboccipitals', 'Boyun', ['Rectus_posterior_major_capitis_muscle', 'Rectus_posterior_minor_capitis_muscle', 'Obliquus_superior_capitis_muscle', 'Obliquus_inferior_capitis_muscle']],
  // Omuz
  ['deltoid_anterior', 'Omuz', ['Clavicular_part_of_deltoid_muscle']],
  ['deltoid_lateral', 'Omuz', ['Acromial_part_of_deltoid_muscle']],
  ['deltoid_posterior', 'Omuz', ['Scapular_spinal_part_of_deltoid_muscle']],
  ['supraspinatus', 'Omuz', ['Supraspinatus_muscle']],
  ['infraspinatus', 'Omuz', ['Infraspinatus_muscle']],
  ['teres_minor', 'Omuz', ['Teres_minor_muscle']],
  ['subscapularis', 'Omuz', ['Subscapularis_muscle']],
  ['teres_major', 'Omuz', ['Teres_major_muscle']],
  // Göğüs
  ['pectoralis_major_clavicular', 'Göğüs', ['Clavicular_head_of_pectoralis_major_muscle']],
  ['pectoralis_major_sternal', 'Göğüs', ['Sternocostal_head_of_pectoralis_major_muscle', '(Abdominal_part_of_pectoralis_major_muscle)']],
  ['pectoralis_minor', 'Göğüs', ['Pectoralis_minor_muscle']],
  ['serratus_anterior', 'Göğüs', ['Serratus_anterior_muscle']],
  ['diaphragm', 'Göğüs', ['Diaphragm']],
  // Sırt
  // Z-Anatomy'de inen/çıkan parça adları geometriyle ters: "Ascending" adlı parça kafatasından omza (üst trapez),
  // "Descending" adlı parça sırtın ortasından kürek kemiğine (alt trapez) uzanıyor. Konuma göre eşlenir.
  ['trapezius_upper', 'Sırt', ['Ascending_part_of_trapezius_muscle']],
  ['trapezius_middle', 'Sırt', ['Transverse_part_of_trapezius_muscle']],
  ['trapezius_lower', 'Sırt', ['Descending_part_of_trapezius_muscle']],
  ['latissimus_dorsi', 'Sırt', ['Latissimus_dorsi_muscle']],
  ['rhomboid_major', 'Sırt', ['Rhomboid_major_muscle']],
  ['rhomboid_minor', 'Sırt', ['Rhomboid_minor_muscle']],
  ['serratus_posterior_superior', 'Sırt', ['Serratus_posterior_superior_muscle']],
  ['serratus_posterior_inferior', 'Sırt', ['Serratus_posterior_inferior_muscle']],
  ['iliocostalis', 'Sırt', ['Iliocostalis_lumborum_muscle', 'Iliocostalis_thoracis_muscle', 'Iliocostalis_colli_muscle']],
  ['longissimus', 'Sırt', ['Longissimus_thoracis_muscle', 'Longissimus_colli_muscle', 'Longissimus_capitis_muscle']],
  ['spinalis', 'Sırt', ['Spinalis_thoracis_muscle', 'Spinalis_colli_muscle', 'Spinalis_capitis_muscle']],
  ['semispinalis', 'Sırt', ['Semispinalis_thoracis_muscle', 'Semispinalis_colli_muscle']],
  ['multifidus', 'Sırt', ['Multifidus_thoracis_muscle', 'Multifidus_lumborum_muscle', 'Multifidus_colli_muscle']],
  ['quadratus_lumborum', 'Sırt', ['Quadratus_lumborum_muscle']],
  // Karın
  ['rectus_abdominis', 'Karın', ['Rectus_abdominis_muscle', 'Linea_alba']],
  ['external_oblique', 'Karın', ['External_abdominal_oblique_muscle']],
  ['internal_oblique', 'Karın', ['Internal_abdominal_oblique_muscle']],
  ['transversus_abdominis', 'Karın', ['Transversus_abdominis_muscle']],
  ['pyramidalis', 'Karın', ['Pyramidalis_muscle']],
  // Üst kol
  ['biceps_brachii_long', 'Üst kol', ['Long_head_of_biceps_brachii']],
  ['biceps_brachii_short', 'Üst kol', ['Short_head_of_biceps_brachii']],
  ['brachialis', 'Üst kol', ['Brachialis_muscle']],
  ['coracobrachialis', 'Üst kol', ['Coracobrachialis_muscle']],
  ['triceps_brachii_long', 'Üst kol', ['Long_head_of_triceps_brachii']],
  ['triceps_brachii_lateral', 'Üst kol', ['Lateral_head_of_triceps_brachii']],
  ['triceps_brachii_medial', 'Üst kol', ['Medial_head_of_triceps_brachii']],
  ['anconeus', 'Üst kol', ['Anconeus_muscle']],
  // Ön kol
  ['brachioradialis', 'Ön kol', ['Brachioradialis_muscle']],
  ['extensor_carpi_radialis_longus', 'Ön kol', ['Extensor_carpi_radialis_longus']],
  ['extensor_carpi_radialis_brevis', 'Ön kol', ['Extensor_carpi_radialis_brevis']],
  ['extensor_digitorum', 'Ön kol', ['Extensor_digitorum']],
  ['extensor_digiti_minimi', 'Ön kol', ['Extensor_digiti_minimi']],
  ['extensor_carpi_ulnaris', 'Ön kol', ['Humeral_head_of_extensor_carpi_ulnaris', 'Ulnar_head_of_extensor_carpi_ulnaris']],
  ['abductor_pollicis_longus', 'Ön kol', ['Abductor_pollicis_longus']],
  ['extensor_pollicis_longus', 'Ön kol', ['Extensor_pollicis_longus']],
  ['extensor_pollicis_brevis', 'Ön kol', ['Extensor_pollicis_brevis']],
  ['extensor_indicis', 'Ön kol', ['Extensor_indicis']],
  ['supinator', 'Ön kol', ['Supinator']],
  ['pronator_teres', 'Ön kol', ['Superficial_head_of_pronator_teres', 'Deep_head_of_pronator_teres']],
  ['flexor_carpi_radialis', 'Ön kol', ['Flexor_carpi_radialis']],
  ['palmaris_longus', 'Ön kol', ['Palmaris_longus_muscle']],
  ['flexor_carpi_ulnaris', 'Ön kol', ['Humeral_head_of_flexor_carpi_ulnaris', 'Ulnar_head_of_flexor_carpi_ulnaris']],
  ['flexor_digitorum_superficialis', 'Ön kol', ['Humero-ulnar_head_of_flexor_digitorum_superficialis', 'Radial_head_of_flexor_digitorum_superficialis']],
  ['flexor_digitorum_profundus', 'Ön kol', ['Flexor_digitorum_profundus']],
  ['flexor_pollicis_longus', 'Ön kol', ['Flexor_pollicis_longus']],
  ['pronator_quadratus', 'Ön kol', ['Pronator_quadratus']],
  // El
  ['abductor_pollicis_brevis', 'El', ['Abductor_pollicis_brevis']],
  ['flexor_pollicis_brevis', 'El', ['Superficial_head_of_flexor_pollicis_brevis', 'Deep_head_of_flexor_pollicis_brevis']],
  ['opponens_pollicis', 'El', ['Opponens_pollicis_muscle']],
  ['adductor_pollicis', 'El', ['Oblique_head_of_adductor_pollicis', 'Transverse_head_of_adductor_pollicis']],
  ['abductor_digiti_minimi_hand', 'El', ['Abductor_digiti_minimi_of_hand']],
  ['flexor_digiti_minimi_hand', 'El', ['Flexor_digiti_minimi_of_hand']],
  ['opponens_digiti_minimi', 'El', ['Opponens_digiti_minimi_muscle_of_hand']],
  ['dorsal_interossei_hand', 'El', ['Dorsal_interossei_muscles_of_hand']],
  ['palmar_interossei', 'El', ['Palmar_interossei_muscles']],
  ['lumbricals_hand', 'El', ['Lumbrical_muscles_of_hand']],
  // Kalça
  ['gluteus_maximus', 'Kalça', ['Gluteus_maximus_muscle']],
  ['gluteus_medius', 'Kalça', ['Gluteus_medius_muscle']],
  ['gluteus_minimus', 'Kalça', ['Gluteus_minimus_muscle']],
  ['tensor_fasciae_latae', 'Kalça', ['Tensor_fasciae_latae']],
  ['piriformis', 'Kalça', ['Piriformis_muscle']],
  ['gemelli', 'Kalça', ['Superior_gemellus_muscle', 'Inferior_gemellus_muscle']],
  ['obturator_internus', 'Kalça', ['Obturator_internus']],
  ['obturator_externus', 'Kalça', ['Obturator_externus']],
  ['quadratus_femoris', 'Kalça', ['Quadratus_femoris_muscle']],
  ['psoas_major', 'Kalça', ['Psoas_major']],
  ['iliacus', 'Kalça', ['Iliacus_muscle']],
  ['levator_ani', 'Kalça', ['Pubococcygeus_muscle', 'Pubo-analis_muscle', 'Iliococcygeus_muscle']],
  // Uyluk
  ['rectus_femoris', 'Uyluk', ['Rectus_femoris_muscle']],
  ['vastus_lateralis', 'Uyluk', ['Vastus_lateralis_muscle']],
  ['vastus_medialis', 'Uyluk', ['Vastus_medialis_muscle']],
  ['vastus_intermedius', 'Uyluk', ['Vastus_intermedius_muscle']],
  ['sartorius', 'Uyluk', ['Sartorius_muscle']],
  ['gracilis', 'Uyluk', ['Gracilis_muscle']],
  ['pectineus', 'Uyluk', ['Pectineus_muscle']],
  ['adductor_longus', 'Uyluk', ['Adductor_longus']],
  ['adductor_brevis', 'Uyluk', ['Adductor_brevis']],
  ['adductor_magnus', 'Uyluk', ['Adductor_magnus', '(Adductor_minimus)']],
  ['biceps_femoris_long', 'Uyluk', ['Long_head_of_biceps_femoris']],
  ['biceps_femoris_short', 'Uyluk', ['Short_head_of_biceps_femoris']],
  ['semitendinosus', 'Uyluk', ['Semitendinosus_muscle']],
  ['semimembranosus', 'Uyluk', ['Semimembranosus_muscle']],
  // Alt bacak
  ['tibialis_anterior', 'Alt bacak', ['Tibialis_anterior_muscle']],
  ['extensor_digitorum_longus', 'Alt bacak', ['Extensor_digitorum_longus']],
  ['extensor_hallucis_longus', 'Alt bacak', ['Extensor_hallucis_longus']],
  ['fibularis_tertius', 'Alt bacak', ['Fibularis_tertius_muscle']],
  ['fibularis_longus', 'Alt bacak', ['Fibularis_longus_muscle']],
  ['fibularis_brevis', 'Alt bacak', ['Fibularis_brevis_muscle']],
  ['gastrocnemius_medial', 'Alt bacak', ['Medial_head_of_gastrocnemius']],
  ['gastrocnemius_lateral', 'Alt bacak', ['Lateral_head_of_gastrocnemius']],
  ['soleus', 'Alt bacak', ['Soleus_muscle']],
  ['plantaris', 'Alt bacak', ['Plantaris_muscle']],
  ['popliteus', 'Alt bacak', ['Popliteus_muscle']],
  ['tibialis_posterior', 'Alt bacak', ['Tibialis_posterior_muscle']],
  ['flexor_digitorum_longus', 'Alt bacak', ['Flexor_digitorum_longus']],
  ['flexor_hallucis_longus', 'Alt bacak', ['Flexor_hallucis_longus']],
  // Ayak (iç kaslar: short-foot, parmak kıvırma ve tek ayak denge çalışmasıyla büyür)
  ['abductor_hallucis', 'Ayak', ['Abductor_hallucis']],
  ['flexor_digitorum_brevis', 'Ayak', ['Flexor_digitorum_brevis']],
  ['abductor_digiti_minimi_foot', 'Ayak', ['Abductor_digiti_minimi_of_foot']],
  ['quadratus_plantae', 'Ayak', ['Quadratus_plantae_muscle']],
  ['flexor_hallucis_brevis', 'Ayak', ['Medial_head_of_flexor_hallucis_brevis', 'Lateral_head_of_flexor_hallucis_brevis']],
  ['adductor_hallucis', 'Ayak', ['Oblique_head_of_adductor_hallucis', 'Transverse_head_of_adductor_hallucis']],
  ['flexor_digiti_minimi_foot', 'Ayak', ['Flexor_digiti_minimi_of_foot']],
  ['dorsal_interossei_foot', 'Ayak', ['Dorsal_interossei_muscles_of_foot']],
  ['plantar_interossei', 'Ayak', ['Plantar_interossei_muscles']],
  ['lumbricals_foot', 'Ayak', ['Lumbrical_muscles_of_foot']],
  ['extensor_digitorum_brevis', 'Ayak', ['Extensor_digitorum_brevis']],
  ['extensor_hallucis_brevis', 'Ayak', ['Extensor_hallucis_brevis']],
];

/** @type {Array<{key: string, region: string, sources: string[]}>} */
export const MUSCLES = TABLE.map(([key, region, sources]) => ({ key, region, sources }));

const BY_SOURCE = new Map();
for (const m of MUSCLES) for (const s of m.sources) BY_SOURCE.set(s, m);

/**
 * @param {string} meshName Z-Anatomy mesh adı, örn. "Latissimus_dorsi_muscler"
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

// Tıklanamayan tendon ve zarlar: kasın ucundaki beyaz bağ dokusu görünümü tamamlar.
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

// Tasarımdaki durma noktası listesi. Başlara bölünmüş bir kas, `<ad>_` ile başlayan herhangi bir key ile karşılanır.
export const REQUIRED_KEYS = [
  'pectoralis_major', 'deltoid', 'latissimus_dorsi', 'trapezius', 'rhomboid_major',
  'supraspinatus', 'infraspinatus', 'teres_minor', 'subscapularis',
  'biceps_brachii', 'triceps_brachii', 'brachialis', 'rectus_abdominis', 'external_oblique', 'erector_spinae',
  'gluteus_maximus', 'gluteus_medius', 'rectus_femoris', 'vastus_lateralis', 'vastus_medialis', 'vastus_intermedius',
  'biceps_femoris', 'semitendinosus', 'semimembranosus', 'adductor_magnus', 'gastrocnemius', 'soleus',
];

const ALIASES = { erector_spinae: ['iliocostalis', 'longissimus', 'spinalis'] };

/** @param {Set<string>} presentKeys @returns {string[]} eksik gerekli kaslar */
export function requiredKeysMissing(presentKeys) {
  const keys = [...presentKeys];
  return REQUIRED_KEYS.filter((r) => {
    const names = ALIASES[r] ?? [r];
    return !names.some((n) => keys.some((k) => k === n || k.startsWith(n + '_')));
  });
}
