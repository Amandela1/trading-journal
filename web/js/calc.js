// Every number in the journal is worked out here, from the trades alone.

const round2 = (v) => Math.round((v + Number.EPSILON * Math.sign(v)) * 100) / 100 || 0;
const sum = (items, pick) => round2(items.reduce((total, item) => total + (pick(item) || 0), 0));

/** What traders call one pip. Gold counts in 0.1, indices and crypto in whole points. */
export function pipSize(pair) {
  if (pair.includes('JPY')) return 0.01;
  if (pair.includes('XAU')) return 0.1;
  if (pair.includes('XAG')) return 0.01;
  return /^[A-Z]{3}[/_-]?[A-Z]{3}$/.test(pair) && !/BTC|ETH|SOL|XRP/.test(pair) ? 0.0001 : 1;
}

const POINT_VALUES = {XAU: 100, XAG: 5000, NAS: 1};
/** Dollars for one lot when price moves by 1.00, for the pairs most people trade. Null when it depends on the broker. */
export function pointValue(pair) {
  const name = pair.toUpperCase(), known = Object.keys(POINT_VALUES).find((k) => name.includes(k));
  return known ? POINT_VALUES[known] : /^(EUR|GBP|AUD|NZD)[/_-]?USD$/.test(name) ? 100_000 : null;
}

const OANDA_NAMES = {NAS100: 'NAS100USD', US100: 'NAS100USD', US30: 'US30USD', SPX500: 'SPX500USD', US500: 'SPX500USD', GER40: 'DE30EUR', UK100: 'UK100GBP', USOIL: 'WTICOUSD'};
/** What TradingView calls a pair on OANDA's feed. Endings that brokers add, as in XAUUSD.m, are left out. */
export function oandaSymbol(pair) {
  const name = pair.toUpperCase().replace(/[^A-Z0-9]/g, ''), known = Object.keys(OANDA_NAMES).find((k) => name.startsWith(k));
  return `OANDA:${known ? OANDA_NAMES[known] : /^[A-Z]{6}/.test(name) ? name.slice(0, 6) : name}`;
}

// Closing within 0.05R of the entry is a break-even, since the spread moves the exit by a few cents.
const EVEN = 0.05;

/** Risk and result for one trade. Used by every page and by the live preview in the form. */
export function work(t) {
  const dist = t.entry !== null && t.stop !== null ? Math.abs(t.entry - t.stop) : 0;
  const dollars = t.lots && t.size ? t.lots * t.size : null;
  const done = Boolean(t.dir) && t.exit !== null, move = done ? (t.dir === 'BUY' ? 1 : -1) * (t.exit - t.entry) : null, money = t.money ?? null;
  const even = done && (dist ? Math.abs(move / dist) < EVEN : Math.abs(move) < pipSize(t.pair || ''));
  const won = !done ? null : even ? 0 : Math.sign(money || move);
  const best = dist && t.dir && t.best ? (t.dir === 'BUY' ? 1 : -1) * (t.best - t.entry) / dist : null;
  return {
    done, won,
    bestR: best === null ? null : round2(Math.max(best, 0, done ? move / dist : 0)),
    risk: dist && dollars ? round2(dist * dollars) : null,
    rr: dist && t.target !== null ? round2(Math.abs(t.target - t.entry) / dist) : null,
    r: done && dist ? round2(move / dist) : null,
    pnl: !done ? null : money !== null ? round2(money) : dollars ? round2(move * dollars) : null,
    held: done && t.time && t.ended ? Math.max(0, Math.round((Date.parse(`${t.ended}Z`) - Date.parse(`${t.date}T${t.time}Z`)) / 60_000)) : null,
    pips: done ? Math.round(move / pipSize(t.pair || '') * 10) / 10 || 0 : null,
    outcome: !done ? 'Not closed' : won > 0 ? 'Win' : won < 0 ? 'Loss' : 'Break-even',
  };
}

