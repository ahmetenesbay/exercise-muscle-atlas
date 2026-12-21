// Arm patterns: biceps, triceps, forearm, rotator cuff.
import { fk, BIND_POS } from '../fk.js';
import * as THREE from 'three';
import { euler } from '../pose.js';
import { buildPose, place, dir, bothArms, pair, W, reach, ARMS, lift, CAM, stand, seated, supineBench, sideLying, SIDE_Y, legs, solve, bracedArm, bracedForearm } from '../kit.js';

const SEAT = { type: 'bench', attach: 'seat' };
const PAD = { type: 'pad', attach: 'under', side: 'back' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const CLOSE = { azimuth: 40, elevation: 12, distance: 2.6, height: 1.0 };
/** The arm that sets the elbow angle: upper arm + forearm directions (chest frame), elbow bends forward. */
const arm = (upper, fore, frame) => ({ upper, fore, hint: [0, 0, 1], ...(frame ? { frame } : {}) });
// Knees bent in side-lying: hip ~55° flexion (thigh forward), knee ~90° (shin back). The old value left the hip 80° back (extension).
const bentLegs = (side) => ({ thigh: dir(55, 6, side), shin: dir(-35, 3, side), frame: 'body', footLocal: [10, 0, 0] });

/**
 * Concentration curl: seated on a bench, feet wider than the shoulders (knee gap ~1.5x the shoulder joint width), torso leaning forward. The back
 * of the right elbow braces on the inner right thigh, near the knee; the forearm hangs near vertical between the knees (~17° inward), dumbbell between the feet.
 * The forearm curls inward-forward (palm faces the other leg); at the top the dumbbell reaches the front of the shoulder. Left palm on the left knee. The legs used to be hip
 * width, the arm hung in front of the shoulder and the elbow floated 8–13 cm above/outside the thigh (review concentration_curl #1).
 * Rule test: braced-elbow.test.js.
 */
function concentration() {
  const base = {
    legs: legs(88, -4, 'wide', 8),
    axial: { pelvis: [38, 0, 0], spine: [14, 0, 0], chest: [10, 0, 0], neck: [-30, 0, 0], head: [-18, 0, 0] },
  };
  const F = fk(buildPose(base));
  const medial = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis); // inner side of the right thigh (midline) is +x
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  // Elbow: inside the point on the right thigh axis near the knee (BRACE_GAP from the axis), one upper-arm length from the shoulder (height is solved).
  const knee = F.pos.thigh_R.clone().lerp(F.pos.shin_R, BRACE_AT).addScaledVector(medial, BRACE_GAP);
  const sh = F.pos.upperarm_R;
  const h = solve((y) => sh.distanceTo(knee.clone().setY(knee.y + y)) - UPPER_BONE, -0.1, 0.2);
  const working = bracedArm(base, 'R', knee.clone().setY(knee.y + h).toArray(), medial.clone().multiplyScalar(0.6).addScaledVector(fwd, 0.8).toArray());
  // Left palm on top of the left knee; the elbow is pushed toward the middle of the thigh (beside the torso). With the torso bent, the shoulder is just
  // above the knee (~27 cm): the arm stays bent, upper arm beside the torso, forearm coming down to the knee.
  const chest = (v) => v.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
  const onThighL = (k, up) => F.pos.thigh_L.clone().lerp(F.pos.shin_L, k).add(new THREE.Vector3(0, up, 0));
  const free = reach(chest(onThighL(FREE_PALM[0], FREE_PALM[1])).toArray(), chest(onThighL(0.45, 0.07)).sub(chest(F.pos.upperarm_L)).toArray());
  // The free hand's fingers are flat with the palm (bind pose has them bent ~19° toward the palm): when bent they went down past the front of the
  // kneecap, 2.7 cm into the shin bone (collision scan 2026-12-19).
  const mk = (deg) => buildPose({ ...base, arms: { L: free, R: working(deg) }, joints: { fingers_L: [FREE_FINGERS, 0, 0] } });
  return {
    // At the top the elbow is bent 112°, head and neck tipped forward enough to look at the dumbbell (−30° / −18°): dumbbell ≥ 10 cm from the face. At
    // 128° (head −14°, neck −24°) the inner plate used to sit under the chin, 3.7 cm from the face (re-review; tool-head.test.js).
    // At 140° the dumbbell in front of the shoulder went into the chest / clavicle (torso bent 62°, chin at shoulder level). The elbow bend plane
    // stays: bent straight forward, the front of the elbow touched the thigh and the dumbbell went into the shin at the bottom (braced-elbow.test.js).
    keys: [mk(10), mk(112)], effort: lift(0.22), camera: CLOSE, props: [SEAT, { type: 'dumbbell', attach: 'hand_R' }],
    // Elbow and free palm rest on the thighs (intentional contact): the arm is not pushed out of the body (clear-body.js).
    hands: { L: { palm: [0, -1, 0], frame: 'world' } }, braced: ['L', 'R'],
  };
}
/** Concentration curl: elbow position along the thigh axis (0 hip, 1 knee) and distance inward from the axis (m; thigh + elbow radius). */
const BRACE_AT = 0.85, BRACE_GAP = 0.088;
/** Shoulder joint to elbow joint (model's upper arm bone, bind pose). */
const UPPER_BONE = 0.301;
/** Free palm position: along the left thigh axis (0 hip, 1 knee) and above the axis (m). */
const FREE_PALM = [0.97, 0.075];
/** Finger joint of the free hand (degrees, + opening): fingers extend over the knee in the plane of the palm. */
const FREE_FINGERS = 20;

