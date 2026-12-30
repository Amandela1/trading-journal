// Turns the rows of a broker's file into trades. No page code here, so it can be tested on its own.
import {pipSize} from './markets.js';

/** Reads CSV text, whatever separates the columns. */
export function readCsv(text) {
  const clean = text.replace(/^\uFEFF/, ''), head = clean.split('\n').slice(0, 20).join('\n');
  const separator = [',', ';', '\t'].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const c = clean[i];
    if (quoted) { if (c !== '"') cell += c; else if (clean[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === separator) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows.push([...row, cell.trim()]); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.trim()]);
  return rows.filter((r) => r.some(Boolean));
}

export const FIELDS = {
  pair: 'Pair', dir: 'Buy or sell', lots: 'Lots or units', opened: 'Opened at', entry: 'Entry price', closed: 'Closed at', exit: 'Exit price',
  stop: 'Stop loss', target: 'Take profit', profit: 'Profit', commission: 'Commission', swap: 'Swap or financing', ref: 'Trade number',
};
// Names are compared without spaces, case or signs. A name that comes twice, such as Price, is the entry first and the exit second.
const NAMES = {
  pair: ['symbol', 'item', 'instrument', 'pair', 'market', 'ticker', 'currencypair'],
  dir: ['side', 'direction', 'buysell', 'action', 'type', 'tradetype', 'positiontype'],
  lots: ['volume', 'lots', 'size', 'lot', 'quantity', 'qty', 'units', 'amount', 'volumelots', 'closingquantity'],
  opened: ['opentime', 'opendate', 'openedat', 'entrytime', 'entrydate', 'openingtime', 'opentimeutc', 'timeopened', 'time', 'date', 'datetime', 'transactiondate', 'closingtime', 'filltime', 'placingtime'],
  entry: ['openprice', 'entryprice', 'entry', 'openingprice', 'avgentryprice', 'priceopen', 'price', 'fillprice', 'avgfillprice'],
  closed: ['closetime', 'closedate', 'closedat', 'exittime', 'exitdate', 'closingtime', 'closetimeutc', 'timeclosed'],
  exit: ['closeprice', 'exitprice', 'exit', 'closingprice', 'avgexitprice', 'priceclose'],
  stop: ['sl', 'stoploss', 'stop', 'stoplossprice', 'stopprice'], target: ['tp', 'takeprofit', 'target', 'takeprofitprice', 'limitprice'],
  profit: ['profit', 'pl', 'pnl', 'netprofit', 'grossprofit', 'realizedpl', 'realizedpnl', 'profitloss', 'netpl', 'netpnl', 'profitusd'],
  commission: ['commission', 'commissions', 'fee', 'fees'], swap: ['swap', 'financing', 'rollover', 'swaps'],
  ref: ['position', 'ticket', 'positionid', 'tradeid', 'dealid', 'deal', 'order', 'orderid', 'id', 'transactionid', 'ticketid'],
};
const plain = (text) => String(text).toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]/g, '');

/** Which column holds what, from the headings. */
export function guess(heading) {
  const names = heading.map(plain), used = new Set(), map = {};
  const take = (field, list) => {
    for (const name of list) { const at = names.findIndex((n, i) => n === name && !used.has(i)); if (at >= 0) { used.add(at); map[field] = at; return; } }
  };
  for (const field of ['pair', 'dir', 'lots', 'exit', 'closed', 'opened', 'entry', 'stop', 'target', 'profit', 'commission', 'swap', 'ref']) take(field, NAMES[field]);
  const again = (field, first, list) => { if (map[field] === undefined && map[first] !== undefined) { const at = names.findIndex((n, i) => i > map[first] && !used.has(i) && (n === names[map[first]] || list.includes(n))); if (at >= 0) { used.add(at); map[field] = at; } } };
  again('closed', 'opened', ['closetime']); again('exit', 'entry', ['closeprice']);
  // A lone closing time belongs to files with one row for each fill.
  if (map.closed !== undefined && (map.opened === undefined || map.exit === undefined)) { map.opened = map.closed; delete map.closed; }
  // There, limit and stop prices belong to the orders. They are not a stop loss or a target.
  if (map.exit === undefined) for (const [field, name] of [['stop', 'stopprice'], ['target', 'limitprice']]) if (names[map[field]] === name) delete map[field];
  return map;
}

/** The table of trades inside a report that may start with account details and end with other tables. */
export function findTable(rows) {
  for (let i = 0; i < Math.min(rows.length, 400); i += 1) {
    const map = guess(rows[i]);
    if (map.pair === undefined || map.dir === undefined && map.lots === undefined || map.entry === undefined) continue;
    const width = rows[i].length, body = [];
    for (const row of rows.slice(i + 1)) {
      if (row.filter(Boolean).length < 3) { if (body.length) break; continue; }
      const next = guess(row);
      if (next.pair !== undefined && next.entry !== undefined) break;  // the next table's headings
      body.push(row);
    }
    // Reports can have a Type and a Direction. The right one is the one that says buy and sell.
    const says = (at) => body.filter((row) => side(row[at])).length;
    const columns = rows[i].map((name, at) => at).filter((at) => NAMES.dir.includes(plain(rows[i][at])) && says(at));
    if (columns.length) map.dir = columns.sort((a, b) => says(b) - says(a))[0];
    return {heading: rows[i].slice(0, width), body, map};
  }
  return null;
}