function processScore(t, rr) {
  const plan = {Yes: 40, Partially: 20}[t.plan] || 0;
  const calm = ['Calm', 'Confident'].includes(t.emotion) ? 20 : 0;
  const confluence = t.confluence.length >= 3 ? 20 : t.confluence.length === 2 ? 10 : 0;
  return plan + calm + confluence + (rr !== null && rr >= 2 ? 20 : 0);
}

function missing(t) {
  const needed = {direction: t.dir, stop: t.stop, target: t.target, exit: t.exit, lots: t.lots};
  return Object.keys(needed).filter((name) => needed[name] === null || needed[name] === '');
}

// Trades logged without a time are placed by when their session opens in East Africa, so a day's trades stay in order.
const SESSION_HOUR = {Asian: 3, London: 10, 'London/NY Overlap': 15.5, 'New York': 16.5};
export const hourOf = (t) => t.time ? Number(t.time.slice(0, 2)) + Number(t.time.slice(3)) / 60 : SESSION_HOUR[t.session] ?? 12;

/** Trades in date order, with results, limited to one pair or period. `from` is a date like 2026-01-31. */
export function withResults(trades, {pair = '', from = ''} = {}) {
  return trades
    .filter((t) => (!pair || t.pair === pair) && (!from || t.date >= from))
    .map((t) => { const w = work(t); return {...t, ...w, score: processScore(t, w.rr), missing: missing(t)}; })
    .sort((a, b) => a.date.localeCompare(b.date) || hourOf(a) - hourOf(b));
}

/** Closed trades with the running total in R and how far it sits below its peak. */
export function curve(results) {
  let total = 0, money = 0, peak = 0;
  return results.filter((t) => t.done).map((t, i) => {
    total = round2(total + (t.r || 0));
    money = round2(money + (t.pnl || 0));
    peak = Math.max(peak, total);
    return {...t, i: i + 1, total, money, drawdown: round2(total - peak)};
  });
}

export function stats(results) {
  const line = curve(results), n = line.length;
  const wins = line.filter((t) => t.won > 0), losses = line.filter((t) => t.won < 0), sized = line.filter((t) => t.r !== null).length;
  const lost = -sum(losses, (t) => t.r), risks = line.map((t) => t.risk).filter((v) => v !== null);
  const on = line.filter((t) => t.plan === 'Yes'), off = line.filter((t) => t.plan !== 'Yes');
  return {
    n, wins: wins.length, losses: losses.length, be: n - wins.length - losses.length,
    totalR: sum(line, (t) => t.r), planR: sum(on, (t) => t.r), offR: sum(off, (t) => t.r), pnl: sum(line, (t) => t.pnl),
    winRate: n ? 100 * wins.length / n : null,
    avgR: sized ? round2(sum(line, (t) => t.r) / sized) : null, noStop: n - sized,
    profitFactor: lost ? round2(sum(wins, (t) => t.r) / lost) : null,
    drawdown: n ? Math.min(...line.map((t) => t.drawdown)) : null,
    score: n ? Math.round(sum(line, (t) => t.score) / n) : null,
    minRisk: risks.length ? Math.min(...risks) : null, maxRisk: risks.length ? Math.max(...risks) : null,
  };
}

/** Everything the dashboard shows, in whatever is being counted: dollars, percent, R or pips. */
export function summary(results, value) {
  const line = results.filter((t) => t.done), n = line.length, wins = line.filter((t) => t.won > 0), losses = line.filter((t) => t.won < 0);
  const won = sum(wins, value), lost = Math.abs(sum(losses, value)), days = [...byDay(line, value).values()], total = sum(line, value);
  let run = 0, peak = 0, drop = 0;
  for (const t of line) { run += value(t) || 0; peak = Math.max(peak, run); drop = Math.min(drop, run - peak); }
  const upDays = days.filter((d) => d.sign > 0).length, downDays = days.filter((d) => d.sign < 0).length;
  return {
    n, wins: wins.length, losses: losses.length, evens: n - wins.length - losses.length, total, won, lost, average: n ? round2(total / n) : null, winRate: n ? 100 * wins.length / n : null,
    averageWin: wins.length ? round2(won / wins.length) : null, averageLoss: losses.length ? round2(lost / losses.length) : null, factor: lost ? round2(won / lost) : null, drop: round2(drop),
    days: days.length, upDays, downDays, evenDays: days.length - upDays - downDays, dayRate: days.length ? 100 * upDays / days.length : null,
    bestDay: days.toSorted((a, b) => b.total - a.total)[0] || null, worstDay: days.toSorted((a, b) => a.total - b.total)[0] || null,
    streak: {trades: streak(line.map((t) => t.won)), days: streak(days.map((d) => d.sign))},
  };
}

