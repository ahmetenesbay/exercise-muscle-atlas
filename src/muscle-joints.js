// The bones each muscle anatomically sits on (origin → insertion and those between), by joint name.
// When the model was built, skin weights were transferred from the "nearest bone": a neighbouring bone (opposite thigh,
// rib cage, spine) could bind part of a muscle to itself, and when that bone moved the muscle stretched, narrowed or
// sagged out of place. Here each muscle is bound only to its own bones.
//
// Joint = the part that joint rotates: clavicle = clavicle + shoulder blade (shoulder girdle),
// upperarm = humerus, forearm = radius/ulna, hand = wrist + metacarpus, fingers = four fingers,
// pelvis = pelvis + sacrum, spine = lumbar vertebrae, chest = rib cage + thoracic vertebrae, neck, head,
// thigh = femur, shin = tibia/fibula, foot = foot. "S" is replaced by the muscle's own side.

const T = ['pelvis', 'spine', 'chest'];
const BACK = ['pelvis', 'spine', 'chest', 'neck'];
const GIRDLE = ['clavicle_S', 'upperarm_S'];
const ELBOW = ['upperarm_S', 'forearm_S'];
const FORE_HAND = ['upperarm_S', 'forearm_S', 'hand_S'];
const FORE_DIGITS = ['upperarm_S', 'forearm_S', 'hand_S', 'fingers_S'];
const DEEP_DIGITS = ['forearm_S', 'hand_S', 'fingers_S'];
const HAND = ['hand_S', 'fingers_S'];
const HIP = ['pelvis', 'thigh_S'];
const TWO_JOINT_THIGH = ['pelvis', 'thigh_S', 'shin_S'];
const KNEE = ['thigh_S', 'shin_S'];
const CALF = ['thigh_S', 'shin_S', 'foot_S'];
const ANKLE = ['shin_S', 'foot_S'];
const FOOT = ['foot_S'];

