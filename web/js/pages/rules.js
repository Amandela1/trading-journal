import {saveSettings, store, today} from '../store.js';
import {area, attempt, button, day, field, fmt, h, input, linesIn, numberIn, toast, unsaved} from '../ui.js';

const count = (n, one, many) => n === 1 ? `One ${one}, and you get off the charts.` : `${{2: 'Two', 3: 'Three', 4: 'Four'}[n] || n} ${many}, and you get off the charts.`;

function read(rules, own, warnings, reminders) {
  const limits = [
    rules.max_risk && `Risk ${fmt.cash(rules.max_risk).replace('.00', '')} at most on a trade.`, rules.max_daily_loss && `Lose ${fmt.cash(rules.max_daily_loss).replace('.00', '')} at most in a day. Hit it, and you’re done.`,
    rules.stop_wins && count(rules.stop_wins, 'win', 'wins'), rules.stop_losses && count(rules.stop_losses, 'loss', 'losses'), rules.stop_breakevens && count(rules.stop_breakevens, 'break-even', 'break-evens'),
    rules.min_rr && `Plan at least ${rules.min_rr}R on every trade.`, rules.plan_from && `Write the plan before you trade. Checked since ${day(rules.plan_from)}.`,
  ].filter(Boolean);
  const part = (title, note, list, cls) => list.length ? h('section', {class: cls}, h('h2', title), note ? h('p.quiet', note) : null, h('ul.rules', list.map((x) => h('li', x)))) : null;
  return [part('Checked for you', 'The journal watches these on every trade', limits, 'checked'), part('Your word', 'Only you can keep these', own), part('What an excuse sounds like', 'If you hear one of these in your head, step away', warnings, 'excuses'), part('Remember', 'One of these shows on Today each day', reminders)];
}

export function rulesPage(edit = false) {
  const page = h('div.page'), s = store.settings, r = s.rules, show = (value) => { if (unsaved.mayLeave()) page.replaceWith(rulesPage(value)); };
  const some = Object.entries(r).some(([k, v]) => k !== 'goal_days' && v) || s.own_rules.length;
  page.append(h('header.title', h('div', h('h1', 'My rules'), h('p.quiet', 'What you promised yourself before the market opened')), h('div.actions', !edit && some ? button('Change my rules', () => show(true)) : null)));
  if (!edit && some) { page.append(...read(r, s.own_rules, s.warnings, s.reminders).filter(Boolean)); return page; }
  const n = {max_risk: 'Most I risk on a trade ($)', max_daily_loss: 'Most I lose in a day ($)', stop_wins: 'Stop after this many wins', stop_losses: 'Stop after this many losses', stop_breakevens: 'Stop after this many break-evens', min_rr: 'Smallest planned reward (R)', goal_days: 'Clean days to aim for'};
  const boxes = Object.fromEntries(Object.keys(n).map((k) => [k, input('number', r[k], k.startsWith('stop') || k === 'goal_days' ? {step: '1', inputMode: 'numeric'} : {})]));
  const plan = input('checkbox', 'on', {checked: Boolean(r.plan_from)}), own = area(s.own_rules.join('\n'), {rows: 5}), warnings = area(s.warnings.join('\n'), {rows: 5}), reminders = area(s.reminders.join('\n'), {rows: 5});
  const message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Save my rules');
  page.append(h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: async (event) => {
    event.preventDefault();
    const rules = Object.fromEntries(Object.keys(n).map((k) => [k, numberIn(boxes[k])]));
    rules.goal_days ??= 60;
    rules.plan_from = plan.checked ? r.plan_from || today() : null;
    if (await attempt(save, message, async () => { await saveSettings({rules, own_rules: linesIn(own), warnings: linesIn(warnings), reminders: linesIn(reminders), welcomed: true}); return true; })) { unsaved.dirty = false; toast('Rules saved. Every trade is checked against them.'); page.replaceWith(rulesPage()); }
  }}, h('h2', 'Limits the journal checks'), h('p.quiet', 'Leave a box empty to turn that rule off.'), h('div.grid.two', Object.keys(n).map((k) => field(n[k], boxes[k]))), h('label.tick', plan, h('span', 'Trading without a written plan breaks a rule, from today on')),
  field('Rules only I can keep. One on each line.', own), field('What my excuses sound like. One on each line.', warnings, 'Shown when a trade is about to break a rule.'), field('Reminders. One on each line.', reminders), message, h('div.actions', save, some ? button('Close', () => show(false)) : null)));
  return page;
}