/**
 * Seated with forearms resting on the thighs (wrist curls, finger extension, pronation / supination): on a bench, knees apart, torso leaning forward;
 * each forearm lies on the same-side thigh, along the thigh axis, wrist free just past the knee (only the hand moves).
 * The forearm is built from the thigh: the wrist joint is FOREARM_BRACE.past beyond the knee joint along the thigh axis, FOREARM_BRACE.lift above
 * the axis; the elbow one forearm length behind (`tilt` > 0: elbow that many degrees higher, the forearm touches the thigh with its wrist end),
 * the middle of the forearm exactly over the thigh axis. Torso lean is solved so the elbow is exactly one upper-arm length from the shoulder.
 * Knees apart (thighs 24° out, as in the concentration curl): the elbow comes under the shoulder. When the elbow stayed inside the shoulder (hip-width
 * sitting), the upper arm angled inward, the bend plane tipped and the palm-up forearm rotated 19–33° outward; with the overhand grip (palm down)
 * the hand hit the forearm rotation limit, turned by a different angle as the wrist bent, and the bar pulled the arms 2 cm to keep the hand spacing.
 * The forearm used to be a direction in the chest frame (down-forward, out), not measured from the thigh: the muscle surface was 16 cm above the thigh.
 * Rule test: braced-forearm.test.js.
 * @returns {{ base: object, arms: Record<'L'|'R', object> }} pose without arms and the two braced forearms (world frame)
 */
