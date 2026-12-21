// Head equipment for neck movements: plate, band around the head, neck harness. Sizes are in the head joint's frame (meters),
// from the model's skull: forehead 10 cm front / 10 cm up, back of the head 9 cm back / 7 cm up, temples 7.7 cm to the side, top 16 cm up.

/** The 5 kg plate used for neck training: 260 mm diameter, 30 mm thick. */
export const HEAD_PLATE = { r: 0.13, t: 0.03 };
const TOWEL = 0.015;
/** Plate center and the axis its face points along: rests on the forehead, back of the head or temple with a towel's thickness. */
export const HEAD_GEAR = {
  front: { pos: [0, 0.1, 0.1 + TOWEL + HEAD_PLATE.t / 2], normal: 'z' },
  back: { pos: [0, 0.075, -0.09 - TOWEL - HEAD_PLATE.t / 2], normal: 'z' },
  side: { pos: [0.077 + TOWEL + HEAD_PLATE.t / 2, 0.08, 0.005], normal: 'x' },
};
/** Strap / band around the head: an ellipse at forehead and back-of-head level. */
export const STRAP = { center: [0, 0.085, 0.005], rx: 0.084, rz: 0.102 };
/** Chain length from the strap to the plate's hole on the neck harness. */
export const HARNESS_DROP = 0.34;