/** `comma` means the file writes 1,5 for one and a half. */
export function number(text, comma = false) {
  let s = String(text ?? '').replace(/[\s\u00A0'$€£]/g, '').replace(/−/g, '-');
  if (/^\(.*\)$/.test(s)) s = `-${s.slice(1, -1)}`;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (!comma && /^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  return /^[+-]?\d*\.?\d+(e[+-]?\d+)?$/i.test(s) ? Number(s) : null;
}

/** Minutes since 1970, or null. `order` says how 03/04/2026 is meant. */
export function moment(text, order = 'dmy') {
  const s = String(text ?? '').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return Math.round((Number(s) - 25569) * 1440);  // a date typed into Excel
  const clock = s.match(/(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?/i);
  const months = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
  let m = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/), y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/))) { y = Number(m[3]); [d, mo] = order === 'mdy' ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])]; }
  else if ((m = s.match(/(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]+(\d{4})/))) { d = Number(m[1]); mo = months[m[2].toLowerCase()]; y = Number(m[3]); }
  else if ((m = s.match(/([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/))) { mo = months[m[1].toLowerCase()]; d = Number(m[2]); y = Number(m[3]); }
  if (!m || !mo || mo > 12 || !d || d > 31) return null;
  if (y < 100) y += 2000;
  let hour = clock ? Number(clock[1]) : 0;
  if (clock?.[3]) hour = hour % 12 + (/pm/i.test(clock[3]) ? 12 : 0);
  return Date.UTC(y, mo - 1, d, hour, clock ? Number(clock[2]) : 0) / 60_000;
}

/** 03/14/2026 can only be month first. Day first is assumed until a date proves otherwise. */
export function dateOrder(texts) {
  const parts = texts.map((t) => String(t).match(/^\s*(\d{1,2})[./-](\d{1,2})[./-]\d{2,4}/)).filter(Boolean);
  if (parts.some((m) => Number(m[2]) > 12)) return {order: 'mdy', sure: true};
  return {order: 'dmy', sure: !parts.length || parts.some((m) => Number(m[1]) > 12)};
}

export function pairName(text) {
  const raw = String(text ?? '').trim().replace(/^.*:/, '');
  const s = (raw === raw.toLowerCase() ? raw.toUpperCase() : raw).replace(/([._-](raw|pro|ecn|std|cash|sb|spot|r|m|c|i|x|z)|[a-z.#+!]+)$/, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s === 'GOLD') return 'XAUUSD';
  if (s === 'SILVER') return 'XAGUSD';
  if (/^(US100|NASDAQ|NDX|NAS)(USD)?$|^(NAS100|USTEC)/.test(s)) return 'NAS100';
  return s.replace(/^([A-Z]+\d+)(USD|EUR|GBP|JPY)$/, '$1').slice(0, 20);
}

/** How many units make one lot. */
export function lotUnits(pair) {
  if (pair.includes('XAU')) return 100;
  if (pair.includes('XAG')) return 5000;
  return pipSize(pair) < 1 ? 100_000 : 1;
}

const round = (v, digits) => Number(v.toFixed(digits));
const side = (text) => /^\s*(buy|long|b)\b/i.test(text ?? '') ? 'BUY' : /^\s*(sell|short|s)\b/i.test(text ?? '') ? 'SELL' : '';

/** `lots` is a size in lots, or in units when the file counts that way. `shift` moves the file's clock by whole hours. */
function finish(t, {units, shift, account}) {
  const lots = round(units ? t.lots / lotUnits(t.pair) : t.lots, 6), at = t.opened + shift * 60, stamp = new Date(at * 60_000).toISOString();
  const move = t.exit === null ? 0 : (t.dir === 'BUY' ? 1 : -1) * (t.exit - t.entry);
  // Dollars for a move of 1.00 with one lot. Pairs priced in another currency need the broker's profit to know it.
  const standard = pipSize(t.pair) === 1 || t.pair.endsWith('USD') ? lotUnits(t.pair) : null;
  let size = standard;
  // When the broker's own profit disagrees with the usual contract, the broker is right.
  if (t.profit !== null && Math.abs(move) > pipSize(t.pair) * 2 && lots) {
    const real = t.profit / (move * lots);
    if (real > 0 && (!standard || Math.abs(real / standard - 1) > 0.05)) size = round(real, 4);
  }
  const costs = (t.commission || 0) + (t.swap || 0);
  return {
    date: stamp.slice(0, 10), time: t.clock ? stamp.slice(11, 16) : '', pair: t.pair, dir: t.dir, entry: round(t.entry, 6), exit: t.exit === null ? null : round(t.exit, 6), stop: t.stop || null, target: t.target || null,
    ended: t.exit !== null && t.ended ? new Date((t.ended + shift * 60) * 60_000).toISOString().slice(0, 16) : '', lots, size, money: t.exit !== null && t.profit !== null ? round(t.profit + costs, 2) : null, account, ref: t.ref || '',
  };
}

/** Files with one row for each fill: a position is one trade from the first fill until nothing is left open. */
function fromFills(fills) {
  const open = new Map(), trades = [];
  for (const f of fills.toSorted((a, b) => a.opened - b.opened)) {
    let left = f.lots;
    const p = open.get(f.pair);
    if (p && p.dir !== f.dir) {
      const part = Math.min(left, p.open);
      p.outValue += part * f.entry; p.out += part; p.open = round(p.open - part, 8); left = round(left - part, 8);
      for (const key of ['profit', 'commission', 'swap']) if (f[key] !== null) p[key] = (p[key] || 0) + f[key];
      if (!p.open) { trades.push({...p, ended: f.opened, lots: p.out, exit: p.outValue / p.out}); open.delete(f.pair); }
      if (!left) continue;
      open.set(f.pair, {...f, lots: left, open: left, out: 0, outValue: 0, profit: null, commission: null, swap: null});
    } else if (p) {
      p.entry = (p.entry * p.lots + f.entry * left) / (p.lots + left); p.lots += left; p.open += left;
      for (const key of ['commission', 'swap']) if (f[key] !== null) p[key] = (p[key] || 0) + f[key];
    } else open.set(f.pair, {...f, open: left, out: 0, outValue: 0, profit: null});
  }
  return [...trades, ...[...open.values()].filter((p) => !p.out).map((p) => ({...p, exit: null}))];
}

/** Reads the rows with the chosen columns. Rows that are not trades, such as deposits, are counted and left out. */
export function toTrades(table, map, {shift = 0, account = 'main', units = null, order = null} = {}) {
  const cell = (row, field) => map[field] === undefined || map[field] === '' ? '' : row[map[field]] ?? '';
  const dates = dateOrder(table.body.map((row) => cell(row, 'opened'))), perFill = map.exit === undefined || map.exit === '';
  const inUnits = units ?? (/unit/i.test(table.heading[map.lots] ?? '') || table.body.some((row) => Math.abs(number(cell(row, 'lots'))) >= 1000));
  // 150,000 is a price of 150 in a file that also writes 0,10.
  const comma = table.body.some((row) => ['lots', 'entry', 'exit', 'profit'].some((f) => /\d,(\d{1,2}|\d{4,})$/.test(cell(row, f).trim()))), figure = (row, field) => number(cell(row, field), comma);
  const rows = [];
  let left = 0;
  for (const row of table.body) {
    const size = figure(row, 'lots'), t = {
      pair: pairName(cell(row, 'pair')), dir: side(cell(row, 'dir').trim()) || (size < 0 ? 'SELL' : size > 0 && map.dir === undefined ? 'BUY' : ''), lots: Math.abs(size), opened: moment(cell(row, 'opened'), order || dates.order), clock: /\d:\d\d|^\d{5}\.\d/.test(cell(row, 'opened')),
      entry: figure(row, 'entry'), exit: perFill ? null : figure(row, 'exit') || null, stop: figure(row, 'stop'), target: figure(row, 'target'),
      ended: perFill || !/\d:\d\d|^\d{5}\.\d/.test(cell(row, 'closed')) ? null : moment(cell(row, 'closed'), order || dates.order), profit: figure(row, 'profit'), commission: figure(row, 'commission'), swap: figure(row, 'swap'), ref: String(cell(row, 'ref')).slice(0, 80),
    };
    if (!t.pair || !t.dir || !t.lots || !t.entry || t.opened === null || /limit|stop|cancel/i.test(cell(row, 'dir'))) { left += 1; continue; }
    rows.push(t);
  }
  const trades = (perFill ? fromFills(rows) : rows).map((t) => finish(t, {units: inUnits, shift, account})).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return {trades, left, units: inUnits, perFill, order: order || dates.order, sure: dates.sure};
}

/** A trade typed in by hand that this one seems to be: same day, pair and side, and nearly the same entry. */
export function twin(trade, existing) {
  const near = Math.max(trade.entry * 0.0006, trade.stop ? Math.abs(trade.entry - trade.stop) * 0.15 : 0);
  return existing.find((t) => t.account === trade.account && t.date === trade.date && t.pair === trade.pair && t.dir === trade.dir && Math.abs(t.entry - trade.entry) <= near) || null;
}
