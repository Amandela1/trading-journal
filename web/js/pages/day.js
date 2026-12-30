import {lotSize} from '../calc.js';
import {cleanRun, dayStatus} from '../rules.js';
import {saveDay, store, today} from '../store.js';
import {addDays, area, attempt, button, field, fmt, go, h, input, longDay, maybe, numberIn, plural, select, shortDay, side, toast, tone, unsaved} from '../ui.js';

const greeting = () => {
  const hour = Number(new Date().toLocaleString('en-GB', {hour: 'numeric', hour12: false, timeZone: store.settings.timezone}));
  const hello = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return store.name ? `${hello}, ${store.name.split(' ')[0]}.` : `${hello}.`;
};

/** One bead for each day of the current run. The string is full when the goal is reached. */
function beads(date) {
  const run = cleanRun(store.dayStats, date, store.settings.rules.goal_days);
  if (!store.dayStats.size) return null;
  const left = run.goal - run.days;
  return h('section.run',
    h('div', h('h2', run.days ? `${plural(run.days, 'clean day')}` : 'Day one starts now'),
      h('p.quiet', left > 0 ? `${left} to go until your ${run.goal}-day goal. ` : 'You reached your goal. Keep going. ',
        run.brokenOn ? `Last broken rule: ${shortDay(run.brokenOn)}.` : 'No broken rules so far.', run.best > run.days ? ` Your best run is ${plural(run.best, 'day')}.` : '')),
    h('div.beads', {role: 'img', 'aria-label': `${run.days} of ${run.goal} clean days`}, Array.from({length: run.goal}, (_, i) => {
      const bead = run.beads[i];
      return h('i', {class: !bead ? '' : bead.traded ? 'full traded' : 'full', title: bead ? `${shortDay(bead.date)}${bead.traded ? ', traded' : ', stayed out'}` : ''});
    })),
    h('p.legend', h('span', h('i.full.traded'), 'Traded and kept every rule'), h('span', h('i.full'), 'No trade')));
}

function checkBeforeTrade(left) {
  const {rules, checklist, setups} = store.settings, steps = [...checklist], limit = rules.max_risk === null ? null : left === null ? rules.max_risk : Math.min(rules.max_risk, left);
  const boxes = h('div.ticks'), verdict = h('p.verdict', {role: 'status'}), size = h('div.size', {role: 'status'});
  const draw = (list) => { boxes.replaceChildren(...list.map((text) => h('label', input('checkbox', 'on'), h('span', text)))); judge(); };
  const judge = () => {
    const all = [...boxes.querySelectorAll('input')], done = all.filter((b) => b.checked).length;
    verdict.textContent = !all.length ? '' : done === all.length ? 'Every box is ticked. This is your trade.' : `${done} of ${all.length} ticked. Not your trade yet.`;
    verdict.classList.toggle('good', all.length > 0 && done === all.length);
  };
  const pick = select([['', 'Your general checklist'], ...setups.filter((s) => s.steps.length).map((s) => [s.name, s.name])], '', {onchange: () => draw(setups.find((s) => s.name === pick.value)?.steps || steps)});
  const entry = input('number', ''), stop = input('number', ''), perPoint = input('number', 100), account = input('number', limit ?? '');
  const work = () => {
    const s = lotSize({account: numberIn(account), percent: 100, entry: numberIn(entry), stop: numberIn(stop), perPoint: numberIn(perPoint) || 100});
    size.replaceChildren(...(!s ? [h('p.quiet', 'Enter the entry and the stop.')] : s.lots === null ? [h('p.quiet', 'Enter the most you want to lose.')]
      : s.lots < 0.01 ? [h('p.bad', `Even 0.01 lots risks ${fmt.cash(s.smallest)}. The stop is too far for this limit.`)]
        : [h('p.lots', `${s.lots.toFixed(2)} lots`), h('p.quiet', `Loses ${fmt.cash(s.risk)} if the stop is hit.`)]));
  };
  boxes.addEventListener('change', judge);
  const calculator = h('div', {oninput: work}, h('h3', 'Lot size'), h('div.grid.two', field('Entry', entry), field('Stop loss', stop), field('Most you can lose ($)', account), field('$ per point, 1 lot', perPoint, '100 for gold')), size);
  draw(steps);
  work();
  return h('section.sheet.split', h('div', h('h3', 'Before you enter'), setups.some((s) => s.steps.length) ? pick : null, boxes, verdict), calculator);
}

function scenarioRow(value = {title: '', then: ''}) {
  const row = h('div.scenario',
    field('If this happens', input('text', value.title, {maxLength: 120, name: 'title', placeholder: 'Price sweeps yesterday’s high and closes back below'})),
    field('then I will', input('text', value.then, {maxLength: 1000, name: 'then', placeholder: 'Sell the pullback, stop above the sweep'})),
    button('Remove', () => { row.remove(); unsaved.dirty = true; }, 'link'));
  return row;
}

const words = (text) => h('p.words', text);

function planView(d, edit) {
  return h('section.sheet', h('div.head', h('h2', 'The plan'), button('Change the plan', edit)),
    d.bias ? h('p', h('b', d.bias), ' bias') : null, d.levels ? [h('h3', 'Levels'), words(d.levels)] : null, d.news ? [h('h3', 'News'), words(d.news)] : null,
    d.scenarios.length ? [h('h3', 'Trades I will take'), h('ul.scenarios', d.scenarios.map((s) => h('li', h('b', s.title), s.then ? h('span', s.then) : null)))] : null);
}

