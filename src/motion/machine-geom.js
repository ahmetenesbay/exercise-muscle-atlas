// Fixed geometry of the sled machines: the movement pose (patterns) and the machine (equipment.js / machines.js) use the same values.
// The sled direction used to be derived from the movement's foot / hip path: the same leg press came out at 53° and 40° in two exercises, and the
// hack squat sled at 59° and reversed (rising toward the front) (visual review, machine comparison B, M1). On real machines the sled angle is fixed.

const S = Math.SQRT1_2;
/** 45° leg press: sled goes forward-up at 45° (perpendicular to the back pad: the person pushes along the sled). */
export const LEG_PRESS_RAIL = Object.freeze([0, S, S]);
/**
 * 45° hack squat (Hammer Strength "45-degree pressing angle"): the sled rises toward the back of the person; the back pad is parallel to the sled,
 * the torso rests on the pad (fixed 45° back). On the way down the hips move down-forward along the sled, knees come forward; feet on the angled platform in front.
 */
export const HACK = Object.freeze({
  /** Sled direction (upper end): up and back. */
  rail: Object.freeze([0, S, -S]),
  /** Torso lean back from vertical (°): same as the sled. */
  lean: 45,
  /** Foot platform tilt (°): toe side up (Hammer, set to 8°). */
  plate: 8,
  /** Height of the platform's heel edge above the floor (m). */
  plateY: 0.1,
  /** Pelvis travel along the sled (m): knee bent ~20° at the top, ~105° at the bottom. */
  travel: 0.3,
});

/**
 * Seated calf machine step: the balls of the feet (metatarsal heads) are on the step, the heels hang free behind the
 * step's back edge (it used to be a flat low plate on the floor: the heel could not drop).
 */
export const CALF_STEP = Object.freeze({
  /** Height of the step's top face above the floor (m). */
  top: 0.1,
  /** Back edge of the step: in the foot's local z (m forward of the ankle), 1 cm behind this point of the sole. */
  edge: 0.08,
});

/**
 * Heel plate of the seated tibialis machine: 3 cm frame + 0.8 cm rubber; the heels rest on this face and the forefoot lifts (the heel used to be
 * on the floor and the plate went through the foot: visual review, seated_tibialis_raise #1).
 */
export const TIB_HEEL_Y = 0.036;

/**
 * Dip station: 0.55 m between the bars (ProsourceFit 0.50–0.67 m; home / commercial dip bars 0.50–0.60 m). The hands are placed to fit the bars;
 * the bars used to be derived from the hand's x (0.29 m, inside the shoulders: arms stuck to the torso, feet went into the rear uprights).
 */
export const DIP_BAR_HALF = 0.275;
