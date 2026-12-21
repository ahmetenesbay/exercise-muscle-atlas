// How much of the screen the selected-muscle panel covers: the 3D view shifts to the centre of the remaining area.
export const PANEL_RIGHT_INSET = 392; // 360px panel + 16px side margin ×2

/**
 * @param {{selected: boolean, exercises?: boolean, wide: boolean, panelHeight: number}} p exercises: the exercise list on the right is open
 * @returns {{right: number, bottom: number}}
 */
export function layoutInsets({ selected, exercises = false, wide, panelHeight }) {
  if (!selected && !exercises) return { right: 0, bottom: 0 };
  if (wide) return { right: PANEL_RIGHT_INSET, bottom: 0 };
  return { right: 0, bottom: Math.round(panelHeight) };
}
