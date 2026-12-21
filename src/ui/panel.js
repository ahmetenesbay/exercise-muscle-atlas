import { el } from './dom.js';
import { formatPct } from '../effort-readout.js';

/** Anahtardan okunur anatomik ad: "biceps_brachii_long" → "Biceps brachii long" */
export function fallbackName(key) {
  const s = key.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Seçili kasın bilgi paneli.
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
    btn.textContent = on ? '■ Durdur' : '▶ Göster';
  }

  /** Numaralı hareket listesi; sıralı hareket yoksa hiçbir şey (başlık da yok). */
  function exercises(rows) {
    buttons.clear();
    if (!rows.length) return null;
    return el('section', { class: 'ex' },
      el('h3', {}, 'Onu çalıştıran hareketler'),
      el('p', { class: 'ex-note' }, 'Sayılar yayımlanmış EMG çalışmalarından (%MVIC); üzerine gelince kaynağı görünür.'),
      el('ol', {}, rows.map((r) => {
        let btn = null;
        if (r.playable !== false) {
          btn = el('button', { type: 'button', class: 'show', onclick: () => onShow(r.id) });
          paint(btn, r.id === playing);
          buttons.set(r.id, btn);
        }
        const value = r.pct == null
          ? el('span', { class: 'emg none', title: 'Bu hareketin bu kas için yayımlanmış EMG ölçümü bulunamadı.' }, 'ölçüm yok')
          : el('span', { class: 'emg', title: `${formatPct(r)}${r.sd != null ? ` ± ${String(r.sd).replace('.', ',')}` : ''} MVIC\n${r.what}\n${r.source}` }, formatPct(r));
        return el('li', {},
          el('span', { class: 'n', 'aria-hidden': 'true' }, String(r.n)),
          el('span', { class: 'names' }, el('strong', {}, r.en)),
          value,
          btn);
      })));
  }

  return {
    /** Oynayan hareketin satırını işaretler (null: hiçbiri). */
    setPlaying(id) {
      playing = id;
      for (const [rid, btn] of buttons) paint(btn, rid === id);
    },
    /**
     * @param {string} key
     * @param {object|undefined} info muscles.json kaydı
     * @param {Array<{n: number, id: string, en: string, tr: string|null, playable?: boolean}>} rows exerciseRows çıktısı; playable=false → Göster düğmesi yok
     */
    show(key, info, rows = []) {
      root.replaceChildren(
        el('button', { class: 'panel-close icon', type: 'button', 'aria-label': 'Paneli kapat', title: 'Kapat', onclick: onClose }, '×'),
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
              rows.length ? null : el('p', { class: 'note' }, 'Bilgi henüz eklenmedi.')),
        el('div', { class: 'panel-actions' },
          el('button', { type: 'button', class: 'btn', onclick: () => onHide(key) }, 'Bu kası gizle')),
      );
      root.hidden = false;
      root.scrollTop = 0;
    },
    hide() {
      root.hidden = true;
    },
  };
}