function forearmsOnThighs(pronated = false, brace = {}) {
  const { past, lift, spine, chest, splay, tilt = 0 } = { ...FOREARM_BRACE, ...brace };
  // Knees at shoulder width (thighs 14° out), forearms near parallel forward on the thighs (review wrist_curl #1, 2026-12-19: feet were
  // 1.7x shoulder width). The overhand grip (palm down, bar) keeps the wide seat: in a narrow one the bar deviated 31° from the thumb axis and
  // the wrist shifted 1 cm (forearm rotation limit below).
  const baseOf = (p) => ({ legs: pronated ? legs(88, 0, 'wide', 8) : legs(88, 0, 'shoulder', 6), axial: { pelvis: [p, 0, 0], spine: [spine, 0, 0], chest: [chest, 0, 0], neck: [-22, 0, 0], head: [-12, 0, 0] } });
  const targets = (F, s) => {
    const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], a = K.clone().sub(H).normalize();
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(a, -a.y).normalize();
    // The forearm angles out by only `splay` of the thigh angle (bar near perpendicular to the forearms); its middle is over the thigh axis.
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
    const f = a.clone().addScaledVector(side, (splay - 1) * a.dot(side)).normalize();
    const wrist = K.clone().addScaledVector(a, past).addScaledVector(up, lift);
    const t = (tilt * Math.PI) / 180;
    const elbow = wrist.clone().addScaledVector(f, -FORE_BONE * Math.cos(t)).addScaledVector(up, FORE_BONE * Math.sin(t));
    const mid = wrist.clone().lerp(elbow, 0.5), onAxis = H.clone().addScaledVector(a, mid.clone().sub(H).dot(a));
    return { elbow: elbow.addScaledVector(side, -mid.clone().sub(onAxis).dot(side)), along: tilt ? wrist.clone().sub(elbow).normalize() : f };
  };
  // Torso lean (pelvis angle): right elbow one upper-arm length from the shoulder (both sides symmetric).
  const p = solve((x) => { const F = fk(buildPose(baseOf(x))); return F.pos.upperarm_R.distanceTo(targets(F, 'R').elbow) - UPPER_BONE; }, 0, 60);
  const base = baseOf(p);
  const F = fk(buildPose(base));
  const arms = {};
  for (const s of ['L', 'R']) { const t = targets(F, s); arms[s] = bracedForearm(base, s, t.elbow.toArray(), t.along.toArray()); }
  return { base, arms };
}
/**
 * Braced forearm placement: wrist joint `past` beyond the knee joint along the thigh axis (m; just in front of the kneecap, hand free),
 * forearm axis `lift` above the thigh axis (upper radius of the thigh + half thickness of the forearm); torso lumbar and chest lean (degrees;
 * if the pelvis alone carried the forward lean, hip flexion hit the 130° limit). `splay`: the forearm opens by this fraction of the thigh's outward
 * angle (12° instead of 24°): with forearms diverging along the thighs the bar lay diagonal to the forearm, and in the overhand grip the wrist deviated 36°.
 */
const FOREARM_BRACE = { past: 0.06, lift: 0.1, spine: 16, chest: 12, splay: 0.5 };
/**
 * For finger extension the forearm rests on the thigh only with its wrist-end third, rising `tilt` degrees toward the elbow; the wrist is slightly
 * closer to the thigh (`lift`), forearms more parallel (`splay`): the torso stands up (46° → 29° from vertical). With the forearm lying along the thigh,
 * the shoulder reached the elbow only with the torso lying on the thighs (user feedback, 2026-12-19). Rule test: finger-band.test.js, braced-forearm.test.js.
 */
const FINGER_BRACE = { tilt: 24, splay: 0.3, lift: 0.06 };
/** Elbow joint to wrist joint (model's forearm bone, bind pose). */
const FORE_BONE = new THREE.Vector3(...BIND_POS.hand_L).distanceTo(new THREE.Vector3(...BIND_POS.forearm_L));

/**
 * Preacher curl pose (degrees / world directions). Torso slightly forward (pelvis 16°, lumbar 4°; ~18° from vertical), head up (neck −12°, head −6°:
 * eyes on the bar, face not hanging over the pad). Upper arms 47° down-forward on the pad; at the bottom the arm is nearly straight (32°), at the top the forearm stops
 * ~15° short of vertical (inner elbow angle ~61°): bar slightly below chin level, ~10 cm in front of the chin (≥ 12 cm below the eyes). The top
 * direction projects onto the elbow hinge plane: the old [0.02, 0.966, 0.259] brought the forearm vertical (2° forward) and left the bar 2 cm in front of
 * the chin (2026-12-19 colouring-face; rule test tool-head.test.js). The torso used to
 * lean 25–31° forward, arms 33° down, forearm 26° forward at the top: the head came down onto the pad and the bar ended at eye level 5 cm in front of
 * the face (re-review preacher_curl 2026-12-19). With elbows more than 47° below the shoulder (54°) the pad enters the belly;
 * at 40° the bar at the top approaches eye level. Rule test: curl-top.test.js.
 */
