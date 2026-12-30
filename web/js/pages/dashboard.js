import {breakdown, byDay, running, summary} from '../calc.js';
import {daily, drops, equity, gauge, groupBars, radar, ring} from '../charts.js';
import {challenge, journalScore} from '../insights.js';
import {cleanRun, cost, dayStatus} from '../rules.js';
import {balance, chosen, filtered, greeting, isBacktest, saveLook, store, today, unit} from '../store.js';
import {both, button, fmt, go, h, maybe, plural, select, shortDay, side, tone} from '../ui.js';
import {askBalance, viewBar} from '../viewbar.js';
import {monthGrid} from './calendar.js';
import {beads} from './day.js';

const START = {cards: ['net', 'winrate', 'factor', 'winloss', 'streak'], panels: ['calendar', 'score', 'recent', 'curve', 'rules', 'daily', 'times']};
let editing = false, timesBy = 'weekday';

const big = (text, cls) => h('b.big', {class: cls}, text);
const top = (...parts) => h('div.top', parts);
const run = (n, word) => n ? `${word}${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'up' : 'down'}` : 'none yet';

/** The small cards along the top. Each gets the summary and the unit, and gives back what goes inside. */
export const CARDS = {
  net: {name: 'Net result', draw: (s, u) => h('div', big(u.show(s.total), tone(s.total)), h('small', plural(s.n, 'closed trade')))},
  winrate: {name: 'Win rate', draw: (s) => [top(big(maybe(s.winRate, fmt.pct)), gauge([{value: s.wins, tone: 'good'}, {value: s.evens, tone: ''}, {value: s.losses, tone: 'bad'}], `${s.wins} won, ${s.evens} even, ${s.losses} lost`)), h('small', `${s.wins} won, ${s.evens} even, ${s.losses} lost`)]},
  factor: {name: 'Profit factor', draw: (s, u) => [top(big(maybe(s.factor, fmt.num)), ring(s.won, s.lost, `Won ${u.size(s.won)}, lost ${u.size(s.lost)}`)), h('small', s.factor === null ? 'needs a losing trade' : `${u.word} won for each ${u.word} lost`)]},
  winloss: {name: 'Average win and loss', draw: (s, u) => h('div.wide', big(s.averageLoss ? `${fmt.num((s.averageWin || 0) / s.averageLoss)} to 1` : '—'), h('span.halves', h('i.good', {style: {flexGrow: String(s.averageWin || 0.001)}}), h('i.bad', {style: {flexGrow: String(s.averageLoss || 0.001)}})),
    h('span.ends', h('small.good', maybe(s.averageWin, u.size)), h('small.bad', s.averageLoss === null ? '—' : `−${u.size(s.averageLoss)}`)))},
  streak: {name: 'Current streak', draw: (s) => h('div.pair', [['Days', s.streak.days, 'day'], ['Trades', s.streak.trades, 'trade']].map(([name, x, word]) => h('div', h('small', name), big(x.now === 0 ? '—' : String(Math.abs(x.now)), tone(x.now)), h('small', run(x.now, word)), h('small', `most ${x.wins} up, ${x.losses} down`))))},
  average: {name: 'Average trade', draw: (s, u) => h('div', big(maybe(s.average, u.show), tone(s.average)), h('small', 'what one trade has been worth'))},
  dayrate: {name: 'Winning days', draw: (s) => [top(big(maybe(s.dayRate, fmt.pct)), gauge([{value: s.upDays, tone: 'good'}, {value: s.evenDays, tone: ''}, {value: s.downDays, tone: 'bad'}], `${s.upDays} days up, ${s.evenDays} even, ${s.downDays} down`)), h('small', `${s.upDays} up, ${s.evenDays} even, ${s.downDays} down`)]},
  balance: {name: 'Account balance', draw: () => {
    const start = balance(), made = store.results.reduce((x, t) => x + (t.pnl || 0), 0);
    if (!start) return h('div', h('small', 'Add what you started with to see your balance and percent.'), button('Set it', askBalance, 'link'));
    return h('div', big(fmt.cash(start + made)), h('small', h('b', {class: tone(made)}, fmt.usd(made)), ` since ${fmt.cash(start)}`), chosen() ? button('Change the start', askBalance, 'link') : null);
  }},
  drop: {name: 'Worst drop', draw: (s, u) => h('div', big(s.n ? (s.drop ? u.show(s.drop) : 'None') : '—', s.drop ? 'bad' : ''), h('small', 'from a high point'))},
  days: {name: 'Best and worst day', draw: (s, u) => h('div.pair', [[s.bestDay, 'Best'], [s.worstDay, 'Worst']].map(([d, name]) => h('div', h('small', name), h('b.mid', {class: d ? tone(d.sign) : ''}, d ? u.brief(d.total) : '—'), d ? h('a', {href: `#/day/${d.date}`}, h('small', shortDay(d.date))) : null)))},
};

