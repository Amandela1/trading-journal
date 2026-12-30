// Fills orders and closes trades on old candles, one candle at a time. No page code here, so it can be tested on its own.
// A candle doesn't say in which order it reached its high and its low. Where that matters, the worse outcome counts.

import {minuteOf, offsetAt, tradingDay, wallOf} from './replay.js';

const sign = (dir) => dir === 'BUY' ? 1 : -1;

/** A price away from the market waits for it: a limit on the better side, a stop on the worse side. */
export const kindOf = (dir, entry, price) => (dir === 'BUY') === (entry < price) ? 'limit' : 'stop';

/** What stands in the way of a trade, in words, or an empty text. */
export function problem({dir, entry, stop, target, lots}) {
  const s = sign(dir);
  if (!entry || !stop) return 'Set a stop first. Without one there is no risk to work with.';
  if ((entry - stop) * s <= 0) return `The stop has to be ${s > 0 ? 'below' : 'above'} the entry.`;
  if (target !== null && (target - entry) * s <= 0) return `The target has to be ${s > 0 ? 'above' : 'below'} the entry.`;
  return lots >= 0.01 ? '' : 'This stop is too far away for that risk, even with 0.01 lots.';
}

const open = ({dir, stop, target, lots}, entry, minute, best) => ({dir, entry, stop, guard: stop, target, lots, opened: minute, best, widened: false});
/** Gets in at the close of the candle on screen, which is when the next one starts. */
export const enter = (order, k) => open(order, k.c, k.t + (k.step || 1), k.c);
const close = (position, exit, minute, why) => ({position: null, closed: {...position, exit, closedAt: minute, why, best: position.dir === 'BUY' ? Math.max(position.best, exit) : Math.min(position.best, exit)}});
/** Gets out at the close of the candle on screen. */
export const leave = (position, k) => close(position, k.c, k.t + (k.step || 1), 'closed');

/** Why a trade ended where its stop was. */
function stopName({dir, entry, stop, guard}) {
  const won = (guard - entry) * sign(dir) / Math.abs(entry - stop);
  return guard === stop ? 'stop' : Math.abs(won) < 0.05 ? 'even' : won > 0 ? 'profit' : 'moved';
}

/** A waiting order meets one candle. */
function wait(order, k) {
  const up = order.dir === 'BUY', falling = up === (order.kind === 'limit');  // does price fall to the entry, or rise to it?
  if (falling ? k.l > order.entry : k.h < order.entry) return {order};
  // When price jumps over the entry, the first price after the jump is what you get.
  const entry = falling ? Math.min(k.o, order.entry) : Math.max(k.o, order.entry), s = sign(order.dir);
  if ((entry - order.stop) * s <= 0 || (order.target !== null && (order.target - entry) * s <= 0)) return {order: null, cancelled: true};
  const position = open(order, entry, k.t, entry);
  const filled = {order: null, filled: position}, beyond = (p, line, way) => (p - line) * s * way >= 0;
  // On the way to a stop order the far side of the candle may already lie behind. Like TradingView, the side nearer to the open is taken to come first.
  const behind = order.kind === 'stop' && (up ? k.o - k.l <= k.h - k.o : k.h - k.o <= k.o - k.l);
  if (beyond(behind ? k.c : up ? k.l : k.h, order.stop, -1)) return {...filled, ...close(position, order.stop, k.t, 'stop')};
  // A limit fills on the way down to the entry (or up, for a sell), so only the close is sure to come after it.
  const good = order.kind === 'limit' ? k.c : up ? k.h : k.l;
  if (order.target !== null && beyond(good, order.target, 1)) return {...filled, ...close(position, order.target, k.t, 'target')};
  return {...filled, position: {...position, best: beyond(good, entry, 1) ? good : entry}};
}

/** An open trade meets one candle. */
function hold(position, k) {
  const up = position.dir === 'BUY', {guard, target} = position, s = sign(position.dir);
  if (target !== null && (k.o - target) * s >= 0) return close(position, k.o, k.t, 'target');  // opened beyond it
  if (up ? k.l <= guard : k.h >= guard) return close(position, up ? Math.min(k.o, guard) : Math.max(k.o, guard), k.t, stopName(position));
  if (target !== null && (up ? k.h >= target : k.l <= target)) return close(position, target, k.t, 'target');
  return {position: {...position, best: up ? Math.max(position.best, k.h) : Math.min(position.best, k.l)}};
}

