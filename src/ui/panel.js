import { el } from './dom.js';
import { formatPct } from '../effort-readout.js';

/** Readable anatomical name from a key: "biceps_brachii_long" → "Biceps brachii long" */
export function fallbackName(key) {
  const s = key.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Information panel of the selected muscle.
 * @param {HTMLElement} root
 * @param {{ onHide: (key: string) => void, onClose: () => void, onShow: (exerciseId: string) => void }} handlers
 */
export function createPanel(root, { onHide, onClose, onShow }) {
  root.classList.add('panel');
  root.hidden = true;
  let playing = null;
  const buttons = new Map();

  function paint(btn, on) {
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? '■ Stop' : '▶ Show';
  }

  /** Numbered exercise list; nothing (not even a heading) without ranked exercises. */
  function exercises(rows) {
    buttons.clear();
    if (!rows.length) return null;
    return el('section', { class: 'ex' },
      el('h3', {}, 'Exercises that train it'),
      el('p', { class: 'ex-note' }, 'Values are from published EMG studies (%MVIC). Hover over one to see its source.'),
      el('ol', {}, rows.map((r) => {
        let btn = null;
        if (r.playable !== false) {
          btn = el('button', { type: 'button', class: 'show', onclick: () => onShow(r.id) });
          paint(btn, r.id === playing);
          buttons.set(r.id, btn);
        }
        const value = r.pct == null
          ? el('span', { class: 'emg none', title: 'No published EMG measurement was found for this muscle in this exercise.' }, 'not measured')
          : el('span', { class: 'emg', title: `${formatPct(r)}${r.sd != null ? ` ± ${r.sd}` : ''} MVIC\n${r.what}\n${r.source}` }, formatPct(r));
        return el('li', {},
          el('span', { class: 'n', 'aria-hidden': 'true' }, String(r.n)),
          el('span', { class: 'names' }, el('strong', {}, r.en)),
          value,
          btn);
      })));
  }

  return {
    /** Marks the row of the playing exercise (null: none). */
    setPlaying(id) {
      playing = id;
      for (const [rid, btn] of buttons) paint(btn, rid === id);
    },
    /**
     * @param {string} key
     * @param {object|undefined} info muscles.json entry
     * @param {Array<{n: number, id: string, en: string, tr: string|null, playable?: boolean}>} rows output of exerciseRows; playable=false → no Show button
     */
    show(key, info, rows = []) {
      root.replaceChildren(
        el('button', { class: 'panel-close icon', type: 'button', 'aria-label': 'Close panel', title: 'Close', onclick: onClose }, '×'),
        info
          ? el('div', { class: 'panel-body' },
              el('span', { class: 'chip' }, info.region),
              el('h2', {}, info.en ?? info.tr),
              el('p', { class: 'latin' }, info.latin),
              el('p', { class: 'fn' }, info.function),
              exercises(rows),
              info.note ? el('p', { class: 'note' }, info.note) : null)
          : el('div', { class: 'panel-body' },
              el('h2', {}, fallbackName(key)),
              exercises(rows),
              rows.length ? null : el('p', { class: 'note' }, 'No information yet.')),
        el('div', { class: 'panel-actions' },
          el('button', { type: 'button', class: 'btn', onclick: () => onHide(key) }, 'Hide this muscle')),
      );
      root.hidden = false;
      root.scrollTop = 0;
    },
    hide() {
      root.hidden = true;
    },
  };
}
