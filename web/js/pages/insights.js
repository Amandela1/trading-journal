import {breakdown, curve, running, summary} from '../calc.js';
import {bars, equity, groupBars, months, risks} from '../charts.js';
import {discipline, findings, journalScore, management, targets} from '../insights.js';
import {cost} from '../rules.js';
import {filtered, store, unit} from '../store.js';
import {fmt, h, hideMoney, maybe, plural, select, tone} from '../ui.js';
import {viewBar} from '../viewbar.js';

const view = {by: 'emotion'};
const BY = {emotion: 'How you felt', session: 'Session', setup: 'Setup', confluence: 'What lined up', pair: 'Pair', side: 'Buy or sell', weekday: 'Day of the week', hour: 'Hour', held: 'How long you held', plan: 'Followed the plan', rating: 'Rating'};

const figure = (label, value, note, cls) => h('div', h('dt', label), h('dd', h('b', {class: cls}, value), note ? h('small', note) : null));

function managementPart(results) {
  const m = management(results), fixed = targets(results), actual = results.reduce((x, t) => x + (t.r || 0), 0);
  const body = [h('h2', 'Managing the trade'), h('p.quiet', 'What happened between your entry and your exit')];
  if (m.unknown.length) body.push(h('p.note', `${plural(m.unknown.length, 'losing or break-even trade')} ${m.unknown.length === 1 ? 'has' : 'have'} no best price yet, so profit you gave back there is not counted. `, h('a', {href: '#/trades'}, 'Open Trades'), ' and choose “Missing the best price”, or let ', h('a', {href: '#/replay'}, 'Replay'), ' find them on the chart.'));
  body.push(h('dl.figures', figure('Given back', m.known ? `${fmt.num(m.gaveBack.total)}R` : '—', m.known ? `profit that was there and slipped away, in ${plural(m.gaveBack.n, 'trade')}` : 'needs the best price of each trade', m.gaveBack.total ? 'bad' : ''),
    figure('Left too early', m.missed.n ? `${fmt.num(m.missed.total)}R` : '—', m.missed.n ? `price reached the target without you, in ${plural(m.missed.n, 'trade')}` : 'no trades marked as hitting the target later', m.missed.n ? 'bad' : '')));
  if (m.known >= 3) body.push(h('h3', 'What a fixed take profit would have made'), h('p.quiet', 'Counted only where price is known to have reached it, so the real number may be higher.'),
    bars([{name: 'What you did', value: actual, note: 'as traded'}, ...fixed.map((t) => ({name: `Always at ${t.at}R`, value: t.total, note: `hit ${t.hits} times`}))]));
  return h('section.sheet', body);
}

