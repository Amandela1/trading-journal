import {breakdown, curve, stats} from '../calc.js';
import {cost} from '../rules.js';
import {saveWeek, store, today} from '../store.js';
import {addDays, area, attempt, field, fmt, h, input, maybe, mondayOf, plural, shortDay, side, toast, tone, unsaved} from '../ui.js';

export function weekPage(monday) {
  const current = mondayOf(today()), start = monday || current, end = addDays(start, 6), results = store.real.filter((t) => t.date >= start && t.date <= end);
  const s = stats(results), line = curve(results), c = cost(results, store.breaks), saved = store.weeks.get(start) || {worked: '', change: '', focus: ''}, last = store.weeks.get(addDays(start, -7)), page = h('div.page');
  const days = Array.from({length: 7}, (_, i) => store.days.get(addDays(start, i))).filter(Boolean), tradingDays = new Set(results.map((t) => t.date));
  const size = (t) => t.r ?? Math.sign(t.pnl || 0) / 100, best = line.toSorted((a, b) => size(b) - size(a))[0], worst = line.toSorted((a, b) => size(a) - size(b))[0], shown = (t) => h('b', {class: tone(t.won)}, t.r === null ? maybe(t.pnl, fmt.usd) : fmt.r(t.r)), mistake = breakdown(results, 'tag').filter((g) => g.name !== 'Not set').sort((a, b) => b.n - a.n)[0];
  const link = (t) => h('a', {href: `#/trade/${t.id}`}, `${side(t.dir)} ${t.pair}, ${shortDay(t.date)}`);
  const facts = s.n ? [
    ['Result', [h('b', {class: tone(s.totalR)}, fmt.r(s.totalR)), ` over ${plural(s.n, 'trade')}, ${fmt.usd(s.pnl)}`]],
    ['Rules', c.broke.n ? `${c.broke.n} of ${plural(s.n, 'trade')} broke a rule: ${c.byRule.map((x) => x.name.toLowerCase()).join(', ')}` : 'Every trade kept your rules'],
    ['Best trade', [link(best), ' ', shown(best)]], worst.id !== best.id && worst.won <= 0 ? ['Hardest trade', [link(worst), ' ', shown(worst)]] : null,
    mistake ? ['Repeated mistake', `${mistake.name}, ${plural(mistake.n, 'time')}`] : null, ['Planned', `${days.filter((d) => d.planned && tradingDays.has(d.date)).length} of ${plural(tradingDays.size, 'trading day')}`], ['Reviewed', `${days.filter((d) => d.reviewed && tradingDays.has(d.date)).length} of ${plural(tradingDays.size, 'trading day')}`],
  ].filter(Boolean) : [];
  const worked = area(saved.worked), change = area(saved.change), focus = input('text', saved.focus, {maxLength: 300, placeholder: 'One thing only'}), message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Save the week');
  page.append(h('header.title', h('div', h('h1', start === current ? 'This week' : `Week of ${shortDay(start)}`), h('p.quiet', `${shortDay(start)} to ${shortDay(end)}`)), h('div.actions', h('a.btn2', {href: `#/week/${addDays(start, -7)}`}, 'Week before'), start < current ? h('a.btn2', {href: `#/week/${addDays(start, 7)}`}, 'Week after') : null)));
  if (last?.focus) page.append(h('section.focus', h('p', 'Last week you chose to focus on'), h('p.words', last.focus)));
  page.append(h('section.sheet', h('h2', 'What happened'), facts.length ? h('dl.facts', facts.map(([k, v]) => [h('dt', k), h('dd', v)])) : h('p.quiet', 'No closed trades this week. The less you trade, the clearer the good ones look.')));
  page.append(h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: async (event) => {
    event.preventDefault();
    if (await attempt(save, message, async () => { await saveWeek(start, {worked: worked.value, change: change.value, focus: focus.value}); return true; })) { unsaved.dirty = false; toast('Week saved.'); page.replaceWith(weekPage(start)); }
  }}, h('h2', 'Your review'), field('What worked?', worked), field('What will I change?', change), field('My one focus for next week', focus), message, h('div.actions', save)));
  return page;
}