const row = (t, u) => { const [main, more] = both(t, u); return h('li', h('a', {href: `#/trade/${t.id}`}, h('span', h('b', `${side(t.dir)} ${t.pair}`), h('small', shortDay(t.date))), h('span.end', h('b', {class: tone(t.won)}, main), more ? h('small', more) : null))); };

/** The larger boxes. `span` takes two of three columns, `tall` also two rows. */
const PANELS = {
  calendar: {name: 'Calendar', size: 'span tall', bare: true, draw: () => monthGrid(filtered({dates: false}))},
  score: {name: 'Journal score', draw: ({results}) => {
    const score = journalScore(results, store.breaks);
    if (!score) return h('p.quiet', 'Appears after five closed trades.');
    return [h('div.scored', radar(score.parts), h('p.score', h('b', String(score.score)), ' out of 100')), h('details', h('summary', 'What it is made of'), h('ul.plain.tight', score.parts.map((p) => h('li', h('span', p.name, h('small', p.why)), h('b', String(p.value))))))];
  }},
  recent: {name: 'Latest trades', draw: ({results, u}) => { const open = results.filter((t) => t.exit === null), closed = results.filter((t) => t.exit !== null).toReversed(); return results.length ? [h('ul.rows', [...open, ...closed].slice(0, 5).map((t) => row(t, u))), h('a', {href: '#/trades'}, 'See all trades')] : h('p.quiet', 'No trades in this period.'); }},
  curve: {name: 'Running total', size: 'span', draw: ({closed, u}) => equity(running(closed, u.value), u, 260)},
  daily: {name: 'Each trading day', size: 'span', draw: ({closed, u}) => daily([...byDay(closed, u.value).values()], u, 320)},
  drawdown: {name: 'Below the high point', size: 'span', draw: ({closed, u}) => drops(running(closed, u.value), u)},
  rules: {name: 'What your rules are worth', draw: ({closed, u}) => {
    const parts = [['Kept every rule', closed.filter((t) => !store.breaks.get(t.id).length)], ['Broke a rule', closed.filter((t) => store.breaks.get(t.id).length)]].map(([name, list]) => ({name, list, value: summary(list, u.value).total})), broken = cost(closed, store.breaks).byRule.slice(0, 3);
    return closed.length ? [h('div.worth', parts.map((p) => h('div', h('span', p.name, h('small', plural(p.list.length, 'trade'))), big(u.show(p.value), tone(p.value))))), h('div.halves', {'aria-hidden': 'true'}, parts.map((p, i) => h('i', {class: i ? 'bad' : 'good', style: {flexGrow: String(Math.max(0, p.value) || 0.001)}}))),
      broken.length ? [h('h3', 'Broken most'), h('ul.plain.tight', broken.map((x) => h('li', h('span', x.name), h('span', plural(x.n, 'time')))))] : null, h('a', {href: '#/insights'}, 'See what each one cost')] : h('p.quiet', 'No closed trades in this period.');
  }},
  times: {name: 'Where you do best', draw: ({closed, u}) => {
    const list = () => { const groups = breakdown(closed, timesBy, u.value).filter((g) => g.name !== 'Not set'); return groups.length ? groupBars(groups, u) : h('p.quiet', 'Nothing noted for these trades yet.'); };
    const box = h('div', list()), by = select([['weekday', 'Day of the week'], ['session', 'Session'], ['hour', 'Hour'], ['held', 'Time held'], ['pair', 'Pair'], ['setup', 'Setup'], ['emotion', 'How you felt']], timesBy, {'aria-label': 'Group by', onchange: () => { timesBy = by.value; box.replaceChildren(list()); }});
    return [by, h('p.quiet', 'Average trade, and how many won'), box];
  }},
  clean: {name: 'Clean days', size: 'span', draw: () => beads(today()) || h('p.quiet', 'Starts with your first trade.')},
};

