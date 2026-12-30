import {deletePage, savePage, store} from '../store.js';
import {area, attempt, button, day, field, go, h, input, toast, unsaved} from '../ui.js';

const STARTS = {
  'Monthly review': 'What made me money this month?\n\n\nWhat cost me money?\n\n\nWhich rule did I break most, and what was going on?\n\n\nOne thing to do more of:\n\nOne thing to stop:\n',
  'Study of a setup': 'When it appears:\n\nWhat must be true before I enter:\n\nWhere the stop goes:\n\nWhere I take profit:\n\nWhen it fails:\n\nExamples:\n',
  'Study of a market': 'Pair:\n\nWhen it moves most:\n\nHow far it usually goes in a day:\n\nWhat moves it:\n\nWhat I keep getting wrong here:\n',
};

function editor(id) {
  const current = id === 'new' ? null : store.notebook.find((p) => p.id === id);
  if (id !== 'new' && !current) return h('div.page', h('h1', 'That page is no longer here'), h('a', {href: '#/notebook'}, 'See all pages'));
  const title = input('text', current?.title, {maxLength: 120, required: true, placeholder: 'Monthly review, December'}), body = area(current?.body, {rows: 18, maxLength: 50_000}), pinned = input('checkbox', 'on', {checked: Boolean(current?.pinned)});
  const message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Save the page');
  const starts = current ? null : h('div', h('h3', 'Start from'), h('div.actions', Object.entries(STARTS).map(([name, text]) => button(name, () => { if (body.value.trim() && !confirm('Replace what you wrote?')) return; title.value ||= name; body.value = text; unsaved.dirty = true; body.focus(); }, 'btn2.small'))));
  const remove = current ? button('Delete the page', async (event) => {
    if (!confirm('Delete this page? This can’t be undone.')) return;
    if (await attempt(event.target, message, async () => { await deletePage(current.id); return true; })) { unsaved.dirty = false; go('#/notebook'); toast('Page deleted.'); }
  }, 'btn2.bad') : null;
  return h('div.page', h('header.title', h('h1', current ? 'Notebook' : 'New page'), h('a.btn2', {href: '#/notebook'}, 'All pages')), h('form.sheet.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: async (event) => {
    event.preventDefault();
    if (!title.value.trim()) { message.textContent = 'Give the page a title.'; title.focus(); return; }
    if (await attempt(save, message, () => savePage({title: title.value, body: body.value, pinned: pinned.checked}, current))) { unsaved.dirty = false; go('#/notebook'); toast('Page saved.'); }
  }}, field('Title', title), starts, field('Your notes', body), h('label.tick', pinned, h('span', 'Keep it at the top of the list')), message, h('div.actions', save, remove)));
}

export function notebookPage(id) {
  if (id) return editor(id);
  const search = input('search', '', {placeholder: 'Search your notes', 'aria-label': 'Search notes'}), list = h('ul.notes');
  const draw = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), pages = store.notebook.toSorted((a, b) => b.pinned - a.pinned || b.updated_at.localeCompare(a.updated_at)).filter((p) => words.every((w) => `${p.title} ${p.body}`.toLowerCase().includes(w)));
    list.replaceChildren(...(pages.length ? pages.map((p) => h('li', h('a.sheet', {href: `#/notebook/${p.id}`}, h('h2', p.title), h('p.lesson', p.body.trim() || 'Empty page'), h('small', `${p.pinned ? 'Kept at the top, ' : ''}${day(p.updated_at.slice(0, 10))}`)))) : [h('li.quiet', 'No page has those words.')]));
  };
  search.addEventListener('input', draw);
  draw();
  return h('div.page', h('header.title', h('div', h('h1', 'Notebook'), h('p.quiet', 'For thoughts that belong to no single trade')), button('New page', () => go('#/notebook/new'), 'btn')),
    store.notebook.length ? [h('div.filters', search), list] : h('section.sheet', h('h2', 'Nothing written yet'), h('p', 'Studies, monthly reviews, things you noticed. Start with a blank page or a ready set of questions.')));
}
