// Puts a trade back on the chart, minute by minute. No page code here, so it can be tested on its own.
// Times are whole minutes since 1970 in UTC, which is how candles are stored.

const DAY = 1440, HOUR = 60;
export const STEPS = [[1, '1m'], [5, '5m'], [15, '15m'], [60, '1H'], [240, '4H'], [1440, 'Day']];

const offsets = new Map();
/** Minutes that a time zone is ahead of UTC at a given moment. */
export function offsetAt(minute, zone) {
  const key = `${zone} ${Math.floor(minute / HOUR)}`;
  if (!offsets.has(key)) {
    const name = new Intl.DateTimeFormat('en-US', {timeZone: zone, timeZoneName: 'longOffset'}).formatToParts(new Date(minute * 60_000)).find((p) => p.type === 'timeZoneName').value;
    const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
    offsets.set(key, m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0);
  }
  return offsets.get(key);
}
export const minuteOf = (date, time, zone) => { const wall = Date.parse(`${date}T${time || '00:00'}:00Z`) / 60_000; return wall - offsetAt(wall - offsetAt(wall, zone), zone); };
/** 2026-11-10T13:15 on the clock of that time zone. */
export const wallOf = (minute, zone) => new Date((minute + offsetAt(minute, zone)) * 60_000).toISOString().slice(0, 16);

/** Stored days to a list of candles, oldest first. Finer candles win where days overlap. */
export function unpack(days) {
  const out = [];
  for (const [date, {step, digits, data}] of Object.entries(days).sort(([a], [b]) => a.localeCompare(b))) {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), view = new DataView(bytes.buffer), base = Date.parse(`${date}T00:00:00Z`) / 60_000, scale = 10 ** digits;
    for (let i = 0; i + 20 <= bytes.length; i += 20) {
      const [m, o, h, l, c] = [0, 4, 8, 12, 16].map((at) => view.getInt32(i + at, true));
      out.push({t: base + m, o: o / scale, h: h / scale, l: l / scale, c: c / scale, step});
    }
  }
  return out;
}

// Four-hour and daily candles start at 17:00 in New York, when the trading day turns, as they do on OANDA and TradingView.
const turn = (minute) => offsetAt(minute, 'America/New_York') + 7 * HOUR;
/** The number of the trading day a minute belongs to. Sunday evening already counts as Monday. */
export const tradingDay = (minute) => Math.floor((minute + turn(minute)) / DAY);
export function bucket(minute, size) {
  if (size < 240) return Math.floor(minute / size) * size;
  const shift = turn(minute);
  return Math.floor((minute + shift) / size) * size - shift;
}

/** Joins small candles into larger ones. */
export function group(candles, size) {
  const out = [];
  for (const k of candles) {
    const t = bucket(k.t, Math.max(size, k.step)), last = out.at(-1);
    if (last && last.t === t) { last.h = Math.max(last.h, k.h); last.l = Math.min(last.l, k.l); last.c = k.c; } else out.push({t, o: k.o, h: k.h, l: k.l, c: k.c});
  }
  return out;
}

/** How far prices from another source may differ and still count as the same price. */
const slack = (price) => price * 0.00015;
const holds = (k, price) => k.l - slack(price) <= price && price <= k.h + slack(price);
const sign = (dir) => dir === 'BUY' ? 1 : -1;
/** How far a candle went for and against the trade, measured from a price. */
const reach = (k, dir, from) => dir === 'BUY' ? {good: k.h - from, bad: from - k.l} : {good: from - k.l, bad: k.h - from};

const OPENS = {Asian: [0, 10], London: [9, 16], 'London/NY Overlap': [15, 20], 'New York': [15, 24]};

/** Follows one possible entry to the exit in the journal. `odd` counts what does not fit the story. */
function follow(candles, at, t) {
  const risk = Math.abs(t.entry - t.stop) || t.entry * 0.002, s = sign(t.dir), result = (t.exit - t.entry) * s, even = Math.abs(result) < risk * 0.05;
  let far = 0, odd = 0;
  for (let i = at + 1; i < candles.length; i += 1) {
    const k = candles[i], {good, bad} = reach(k, t.dir, t.entry);
    if (k.t - candles[at].t > 5 * DAY) break;
    if (even) {
      if (far >= risk * 0.4 && bad >= -slack(t.entry)) return {exitAt: i, odd};
      if (bad > risk + slack(t.entry)) return {exitAt: i, odd: odd + 2};
      if (t.target && good >= Math.abs(t.target - t.entry) + slack(t.entry)) odd = Math.max(odd, 1);
    } else if (holds(k, t.exit) || (result > 0 ? good >= result : bad >= -result)) return {exitAt: i, odd};
    else if (result > 0 && bad > risk + slack(t.entry)) return {exitAt: null, odd: 3};
    else if (result < 0 && t.target && good >= Math.abs(t.target - t.entry)) odd = 1;
    far = Math.max(far, good);
  }
  return {exitAt: null, odd: 3};
}

/**
 * Finds where a trade got in and out. The journal may hold the time of the entry, of the exit, or no time at all,
 * so every moment when price stood at the entry is followed, and the one that best fits the whole trade wins.
 */