export function insightsPage() {
  const page = h('div.page'), {rules} = store.settings, u = unit(), results = filtered(), s = summary(results, u.value), line = curve(results), noStop = line.filter((t) => t.r === null).length;
  const c = cost(results, store.breaks), d = discipline(results, store.breaks, rules), found = findings(results, store.breaks);
  page.append(h('header.title', h('h1', 'Insights')), viewBar());
  if (!s.n) { page.append(h('section.sheet', h('h2', 'Nothing to measure yet'), h('p', 'Close a trade in this period and your numbers appear here.'))); return page; }

  page.append(h('dl.figures.headline', figure('Total', u.show(s.total), plural(s.n, 'closed trade'), tone(s.total)), figure('Win rate', fmt.pct(s.winRate), `${s.wins} won, ${s.losses} lost, ${s.evens} even`), figure('Average trade', u.show(s.average), 'what one trade has been worth', tone(s.average)),
    figure('Profit factor', maybe(s.factor, fmt.num), `${u.word} won for each ${u.word} lost`), figure('Worst drop', s.drop ? u.show(s.drop) : 'None', 'from a high point', tone(s.drop))));
  if (noStop) page.append(h('p.note', `${plural(noStop, 'closed trade')} ${noStop === 1 ? 'has' : 'have'} no stop loss, so ${noStop === 1 ? 'it is' : 'they are'} missing from every R number. `, h('a', {href: '#/trades/stop'}, 'Add the stops')));
  if (found.length) page.append(h('section.found', h('h2', 'What your journal is telling you'), h('div', found.map((x) => h('article', {class: x.tone}, h('h3', x.title), h('p', hideMoney(x.text))))), s.n < 100 ? h('p.quiet', `Based on ${plural(s.n, 'trade')}. Treat these as hints until you have about 100.`) : null));
  page.append(h('section.sheet', h('h2', 'Your curve'), equity(running(line, u.value), u)));
  page.append(h('section.sheet.split', h('div', h('h2', 'Keeping your rules'), c.broke.n
    ? [bars([{name: 'Kept every rule', value: c.kept.total, note: plural(c.kept.n, 'trade')}, {name: 'Broke a rule', value: c.broke.total, note: plural(c.broke.n, 'trade')}]), h('h3', 'Which rules you break'), h('ul.plain', c.byRule.map((x) => h('li', h('span', x.name), h('span', plural(x.n, 'time')), h('b', {class: tone(x.total)}, fmt.r(x.total)))))]
    : h('p', store.settings.rules.max_risk || store.settings.rules.stop_wins ? 'You kept every rule in this period.' : ['Set your limits on the ', h('a', {href: '#/rules'}, 'Rules page'), ' and the journal will check every trade.'])),
  h('div', h('h2', 'Discipline'), h('p.score', h('b', maybe(d.score, String)), ' out of 100'), h('ul.meters', d.parts.map((p) => h('li', h('span', p.name), h('span.meter', h('i', {style: {width: `${p.value}%`}})), h('b', `${p.value}%`)))))));
  page.append(managementPart(results));
  const by = select(Object.entries(BY), view.by, {'aria-label': 'Compare by', onchange: () => { view.by = by.value; compare.replaceChildren(groupBars(breakdown(results, view.by, u.value), u)); }}), compare = h('div', groupBars(breakdown(results, view.by, u.value), u));
  const mistakes = breakdown(results, 'tag', u.value).filter((g) => g.name !== 'Not set').sort((a, b) => a.total - b.total);
  page.append(h('section.sheet.split', h('div', h('div.head', h('h2', 'Compare'), by), h('p.quiet', 'Average trade, and how many won'), compare),
    h('div', h('h2', 'Mistakes'), mistakes.length ? bars(mistakes.map((g) => ({name: g.name, value: g.total, shown: u.show(g.total), note: plural(g.n, 'time')}))) : h('p.quiet', 'Tick what went wrong on a trade, and see here what each mistake costs.'))));
  page.append(h('section.sheet.split', h('div', h('h2', 'Month by month'), months(breakdown(results, 'month', u.value), u)), h('div', h('h2', 'Risk on each trade'), risks(line, rules.max_risk))));
  page.append(h('details.how', h('summary', 'How these numbers are worked out'), h('ul', [
    'R is the move from entry to exit, divided by the distance from entry to your stop. Risking $50 and making $100 is +2R.',
    'Dollars are the broker’s real result when a trade has one, such as after an import. Otherwise they are worked out from the lots, and leave out spread, commission and swap.',
    'Percent is measured against the starting balance of the account. Deposits and withdrawals are not counted.', 'One pip is 0.1 on gold, 0.01 on silver and yen pairs, 0.0001 on other currencies, and one point on indices and crypto.',
    'A trade that closes within 0.05R of its entry is a break-even.', ...(journalScore(results, store.breaks)?.parts || []).map((p) => `Journal score, ${p.name.toLowerCase()}: ${p.why}.`),
    'Break-even trades count as trades, so the win rate is wins divided by all closed trades.',
    'Your rules are checked in the order trades were taken. Trades without a time are placed by their session.',
    'Discipline is the average of the habits listed under it.', 'Trades without a direction or an exit are left out of every total.'].map((x) => h('li', x)))));
  return page;
}
