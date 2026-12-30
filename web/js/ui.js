const sign = (v) => v > 0 ? '+' : v < 0 ? '−' : '';
const money = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const dates = (options) => { const f = new Intl.DateTimeFormat('en-GB', {...options, timeZone: 'UTC'}); return (iso) => f.format(new Date(`${iso}T00:00:00Z`)); };

const whole = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1});
const thousands = (v) => v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : v.toFixed(v < 10 && v % 1 ? 1 : 0);

/** While this is on, every dollar amount on the screen reads $•••. */
export const privacy = {on: false};
const dollars = (text) => privacy.on ? '$•••' : text;
export const hideMoney = (text) => privacy.on ? text.replace(/\$[\d,.]*\d/g, () => '$•••') : text;

export const fmt = {
  r: (v) => `${sign(v)}${Math.abs(v).toFixed(2)}R`, usd: (v) => dollars(`${sign(v)}$${money.format(Math.abs(v))}`), cash: (v) => dollars(`${v < 0 ? '−' : ''}$${money.format(Math.abs(v))}`),
  short: (v) => dollars(`${sign(v)}$${thousands(Math.abs(v))}`), pips: (v) => `${sign(v)}${whole.format(Math.abs(v))} pips`, percent: (v) => `${sign(v)}${Math.abs(v).toFixed(2)}%`,
  pct: (v) => `${Math.round(v)}%`, num: (v) => v.toFixed(2), int: (v) => String(v),
};

/** What results are counted in. `show` is the full text, `brief` fits a calendar cell and `axis` a chart. */
export function unitFor(id, balance) {
  const units = {
    usd: {name: 'Dollars', word: '$', value: (t) => t.pnl, show: fmt.usd, brief: fmt.short, axis: (v) => fmt.short(v).replace('+', '')},
    pct: {name: 'Percent', word: '%', value: (t) => t.pnl === null ? null : 100 * t.pnl / balance, show: fmt.percent, brief: (v) => `${sign(v)}${Math.abs(v).toFixed(1)}%`, axis: (v) => `${Number(v.toFixed(2))}%`},
    r: {name: 'R', word: 'R', value: (t) => t.r, show: fmt.r, brief: (v) => `${sign(v)}${Math.abs(v).toFixed(1)}R`, axis: (v) => `${Number(v.toFixed(2))}R`},
    pips: {name: 'Pips', word: 'pip', value: (t) => t.pips, show: fmt.pips, brief: (v) => `${sign(v)}${thousands(Math.abs(v))}p`, axis: (v) => thousands(Math.abs(v)).replace(/^/, v < 0 ? '−' : '')},
  };
  const key = id === 'pct' && !balance ? 'usd' : id;
  return {id: key, ...units[key], size: (v) => units[key].show(v).replace(/^[+−]/, '')};
}
export const day = dates({day: 'numeric', month: 'short', year: 'numeric'});
export const longDay = dates({weekday: 'long', day: 'numeric', month: 'long'});
export const shortDay = dates({day: 'numeric', month: 'short'});
export const monthName = dates({month: 'long', year: 'numeric'});
const shortMonth = dates({month: 'short', year: '2-digit'});
export const month = (iso) => shortMonth(`${iso}-01`);
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const mondayOf = (iso) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
export const side = (dir) => ({BUY: 'Buy', SELL: 'Sell'})[dir] || '—';
export const tone = (v) => v > 0 ? 'good' : v < 0 ? 'bad' : '';
/** The main result of a trade and a second number beside it. */
export const both = (t, u) => t.exit === null ? ['Open', ''] : [maybe(u.value(t), u.show), u.id === 'r' ? maybe(t.pnl, fmt.usd) : t.r === null ? 'no stop' : fmt.r(t.r)];
export const maybe = (v, format) => v === null || v === undefined ? '—' : format(v);
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const $ = (id) => document.getElementById(id);

/** h('p.quiet', {onclick}, 'text', node, [nodes]). Text always goes in as text, never as HTML. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.'), node = document.createElement(name);
  if (classes.length) node.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null) continue;
    if (key === 'style') Object.assign(node.style, value);
    else if (key === 'class') node.className += ` ${value}`;
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

export const button = (text, onclick, kind = 'btn2') => h(`button.${kind}`, {type: 'button', onclick}, text);
export const go = (hash) => { location.hash = hash; };
export const field = (label, control, hint) => h('label.field', h('span', label), control, hint ? h('small', hint) : null);
export const area = (value = '', props = {}) => h('textarea', {maxLength: 10_000, rows: 3, ...props, value});
export const input = (type, value, props = {}) => h('input', {type, ...(type === 'number' ? {step: 'any', min: '0', inputMode: 'decimal'} : {}), ...props, value: value ?? ''});
export function select(options, value, props = {}) {
  const node = h('select', props, options.map((o) => { const [v, text] = Array.isArray(o) ? o : [o, o]; return h('option', {value: v}, text); }));
  node.value = value ?? '';
  return node;
}
export const numberIn = (node) => node.value === '' || !Number.isFinite(Number(node.value)) ? null : Number(node.value);
export const linesIn = (node) => [...new Set(node.value.split('\n').map((x) => x.trim()).filter(Boolean))];

let toastTimer = 0;
export function toast(text, action = null) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(h('b', text), action ? button(action.label, () => { $('toast').hidden = true; action.run(); }) : '');
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 15_000 : 5_000);
}

export const redraw = (focus) => { dispatchEvent(new Event('redraw')); if (focus) $(focus)?.focus(); };

/** Runs a save. Shows the problem beside the button and keeps what was typed. */
export async function attempt(node, message, action) {
  node.disabled = true;
  message.textContent = '';
  try { return await action(); } catch (error) {
    message.textContent = error.status === 409 && /another device/.test(error.message) ? `${error.message} Copy what you want to keep, then reload the page.` : error.message;
    return undefined;
  } finally { node.disabled = false; }
}

/** Warns before leaving a page with unsaved typing. */
export const unsaved = {
  dirty: false,
  mayLeave() { if (this.dirty && !confirm('Leave without saving what you typed?')) return false; this.dirty = false; return true; },
};
