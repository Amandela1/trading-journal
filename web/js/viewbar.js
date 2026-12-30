// The row above the dashboard, trades, journal and insights: which trades, and what they are counted in.
import {accounts, balance, choose, chosen, realAccounts, saveLook, saveSettings, setPrivacy, store, TESTS} from './store.js';
import {attempt, button, field, go, h, input, numberIn, privacy, redraw, select, toast} from './ui.js';

/** Asks what an account held before its first trade. Percent and the balance card need it. */
export function askBalance() {
  const account = chosen();
  if (account === TESTS) { toast('Each backtest has its own starting balance. Open it to see its percent.'); return; }
  if (!account) { toast('Give each account a starting balance first.'); go('#/settings/accounts'); return; }
  const amount = input('number', account.balance, {required: true, placeholder: '1000'}), message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Save the balance');
  const box = h('dialog', h('h2', `Starting balance of ${account.name}`), h('p.quiet', 'What the account held before the first trade in this journal.'), h('form.stack', {onsubmit: async (event) => {
    event.preventDefault();
    if (!numberIn(amount)) { message.textContent = 'Type an amount above zero.'; return; }
    if (await attempt(save, message, async () => { await saveSettings({accounts: store.settings.accounts.map((a) => a.id === account.id ? {...a, balance: numberIn(amount)} : a)}); return true; })) { box.close(); redraw(); }
  }}, field('Amount ($)', amount), message, h('div.actions', save, button('Not now', () => box.close()))));
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}

export function viewBar({range = true, side = true} = {}) {
  const {filter, settings} = store, pairs = [...new Set(store.results.map((t) => t.pair))].sort();
  if (filter.pair && !pairs.includes(filter.pair)) filter.pair = '';
  const pick = (id, label, options, value, change) => { const node = select(options, value, {id, 'aria-label': label, onchange: () => { if (change(node.value) !== false) redraw(id); }}); return node; };
  const date = (key, label) => input('date', filter[key], {id: `view-${key}`, 'aria-label': label, onchange: (event) => { filter[key] = event.target.value; redraw(`view-${key}`); }});
  const list = accounts();
  return h('div.viewbar', {role: 'group', 'aria-label': 'What to show'},
    list.length > 1 ? pick('view-account', 'Account', [...(realAccounts().length === 1 ? [] : [['all', list.some((x) => x.kind === 'backtest') ? 'All except backtests' : 'All accounts']]), ...list.map((a) => [a.id, a.name])], chosen()?.id || 'all', choose) : null,
    range ? pick('view-range', 'Period', [['', 'All time'], ['week', 'This week'], ['month', 'This month'], ['last', 'Last month'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['year', 'This year'], ['custom', 'Choose dates']], filter.range, (v) => { filter.range = v; }) : null,
    range && filter.range === 'custom' ? [date('from', 'From'), date('to', 'To')] : null,
    pairs.length > 1 ? pick('view-pair', 'Pair', [['', 'All pairs'], ...pairs], filter.pair, (v) => { filter.pair = v; }) : null,
    side ? pick('view-side', 'Side', [['', 'Buys and sells'], ['BUY', 'Buys'], ['SELL', 'Sells']], filter.dir, (v) => { filter.dir = v; }) : null,
    pick('view-unit', 'Count results in', [['usd', 'In dollars'], ['pct', 'In percent'], ['r', 'In R'], ['pips', 'In pips']], settings.dashboard.unit === 'pct' && !balance() ? 'usd' : settings.dashboard.unit, (v) => {
      saveLook({unit: v});
      if (v === 'pct' && !balance()) { redraw(); askBalance(); return false; }
      return true;
    }),
    h('button.btn2', {type: 'button', id: 'view-privacy', 'aria-pressed': String(privacy.on), onclick: () => { setPrivacy(!privacy.on); redraw('view-privacy'); }}, privacy.on ? 'Show amounts' : 'Hide amounts'));
}