export function locate(candles, t, zone) {
  if (!t.dir || !t.entry) return null;
  const from = minuteOf(t.date, '', zone), stated = t.time ? minuteOf(t.date, t.time, zone) : null, ended = t.ended ? minuteOf(t.ended.slice(0, 10), t.ended.slice(11), zone) : null;
  if (stated !== null && ended !== null && t.exit !== null) {  // both times are known, so nothing has to be worked out
    const there = (minute, price) => candles.reduce((best, k, i) => holds(k, price) && Math.abs(k.t - minute) <= Math.max(2, k.step || 1) && (best === null || Math.abs(k.t - minute) < Math.abs(candles[best].t - minute)) ? i : best, null);
    const entryAt = there(stated, t.entry), exitAt = there(ended, t.exit);
    if (entryAt !== null && exitAt !== null && exitAt >= entryAt) return {entryAt, exitAt, sure: true, fits: true, choices: 1};
  }
  const touches = [];
  for (let i = 0; i < candles.length; i += 1) {
    const k = candles[i];
    if (k.t < from || k.t >= from + DAY || !holds(k, t.entry)) continue;
    if (!touches.length || k.t - candles[touches.at(-1)].t > 10 || (stated !== null && Math.abs(k.t - stated) <= 1)) touches.push(i);
  }
  const near = (a, b) => Math.min(6, Math.abs(a - b) / 30);
  let best = null;
  for (const at of touches) {
    const open = t.exit === null, path = open ? {exitAt: null, odd: 0} : follow(candles, at, t), hour = Number(wallOf(candles[at].t, zone).slice(11, 13)), hours = OPENS[t.session], outside = hours ? Math.max(0, hours[0] - hour, hour - hours[1] + 1) : 0;
    let cost = path.odd * 10 + Math.min(6, outside * 0.8) + touches.indexOf(at) * 0.01;
    if (stated !== null) cost += Math.min(near(candles[at].t, stated), path.exitAt === null ? 9 : near(candles[path.exitAt].t, stated) + 0.5);
    if (ended !== null && path.exitAt !== null) cost += near(candles[path.exitAt].t, ended);
    if (!best || cost < best.cost) best = {entryAt: at, exitAt: path.exitAt, cost, odd: path.odd};
  }
  if (!best) return null;
  const sure = best.odd === 0 && stated !== null && Math.abs(candles[best.entryAt].t - stated) <= 10;
  return {entryAt: best.entryAt, exitAt: best.exitAt, sure, fits: best.odd === 0, choices: touches.length};
}

/** Follows a trade from its entry until its stop or target. When one candle holds both, the stop counts, because nobody can know which came first. */
export function simulate(candles, entryAt, {dir, entry, stop, target, even = null}) {
  const s = sign(dir), risk = Math.abs(entry - stop);
  let guard = stop, best = 0, worst = 0;
  for (let i = entryAt + 1; i < candles.length; i += 1) {
    const k = candles[i], {good, bad} = reach(k, dir, entry), stopped = dir === 'BUY' ? k.l <= guard : k.h >= guard, won = target !== null && good >= Math.abs(target - entry);
    if (stopped) return {at: i, price: guard, r: (guard - entry) * s / risk || 0, why: guard === stop ? 'stop' : 'even', best: best / risk, worst: Math.max(worst, Math.abs(guard - entry)) / risk};
    best = Math.max(best, good); worst = Math.max(worst, bad);
    if (won) return {at: i, price: target, r: Math.abs(target - entry) / risk, why: 'target', best: Math.abs(target - entry) / risk, worst: worst / risk};
    if (even && best >= even * risk) guard = entry;
  }
  const last = candles.at(-1);
  return {at: candles.length - 1, price: last.c, r: (last.c - entry) * s / risk, why: 'open', best: best / risk, worst: worst / risk};
}

/** What the trade did between entry and exit, and what price did afterwards. */
export function measure(candles, {entryAt, exitAt}, t) {
  if (exitAt === null) return null;
  const s = sign(t.dir);
  let good = Math.max(0, (t.exit - t.entry) * s), bad = Math.max(0, (t.entry - t.exit) * s), bestAt = exitAt;
  for (let i = entryAt + 1; i < exitAt; i += 1) {
    const r = reach(candles[i], t.dir, t.entry);
    if (r.good > good) { good = r.good; bestAt = i; }
    bad = Math.max(bad, r.bad);
  }
  let after = null;
  const reached = t.target && (t.exit - t.target) * s >= -slack(t.entry), stopped = t.stop && (t.stop - t.exit) * s >= -slack(t.entry);
  if (t.target && t.stop && !reached && !stopped) {
    const from = {dir: t.dir, entry: t.entry, stop: t.stop, target: t.target}, end = simulate(candles, exitAt, from);
    after = {why: end.why, minutes: candles[end.at].t - candles[exitAt].t};
  }
  return {best: t.entry + s * good, worst: t.entry - s * bad, bestAt, minutes: candles[exitAt].t - candles[entryAt].t, after, reached: Boolean(reached), stopped: Boolean(stopped)};
}

export const lasted = (minutes) => minutes < 60 ? `${minutes} min` : minutes < DAY ? `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim() : `${Math.floor(minutes / DAY)} d ${Math.floor(minutes % DAY / 60)} h`;
