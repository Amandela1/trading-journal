import {api} from '../api.js';
import {recoveryCode} from '../entry.js';
import {pairBox} from '../pairbox.js';
import {choose, homeOf, load, restoreTrade, saveSettings, store} from '../store.js';
import {area, attempt, button, day, field, h, input, linesIn, numberIn, plural, select, side, toast, unsaved} from '../ui.js';

const block = (title, note, ...children) => h('section.sheet.stack', h('div', h('h2', title), note ? h('p.quiet', note) : null), children);
export const applyTheme = (theme) => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('theme', theme); } catch { /* private window */ } };

function form(children, label, action, done) {
  const message = h('p.bad', {role: 'alert'}), save = h('button.btn2', {type: 'submit'}, label);
  return h('form.stack', {onsubmit: async (event) => {
    event.preventDefault();
    if (await attempt(save, message, async () => { await action(); return true; })) { unsaved.dirty = false; if (done) toast(done); }
  }}, children, message, h('div.actions', save));
}

function signups() {
  const box = h('div.stack', h('p.quiet', 'Loading…'));
  const draw = (site) => {
    const message = h('p.bad', {role: 'alert'}), change = (body) => attempt(mode, message, async () => draw(await api('PUT', '/site', body)));
    const mode = select([['invite', 'People with my invite code'], ['open', 'Anyone with the link'], ['closed', 'Nobody']], site.signup, {onchange: () => change({signup: mode.value})});
    box.replaceChildren(...[h('p', plural(site.users, 'account'), ' so far. Everyone sees only their own trades.'), field('Who can sign up?', mode),
      site.signup === 'invite' ? h('div.code', h('b', site.invite_code), button('Copy', () => navigator.clipboard.writeText(site.invite_code).then(() => toast('Invite code copied.'))), button('Make a new code', () => change({signup: 'invite', new_code: true}))) : null,
      site.signup === 'open' ? h('p.note', 'Anyone who finds this address can make an account and use your storage. Switch back if you see names you don’t know.') : null, message].filter(Boolean));
  };
  api('GET', '/site').then(draw, (error) => box.replaceChildren(h('p.bad', error.message)));
  return block('Sign-up', 'Only you can see this', box);
}

function deleted() {
  const box = h('div', h('p.quiet', 'Loading…'));
  api('GET', '/trades?deleted=true').then((trades) => box.replaceChildren(...(trades.length ? trades.map((t) => {
    const row = h('p.row', `${day(t.date)}, ${side(t.dir)} ${t.pair} at ${t.entry}`, button('Put back', () => restoreTrade(t.id).then(() => { row.remove(); toast('Trade put back.'); }, (error) => toast(error.message))));
    return row;
  }) : [h('p.quiet', 'Nothing deleted in the last 30 days.')])), (error) => box.replaceChildren(h('p.bad', error.message)));
  return box;
}

const KINDS = {real: 'Real money', demo: 'Demo', challenge: 'Prop firm challenge', backtest: 'Backtest'};

/** Real, demo, challenge and backtest accounts. One that holds trades can't be removed. */
function accounts() {
  const list = store.settings.accounts.map((a) => ({...a})), box = h('div.stack'), message = h('p.bad', {role: 'alert'}), save = h('button.btn2', {type: 'submit'}, 'Save accounts');
  const draw = () => box.replaceChildren(...list.map((a, i) => {
    const used = store.trades.filter((t) => homeOf(t).id === a.id).length, set = (key) => (event) => { a[key] = event.target.value === '' ? null : Number(event.target.value); };
    const name = input('text', a.name, {maxLength: 60, required: true, oninput: () => { a.name = name.value; }}), kind = select(Object.entries(KINDS), a.kind, {onchange: () => { a.kind = kind.value; draw(); }}), number = (key, label, hint) => field(label, input('number', a[key], {oninput: set(key)}), hint);
    return h('fieldset', h('legend', a.name || 'New account'), h('div.grid', field('Name', name), field('Kind', kind), number('balance', 'Starting balance ($)'), a.kind === 'challenge' ? [number('target', 'Profit target (%)'), number('daily_loss', 'Most lost in a day (%)'), number('total_loss', 'Most lost in all (%)'), field('Trading days needed', input('number', a.min_days, {step: '1', inputMode: 'numeric', oninput: set('min_days')}))] : null),
      a.kind === 'backtest' ? h('p.quiet', 'Trades here stay out of your real results, your calendar and your daily rules.') : null,
      used ? h('p.quiet', `${plural(used, 'trade')} in it`) : list.length > 1 ? button('Remove this account', () => { list.splice(i, 1); unsaved.dirty = true; draw(); }, 'link') : null);
  }));
  draw();
  return h('section.sheet.stack', {id: 'accounts'}, h('div', h('h2', 'Trading accounts'), h('p.quiet', 'Keep real money, demo, prop firm challenges and backtests apart')), h('form.stack', {oninput: () => { unsaved.dirty = true; }, onsubmit: async (event) => {
    event.preventDefault();
    if (list.some((a) => !a.name.trim())) { message.textContent = 'Give every account a name.'; return; }
    const clean = list.map((a) => a.kind === 'challenge' ? a : {...a, target: null, daily_loss: null, total_loss: null, min_days: null});
    if (await attempt(save, message, async () => { await saveSettings({accounts: clean}); return true; })) { unsaved.dirty = false; if (!clean.some((a) => a.id === store.account)) choose('all'); toast('Accounts saved.'); }
  }}, box, message, h('div.actions', save, button('Add an account', () => { list.push({id: `a${Date.now().toString(36)}`, name: '', kind: 'demo', balance: null, target: null, daily_loss: null, total_loss: null, min_days: null}); unsaved.dirty = true; draw(); box.lastElementChild.querySelector('input').focus(); }))));
}