const PREACHER = { pelvis: 16, spine: 4, neck: -12, head: -6, upper: [0.1, -0.731, 0.682], bottom: [0.1, -0.53, 0.848], top: [-0.06, 0.88, 0.47] };

export const ARMS_PATTERNS = {
  curl(params = {}, id = '') {
    const load = params.load ?? 'dumbbell';
    if (id === 'incline_dumbbell_curl') {
      const mk = (f) => supineBench({ arms: bothArms(arm([0.08, -1, 0], f, 'world')) }, 45);
      return { keys: [mk([0.06, -1, 0.05]), mk([0.0, 0.55, 0.83])], effort: lift(0.22), camera: CAM.side, props: [...dumbbells(), PAD] };
    }
    if (id === 'preacher_curl') {
      // Chest rests on the top end of the pad, upper arms on the pad (PREACHER). Before, the torso was upright (6°) and the arms came down steeply in front of the chest:
      // elbows were only 9 cm in front of the belly, the pad (7 cm) did not fit between arm and torso, its armpit end was 16 cm inside the chest.
      const P = PREACHER;
      const mk = (f) => seated({ axial: { pelvis: [P.pelvis, 0, 0], spine: [P.spine, 0, 0], neck: [P.neck, 0, 0], head: [P.head, 0, 0] }, arms: bothArms(arm(P.upper, f, 'world')) });
      const bottom = mk(P.bottom);
      const Fb = fk(bottom), sh = Fb.pos.upperarm_L, e = Fb.pos.forearm_L;
      // Inclined pad under the arms: from the armpit to just past the elbow.
      return {
        keys: [bottom, mk(P.top)], effort: lift(0.22), camera: CLOSE,
        props: [SEAT, { type: 'ez_bar', attach: 'hands' }, { type: 'preacher', attach: 'fixed', a: [0, sh.y - 0.04, sh.z + 0.03], b: [0, e.y, e.z] }],
      };
    }
    if (id === 'concentration_curl') return concentration();
    if (params.unilateral) {
      // Bayesian: right arm behind the torso, cable from behind. Pulley at hip height, 28 cm outside the right shoulder, 1.1 m back: at the top
      // the cable passes outside the forearm. The pulley used to be below knee height, just behind the shoulder (x −0.2): the cable went 1.4–2.9 cm
      // through the curling forearm and upper arm (collision scan 2026-12-19).
      const mk = (f) => stand({ arms: pair(ARMS.rest, arm([0.1, -1, -0.45], f)) });
      return { keys: [mk([0.1, -1, -0.55]), mk([0.05, 0.45, 0.75])], effort: lift(0.22), camera: CAM.side, props: [{ type: 'cable', attach: 'hand_R', anchor: [-0.45, 0.9, -1.1] }] };
    }
    const mk = (f) => stand({ arms: bothArms(arm([0.1, -1, 0.06], f)) });
    const props = load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : load === 'ez_bar' ? [{ type: 'ez_bar', attach: 'hands' }] : dumbbells();
    // Dumbbell palm direction: with supination, palm forward at the bottom, toward the shoulder at the top; with hammer (neutral) grip, palm faces in.
    const palmDir = load === 'dumbbell' ? (params.grip === 'neutral' ? [[-1, 0, 0]] : [[0, 0, 1], [-0.3, 0.3, -1]]) : undefined;
    // With a straight bar the forearms angle slightly inward at the top (bar comes in front of the shoulders): with the forearm written outside the upper arm,
    // the upper arm stayed 16° externally rotated and, with the thumb along the bar, the hand turned 16° past anatomical supination (2026-12-18 wrist rotation; same for EZ bar and dumbbell).
    const top = load === 'barbell' ? [-0.04, 0.78, 0.6] : [0.04, 0.78, 0.6];
    return { keys: [mk([0.1, -1, 0.2]), mk(top)], effort: lift(0.22), camera: CLOSE, props, palmDir };
  },

  triceps_extension(params = {}) {
    if (params.body === 'supine') {
      // Skull crusher: upper arms vertical, forearms lower to the forehead.
      const mk = (f) => supineBench({ arms: bothArms({ upper: [0.1, 0.35, 0.94], fore: f, hint: [0, 1, 0] }) });
      return { keys: [mk([0.02, 0.9, -0.35]), mk([0.1, 0.35, 0.94])], effort: lift(0.22), camera: CAM.lying, props: [{ type: 'ez_bar', attach: 'hands' }, PAD] };
    }
    // Overhead: one dumbbell in both hands (palms cup the top plate, side by side); at the bottom elbows high on both sides of the head, forearms drop behind
    // the head; at the top arms straight, hands joined above the head. The upper arms used to be parallel and vertical, hands stayed shoulder width
    // (52–58 cm) and the dumbbell floated between them (inside the head).
    // The dumbbell rotates with the forearms (props.js); at the bottom palms 12 cm apart, 3 cm further back of the head and 2 cm higher: the lower plate of
    // the dumbbell along the forearm went 2.5 cm into the back of the head at the old target ([0.04, 0.43, -0.2]).
    const mk = (a) => stand({ arms: bothArms(a) });
    return {
      keys: [mk(reach([0.06, 0.45, -0.23], [0.15, 1, 0.45])), mk(reach([0.04, 0.95, 0.06], [0.3, 0, 1]))],
      effort: lift(0.22), camera: CAM.side, props: [{ type: 'dumbbell', attach: 'hands' }],
    };
  },

  triceps_pushdown() {
    // At the bottom the bar is in front of the thighs, not touching (before, the cable bar sank 0.5 cm into the thigh: forearm 0.12 → 0.17 forward).
    const mk = (f) => stand({ axial: { pelvis: [8, 0, 0] }, arms: bothArms(arm([0.06, -1, 0.12], f)) });
    return {
      // Camera from the side (75°): the tower is in front of the person (equipment.js stationSpec) and hid the body from a diagonal.
      keys: [mk([0.06, 0.35, 0.94]), mk([0.05, -1, 0.17])], effort: lift(0.22), camera: { ...CAM.side, azimuth: 75 },
      props: [{ type: 'handle_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.2, 0.5] }],
    };
  },

  wrist_curl(params = {}, id = '') {
    if (id === 'dumbbell_radial_deviation') {
      const mk = (z) => stand({ arms: pair(ARMS.rest, W([-0.03, -1, 0.03], [-0.08, -1, 0.06])), joints: { hand_R: [0, 0, z] } });
      // Forearm neutral (palm in, thumb forward) and does not rotate: the hand only tilts at the wrist toward the thumb (z of the hand axis = about the
      // palm direction). The grip's 30° wrist extension is off (wristExtension 0): combined with it the palm direction was rotated differently in each phase
      // and the forearm seemed to rotate 45–60° (review dumbbell_radial_deviation #1). Dumbbell loaded at one end (weight in front of the thumb).
      return { keys: [mk(15), mk(-25)], effort: lift(0.25), camera: CLOSE, props: [{ type: 'dumbbell', attach: 'hand_R', end: true }], wristExtension: 0 };
    }
    if (id === 'hand_gripper') {
      // Hand gripper: spring tool with two handles; fingers close and open, the moving handle closes with them (props.js placeGripper).
      // Elbow at the side 90°, forearm forward (written inward by the carrying angle of the elbow; forearm and hand ≤ 10° out from in front of the torso), palm in
      // (thumb up, neutral), wrist straight and not deviated (wristStraight). There used to be a 1 kg dumbbell in the hand, palm facing up,
      // forearm 30° out (review hand_gripper #1–#3, 2026-12-19).
      const mk = (curl) => stand({ arms: pair(ARMS.rest, arm([0.04, -1, 0.04], [-0.12, 0, 1])), joints: { fingers_R: [curl, 0, 0] } });
      return { keys: [mk(-25), mk(-100)], effort: lift(0.3), camera: CLOSE, props: [{ type: 'gripper', attach: 'hand_R' }], thumbUp: true, wristExtension: 0, wristStraight: ['R'] };
    }
    // Forearms on the thighs (seated), wrists just past the knees; only the hand moves.
    const { base, arms } = forearmsOnThighs(id === 'reverse_wrist_curl', id === 'band_finger_extension' ? FINGER_BRACE : {});
    if (params.unilateral) {
      // Pronation / supination: the right forearm rotates about its own axis. The dumbbell starts thumb up (neutral); it does not go past full supination
      // (palm out) or full pronation: for the right hand, hand y +90° is neutral, +15° supinated, +165° pronated. The left forearm also
      // rests on its thigh, palm down-inward.
      const mk = (y) => buildPose({ ...base, arms, joints: { hand_R: [0, y, 0] } });
      return {
        keys: [mk(90), mk(id === 'dumbbell_supination' ? 15 : 165)], effort: lift(0.25), camera: CLOSE, props: [SEAT, { type: 'dumbbell', attach: 'hand_R', end: true }],
        hands: { L: { palm: [-0.5, -0.87, 0], frame: 'world' } },
      };
    }
    if (id === 'band_finger_extension') {
      // Finger extension: wrist neutral and still, palms down; fingers start bent and open against a band loop around the middle–tip joints
      // (fingers joint; the band tightens as it opens, props.js FINGER_BAND). Torso upright, forearms resting on the thighs with the wrist end (FINGER_BRACE). The palm used to face up, no band was drawn and the visible motion was a 20° wrist rocking (review
      // band_finger_extension #1–#3, 2026-12-19). The finger joint has little effect on the skin: the motion shows little, the wrist does not rock.
      const mk = (f) => buildPose({ ...base, arms, joints: { hand_L: [0, 0, 0], hand_R: [0, 0, 0], fingers_L: [f, 0, 0], fingers_R: [f, 0, 0] } });
      const down = { palm: [0, -1, 0], frame: 'world' };
      return { keys: [mk(-60), mk(10)], effort: lift(0.25), camera: CLOSE, props: [SEAT, { type: 'finger_band', attach: 'fingers' }], hands: { L: down, R: down }, wristStraight: true };
    }
    const range = id === 'reverse_wrist_curl' ? [35, -40] : [-40, 35];
    const mk = (x) => buildPose({ ...base, arms, joints: { hand_L: [x, 0, 0], hand_R: [x, 0, 0] } });
    return { keys: [mk(range[0]), mk(range[1])], effort: lift(0.25), camera: CLOSE, props: params.load === 'barbell' ? [SEAT, { type: 'barbell', attach: 'hands' }] : [SEAT] };
  },

  rotation_cuff(params = {}, id = '') {
    if (id === 'side_lying_internal_rotation') {
      // Lying on the left side; the BOTTOM left arm works: upper arm on the floor in front of the torso (toward the feet, down and forward), elbow near the floor bent
      // 90°; forearm starts on the floor pointing forward (external rotation) and rotates 58° about the upper arm axis, lifting toward the belly
      // (at 65°, with the upper arm 30° toward the feet, the dumbbell plate went 1.7 cm into the chest; collision scan 2026-12-19). The top
      // right arm rests along the torso. The top arm used to work and the dumbbell moved down with gravity (review #1, 2026-12-19).
      // In the world frame (head +x, floor -y, front +z): upper arm near the floor, slightly up, toward the feet and forward (elbow in front of the torso, not
      // under it). Rotation is about the shoulder→elbow line (the elbow stays put): at the start the forearm is level with the floor, pointing forward and toward the head.
      // Upper arm 30° toward the feet (was 21°): since the forearm is perpendicular to the upper arm it turns less toward the head at the start; the dumbbell came
      // to 8.1 cm in front of the face (re-review (b), tool-head.test.js), now ≥ 11 cm.
      const u = new THREE.Vector3(-0.5, 0.35, 0.8).normalize(), f0 = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), u).normalize();
      // The top right arm lies along the torso, hand on the hip: the arm is written toward the torso and clear-body.js pushes it out until it touches the surface.
      // The arm used to be written "down" along the torso; with the 9° carrying angle at the shoulder it was raised 13° and the hand stayed 14 cm above the hip
      // in the air (re-review side_lying_internal_rotation (a), 2026-12-19).
      const top = arm([-0.15, -1, 0.05], [-0.1, -1, 0.15]);
      const base = place(sideLying('L', { arms: pair(W(u.toArray(), f0.toArray()), top), legs: { L: bentLegs('L'), R: bentLegs('R') } }), { at: ['pelvis', 'chest'], y: SIDE_Y + 0.006, z: 0 });
      const F = fk(base), axis = F.pos.forearm_L.clone().sub(F.pos.upperarm_L).normalize();
      const turned = (deg) => {
        const w = new THREE.Quaternion().setFromAxisAngle(axis, (deg * Math.PI) / 180).multiply(F.quat.upperarm_L);
        return { ...base, joints: { ...base.joints, upperarm_L: euler(F.quat.clavicle_L.clone().invert().multiply(w)) } };
      };
      // Start: forearm level (hand at elbow height), pointing toward the head; rotation goes up, toward the belly.
      const handY = (deg) => fk(turned(deg)).pos.hand_L.y - F.pos.forearm_L.y;
      const start = solve((d) => handY(d), -60, 40);
      const mk = (deg) => turned(start + deg);
      return { keys: [mk(0), mk(29), mk(58), mk(29)], effort: lift(0.25), camera: { azimuth: 8, elevation: 25, distance: 3, height: 0.35 }, props: [{ type: 'dumbbell', attach: 'hand_L', kg: 3 }] };
    }
    if (params.body === 'side_lying') {
      // Lying on the left side; top right arm: forearm rotates up from the belly.
      const under = reach([0.15, 0.85, 0.05], [0, 0, -1]);
      const mk = (f) => place(sideLying('L', { arms: pair(under, arm([0.08, -1, 0.05], f)), legs: { L: bentLegs('L'), R: bentLegs('R') } }), { at: ['pelvis', 'chest'], y: SIDE_Y, z: 0 });
      // External rotation: forearm from the belly upward. Upper arm along the torso, elbow 90°.
      const across = mk([-0.6, 0, 0.8]), out = mk([0.75, 0, 0.66]);
      return { keys: [across, out], effort: lift(0.25), camera: { azimuth: 8, elevation: 25, distance: 3, height: 0.35 }, props: [{ type: 'dumbbell', attach: 'hand_R' }] };
    }
    // Standing cable: elbow at the side 90°, forearm rotates out (ER) or in (IR).
    const out = [0.75, 0, 0.66], inward = [-0.55, 0, 0.83];
    const ext = id === 'cable_external_rotation';
    const mk = (f) => stand({ arms: pair(ARMS.rest, arm([0.08, -1, 0.02], f)) });
    return {
      keys: ext ? [mk(inward), mk(out)] : [mk(out), mk(inward)], effort: lift(0.25), camera: CAM.front, thumbUp: true,
      // Cable horizontal, handle vertical (thumb up): the handle is already perpendicular to the cable; turning it to the cable (grips: false) rotated the palm up.
      props: [{ type: 'cable', attach: 'hand_R', anchor: ext ? [0.6, 1.05, 0.4] : [-0.9, 1.05, 0.4], grips: false }],
    };
  },
};

export { buildPose };
