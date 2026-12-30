import {api} from './api.js';
import {withResults} from './calc.js';
import {judge} from './rules.js';

export const store = {ready: false, email: '', name: '', role: 'member', has_recovery: true, settings: null, trades: [], days: new Map(), weeks: new Map(), results: [], breaks: new Map(), dayStats: new Map()};

export const now = () => new Date().toLocaleString('sv-SE', {timeZone: store.settings.timezone});
export const today = () => now().slice(0, 10);
const plannedDays = () => new Set([...store.days.values()].filter((d) => d.planned).map((d) => d.date));

export function derive() {
  store.results = withResults(store.trades);
  const {breaks, days} = judge(store.results, store.settings.rules, plannedDays());
  store.breaks = breaks;
  store.dayStats = days;
}

/** Which rules a trade would break if it were saved as it stands in the form. */
export function check(draft) {
  const id = draft.id || 'draft', results = withResults([...store.trades.filter((t) => t.id !== id), {...draft, id}]);
  return judge(results, store.settings.rules, plannedDays()).breaks.get(id);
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
export async function saveDay(date, fields) {
  store.days.set(date, await api('PUT', `/days/${date}`, {...fields, version: store.days.get(date)?.version}));
  derive();
}
export async function saveWeek(monday, fields) {
  store.weeks.set(monday, await api('PUT', `/weeks/${monday}`, {...fields, version: store.weeks.get(monday)?.version}));
}
export async function saveTrade(trade, current) {
  const saved = current ? await api('PUT', `/trades/${current.id}`, {...trade, version: current.version}) : await api('POST', '/trades', trade);
  store.trades = [...store.trades.filter((t) => t.id !== saved.id), saved];
  derive();
  return saved;
}
export async function deleteTrade(id) {
  await api('DELETE', `/trades/${id}`);
  store.trades = store.trades.filter((t) => t.id !== id);
  derive();
}
export async function restoreTrade(id) {
  const trade = await api('POST', `/trades/${id}/restore`);
  store.trades = [...store.trades.filter((t) => t.id !== id), trade];
  derive();
}