export function settingsPage(part) {
  if (part) requestAnimationFrame(() => document.getElementById(part)?.scrollIntoView());
  const s = store.settings, name = input('text', store.name, {maxLength: 60, autocomplete: 'given-name'}), zone = select(Intl.supportedValuesOf('timeZone').concat(s.timezone).filter((z, i, all) => all.indexOf(z) === i).sort(), s.timezone);
  const theme = select([['system', 'Same as my device'], ['light', 'Light'], ['dark', 'Dark']], s.theme, {onchange: () => applyTheme(theme.value)}), pair = pairBox(s.pair), lots = input('number', s.lots);
  const checklist = area(s.checklist.join('\n'), {rows: 6}), tags = area(s.tags.join('\n'), {rows: 6});
  const old = input('password', '', {autocomplete: 'current-password', required: true}), next = input('password', '', {autocomplete: 'new-password', required: true, minLength: 12, maxLength: 200});
  const confirmRecovery = input('password', '', {autocomplete: 'current-password', required: true}), confirmDelete = input('password', '', {autocomplete: 'current-password', required: true});
  const status = h('p', {role: 'status'}), file = h('input', {type: 'file', accept: '.zip,.csv', onchange: async () => {
    if (!file.files[0]) return;
    status.textContent = 'Loading your backup…'; file.disabled = true;
    try {
      const {added, skipped, notes} = await api('POST', '/backup', file.files[0]);
      status.textContent = added + skipped + notes === 0 ? 'That backup is empty. Choose a different file.' : `${plural(added, 'trade')} added${notes ? `, and ${notes} ${notes === 1 ? 'note' : 'plans, reviews and notes'}` : ''}.${skipped ? ` ${skipped} already here, left as they were.` : ''}`;
      await load();
    } catch (error) { status.textContent = error.message; }
    file.value = ''; file.disabled = false;
  }});
  const guard = (node) => { node.addEventListener('input', () => { unsaved.dirty = true; }); return node; };
  return h('div.page', h('header.title', h('div', h('h1', 'Settings'), h('p.quiet', store.email))),
    block('You', null, guard(form(h('div.grid.two', field('Your name', name), field('Time zone', zone), field('Look', theme), field('Pair you trade most', pair, 'New trades start with it. You can change it on each trade'), field('Usual lots', lots)), 'Save', async () => {
      if (name.value.trim() !== store.name) { await api('PUT', '/name', {name: name.value.trim()}); store.name = name.value.trim(); }
      await saveSettings({timezone: zone.value, theme: theme.value, pair: pair.value, lots: numberIn(lots)});
    }, 'Saved.'))),
    accounts(),
    block('Lists', 'One on each line', guard(form([field('Checklist before every trade', checklist), field('Mistakes you can tick on a trade', tags)], 'Save lists', () => saveSettings({checklist: linesIn(checklist), tags: linesIn(tags)}), 'Lists saved.'))),
    block('Backup', 'The ZIP holds every trade, screenshot, plan, review and notebook page, plus a table that opens in Excel. Download one every week.', h('div.actions', h('a.btn', {href: '/api/backup', download: ''}, 'Download a backup')), field('Load a backup (ZIP or CSV)', file), status),
    store.role === 'owner' ? signups() : null,
    block('Recently deleted', null, deleted()),
    block('Password', null, form([field('Current password', old), field('New password, 12 characters or more', next)], 'Change password', async () => { await api('POST', '/password', {current: old.value, new: next.value}); old.value = ''; next.value = ''; }, 'Password changed. Your other devices are logged out.')),
    block('Recovery code', store.has_recovery ? 'You have one. Making a new code cancels the old one.' : 'You have none yet. Without it, a forgotten password can lock you out.', form(field('Your password', confirmRecovery), 'Make a recovery code', async () => { const {recovery_code: code} = await api('POST', '/recovery-code', {password: confirmRecovery.value}); confirmRecovery.value = ''; store.has_recovery = true; recoveryCode(code); })),
    block('This device', null, h('div.actions', button('Log out', () => api('POST', '/logout').then(() => { unsaved.dirty = false; location.reload(); }, (error) => toast(error.message))))),
    store.role === 'owner' ? null : block('Close your account', 'This removes your trades, screenshots, plans, reviews and notes for good. Download a backup first.', form(field('Your password', confirmDelete), 'Delete my account', async () => { if (!confirm('Delete your account and everything in it? This can’t be undone.')) return; await api('POST', '/account/delete', {password: confirmDelete.value}); unsaved.dirty = false; location.reload(); })));
}
