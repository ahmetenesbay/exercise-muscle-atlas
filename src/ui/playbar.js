import { el } from './dom.js';
import { formatPct } from '../effort-readout.js';

/**
 * Oynayan hareketin şeridi: adı, Durdur düğmesi, "Çalışan kaslar" ve "Derin kasları göster" anahtarları, renk açıklaması.
 * @param {HTMLElement} root
 * @param {{ onStop: () => void, onWorking: (on: boolean) => void, working: boolean, onDeep?: (on: boolean) => void, deep?: boolean }} handlers
 */
export function createPlaybar(root, { onStop, onWorking, working, onDeep = () => {}, deep = false }) {
  root.classList.add('playbar');
  root.hidden = true;
  const state = { working, deep };
  const switchBtn = (name, label, title, onChange) => {
    const b = el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(state[name]), title },
      el('span', { class: 'switch-track', 'aria-hidden': 'true' }, el('span', { class: 'switch-thumb' })), label);
    b.addEventListener('click', () => {
      state[name] = !state[name];
      b.setAttribute('aria-checked', String(state[name]));
      onChange(state[name]);
    });
    return b;
  };
  return {
    /** @param {string} name hareketin İngilizce adı */
    show(name) {
      root.replaceChildren(
        el('div', { class: 'playbar-row' },
          el('span', { class: 'playbar-name' }, el('span', { 'aria-hidden': 'true' }, '▶ '), el('strong', {}, name), ' oynatılıyor'),
          el('button', { type: 'button', class: 'btn', onclick: onStop }, 'Durdur')),
        el('div', { class: 'playbar-row playbar-switches' },
          switchBtn('working', 'Çalışan kaslar', 'Açıkken bu harekette çalışan bütün kaslar renklenir: parlaklık, kasın EMG değeri ve o anda taşıdığı yükle artar. Kapalıyken yalnız seçtiğin kas.', onWorking),
          switchBtn('deep', 'Derin kasları göster', 'Açıkken çalışan derin bir kasın üstündeki dinlenen kas yarı saydam olur, alttaki kas görünür (ör. deadlift\'te latissimusun altındaki bel kasları). Arkası çoğunlukla kemik ya da boşluk olan kaslar (düz karın gibi) saydamlaşmaz.', onDeep)),
        el('div', { class: 'playbar-row playbar-legends' },
          el('div', { class: 'legend', 'aria-label': 'Renk: kas ne kadar turuncu parlıyorsa o anda o kadar çok yük taşıyor; koyu kırmızı kaslar bu harekette çalışmıyor' },
            el('span', {}, 'Az'), el('span', { class: 'legend-bar', 'aria-hidden': 'true' }), el('span', {}, 'Çok')),
          el('div', { class: 'legend legend-timing', hidden: true, title: 'Bu kaslar için yayımlanmış EMG ölçümü yok: ne kadar çalıştıkları bilinmiyor, renk yalnız hareketin hangi anında kasıldıklarını gösterir.' },
            el('span', { class: 'swatch-unmeasured', 'aria-hidden': 'true' }), 'ölçüm yok: yalnız ne zaman kasıldığı')),
      );
      root.hidden = false;
    },
    /**
     * Çalışan kasların yayımlanmış EMG değerleri (show'dan sonra). Ölçüm yoksa bunu söyleyen bir not.
     * @param {{ name: string, tr?: string, selected: boolean, pct: number, sd: number|null, approx: boolean, what: string, source: string }[]} rows
     * @param {{ short: string, cite: string, url: string }[]} sources
     */
    setReadout(rows, sources = [], missing = []) {
      root.querySelector('.readout')?.remove();
      root.querySelector('.legend:not(.legend-timing)')?.toggleAttribute('hidden', !rows.length);
      root.querySelector('.legend-timing')?.toggleAttribute('hidden', !missing.length);
      const missingNote = missing.length ? el('p', { class: 'readout-missing', title: 'Bu kaslar hareketin ana kasları ama yayımlanmış bir EMG çalışmasında ölçülmemiş; sayı vermiyoruz. Modelde turuncu ama en çok orta parlaklıkta, hareketin zor anlarında parlar: renk yalnız ne zaman kasıldığını gösterir, ne kadar çalıştığını değil.' },
        el('span', { class: 'swatch-unmeasured', 'aria-hidden': 'true' }), 'Ölçülmedi: ', missing.map((r) => r.name).join(', ')) : null;
      if (!rows.length) {
        root.append(el('div', { class: 'readout' },
          el('p', { class: 'readout-empty' }, 'Bu hareket için yayımlanmış EMG ölçümü bulunamadı.'), missingNote));
        return;
      }
      const list = el('ol', { class: 'readout-list' }, ...rows.map((r) => {
        const spread = r.sd != null ? ` ± ${String(r.sd).replace('.', ',')}` : '';
        const title = [r.tr ? `${r.name} — ${r.tr}` : r.name, `${formatPct(r)}${spread} MVIC`, r.what, r.source].join('\n');
        return el('li', { class: r.selected ? 'readout-row is-selected' : 'readout-row', title },
          el('span', { class: 'readout-name' }, r.name),
          el('span', { class: 'readout-bar', 'aria-hidden': 'true' }, el('span', { class: 'readout-fill', style: `transform: scaleX(${Math.min(1, r.pct / 100)})` })),
          el('span', { class: 'readout-pct' }, formatPct(r)));
      }));
      root.append(el('div', { class: 'readout' },
        el('div', { class: 'readout-head' },
          el('span', {}, 'Kas aktivasyonu'),
          el('span', { class: 'readout-note', title: 'Yayımlanmış EMG çalışmalarındaki ortalama değer: kasın en güçlü istemli kasılmasına göre yüzde (%MVIC); 100\'ü aşabilir. Her satırın üzerine gelince ölçümün koşulu ve kaynağı görünür. Renkler hareketin evresine göre canlanır, sayılar makaledeki değerdir.' }, 'EMG, %MVIC')),
        list,
        missingNote,
        el('p', { class: 'readout-src' }, 'Kaynak: ', ...sources.flatMap((s, i) => [i ? ', ' : null,
          el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.cite }, s.short)])),
      ));
    },
    hide() {
      root.hidden = true;
    },
  };
}
