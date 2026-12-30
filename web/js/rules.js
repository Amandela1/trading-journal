// Checks every trade against the trader's own limits. No page code here, so it can be tested on its own.

const money = (v) => `$${v.toFixed(2).replace(/\.00$/, '')}`;
const times = (n) => ({1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five'})[n] || String(n);

export const RULES = {
  risk: 'Risk limit', reward: 'Smallest reward for the risk', win: 'Stop after a win', loss: 'Stop after a loss', even: 'Stop after break-evens',
  daily: 'Daily loss limit', plan: 'Only trades in the plan', written: 'Write a plan first', stop: 'Never move the stop further away', adding: 'Never add to a loser',
};

const emptyDay = (date) => ({date, ids: [], wins: 0, losses: 0, evens: 0, open: 0, r: 0, pnl: 0, risk: 0, broken: 0});

/** What a day's closed trades say about taking another one. */
function limitsReached(day, rules) {
  const reached = [];
  if (rules.stop_wins && day.wins >= rules.stop_wins) reached.push('win');
  if (rules.stop_losses && day.losses >= rules.stop_losses) reached.push('loss');
  if (rules.stop_breakevens && day.evens >= rules.stop_breakevens) reached.push('even');
  if (rules.max_daily_loss && day.pnl <= -rules.max_daily_loss) reached.push('daily');
  return reached;
}

function breaksOf(t, day, rules, plannedDays) {
  const found = [], add = (rule, text) => found.push({rule, text});
  // One percent of slack, so a stop that lands a few cents over does not count.
  if (rules.max_risk && t.risk !== null && t.risk > rules.max_risk * 1.01) add('risk', `Risked ${money(t.risk)}. Your limit is ${money(rules.max_risk)}.`);
  if (rules.min_rr && t.rr !== null && t.rr < rules.min_rr) add('reward', `Planned ${t.rr}R. Your minimum is ${rules.min_rr}R.`);
  for (const reached of limitsReached(day, rules)) {
    add(reached, {
      win: `Taken after ${rules.stop_wins === 1 ? 'your win' : `${times(rules.stop_wins)} wins`} that day.`,
      loss: `Taken after ${rules.stop_losses === 1 ? 'your loss' : `${times(rules.stop_losses)} losses`} that day.`,
      even: `Taken after ${times(rules.stop_breakevens)} break-evens that day.`,
      daily: 'Taken after the daily loss limit was hit.',
    }[reached]);
  }
  if (t.plan === 'No') add('plan', 'It was not in your plan.');
  if (rules.plan_from && t.date >= rules.plan_from && !plannedDays.has(t.date)) add('written', 'There was no written plan for the day.');
  if (t.stop_move === 'Further away') add('stop', 'You moved the stop further away.');
  if (t.tags.includes('Added to a loser')) add('adding', 'You added to a losing trade.');
  return found;
}

/** Goes through trades in order. Returns the broken rules for each trade and a summary for each day. */
export function judge(results, rules, plannedDays = new Set()) {
  const breaks = new Map(), days = new Map();
  for (const t of results) {
    if (!days.has(t.date)) days.set(t.date, emptyDay(t.date));
    const day = days.get(t.date), found = breaksOf(t, day, rules, plannedDays);
    breaks.set(t.id, found);
    day.ids.push(t.id);
    if (found.length) day.broken += 1;
    if (!t.done) { day.open += t.exit === null ? 1 : 0; day.risk += t.risk || 0; continue; }
    day.wins += t.won > 0; day.losses += t.won < 0; day.evens += t.won === 0;
    day.r = Math.round((day.r + (t.r || 0)) * 100) / 100;
    day.pnl = Math.round((day.pnl + (t.pnl || 0)) * 100) / 100;
  }
  return {breaks, days};
}

/** The answer to "may I trade now?" */
export function dayStatus(day, rules, planned, date) {
  const today = day || emptyDay(date), reached = limitsReached(today, rules);
  const left = rules.max_daily_loss ? Math.max(0, rules.max_daily_loss + Math.min(0, today.pnl) - today.risk) : null;
  if (today.open) return {state: 'open', title: today.open === 1 ? 'You have a trade open.' : `You have ${times(today.open)} trades open.`, text: 'Let it reach your stop or your target. Add the exit when it closes.', left};
  if (reached.length) {
    const title = {
      win: rules.stop_wins === 1 ? 'You had your win.' : `You had ${times(today.wins)} wins.`,
      loss: rules.stop_losses === 1 ? 'You took your one loss.' : `You took ${times(today.losses)} losses.`,
      even: `You had ${times(today.evens)} break-evens.`, daily: 'You hit your loss limit.',
    }[reached[0]];
    return {state: 'done', title: `${title} Get off the charts.`, text: 'Your rules say the day is over. Write your review while it is fresh.', left};
  }
  if (rules.plan_from && date >= rules.plan_from && !planned) return {state: 'plan', title: 'Plan first, then trade.', text: 'Write what you expect and the scenarios you would take. Anything else is not your trade.', left};
  return {state: 'clear', title: 'You’re clear to trade.', text: 'Only a trade from your plan counts. If the entry is gone, let it go.', left};
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Days since a rule was last broken, up to today. Days without trades count: staying out is keeping the rules. */
export function cleanRun(days, today, goal) {
  const dates = [...days.keys()].filter((d) => d <= today).sort();
  if (!dates.length) return {days: 0, goal, beads: [], best: 0, brokenOn: null};
  const count = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 864e5));
  let start = dates[0], best = 0, brokenOn = null;
  for (const date of dates) {
    if (!days.get(date).broken) continue;
    best = Math.max(best, count(start, date));
    start = addDays(date, 1);
    brokenOn = date;
  }
  const length = start > today ? 0 : count(start, today) + 1;
  const beads = Array.from({length: Math.min(length, goal)}, (_, i) => {
    const date = addDays(start, length > goal ? length - goal + i : i);
    return {date, traded: days.has(date)};
  });
  return {days: length, goal, beads, best: Math.max(best, length), brokenOn};
}

/** How trades that kept every rule compare with the rest, and what each broken rule cost. */
export function cost(results, breaks) {
  const closed = results.filter((t) => t.done), total = (list) => Math.round(list.reduce((s, t) => s + (t.r || 0), 0) * 100) / 100;
  const side = (list) => ({n: list.length, wins: list.filter((t) => t.won > 0).length, total: total(list), avg: list.length ? Math.round(total(list) / list.length * 100) / 100 : null});
  const kept = closed.filter((t) => !breaks.get(t.id).length), broke = closed.filter((t) => breaks.get(t.id).length);
  const byRule = Object.keys(RULES).map((rule) => ({rule, name: RULES[rule], ...side(broke.filter((t) => breaks.get(t.id).some((b) => b.rule === rule)))})).filter((x) => x.n);
  return {kept: side(kept), broke: side(broke), byRule: byRule.sort((a, b) => b.n - a.n)};
}
