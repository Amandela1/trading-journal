import {api} from './api.js';
import {withResults} from './calc.js';
import {judge} from './rules.js';
import {addDays, mondayOf, privacy, toast, unitFor} from './ui.js';

export const store = {
  ready: false, email: '', name: '', role: 'member', has_recovery: true, has_feed: false, settings: null, trades: [], days: new Map(), weeks: new Map(), notebook: [], backtests: [],
  all: [],       // every trade of every account
  real: [],      // every trade except backtests, in order: what the daily rules look at
  results: [],   // the trades of the chosen account
  breaks: new Map(), dayStats: new Map(), account: 'all',
  filter: {range: '', from: '', to: '', pair: '', dir: ''},
};

const kept = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private window */ } };
privacy.on = kept('privacy', '') === 'on';
store.account = kept('account', 'all');

export const now = () => new Date().toLocaleString('sv-SE', {timeZone: store.settings.timezone});
export const today = () => now().slice(0, 10);
export function greeting() {
  const hour = Number(now().slice(11, 13)), hello = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return store.name ? `${hello}, ${store.name.split(' ')[0]}.` : `${hello}.`;
}

const plannedDays = () => new Set([...store.days.values()].filter((d) => d.planned).map((d) => d.date));
/** Every trade taken in a backtest lives here. It is never one of the accounts in the settings, so saving those can't lose it. */
export const TESTS = {id: 'backtest', name: 'Backtests', kind: 'backtest', balance: null};
const practised = (t) => Boolean(t.backtest) || t.account === TESTS.id;
export const accounts = () => store.backtests.length || store.trades.some(practised) ? [...store.settings.accounts, TESTS] : store.settings.accounts;
export const realAccounts = () => store.settings.accounts.filter((a) => a.kind !== 'backtest');
export const accountOf = (id) => accounts().find((a) => a.id === id) || store.settings.accounts[0];
/** The account a trade counts in. A practice trade can never count as a real one. */
export const homeOf = (t) => practised(t) ? TESTS : accountOf(t.account);
/** The chosen account, or null when several real ones are shown together. */
export const chosen = () => {
  const real = realAccounts();
  return accounts().find((a) => a.id === store.account) || (real.length === 1 ? real[0] : accounts().length === 1 ? accounts()[0] : null);
};
export const isBacktest = () => chosen()?.kind === 'backtest';
// Backtests can hold many trades on one day, so the limits for a real day do not apply to them.
const backtestRules = () => ({...store.settings.rules, max_risk: null, max_daily_loss: null, stop_wins: null, stop_losses: null, stop_breakevens: null, plan_from: null});

export function derive() {
  const trades = store.trades.map((t) => ({...t, account: homeOf(t).id})), tests = accounts().filter((a) => a.kind === 'backtest').map((a) => a.id);
  store.real = withResults(trades.filter((t) => !tests.includes(t.account)));
  const {breaks, days} = judge(store.real, store.settings.rules, plannedDays());
  store.breaks = breaks;
  store.dayStats = days;
  const account = chosen();
  store.results = !account ? store.real : account.kind === 'backtest' ? withResults(trades.filter((t) => t.account === account.id)) : store.real.filter((t) => t.account === account.id);
  store.all = [...store.real];
  for (const id of tests) {
    const results = withResults(trades.filter((t) => t.account === id));
    store.all.push(...results);
    for (const [key, found] of judge(results, backtestRules()).breaks) store.breaks.set(key, found);
  }
}

/** Which rules a trade would break if it were saved as it stands in the form. */
export function check(draft) {
  const id = draft.id || 'draft', account = homeOf(draft), test = account.kind === 'backtest';
  const others = store.trades.filter((t) => t.id !== id && (test ? homeOf(t).id === account.id : homeOf(t).kind !== 'backtest'));
  return judge(withResults([...others, {...draft, id}]), test ? backtestRules() : store.settings.rules, plannedDays()).breaks.get(id);
}

/** The starting balance of what is shown. Null until every account in it has one. */
export function balance() {
  const shown = chosen() ? [chosen()] : realAccounts();
  return shown.every((a) => a.balance) ? shown.reduce((s, a) => s + a.balance, 0) : null;
}
export const unit = () => unitFor(store.settings.dashboard.unit, balance());

export function choose(account) { store.account = account; keep('account', account); derive(); }
export function setPrivacy(on) { privacy.on = on; keep('privacy', on ? 'on' : ''); }