function challengePanel(account) {
  const c = challenge(store.results, account);
  if (!c) return h('section.panel.full', h('h2', account.name), h('p', 'Add the starting balance of this challenge to follow it here.'), h('div.actions', button('Set the balance', askBalance)));
  const bar = (name, now, limit, cls, text) => limit ? h('li', h('span', name), h('span.meter', h('i', {class: cls, style: {width: `${Math.max(0, Math.min(100, 100 * now / limit))}%`}})), h('b', text)) : null;
  const title = {failed: 'This challenge is over: a loss limit was hit.', passed: 'You passed. Stop trading this account and claim it.', going: 'Still in it.'}[c.state];
  return h('section.panel.full', h('div.head', h('h2', account.name), h('b', {class: {failed: 'bad', passed: 'good'}[c.state]}, title)), h('ul.meters.long',
    bar('Profit target', c.total, c.target, '', c.target ? `${fmt.usd(c.total)} of ${fmt.cash(c.target)}` : ''), bar('Worst day', -c.worst, c.daily, 'bad', c.daily ? `${fmt.cash(-c.worst)} of ${fmt.cash(c.daily)}` : ''),
    bar('Deepest loss', -c.lowest, c.most, 'bad', c.most ? `${fmt.cash(-c.lowest)} of ${fmt.cash(c.most)}` : ''), bar('Trading days', c.days, c.minDays, '', c.minDays ? `${c.days} of ${c.minDays}` : '')),
  h('p.quiet', 'Measured from your starting balance and closed trades. Your firm’s own numbers decide.'));
}

/** One line about today, so the dashboard never hides what the rules say. */
function todayStrip() {
  if (isBacktest()) return h('p.strip.today', h('b', 'Backtest account.'), ' These trades stay out of your real results and your daily rules.');
  return rulesStrip();
}
export function rulesStrip() {
  const date = today(), {rules} = store.settings, status = dayStatus(store.dayStats.get(date), rules, store.days.get(date)?.planned, date), run_ = cleanRun(store.dayStats, date, rules.goal_days);
  return h('a.strip.today', {href: '#/today', class: status.state}, h('b', status.title), status.left !== null && status.state !== 'done' ? h('span', `${fmt.cash(status.left)} left to lose`) : null, store.dayStats.size ? h('span', plural(run_.days, 'clean day')) : null, h('span.end', 'Open today'));
}

