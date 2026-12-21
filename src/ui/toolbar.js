import { el } from './dom.js';

/**
 * Alt araç çubuğu.
 * @param {HTMLElement} root
 * @param {{ onView: (v: 'front'|'back'|'reset') => void, onBones: (visible: boolean) => void, onShowAll: () => void, onExercises: () => void }} h
 */
export function createToolbar(root, { onView, onBones, onShowAll, onExercises }) {
  let bones = true;
  const bonesBtn = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'true' }, 'Skeleton');
  bonesBtn.addEventListener('click', () => {
    bones = !bones;
    bonesBtn.setAttribute('aria-pressed', String(bones));
    onBones(bones);
  });
  const exBtn = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', 'aria-controls': 'exercises', onclick: onExercises }, 'Exercises');
  const showAll = el('button', { type: 'button', class: 'btn accent', hidden: true, onclick: onShowAll }, 'Show all');
  root.append(
    el('button', { type: 'button', class: 'btn', onclick: () => onView('front') }, 'Front'),
    el('button', { type: 'button', class: 'btn', onclick: () => onView('back') }, 'Back'),
    el('button', { type: 'button', class: 'btn', onclick: () => onView('reset') }, 'Reset'),
    bonesBtn,
    exBtn,
    showAll,
  );
  return {
    setExercisesOpen(open) { exBtn.setAttribute('aria-pressed', String(open)); },
    setHiddenCount(n) {
      showAll.hidden = n === 0;
      showAll.textContent = n ? `Show all (${n} hidden)` : 'Show all';
    },
  };
}
