// Turns the numbers into things worth knowing. No page code here.
import {breakdown, byDay, round, summary} from './calc.js';
import {cost} from './rules.js';

const r = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}R`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sum = (list, pick) => round(list.reduce((s, t) => s + pick(t), 0));

const slipped = (t) => round(t.bestR - Math.max(0, t.r));

/** Profit that was there and was not kept, for trades where the best price is known. */
export function management(results) {
  const closed = results.filter((t) => t.r !== null), known = closed.filter((t) => t.bestR !== null);
  const gaveBack = known.filter((t) => slipped(t) >= 0.1), missed = closed.filter((t) => t.hit_later === 'Yes' && t.rr !== null && t.r < t.rr);
  return {
    known: known.length, closed: closed.length, unknown: closed.filter((t) => t.bestR === null && t.won <= 0),
    gaveBack: {n: gaveBack.length, total: sum(gaveBack, slipped)}, missed: {n: missed.length, total: sum(missed, (t) => t.rr - t.r)},
  };
}

/** What always taking profit at a fixed distance would have made. A target counts as hit only if price is known to have reached it. */
export function targets(results, steps = [1, 1.5, 2, 2.5, 3, 4]) {
  const closed = results.filter((t) => t.r !== null);
  return steps.map((at) => ({at, total: sum(closed, (t) => (t.bestR ?? t.r) >= at ? at : t.r), hits: closed.filter((t) => (t.bestR ?? t.r) >= at).length}));
}

/** Five habits, each from 0 to 100, and their average. Habits with nothing to measure are left out. */
export function discipline(results, breaks, rules) {
  const closed = results.filter((t) => t.done);
  const share = (list, test) => list.length ? Math.round(100 * list.filter(test).length / list.length) : null;
  const parts = [
    {name: 'Kept every rule', value: share(closed, (t) => !breaks.get(t.id).length)},
    {name: 'Followed the plan', value: share(closed.filter((t) => t.plan), (t) => t.plan === 'Yes')},
    {name: 'Risk within the limit', value: rules.max_risk ? share(closed.filter((t) => t.risk !== null), (t) => t.risk <= rules.max_risk * 1.01) : null},
    {name: 'Calm or confident', value: share(closed.filter((t) => t.emotion), (t) => ['Calm', 'Confident'].includes(t.emotion))},
    {name: 'Lesson written', value: share(closed, (t) => Boolean(t.lesson))},
  ].filter((p) => p.value !== null);
  return {parts, score: parts.length ? Math.round(parts.reduce((s, p) => s + p.value, 0) / parts.length) : null};
}

/** Plain sentences about what stands out, most useful first. Groups smaller than three trades are ignored. */
export function findings(results, breaks) {
  const closed = results.filter((t) => t.r !== null), out = [];
  if (closed.length < 5) return out;
  const c = cost(results, breaks);
  if (c.kept.n >= 3 && c.broke.n >= 3) {
    const better = c.kept.avg > c.broke.avg;
    out.push({tone: better ? 'good' : '', title: better ? 'Your rules are your edge' : 'Your rules are not paying yet', text: `${plural(c.kept.n, 'trade')} kept every rule and made ${r(c.kept.total)}. ${plural(c.broke.n, 'trade')} broke at least one and made ${r(c.broke.total)}.`});
  }
  const evens = closed.filter((t) => t.won === 0), m = management(results);
  if (m.gaveBack.n + m.missed.n >= 2) out.push({tone: 'bad', title: 'Profit is slipping away', text: `You gave back ${m.gaveBack.total.toFixed(2)}R across ${plural(m.gaveBack.n, 'trade')}${m.missed.n ? `, and left before the target on ${plural(m.missed.n, 'trade')} worth ${m.missed.total.toFixed(2)}R more` : ''}.`});
  else if (evens.length >= 3) out.push({tone: '', title: `${evens.length} trades ended at break-even`, text: 'Add the best price each one reached to see how much profit was there.'});
  const feelings = breakdown(results, 'emotion').filter((g) => g.n >= 3 && g.name !== 'Not set').sort((a, b) => b.avg - a.avg);
  if (feelings.length >= 2 && feelings[0].avg - feelings.at(-1).avg >= 0.5) out.push({tone: '', title: `${feelings[0].name} trades do better`, text: `${feelings[0].name}: ${r(feelings[0].avg)} a trade over ${feelings[0].n}. ${feelings.at(-1).name}: ${r(feelings.at(-1).avg)} over ${feelings.at(-1).n}.`});
  const worst = breakdown(results, 'tag').filter((g) => g.n >= 2 && g.name !== 'Not set').sort((a, b) => a.total - b.total)[0];
  if (worst) out.push({tone: 'bad', title: `Watch out for “${worst.name}”`, text: `It shows up in ${plural(worst.n, 'trade')} that made ${r(worst.total)} together.`});
  const risks = closed.map((t) => t.risk).filter(Boolean);
  if (risks.length >= 5 && Math.max(...risks) / Math.min(...risks) >= 2.5) out.push({tone: '', title: 'Your risk jumps around', text: `It runs from $${Math.min(...risks).toFixed(0)} to $${Math.max(...risks).toFixed(0)} a trade. Set the lot size from the stop, and each trade counts the same.`});
  return out;
}

const capped = (v) => Math.round(Math.max(0, Math.min(100, v)));

/** Six sides of trading well, each from 0 to 100, and their average. Needs five closed trades. */
export function journalScore(results, breaks) {
  const closed = results.filter((t) => t.done);
  if (closed.length < 5) return null;
  // R compares trades of different sizes fairly, so dollars are only used when most trades have no stop.
  const value = closed.filter((t) => t.r !== null).length >= closed.length * 0.8 ? (t) => t.r : (t) => t.pnl, s = summary(closed, value);
  const profit = [...byDay(closed, value).values()].filter((d) => d.total > 0), made = profit.reduce((x, d) => x + d.total, 0), biggest = Math.max(0, ...profit.map((d) => d.total));
  const parts = [
    {name: 'Win rate', value: capped(s.winRate / 60 * 100), why: '100 at a 60% win rate'},
    {name: 'Win size', value: s.averageWin === null ? 0 : s.averageLoss ? capped(s.averageWin / s.averageLoss / 2.5 * 100) : 100, why: '100 when the average win is 2.5 times the average loss'},
    {name: 'Profit factor', value: s.factor === null ? (s.won ? 100 : 0) : capped(s.factor / 2.5 * 100), why: '100 at 2.5 won for each 1 lost'},
    {name: 'Recovery', value: s.total <= 0 ? 0 : s.drop ? capped(s.total / -s.drop / 5 * 100) : 100, why: '100 when the total is 5 times the worst drop'},
    {name: 'Steadiness', value: s.total <= 0 ? 0 : capped((1 - biggest / made) / 0.8 * 100), why: '100 when no day made more than a fifth of the profit'},
    {name: 'Rules kept', value: capped(100 * closed.filter((t) => !(breaks.get(t.id) || []).length).length / closed.length), why: 'share of trades that broke no rule'},
  ];
  return {parts, score: Math.round(parts.reduce((x, p) => x + p.value, 0) / parts.length)};
}

/** How a prop firm challenge stands. Limits are measured from the starting balance. */
export function challenge(results, account) {
  if (!account.balance) return null;
  const days = [...byDay(results.filter((t) => t.done), (t) => t.pnl).values()], total = round(days.reduce((s, d) => s + d.total, 0)), of = (percent) => percent ? account.balance * percent / 100 : null;
  let run = 0, lowest = 0;
  for (const t of results.filter((x) => x.done)) { run += t.pnl || 0; lowest = Math.min(lowest, run); }
  const worst = Math.min(0, ...days.map((d) => d.total)), target = of(account.target), daily = of(account.daily_loss), most = of(account.total_loss);
  const failed = (daily && worst <= -daily) || (most && lowest <= -most), enough = !account.min_days || days.length >= account.min_days;
  return {total, target, worst, daily, lowest: round(lowest), most, days: days.length, minDays: account.min_days, state: failed ? 'failed' : target && total >= target && enough ? 'passed' : 'going'};
}