/** The run of wins or losses going on now, and the longest of each. Break-evens neither count nor stop a run. */
function streak(signs) {
  let now = 0, wins = 0, losses = 0;
  for (const s of signs.filter(Boolean)) {
    now = Math.sign(now) === s ? now + s : s;
    wins = Math.max(wins, now); losses = Math.min(losses, now);
  }
  return {now, wins, losses: -losses};
}

/** One entry for each day with a trade, in date order. */
export function byDay(results, value) {
  const days = new Map();
  for (const t of results) {
    if (!days.has(t.date)) days.set(t.date, {date: t.date, trades: [], n: 0, wins: 0, open: 0, total: 0, r: 0, sign: 0});
    const d = days.get(t.date);
    d.trades.push(t);
    if (!t.done) { d.open += t.exit === null ? 1 : 0; continue; }
    d.n += 1; d.wins += t.won > 0;
    d.total = round2(d.total + (value(t) || 0));
    d.r = round2(d.r + (t.r || 0));
  }
  for (const d of days.values()) d.sign = d.trades.every((t) => !t.won) ? 0 : Math.sign(d.total);
  return days;
}

/** The running total after each closed trade, or after each day. */
export function running(items, value) {
  let total = 0, peak = 0;
  return items.map((item, i) => { total = round2(total + (value(item) || 0)); peak = Math.max(peak, total); return {...item, i: i + 1, sum: total, below: round2(total - peak)}; });
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GROUPS = {
  plan: (t) => [t.plan], emotion: (t) => [t.emotion], session: (t) => [t.session], setup: (t) => [t.setup], pair: (t) => [t.pair],
  side: (t) => [{BUY: 'Buy', SELL: 'Sell'}[t.dir]], rating: (t) => [t.rating], weekday: (t) => [WEEKDAYS[new Date(`${t.date}T00:00:00Z`).getUTCDay()]],
  held: (t) => [t.held === null ? '' : t.held < 15 ? 'Under 15 min' : t.held < 60 ? '15 to 60 min' : t.held < 240 ? '1 to 4 hours' : t.held < 1440 ? '4 to 24 hours' : 'Over a day'],
  hour: (t) => [t.time ? `${t.time.slice(0, 2)}:00` : ''], tag: (t) => t.tags,
  confluence: (t) => t.confluence.length ? t.confluence : [''], month: (t) => [t.date.slice(0, 7)],
};

/** Closed trades grouped by one thing, such as the session or the setup. */
export const round = round2;

export function breakdown(results, by, value = (t) => t.r) {
  const groups = new Map();
  for (const t of results) {
    if (!t.done) continue;
    for (const name of GROUPS[by](t)) groups.set(name || 'Not set', [...(groups.get(name || 'Not set') || []), t]);
  }
  return [...groups].map(([name, items]) => {
    const total = sum(items, value);
    return {name, n: items.length, total, avg: round2(total / items.length), winRate: Math.round(100 * items.filter((t) => t.won > 0).length / items.length)};
  });
}

/** Largest size in steps of 0.01 lots that keeps the loss at the stop within the limit. */
export function lotSize({account, percent, entry, stop, perPoint = 100}) {
  const dist = entry !== null && stop !== null ? Math.abs(entry - stop) : 0;
  if (!dist) return null;
  const limit = account && percent ? account * percent / 100 : null;
  const lots = limit === null ? null : Math.floor(limit / (dist * perPoint) * 100 + 1e-9) / 100;
  return {dist, limit, lots, risk: lots === null ? null : round2(lots * dist * perPoint), smallest: round2(0.01 * dist * perPoint)};
}