/** muscle key → allowed joints */
export const MUSCLE_JOINTS = {
  // Head and neck
  masseter: ['head'], temporalis: ['head'],
  sternocleidomastoid: ['chest', 'clavicle_S', 'neck', 'head'],
  scalenes: ['chest', 'neck'], longus_colli: ['chest', 'neck', 'head'], longus_capitis: ['neck', 'head'],
  suboccipitals: ['neck', 'head'], splenius: ['chest', 'neck', 'head'],
  levator_scapulae: ['chest', 'neck', 'clavicle_S'], semispinalis: ['spine', 'chest', 'neck', 'head'],
  // Trunk
  rectus_abdominis: T, rectus_abdominis_upper: T, rectus_abdominis_lower: T, pyramidalis: ['pelvis', 'spine'],
  external_oblique: T, internal_oblique: T, transversus_abdominis: T,
  diaphragm: ['spine', 'chest'], quadratus_lumborum: T,
  // Longissimus and spinalis capitis attach to the skull (mastoid, occipital bone).
  iliocostalis: BACK, longissimus: [...BACK, 'head'], spinalis: [...BACK, 'head'], multifidus: BACK,
  serratus_posterior_inferior: ['spine', 'chest'], serratus_posterior_superior: ['chest', 'neck'],
  levator_ani: ['pelvis'],
  // Shoulder girdle
  trapezius_upper: ['chest', 'neck', 'head', 'clavicle_S'], trapezius_middle: ['chest', 'clavicle_S'],
  trapezius_lower: ['spine', 'chest', 'clavicle_S'],
  rhomboid_major: ['chest', 'clavicle_S'], rhomboid_minor: ['chest', 'neck', 'clavicle_S'],
  serratus_anterior: ['chest', 'clavicle_S'], pectoralis_minor: ['chest', 'clavicle_S'],
  pectoralis_major_clavicular: ['chest', 'clavicle_S', 'upperarm_S'], pectoralis_major_sternal: ['chest', 'clavicle_S', 'upperarm_S'],
  latissimus_dorsi: ['pelvis', 'spine', 'chest', 'clavicle_S', 'upperarm_S'],
  deltoid_anterior: GIRDLE, deltoid_lateral: GIRDLE, deltoid_posterior: GIRDLE,
  supraspinatus: GIRDLE, infraspinatus: GIRDLE, teres_minor: GIRDLE, teres_major: GIRDLE, subscapularis: GIRDLE, coracobrachialis: GIRDLE,
  // Arm
  biceps_brachii_long: ['clavicle_S', 'upperarm_S', 'forearm_S'], biceps_brachii_short: ['clavicle_S', 'upperarm_S', 'forearm_S'],
  triceps_brachii_long: ['clavicle_S', 'upperarm_S', 'forearm_S'],
  brachialis: ELBOW, triceps_brachii_lateral: ELBOW, triceps_brachii_medial: ELBOW, anconeus: ELBOW,
  // Forearm
  brachioradialis: FORE_HAND, pronator_teres: ELBOW, supinator: ELBOW, pronator_quadratus: ['forearm_S'],
  extensor_carpi_radialis_longus: FORE_HAND, extensor_carpi_radialis_brevis: FORE_HAND, extensor_carpi_ulnaris: FORE_HAND,
  flexor_carpi_radialis: FORE_HAND, flexor_carpi_ulnaris: FORE_HAND, palmaris_longus: FORE_HAND,
  flexor_digitorum_superficialis: FORE_DIGITS, extensor_digitorum: FORE_DIGITS, extensor_digiti_minimi: FORE_DIGITS,
  flexor_digitorum_profundus: DEEP_DIGITS, flexor_pollicis_longus: DEEP_DIGITS, abductor_pollicis_longus: DEEP_DIGITS,
  extensor_pollicis_brevis: DEEP_DIGITS, extensor_pollicis_longus: DEEP_DIGITS, extensor_indicis: DEEP_DIGITS,
  // Hand
  abductor_pollicis_brevis: HAND, adductor_pollicis: HAND, flexor_pollicis_brevis: HAND, opponens_pollicis: HAND,
  abductor_digiti_minimi_hand: HAND, flexor_digiti_minimi_hand: HAND, opponens_digiti_minimi: HAND,
  dorsal_interossei_hand: HAND, palmar_interossei: HAND, lumbricals_hand: HAND,
  // Hip
  gluteus_maximus: ['pelvis', 'spine', 'thigh_S'], gluteus_medius: HIP, gluteus_minimus: HIP, tensor_fasciae_latae: HIP,
  piriformis: HIP, gemelli: HIP, obturator_internus: HIP, obturator_externus: HIP, quadratus_femoris: HIP,
  iliacus: HIP, psoas_major: ['spine', 'pelvis', 'thigh_S'], pectineus: HIP,
  adductor_longus: HIP, adductor_brevis: HIP, adductor_magnus_adductor: HIP, adductor_magnus_hamstring: HIP,
  // Thigh
  gracilis: TWO_JOINT_THIGH, sartorius: TWO_JOINT_THIGH, rectus_femoris: TWO_JOINT_THIGH,
  biceps_femoris_long: TWO_JOINT_THIGH, semitendinosus: TWO_JOINT_THIGH, semimembranosus: TWO_JOINT_THIGH,
  biceps_femoris_short: KNEE, vastus_lateralis: KNEE, vastus_medialis: KNEE, vastus_intermedius: KNEE,
  // Leg
  gastrocnemius_medial: CALF, gastrocnemius_lateral: CALF, plantaris: CALF, popliteus: KNEE,
  soleus: ANKLE, tibialis_anterior: ANKLE, tibialis_posterior: ANKLE, fibularis_longus: ANKLE, fibularis_brevis: ANKLE, fibularis_tertius: ANKLE,
  extensor_digitorum_longus: ANKLE, extensor_hallucis_longus: ANKLE, flexor_digitorum_longus: ANKLE, flexor_hallucis_longus: ANKLE,
  // Foot
  abductor_hallucis: FOOT, adductor_hallucis: FOOT, flexor_hallucis_brevis: FOOT, abductor_digiti_minimi_foot: FOOT,
  flexor_digiti_minimi_foot: FOOT, flexor_digitorum_brevis: FOOT, extensor_digitorum_brevis: FOOT, extensor_hallucis_brevis: FOOT,
  quadratus_plantae: FOOT, lumbricals_foot: FOOT, dorsal_interossei_foot: FOOT, plantar_interossei: FOOT,
};

/** tendon key → allowed joints */
export const TENDON_JOINTS = {
  calcaneal_tendon: ANKLE,
  iliotibial_tract: TWO_JOINT_THIGH,
};

/**
 * Allowed joint names of a mesh (side applied).
 * @param {string} key @param {'L'|'R'|'C'|null|undefined} side @param {boolean} [tendon]
 * @returns {string[]|null} null if not in the table
 */
export function allowedJoints(key, side, tendon = false) {
  const list = (tendon ? TENDON_JOINTS : MUSCLE_JOINTS)[key];
  if (!list) return null;
  if (side === 'L' || side === 'R') return list.map((j) => j.replace(/_S$/, `_${side}`));
  // Midline mesh: both sides allowed.
  return [...new Set(list.flatMap((j) => (j.endsWith('_S') ? [j.replace(/_S$/, '_L'), j.replace(/_S$/, '_R')] : [j])))];
}
