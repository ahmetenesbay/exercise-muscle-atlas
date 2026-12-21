import { el } from './dom.js';
import { formatPct } from '../effort-readout.js';

/**
 * Bar of the playing exercise: name, Stop button, "Working muscles" and "Show deep muscles" switches, colour legend.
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
    /** @param {string} name English name of the exercise */
    show(name) {
      root.replaceChildren(
        el('div', { class: 'playbar-row' },
          el('span', { class: 'playbar-name' }, el('span', { 'aria-hidden': 'true' }, '▶ '), 'Playing ', el('strong', {}, name)),
          el('button', { type: 'button', class: 'btn', onclick: onStop }, 'Stop')),
        el('div', { class: 'playbar-row playbar-switches' },
          switchBtn('working', 'Working muscles', 'On: every muscle working in this exercise is coloured, brighter with a higher EMG value and a higher load at that moment. Off: only the muscle you selected.', onWorking),
          switchBtn('deep', 'Show deep muscles', 'On: a resting muscle that covers a working deep muscle turns translucent, so you can see the one below (e.g. the lower back muscles under the latissimus in a deadlift). Muscles with mostly bone or empty space behind them, such as the rectus abdominis, stay opaque.', onDeep)),
        el('div', { class: 'playbar-row playbar-legends' },
          el('div', { class: 'legend', 'aria-label': 'Colour: the brighter orange a muscle is, the more load it carries at that moment; dark red muscles are not working in this exercise' },
            el('span', {}, 'Low'), el('span', { class: 'legend-bar', 'aria-hidden': 'true' }), el('span', {}, 'High')),
          el('div', { class: 'legend legend-timing', hidden: true, title: 'No published EMG measurement for these muscles: how hard they work is unknown, and the colour only shows when they contract.' },
            el('span', { class: 'swatch-unmeasured', 'aria-hidden': 'true' }), 'not measured: timing only')),
      );
      root.hidden = false;
    },
    /**
     * Published EMG values of the working muscles (after show). Without measurements, a note saying so.
     * @param {{ name: string, tr?: string, selected: boolean, pct: number, sd: number|null, approx: boolean, what: string, source: string }[]} rows
     * @param {{ short: string, cite: string, url: string }[]} sources
     */
    setReadout(rows, sources = [], missing = []) {
      root.querySelector('.readout')?.remove();
      root.querySelector('.legend:not(.legend-timing)')?.toggleAttribute('hidden', !rows.length);
      root.querySelector('.legend-timing')?.toggleAttribute('hidden', !missing.length);
      const missingNote = missing.length ? el('p', { class: 'readout-missing', title: 'These are main muscles of the exercise, but the cited EMG studies did not measure them, so no number is given. On the model they glow orange at medium brightness at most, during the hard part of the rep: the colour shows when they contract, not how hard they work.' },
        el('span', { class: 'swatch-unmeasured', 'aria-hidden': 'true' }), 'Not measured: ', missing.map((r) => r.name).join(', ')) : null;
      if (!rows.length) {
        root.append(el('div', { class: 'readout' },
          el('p', { class: 'readout-empty' }, 'No published EMG measurement was found for this exercise.'), missingNote));
        return;
      }
      const list = el('ol', { class: 'readout-list' }, ...rows.map((r) => {
        const spread = r.sd != null ? ` ± ${r.sd}` : '';
        const title = [r.name, `${formatPct(r)}${spread} MVIC`, r.what, r.source].join('\n');
        return el('li', { class: r.selected ? 'readout-row is-selected' : 'readout-row', title },
          el('span', { class: 'readout-name' }, r.name),
          el('span', { class: 'readout-bar', 'aria-hidden': 'true' }, el('span', { class: 'readout-fill', style: `transform: scaleX(${Math.min(1, r.pct / 100)})` })),
          el('span', { class: 'readout-pct' }, formatPct(r)));
      }));
      root.append(el('div', { class: 'readout' },
        el('div', { class: 'readout-head' },
          el('span', {}, 'Muscle activation'),
          el('span', { class: 'readout-note', title: 'Value from published EMG studies, as a percentage of the muscle\'s maximal voluntary isometric contraction (%MVIC); it can exceed 100. Hover over a row to see the test conditions and source. The colours follow the phase of the rep; the numbers are the values from the paper.' }, 'EMG, %MVIC')),
        list,
        missingNote,
        el('p', { class: 'readout-src' }, 'Source: ', ...sources.flatMap((s, i) => [i ? ', ' : null,
          el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.cite }, s.short)])),
      ));
    },
    hide() {
      root.hidden = true;
    },
  };
}
