import {store, today} from '../store.js';
import {addDays, button, fmt, h, mondayOf, monthName, plural, shortDay, tone} from '../ui.js';

let shown = null;

export function calendarPage() {
  const now = today();
  shown ||= now.slice(0, 7);
  const first = `${shown}-01`, page = h('div.page'), move = (n) => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); shown = d.toISOString().slice(0, 7); page.replaceWith(calendarPage()); };
  const inMonth = [...store.dayStats.values()].filter((d) => d.date.startsWith(shown)), sum = (key) => Math.round(inMonth.reduce((s, d) => s + d[key], 0) * 100) / 100;
  const rows = [];
  for (let monday = mondayOf(first); monday.slice(0, 7) <= shown; monday = addDays(monday, 7)) {
    const week = Array.from({length: 7}, (_, i) => addDays(monday, i)), closed = week.map((d) => store.dayStats.get(d)).filter(Boolean), total = Math.round(closed.reduce((s, d) => s + d.r, 0) * 100) / 100;
    rows.push(...week.map((date) => {
      const d = store.dayStats.get(date), note = store.days.get(date), out = !date.startsWith(shown);
      const said = [d ? plural(d.ids.length, 'trade') : null, d?.broken ? 'broke a rule' : null, note?.planned ? 'planned' : null, note?.reviewed ? 'reviewed' : null].filter(Boolean).join(', ');
      return h('a.cell', {href: date === now ? '#/today' : `#/day/${date}`, class: [out ? 'out' : '', date === now ? 'now' : '', d ? tone(d.r) || 'even' : '', d?.broken ? 'broken' : ''].join(' '), 'aria-label': `${shortDay(date)}${said ? `, ${said}` : ''}`},
        h('span.date', String(Number(date.slice(8)))), d ? [h('b', h('span.wide', fmt.r(d.r)), h('span.narrow', fmt.r(d.r).replace(/(\.\d)\dR$/, '$1'))), h('small', `${fmt.short(d.pnl)}, ${plural(d.ids.length, 'trade')}`)] : null,
        note ? h('span.marks', note.planned ? h('i', {title: 'Planned'}, 'P') : null, note.reviewed ? h('i', {title: 'Reviewed'}, 'R') : null) : null);
    }), h('a.cell.week', {href: `#/week/${monday}`}, h('span.date', 'Week'), closed.length ? h('b', {class: tone(total)}, fmt.r(total)) : null));
  }
  page.append(h('header.title', h('div', h('h1', monthName(first)), h('p.quiet', inMonth.length ? [plural(sum('wins') + sum('losses') + sum('evens'), 'closed trade'), ', ', h('b', {class: tone(sum('r'))}, fmt.r(sum('r'))), ', ', fmt.usd(sum('pnl')), sum('broken') ? `, ${sum('broken')} broke a rule` : ', no broken rules'] : 'No trades this month.')),
    h('div.actions', button('Month before', () => move(-1)), shown < now.slice(0, 7) ? button('Month after', () => move(1)) : null)),
  h('div.calendar', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', ''].map((d) => h('span.weekday', d)), rows),
  h('p.legend', h('span', h('i.swatch.good'), 'Up'), h('span', h('i.swatch.bad'), 'Down'), h('span', h('i.swatch.even'), 'Break-even'), h('span', h('i.swatch.broken'), 'Broke a rule'), h('span', 'P planned, R reviewed')));
  return page;
}
