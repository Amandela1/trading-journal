const sign = (v) => v > 0 ? '+' : v < 0 ? '−' : '';
const money = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const longDate = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const shortMonth = new Intl.DateTimeFormat('en-GB', {month: 'short', year: '2-digit', timeZone: 'UTC'});

export const fmt = {
  r: (v) => `${sign(v)}${Math.abs(v).toFixed(2)}R`,
  usd: (v) => `${sign(v)}$${money.format(Math.abs(v))}`,
  risk: (v) => `$${money.format(v)}`,
  pct: (v) => `${Math.round(v)}%`,
  num: (v) => v.toFixed(2),
  int: (v) => String(v),
};
export const day = (iso) => longDate.format(new Date(`${iso}T00:00:00Z`));
export const month = (iso) => shortMonth.format(new Date(`${iso}-01T00:00:00Z`));
export const side = (dir) => ({BUY: 'Buy', SELL: 'Sell'})[dir] || '—';
export const tone = (v) => v > 0 ? 'good' : v < 0 ? 'bad' : '';
export const maybe = (v, format) => v === null ? '—' : format(v);

export const $ = (id) => document.getElementById(id);

/** Builds an element. Text goes in as text, never as HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null));
  return node;
}
