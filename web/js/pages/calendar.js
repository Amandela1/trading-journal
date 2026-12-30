import {byDay} from '../calc.js';
import {filtered, store, today, unit} from '../store.js';
import {addDays, button, fmt, h, mondayOf, monthName, plural, shortDay, tone} from '../ui.js';
import {viewBar} from '../viewbar.js';

let shown = null;
const sumOf = (days, key) => Math.round(days.reduce((s, d) => s + d[key], 0) * 100) / 100;

/** A month of days with a total for each week. Used on the dashboard and on its own page. */
export function monthGrid(results, title = 'h2') {
  const now = today(), u = unit(), days = byDay(results, u.value);
  shown ||= now.slice(0, 7);
  const box = h('div.month');
  const draw = () => {
    const first = `${shown}-01`, inMonth = [...days.values()].filter((d) => d.date.startsWith(shown) && d.n), rows = [], latest = [...days.keys()].at(-1)?.slice(0, 7);
    const move = (n) => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); shown = d.toISOString().slice(0, 7); draw(); };
    for (let monday = mondayOf(first); monday.slice(0, 7) <= shown; monday = addDays(monday, 7)) {
      const dates = Array.from({length: 7}, (_, i) => addDays(monday, i)), closed = dates.map((d) => days.get(d)).filter((d) => d?.n), total = sumOf(closed, 'total');
      rows.push(...dates.map((date) => {
        const d = days.get(date), note = store.days.get(date), broke = d?.trades.some((t) => store.breaks.get(t.id).length), sized = d?.trades.some((t) => t.r !== null);
        const said = [d?.n ? `${u.show(d.total)} over ${plural(d.n, 'trade')}` : null, d?.open ? `${d.open} open` : null, broke ? 'broke a rule' : null, note?.planned ? 'planned' : null, note?.reviewed ? 'reviewed' : null].filter(Boolean).join(', ');
        return h('a.cell', {href: date === now ? '#/today' : `#/day/${date}`, class: [date.startsWith(shown) ? '' : 'out', date === now ? 'now' : '', d?.n ? tone(d.sign) || 'even' : '', broke ? 'broken' : ''].join(' '), 'aria-label': `${shortDay(date)}${said ? `, ${said}` : ''}`},
          h('span.date', String(Number(date.slice(8)))),
          d ? [h('b', d.n ? u.brief(d.total) : 'Open'), h('small', plural(d.trades.length, 'trade')), d.n && sized ? h('small.more', u.id === 'r' ? fmt.short(sumOf(d.trades.filter((t) => t.done), 'pnl')) : fmt.r(d.r)) : null] : null,
          note ? h('span.marks', note.planned ? h('i', {title: 'Planned'}, 'P') : null, note.reviewed ? h('i', {title: 'Reviewed'}, 'R') : null) : null);
      }), h('a.cell.week', {href: `#/week/${monday}`, 'aria-label': `Week of ${shortDay(monday)}${closed.length ? `, ${u.show(total)}` : ''}`}, h('span.date', 'Week'), closed.length ? [h('b', {class: tone(total)}, u.brief(total)), h('small', plural(closed.length, 'day'))] : null));
    }
    const total = sumOf(inMonth, 'total');
    box.replaceChildren(h('div.head', h('div', h(title, monthName(first)), h('p.quiet', inMonth.length ? [h('b', {class: tone(total)}, u.show(total)), ` over ${plural(sumOf(inMonth, 'n'), 'trade')} on ${plural(inMonth.length, 'day')}`] : 'No closed trades this month')),
      h('div.actions', shown !== now.slice(0, 7) ? button('This month', () => { shown = now.slice(0, 7); draw(); }) : latest && latest < shown ? button('Last traded month', () => { shown = latest; draw(); }) : null,
        h('button.btn2.step', {type: 'button', 'aria-label': 'Month before', onclick: () => move(-1)}, '‹'), h('button.btn2.step', {type: 'button', 'aria-label': 'Month after', disabled: shown >= now.slice(0, 7), onclick: () => move(1)}, '›'))),
    h('div.calendar', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', ''].map((d) => h('span.weekday', d)), rows),
    h('p.legend', h('span', h('i.swatch.good'), 'Up'), h('span', h('i.swatch.bad'), 'Down'), h('span', h('i.swatch.even'), 'Break-even'), h('span', h('i.swatch.broken'), 'Broke a rule'), h('span', 'P planned, R reviewed')));
  };
  draw();
  return box;
}

export const calendarPage = () => h('div.page', viewBar({range: false}), monthGrid(filtered({dates: false}), 'h1'));
