// Every number on the dashboard is worked out here, from the trades alone.

const round2 = (v) => Math.round((v + Number.EPSILON * Math.sign(v)) * 100) / 100 || 0;
const sum = (items, pick) => round2(items.reduce((total, item) => total + (pick(item) || 0), 0));

/** Risk and result for one trade. Used by the dashboard and by the live preview in the form. */
export function work(t) {
  const dist = t.entry !== null && t.stop !== null ? Math.abs(t.entry - t.stop) : 0;
  const dollars = t.lots && t.size ? t.lots * t.size : null;
  const closed = Boolean(t.dir) && t.exit !== null && dist > 0;
  const move = closed ? (t.dir === 'BUY' ? 1 : -1) * (t.exit - t.entry) : null;
  return {
    risk: dist && dollars ? round2(dist * dollars) : null,
    rr: dist && t.target !== null ? round2(Math.abs(t.target - t.entry) / dist) : null,
    r: closed ? round2(move / dist) : null,
    pnl: closed && dollars ? round2(move * dollars) : null,
    outcome: !closed ? 'Not closed' : move > 0 ? 'Win' : move < 0 ? 'Loss' : 'Break-even',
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

/** Trades in date order, with results, limited to one pair or period. `from` is a date like 2026-01-31. */
export function withResults(trades, {pair = '', from = ''} = {}) {
  return trades
    .filter((t) => (!pair || t.pair === pair) && (!from || t.date >= from))
    .map((t) => { const w = work(t); return {...t, ...w, score: processScore(t, w.rr), missing: missing(t)}; })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/** Closed trades with the running total in R and how far it sits below its peak. */
export function curve(results) {
  let total = 0, peak = 0;
  return results.filter((t) => t.r !== null).map((t, i) => {
    total = round2(total + t.r);
    peak = Math.max(peak, total);
    return {...t, i: i + 1, total, drawdown: round2(total - peak)};
  });
}

export function stats(results) {
  const line = curve(results), n = line.length;
  const wins = line.filter((t) => t.r > 0), losses = line.filter((t) => t.r < 0);
  const lost = -sum(losses, (t) => t.r), risks = line.map((t) => t.risk).filter((v) => v !== null);
  const on = line.filter((t) => t.plan === 'Yes'), off = line.filter((t) => t.plan !== 'Yes');
  return {
    n, wins: wins.length, losses: losses.length, be: n - wins.length - losses.length,
    totalR: sum(line, (t) => t.r), planR: sum(on, (t) => t.r), offR: sum(off, (t) => t.r), pnl: sum(line, (t) => t.pnl),
    winRate: n ? 100 * wins.length / n : null,
    avgR: n ? round2(sum(line, (t) => t.r) / n) : null,
    profitFactor: lost ? round2(sum(wins, (t) => t.r) / lost) : null,
    drawdown: n ? Math.min(...line.map((t) => t.drawdown)) : null,
    score: n ? Math.round(sum(line, (t) => t.score) / n) : null,
    minRisk: risks.length ? Math.min(...risks) : null, maxRisk: risks.length ? Math.max(...risks) : null,
  };
}

const GROUPS = {
  plan: (t) => [t.plan], emotion: (t) => [t.emotion], session: (t) => [t.session],
  confluence: (t) => t.confluence.length ? t.confluence : [''], month: (t) => [t.date.slice(0, 7)],
};

/** Closed trades grouped by plan, emotion, session, confluence or month. */
export function breakdown(results, by) {
  const groups = new Map();
  for (const t of results) {
    if (t.r === null) continue;
    for (const name of GROUPS[by](t)) groups.set(name || 'Not set', [...(groups.get(name || 'Not set') || []), t]);
  }
  return [...groups].map(([name, items]) => {
    const total = sum(items, (t) => t.r);
    return {name, n: items.length, total, avg: round2(total / items.length), winRate: Math.round(100 * items.filter((t) => t.r > 0).length / items.length)};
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
