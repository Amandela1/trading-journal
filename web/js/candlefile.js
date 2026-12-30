// Reads candles out of a file exported from TradingView, MetaTrader or a data website. No page code here.
import {dateOrder, moment, number} from './broker.js';
import {offsetAt} from './replay.js';

const plain = (text) => String(text).toLowerCase().replace(/[^a-z]/g, '');
const TIMES = ['time', 'datetime', 'date', 'gmttime', 'utctime', 'localtime', 'timestamp', 'opentime', 'etcutc', 'utc', 'bartime', 'timeutc'];

/** Finds the columns. MetaTrader puts the date and the time in two of them. */
export function candleTable(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    const names = rows[i].map(plain), at = (list) => names.findIndex((n) => list.includes(n)), map = {time: at(TIMES), o: at(['open']), h: at(['high']), l: at(['low']), c: at(['close', 'last'])};
    if (Object.values(map).some((x) => x < 0)) continue;
    const date = names.indexOf('date'), time = names.indexOf('time');
    return {body: rows.slice(i + 1), map: date >= 0 && time >= 0 && date !== time ? {...map, time: date, clock: time} : map};
  }
  // MetaTrader's older export has no headings: date, time, open, high, low, close, volume.
  if (rows[0]?.length >= 6 && moment(rows[0][0]) !== null && /^\d{1,2}:\d{2}/.test(rows[0][1])) return {body: rows, map: {time: 0, clock: 1, o: 2, h: 3, l: 4, c: 5}};
  return null;
}

/** True when the file itself says which clock it uses, so nobody has to be asked. */
export const knowsZone = (table) => { const text = String(table.body[0]?.[table.map.time] ?? ''); return /^\d{9,13}$/.test(text) || /(Z|[+-]\d{2}:?\d{2})$/.test(text) && text.includes(':'); };

function minute(text, order) {
  if (/^\d{9,13}$/.test(text)) return Math.floor(Number(text) / (text.length > 10 ? 60_000 : 60));
  const zone = text.includes(':') && text.match(/([+-])(\d{2}):?(\d{2})$/), at = moment(text, order);
  return at === null || !zone ? at : at - (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3]));
}

/** `clock` is a time zone name, or a number of minutes ahead of UTC. */
export function readCandles(table, clock = 0) {
  const {map, body} = table, known = knowsZone(table), text = (row) => `${row[map.time] ?? ''}${map.clock === undefined ? '' : ` ${row[map.clock] ?? ''}`}`.trim(), {order} = dateOrder(body.map(text));
  const seen = new Map();
  let digits = 0;
  for (const row of body) {
    const at = minute(text(row), order), prices = [map.o, map.h, map.l, map.c].map((i) => number(row[i]));
    if (at === null || prices.some((p) => p === null || p <= 0)) continue;
    const t = known ? at : at - (typeof clock === 'number' ? clock : offsetAt(at - offsetAt(at, clock), clock));
    seen.set(t, prices);
    for (const i of [map.o, map.c]) digits = Math.max(digits, (String(row[i]).trim().replace(',', '.').split('.')[1] || '').replace(/0+$/, '').length);
  }
  let candles = [...seen].sort((a, b) => a[0] - b[0]);
  if (candles.length < 2) return null;
  const top = Math.max(...candles.slice(0, 2000).map(([, p]) => p[1])), gaps = new Map();
  digits = Math.min(digits, 5, Math.floor(Math.log10(2e9 / (top * 3))));
  for (let i = 1; i < candles.length; i += 1) { const gap = candles[i][0] - candles[i - 1][0]; gaps.set(gap, (gaps.get(gap) || 0) + 1); }
  const step = [...gaps].sort((a, b) => b[1] - a[1])[0][0];
  candles = candles.filter(([t]) => t % step === 0);
  return {candles, digits, step};
}

const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };

/** Candles packed by UTC day, the way the server keeps them. */
export function packDays({candles, digits}) {
  const days = new Map(), scale = 10 ** digits;
  for (const [t, prices] of candles) { const date = new Date(t * 60_000).toISOString().slice(0, 10); if (!days.has(date)) days.set(date, []); days.get(date).push([t % 1440, ...prices.map((p) => Math.round(p * scale))]); }
  return new Map([...days].map(([date, rows]) => {
    const view = new DataView(new ArrayBuffer(rows.length * 20));
    rows.forEach(([m, o, h, l, c], i) => [m, o, Math.max(h, o, c), Math.min(l, o, c), c].forEach((v, k) => view.setInt32(i * 20 + k * 4, v, true)));
    return [date, base64(new Uint8Array(view.buffer))];
  }));
}
