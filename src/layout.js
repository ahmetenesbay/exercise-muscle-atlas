// Seçili kas paneli ekranın ne kadarını kaplıyor: 3D görünüm kalan alanın ortasına kayar.
export const PANEL_RIGHT_INSET = 392; // 360px panel + 16px kenar boşluğu ×2

/**
 * @param {{selected: boolean, exercises?: boolean, wide: boolean, panelHeight: number}} p exercises: sağdaki hareket listesi açık
 * @returns {{right: number, bottom: number}}
 */
export function layoutInsets({ selected, exercises = false, wide, panelHeight }) {
  if (!selected && !exercises) return { right: 0, bottom: 0 };
  if (wide) return { right: PANEL_RIGHT_INSET, bottom: 0 };
  return { right: 0, bottom: Math.round(panelHeight) };
}