export function dashboardPage() {
  const page = h('div.page.board'), again = () => page.replaceWith(dashboardPage()), look = store.settings.dashboard, u = unit();
  const results = filtered(), closed = results.filter((t) => t.done), s = summary(results, u.value), account = chosen();
  const shown = {cards: look.cards.filter((id) => CARDS[id]), panels: look.panels.filter((id) => PANELS[id])};
  const change = (kind, list) => { saveLook({[kind]: list}); again(); };

  /** In editing mode every box can be dragged, moved with buttons or taken away. */
  const box = (kind, all, id, node) => {
    if (!editing) return node;
    const list = shown[kind], at = list.indexOf(id), swap = (to) => { const next = list.filter((x) => x !== id); next.splice(to, 0, id); change(kind, next); };
    node.draggable = true;
    node.classList.add('edit');
    node.addEventListener('dragstart', (event) => { event.dataTransfer.setData('text/plain', `${kind}/${id}`); event.dataTransfer.effectAllowed = 'move'; });
    node.addEventListener('dragover', (event) => { event.preventDefault(); node.classList.add('over'); });
    node.addEventListener('dragleave', () => node.classList.remove('over'));
    node.addEventListener('drop', (event) => {
      event.preventDefault(); node.classList.remove('over');
      const [from, moved] = event.dataTransfer.getData('text/plain').split('/');
      if (from !== kind || moved === id || !list.includes(moved)) return;
      const next = list.filter((x) => x !== moved); next.splice(list.indexOf(id), 0, moved); change(kind, next);
    });
    const name = all[id].name;
    node.prepend(h('div.tools', h('button', {type: 'button', disabled: at === 0, 'aria-label': `Move ${name} earlier`, onclick: () => swap(at - 1)}, '‹'), h('button', {type: 'button', disabled: at === list.length - 1, 'aria-label': `Move ${name} later`, onclick: () => swap(at + 1)}, '›'), h('button', {type: 'button', 'aria-label': `Remove ${name}`, onclick: () => change(kind, list.filter((x) => x !== id))}, '×')));
    return node;
  };
  const tray = (kind, all, title) => { const rest = Object.keys(all).filter((id) => !shown[kind].includes(id)); return h('div.tray', h('b', title), rest.length ? rest.map((id) => button(`+ ${all[id].name}`, () => change(kind, [...shown[kind], id]), 'btn2.small')) : h('span.quiet', 'Everything is on the page.')); };

  page.append(h('header.title', h('h1', greeting()), h('div.actions', store.trades.length === 0 ? null : button(editing ? 'Done' : 'Change the layout', () => { editing = !editing; again(); }, editing ? 'btn' : 'btn2'), h('a.btn2', {href: '#/import'}, 'Import trades'))), todayStrip(), store.trades.length ? viewBar() : '');
  if (!store.trades.length) {
    page.append(h('section.sheet', h('h2', 'Your numbers start with one trade'), h('p', 'Log a trade by hand, or bring in your history from MetaTrader, OANDA or TradingView.'), h('div.actions', button('Log a trade', () => go('#/trade/new'), 'btn'), button('Import trades', () => go('#/import')))));
    if (!store.settings.welcomed) page.append(h('section.sheet', h('h2', 'Then set your rules'), h('p', 'The journal checks every trade against limits you choose, and tells you when to stop.'), h('div.actions', button('Set my rules', () => go('#/rules')))));
    return page;
  }
  if (editing) page.append(h('section.sheet.trays', h('p', 'Drag a box to move it, or use its arrows. Your layout is the same on every device.'), tray('cards', CARDS, 'Cards'), tray('panels', PANELS, 'Panels'), button('Back to the first layout', () => { saveLook(START); again(); }, 'link')));
  if (account?.kind === 'challenge') page.append(challengePanel(account));
  const noStop = closed.filter((t) => t.r === null).length;
  if (u.id === 'r' && noStop) page.append(h('p.note', `${plural(noStop, 'closed trade')} ${noStop === 1 ? 'has' : 'have'} no stop loss, so ${noStop === 1 ? 'it is' : 'they are'} missing from every R number.`));
  page.append(h('div.tiles', shown.cards.map((id) => box('cards', CARDS, id, h('section.tile', {class: `t-${id}`}, h('h2', CARDS[id].name), h('div.inside', CARDS[id].draw(s, u)))))));
  page.append(h('div.panels', shown.panels.map((id) => { const p = PANELS[id]; return box('panels', PANELS, id, h('section.panel', {class: p.size || ''}, p.bare ? null : h('h2', p.name), p.draw({results, closed, u}))); })));
  return page;
}
