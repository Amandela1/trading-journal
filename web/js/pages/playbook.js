import {breakdown} from '../calc.js';
import {saveSettings, store, unit} from '../store.js';
import {area, attempt, button, field, h, input, linesIn, plural, toast, tone, unsaved} from '../ui.js';

export function playbookPage(editing = null) {
  const page = h('div.page'), {setups} = store.settings, u = unit(), results = new Map(breakdown(store.results, 'setup', u.value).map((g) => [g.name, g])), show = (i) => { if (unsaved.mayLeave()) page.replaceWith(playbookPage(i)); };
  const form = (index) => {
    const old = setups[index] || {name: '', notes: '', steps: []}, name = input('text', old.name, {maxLength: 60, required: true, placeholder: 'Sweep and break of structure'}), notes = area(old.notes, {maxLength: 2000}), steps = area(old.steps.join('\n'), {rows: 6});
    const message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Save setup');
    const store_ = (list, done) => attempt(save, message, async () => { await saveSettings({setups: list}); unsaved.dirty = false; toast(done); page.replaceWith(playbookPage()); });
    return h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: (event) => {
      event.preventDefault();
      const next = {name: name.value.trim(), notes: notes.value, steps: linesIn(steps)};
      if (!next.name || setups.some((s, i) => s.name === next.name && i !== index)) { message.textContent = next.name ? 'You already have a setup with that name.' : 'Give the setup a name.'; return; }
      store_(index < setups.length ? setups.map((s, i) => i === index ? next : s) : [...setups, next], 'Setup saved.');
    }}, h('h2', index < setups.length ? 'Change the setup' : 'New setup'), field('Name', name, index < setups.length ? 'Trades already logged keep the old name.' : null), field('When does it work?', notes), field('What must be true before you enter? One on each line.', steps, 'These become the checklist on Today.'), message,
    h('div.actions', save, button('Close', () => show(null)), index < setups.length ? button('Remove setup', () => store_(setups.filter((_, i) => i !== index), 'Setup removed.'), 'btn2.bad') : null));
  };
  page.append(h('header.title', h('div', h('h1', 'Playbook'), h('p.quiet', 'The trades you are good at, written down')), h('div.actions', editing === null ? button('Add a setup', () => show(setups.length), 'btn') : null)));
  if (editing !== null) page.append(form(editing));
  if (!setups.length && editing === null) page.append(h('section.sheet', h('h2', 'Start with your best trade'), h('p', 'Name the setup you trust most and list what must be true before you enter. The journal then shows how it really performs.')));
  page.append(h('div.setups', setups.map((s, i) => {
    const g = results.get(s.name);
    return h('article.sheet', h('div.head', h('h2', s.name), button('Change', () => show(i))), g ? h('p', h('b', {class: tone(g.total)}, u.show(g.total)), ` over ${plural(g.n, 'trade')}, ${g.winRate}% won, ${u.show(g.avg)} each`) : h('p.quiet', 'No trades with this setup yet.'), s.notes ? h('p.words', s.notes) : null, s.steps.length ? h('ul.steps', s.steps.map((x) => h('li', x))) : null);
  })));
  return page;
}
