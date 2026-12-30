// The box where a pair is typed or picked, and the line that says what a lot of it is worth.
import {aboutLot, MARKETS, pointValue, tidyPair} from './markets.js';
import {store} from './store.js';
import {field, h, input, numberIn} from './ui.js';

/** Pairs to choose from: the usual one, the ones already traded, then the well-known markets. */
export function pairChoices() {
  const names = new Map(MARKETS), used = store.trades.map((t) => t.pair).reverse();
  return [...new Set([store.settings.pair, ...used, ...names.keys()].filter(Boolean))].map((name) => [name, names.get(name) || '']);
}

export function pairBox(value) {
  document.getElementById('pairs')?.remove();
  document.body.append(h('datalist', {id: 'pairs'}, pairChoices().map(([name, label]) => h('option', {value: name}, label))));
  const box = input('text', value, {maxLength: 20, list: 'pairs', autocapitalize: 'characters', autocomplete: 'off'});
  box.addEventListener('change', () => { const name = tidyPair(box.value); if (name !== box.value) { box.value = name; box.dispatchEvent(new Event('input', {bubbles: true})); } });
  return box;
}

/**
 * Keeps "$ per point" right while the pair and the entry change. A number typed by hand stays until the pair changes.
 * `kept` is the number of a saved trade.
 */
export function lotValue(pair, entry, kept = null) {
  const box = input('number', kept ?? pointValue(pair.value, numberIn(entry))), hint = h('small');
  let filled = kept === null ? box.value : null;
  const draw = () => hint.replaceChildren(aboutLot(pair.value, numberIn(entry)), ...(/^M?NQ/i.test(pair.value) ? [' ', h('button.link', {type: 'button', onclick: () => { pair.value = 'NAS100'; pair.dispatchEvent(new Event('input', {bubbles: true})); }}, 'Use NAS100')] : []));
  const fill = (force) => { if (force || box.value === filled) { box.value = pointValue(pair.value, numberIn(entry)) ?? ''; filled = box.value; } draw(); };
  pair.addEventListener('input', () => fill(true));
  entry.addEventListener('input', () => fill(false));
  draw();
  return {box, field: field('$ per point, 1 lot', box, hint)};
}