/** First and last day of a period. An empty text means no limit. */
export function period({range, from, to}) {
  const date = today(), month = `${date.slice(0, 7)}-01`;
  const ranges = {
    week: [mondayOf(date), ''], month: [month, ''], last: [`${addDays(month, -1).slice(0, 7)}-01`, addDays(month, -1)], year: [`${date.slice(0, 4)}-01-01`, ''],
    30: [addDays(date, -29), ''], 90: [addDays(date, -89), ''], custom: [from, to],
  };
  return ranges[range] || ['', ''];
}

/** The chosen account's trades, narrowed by the filters. `dates: false` leaves the period out. */
export function filtered({dates = true} = {}) {
  const [from, to] = dates ? period(store.filter) : ['', ''], {pair, dir} = store.filter;
  return store.results.filter((t) => (!from || t.date >= from) && (!to || t.date <= to) && (!pair || t.pair === pair) && (!dir || t.dir === dir));
}

export async function load() {
  const {trades, days, weeks, ...rest} = await api('GET', '/journal');
  Object.assign(store, rest, {trades, days: new Map(days.map((d) => [d.date, d])), weeks: new Map(weeks.map((w) => [w.monday, w])), ready: true});
  derive();
}

export async function saveSettings(changes) {
  store.settings = await api('PUT', '/settings', {...store.settings, ...changes});
  derive();
}
/** Changes how things look at once and saves in the background. */
export function saveLook(changes) {
  store.settings = {...store.settings, dashboard: {...store.settings.dashboard, ...changes}};
  api('PUT', '/settings', store.settings).catch((error) => { if (error.status !== 401) toast(`That choice wasn’t saved. ${error.message}`); });
}
export async function saveDay(date, fields) {
  store.days.set(date, await api('PUT', `/days/${date}`, {...fields, version: store.days.get(date)?.version}));
  derive();
}
export async function saveWeek(monday, fields) {
  store.weeks.set(monday, await api('PUT', `/weeks/${monday}`, {...fields, version: store.weeks.get(monday)?.version}));
}
export async function savePage(fields, current) {
  const saved = current ? await api('PUT', `/notebook/${current.id}`, {...fields, version: current.version}) : await api('POST', '/notebook', fields);
  store.notebook = [saved, ...store.notebook.filter((p) => p.id !== saved.id)];
  return saved;
}
export async function deletePage(id) {
  await api('DELETE', `/notebook/${id}`);
  store.notebook = store.notebook.filter((p) => p.id !== id);
}
const put = (trades) => { const ids = new Set(trades.map((t) => t.id)); store.trades = [...store.trades.filter((t) => !ids.has(t.id)), ...trades]; derive(); };
export async function saveTrade(trade, current) {
  const saved = current ? await api('PUT', `/trades/${current.id}`, {...trade, version: current.version}) : await api('POST', '/trades', trade);
  put([saved]);
  return saved;
}
/** Sends trades from a broker's file in parts. What was sent before an error stays, and sending it again adds nothing twice. */
export async function importTrades(trades, progress) {
  const total = {added: 0, closed: 0, skipped: 0};
  for (let i = 0; i < trades.length; i += 200) {
    const {trades: saved, ...count} = await api('POST', '/trades/import', {trades: trades.slice(i, i + 200)});
    for (const key of Object.keys(total)) total[key] += count[key];
    put(saved);
    progress(Math.min(i + 200, trades.length));
  }
  return total;
}
export async function deleteTrade(id) {
  await api('DELETE', `/trades/${id}`);
  store.trades = store.trades.filter((t) => t.id !== id);
  derive();
}
export async function startBacktest(fields) {
  const made = await api('POST', '/backtests', fields);
  store.backtests = [made, ...store.backtests];
  derive();
  return made;
}
/** Saves how far a backtest got, together with the trade that closed on the way. */
export async function saveBacktest(id, step) {
  const {backtest, trade} = await api('PUT', `/backtests/${id}`, step);
  store.backtests = [backtest, ...store.backtests.filter((b) => b.id !== id)];
  if (trade) put([trade]);
  return {backtest, trade};
}
export async function deleteBacktest(id) {
  await api('DELETE', `/backtests/${id}`);
  store.backtests = store.backtests.filter((b) => b.id !== id);
  store.trades = store.trades.filter((t) => t.backtest !== id);
  derive();
}
export async function restoreTrade(id) { put([await api('POST', `/trades/${id}/restore`)]); }
