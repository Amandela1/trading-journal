import {byDay} from '../calc.js';
import {filtered, isBacktest, period, store, today, unit} from '../store.js';
import {both, button, day as dayName, fmt, h, hideMoney, longDay, plural, side, tone} from '../ui.js';
import {viewBar} from '../viewbar.js';

const STEP = 12;

function entry(date, d, note, u) {
  const closed = d?.trades.filter((t) => t.done) || [], sized = closed.some((t) => t.r !== null), href = `#/day/${date}`;
  const facts = d?.n ? [['Trades', String(d.trades.length)], ['Won', `${d.wins} of ${d.n}`], u.id === 'r' ? null : sized ? ['In R', fmt.r(d.r)] : null, u.id === 'usd' ? null : ['In dollars', fmt.usd(closed.reduce((s, t) => s + (t.pnl || 0), 0))]].filter(Boolean) : [];
  const said = [note?.perfect && ['A perfect day', note.perfect], note?.actual && ['What I did', note.actual], note?.gap && ['The gap', note.gap]].filter(Boolean), lessons = d?.trades.filter((t) => t.lesson) || [];
  return h('article.sheet.entry-day', h('div.head', h('h2', h('a', {href}, `${longDay(date)}${date.slice(0, 4) === today().slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`)), d?.n ? h('b.total', {class: tone(d.sign)}, u.show(d.total)) : h('span.quiet', d ? 'Still open' : note?.stayed_out ? 'Stayed out on purpose' : 'No trades')),
    facts.length ? h('dl.inline', facts.map(([k, v]) => h('div', h('dt', k), h('dd', v)))) : null,
    d ? h('ul.rows', d.trades.map((t) => { const [main, more] = both(t, u), broken = store.breaks.get(t.id); return h('li', h('a', {href: `#/trade/${t.id}`},
      t.images.length ? h('img', {src: `/api/screenshots/${t.images[0]}`, loading: 'lazy', alt: ''}) : null,
      h('span', h('b', `${side(t.dir)} ${t.pair}`), h('small', [t.time, t.exit === null ? `in at ${t.entry}` : `${t.entry} to ${t.exit}`, t.setup].filter(Boolean).join(', ')), broken.length ? h('small.bad', hideMoney(broken.map((b) => b.text).join(' '))) : null), h('span.end', h('b', {class: tone(t.won)}, main), more ? h('small', more) : null))); })) : null,
    note?.planned ? h('p', h('b', 'The plan: '), [note.bias && `${note.bias} bias`, note.levels, ...note.scenarios.map((s) => s.title)].filter(Boolean).join('. ')) : null,
    said.length ? h('dl.facts', said.map(([k, v]) => [h('dt', k), h('dd.words', v)])) : null,
    lessons.map((t) => h('p.learned', t.lesson)),
    !note?.reviewed && d && !isBacktest() ? h('a', {href}, 'Write the review for this day') : null);
}

/** Every day in one place, newest first: results, trades, plan and review. */
export function journalPage() {
  const u = unit(), days = byDay(filtered(), u.value), [from, to] = period(store.filter), narrowed = store.filter.pair || store.filter.dir || isBacktest();
  const notes = narrowed ? [] : [...store.days.values()].filter((n) => (n.planned || n.reviewed) && (!from || n.date >= from) && (!to || n.date <= to)).map((n) => n.date);
  const dates = [...new Set([...days.keys(), ...notes])].sort().reverse(), list = h('div.stack.feed'), more = h('div.actions');
  let shown = 0;
  const next = () => { list.append(...dates.slice(shown, shown + STEP).map((date) => entry(date, days.get(date), isBacktest() ? null : store.days.get(date), u))); shown += STEP; more.replaceChildren(shown < dates.length ? button(`Show older days, ${dates.length - shown} left`, next) : ''); };
  next();
  return h('div.page', h('header.title', h('div', h('h1', 'Daily journal'), h('p.quiet', dates.length ? `${plural(dates.length, 'day')}, back to ${dayName(dates.at(-1))}` : 'Days with a trade, a plan or a review appear here')), h('div.actions', h('a.btn2', {href: '#/calendar'}, 'Calendar'), h('a.btn2', {href: '#/week'}, 'Weekly review'))),
    viewBar(), dates.length ? [list, more] : h('section.sheet', h('h2', 'Nothing in this period'), h('p', 'Choose a longer period, or write today’s plan.'), h('a', {href: '#/today'}, 'Open today')));
}