/** Today, or any other date from the calendar. */
export function dayPage(date) {
  const now = today(), isToday = date === now, d = store.days.get(date) || {bias: '', levels: '', news: '', scenarios: [], perfect: '', actual: '', gap: '', stayed_out: false, planned: false, reviewed: false};
  const {rules, reminders} = store.settings, status = dayStatus(store.dayStats.get(date), rules, d.planned, date);
  const trades = store.results.filter((t) => t.date === date), page = h('div.page');
  const refresh = () => page.replaceWith(dayPage(date));
  let draft = {...d};
  const save = async (fields, done, node, message) => {
    const ok = await attempt(node, message, async () => { await saveDay(date, {...draft, ...fields}); return true; });
    if (ok) { unsaved.dirty = false; toast(done); refresh(); }
  };

  const planForm = () => {
    const bias = select([['', 'Not sure yet'], 'Bullish', 'Bearish', 'Neutral'], d.bias), levels = area(d.levels, {placeholder: 'PDH, PDL, PWL, order blocks, gaps'}), news = area(d.news, {rows: 2, placeholder: 'What is out today, and when you will stay away'});
    const rows = h('div', (d.scenarios.length ? d.scenarios : [undefined]).map((s) => scenarioRow(s))), message = h('p.bad', {role: 'alert'});
    const button_ = h('button.btn', {type: 'submit'}, 'Save the plan');
    return h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: (event) => {
      event.preventDefault();
      const scenarios = [...rows.children].map((row) => ({title: row.querySelector('[name=title]').value.trim(), then: row.querySelector('[name=then]').value.trim()})).filter((s) => s.title);
      if (!bias.value && !levels.value.trim() && !scenarios.length) { message.textContent = 'Write at least a bias, a level or one scenario.'; return; }
      save({bias: bias.value, levels: levels.value, news: news.value, scenarios}, 'Plan saved. Now wait for it.', button_, message);
    }}, h('h2', 'Write the plan'), h('p.quiet', 'Two minutes now saves a bad trade later.'), h('div.grid.two', field('Daily bias', bias), field('News', news)), field('Levels that matter', levels),
    h('div', h('h3', 'Trades I will take'), h('p.quiet', 'If it isn’t on this list, you don’t take it.'), rows, button('Add another', () => rows.append(scenarioRow()), 'link')), message, h('div.actions', button_));
  };

  const review = () => {
    const perfect = area(d.perfect), actual = area(d.actual), gap = area(d.gap), stayed = input('checkbox', 'on', {checked: d.stayed_out}), message = h('p.bad', {role: 'alert'}), button_ = h('button.btn', {type: 'submit'}, 'Save the review');
    return h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: (event) => {
      event.preventDefault();
      save({perfect: perfect.value, actual: actual.value, gap: gap.value, stayed_out: stayed.checked}, stayed.checked && !trades.length ? 'Saved. Staying out is a decision too.' : 'Review saved. Well done for looking at it.', button_, message);
    }}, h('h2', d.reviewed ? 'The review' : 'Review the day'), field('If I had traded perfectly, what would today have looked like?', perfect), field('What did I actually do?', actual), field('What is the gap between the two?', gap),
    trades.length ? null : h('label.tick', stayed, h('span', 'I stayed out on purpose')), message, h('div.actions', button_));
  };

  const plan = h('div', d.planned ? planView(d, () => plan.replaceChildren(planForm())) : isToday || date > now ? planForm() : null);
  const reminder = reminders.length ? reminders[Math.floor(Date.parse(date) / 864e5) % reminders.length] : null;
  const list = trades.length ? h('section', h('h2', isToday ? 'Today’s trades' : 'Trades'), h('ul.trades', trades.map((t) => h('li', h('a', {href: `#/trade/${t.id}`},
    h('span', h('b', `${side(t.dir)} ${t.pair}`), ` at ${t.entry}`), h('span', {class: tone(t.r)}, t.r === null ? 'Open' : `${fmt.r(t.r)}, ${maybe(t.pnl, fmt.usd)}`)),
  store.breaks.get(t.id).map((b) => h('small.bad', b.text)))))) : null;

  if (isToday) {
    page.append(h('header.hero', {class: status.state}, h('p', greeting()), h('h1', status.title), h('p.lead', status.text),
      h('div.actions', status.state === 'done' ? h('a.btn', {href: '#review'  , onclick: (e) => { e.preventDefault(); page.querySelector('#review').scrollIntoView({behavior: 'smooth'}); }}, 'Write the review') : status.state === 'plan' ? null : button('Log a trade', () => go('#/trade/new'), 'btn'),
        status.state === 'done' ? button('Log a trade anyway', () => go('#/trade/new'), 'link') : null,
        status.left !== null && status.state !== 'done' ? h('p.left', h('b', fmt.cash(status.left)), ' left to lose today') : null)));
    if (!store.settings.welcomed && !store.trades.length) page.append(h('section.sheet', h('h2', 'Start with your rules'), h('p', 'The journal checks every trade against limits you choose, and tells you when to stop.'), h('div.actions', button('Set my rules', () => go('#/rules'), 'btn'))));
    page.append(beads(date) || '');
  } else page.append(h('header.title', h('div', h('h1', longDay(date)), h('p.quiet', date.slice(0, 4))), h('div.actions', h('a.btn2', {href: `#/day/${addDays(date, -1)}`}, 'Day before'), h('a.btn2', {href: addDays(date, 1) === now ? '#/today' : `#/day/${addDays(date, 1)}`}, 'Day after'))));
  page.append(list || '', plan);
  if (isToday && status.state === 'clear') page.append(checkBeforeTrade(status.left));
  if (date <= now) { const r = h('div', {id: 'review'}, review()); page.append(r); }
  if (isToday && reminder) page.append(h('blockquote', reminder));
  return page;
}