/** Moves on by one candle. The answer may hold `filled`, `closed` or `cancelled`, the moments worth stopping at. */
export function advance({order = null, position = null}, k) {
  return {order: null, position: null, ...(position ? hold(position, k) : order ? wait(order, k) : {})};
}

/** What an open trade is worth at a price, with the spread taken off. */
export function worth({dir, entry, stop, lots}, price, {size, spread}) {
  const move = (price - entry) * sign(dir);
  return {r: move / Math.abs(entry - stop), usd: (move - (spread || 0)) * lots * size};
}

const opensAt = {london: ['08:00', 'Europe/London'], newyork: ['09:30', 'America/New_York']};
/** The next London open, New York open or midnight after a moment. Weekends are left out. */
export function next(what, minute, zone) {
  const [time, place] = opensAt[what] || ['00:00', zone];
  for (let i = 0; ; i += 1) {
    const at = minuteOf(wallOf(minute + i * 1440, place).slice(0, 10), time, place), weekday = new Date(`${wallOf(at, place).slice(0, 10)}T00:00:00Z`).getUTCDay();
    if (at > minute && weekday % 6) return at;
  }
}

/** Which market was awake, in the words of the journal. */
export function sessionAt(minute) {
  const awake = (place) => { const hour = ((minute + offsetAt(minute, place)) % 1440 + 1440) % 1440 / 60; return hour >= 8 && hour < 17; }, london = awake('Europe/London'), newYork = awake('America/New_York');
  return london && newYork ? 'London/NY Overlap' : london ? 'London' : newYork ? 'New York' : 'Asian';
}

/** A closed trade as the journal keeps it. */
export function toTrade(done, {pair, size, spread}, zone, digits) {
  const tidy = (v) => v === null ? null : Number(v.toFixed(digits)), entered = wallOf(done.opened, zone), {usd} = worth(done, done.exit, {size, spread}), won = (done.guard - done.entry) * sign(done.dir) / Math.abs(done.entry - done.stop);
  return {
    date: entered.slice(0, 10), time: entered.slice(11), ended: wallOf(done.closedAt, zone), pair, dir: done.dir, entry: tidy(done.entry), stop: tidy(done.stop), target: tidy(done.target), exit: tidy(done.exit),
    lots: done.lots, size, best: tidy(done.best), money: spread ? Math.round(usd * 100) / 100 : null, session: sessionAt(done.opened),
    stop_move: done.widened ? 'Further away' : done.guard === done.stop ? 'Not moved' : Math.abs(won) < 0.05 ? 'To break-even' : won > 0 ? 'Into profit' : '',
  };
}

/** One point of a moving average, from the point before it. It starts once there are enough candles. */
export function emaAt(bars, line, i, length) {
  if (i < length - 1) return null;
  if (i === length - 1) return bars.slice(0, length).reduce((sum, b) => sum + b.c, 0) / length;
  return line[i - 1] + (bars[i].c - line[i - 1]) * 2 / (length + 1);
}
export function ema(bars, length) {
  const line = [];
  for (let i = 0; i < bars.length; i += 1) line.push(emaAt(bars, line, i, length));
  return line;
}

/** High and low of the trading day and week before the last candle. Days run from 17:00 to 17:00 in New York. */
export function keyLevels(candles) {
  if (!candles.length) return {};
  const days = new Map(), today = tradingDay(candles.at(-1).t), week = (d) => Math.floor((d + 3) / 7);
  for (const k of candles) { const d = tradingDay(k.t), x = days.get(d); if (x) { x.h = Math.max(x.h, k.h); x.l = Math.min(x.l, k.l); } else days.set(d, {d, h: k.h, l: k.l}); }
  const list = [...days.values()], before = list.filter((x) => x.d < today).at(-1), last = Math.max(...list.filter((x) => week(x.d) < week(today)).map((x) => week(x.d))), old = list.filter((x) => week(x.d) === last);
  return {...(before ? {PDH: before.h, PDL: before.l} : {}), ...(old.length ? {PWH: Math.max(...old.map((x) => x.h)), PWL: Math.min(...old.map((x) => x.l))} : {})};
}
