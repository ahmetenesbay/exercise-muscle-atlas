import { el } from './dom.js';

/**
 * Sağdaki "Hareketler" paneli: bütün hareketler, bölgeye göre gruplu, aranabilir. Satıra tıklamak hareketi oynatır.
 * @param {HTMLElement} root
 * @param {(query: string) => {region: string, items: {id: string, en: string, tr: string}[]}[]} groupsFor
 * @param {{ onShow: (id: string) => void, onClose: () => void }} handlers
 */
export function createExerciseList(root, groupsFor, { onShow, onClose }) {
  root.classList.add('panel', 'exlist');
  root.hidden = true;
  let playing = null;
  const total = groupsFor('').reduce((n, g) => n + g.items.length, 0);
  const input = el('input', { type: 'search', id: 'ex-search', class: 'ex-search', placeholder: 'Search exercises (e.g. squat, push-up)', autocomplete: 'off' });
  const count = el('p', { class: 'ex-count' });
  const body = el('div', { class: 'exlist-body' });

  function render() {
    const groups = groupsFor(input.value);
    const n = groups.reduce((s, g) => s + g.items.length, 0);
    count.textContent = input.value.trim() ? `${n} / ${total} exercises` : `${total} exercises`;
    body.replaceChildren(...(groups.length ? groups.map((g) => el('section', { class: 'exgroup' },
      el('h4', {}, g.region),
      el('ul', {}, g.items.map((e) => el('li', {},
        el('button', {
          type: 'button', class: 'exrow', 'data-id': e.id, 'aria-pressed': String(e.id === playing),
          title: e.id === playing ? 'Stop' : 'Show animation', onclick: () => onShow(e.id),
        },
        el('span', { class: 'exrow-names' }, el('span', {}, e.en)),
        el('span', { class: 'exrow-play', 'aria-hidden': 'true' }, e.id === playing ? '■' : '▶')))))))
      : [el('p', { class: 'empty' }, 'No matching exercises. Try another name.')]));
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; render(); input.blur(); e.stopPropagation(); } });
  root.append(
    el('button', { class: 'panel-close icon', type: 'button', 'aria-label': 'Close exercise list', title: 'Close', onclick: onClose }, '×'),
    el('h2', {}, 'Exercises'),
    count,
    el('label', { for: 'ex-search', class: 'sr' }, 'Search exercises'),
    input,
    body,
  );
  render();

  return {
    /** Oynayan hareketin satırını işaretler (null: hiçbiri). Yeniden çizmez: kaydırma ve odak yerinde kalır. */
    setPlaying(id) {
      playing = id;
      for (const b of body.querySelectorAll('.exrow')) {
        const on = b.dataset.id === id;
        b.setAttribute('aria-pressed', String(on));
        b.title = on ? 'Stop' : 'Show animation';
        b.querySelector('.exrow-play').textContent = on ? '■' : '▶';
      }
    },
    setVisible(v) { root.hidden = !v; },
  };
}
