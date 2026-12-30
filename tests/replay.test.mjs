import assert from 'node:assert/strict';
import test from 'node:test';
import {readCsv} from '../web/js/broker.js';
import {candleTable, knowsZone, packDays, readCandles} from '../web/js/candlefile.js';
import {bucket, group, lasted, locate, measure, minuteOf, simulate, unpack, wallOf} from '../web/js/replay.js';

const ZONE = 'Africa/Addis_Ababa', at = (text) => Date.parse(`${text}:00Z`) / 60_000, utc = (minute) => new Date(minute * 60_000).toISOString().slice(0, 16);
/** One candle a minute that walks through the given prices, a dollar at most in each step. */
function walk(start, ...stops) {
  const out = [];
  let t = at(start), p = stops[0];
  for (const aim of stops.slice(1)) while (p !== aim) { const next = p + Math.sign(aim - p) * Math.min(1, Math.abs(aim - p)); out.push({t, o: p, h: Math.max(p, next), l: Math.min(p, next), c: next, step: 1}); p = next; t += 1; }
  return out;
}
const sell = {date: '2026-11-10', time: '', ended: '', session: '', dir: 'SELL', entry: 4100, stop: 4110, target: 4070, exit: 4070};

test('clocks, also across daylight saving', () => {
  assert.equal(utc(minuteOf('2026-11-10', '13:15', ZONE)), '2026-11-10T10:15');
  assert.equal(wallOf(at('2026-11-10T22:30'), ZONE), '2026-11-11T01:30');
  assert.equal(utc(minuteOf('2026-07-10', '09:00', 'America/New_York')), '2026-07-10T13:00');
  assert.equal(utc(minuteOf('2026-12-10', '09:00', 'America/New_York')), '2026-12-10T14:00');
});

test('four-hour and daily candles start when New York closes', () => {
  assert.equal(utc(bucket(at('2026-11-10T23:30'), 240)), '2026-11-10T22:00');
  assert.equal(utc(bucket(at('2026-07-10T01:30'), 240)), '2026-07-10T01:00');
  assert.equal(utc(bucket(at('2026-11-10T21:59'), 1440)), '2026-11-09T22:00');
  assert.equal(utc(bucket(at('2026-11-10T10:17'), 15)), '2026-11-10T10:15');
  const five = group(walk('2026-11-10T10:00', 4000, 4007, 4001), 5);
  assert.deepEqual(five.map(({o, h, l, c}) => [o, h, l, c]), [[4000, 4005, 4000, 4005], [4005, 4007, 4004, 4004], [4004, 4004, 4001, 4001]]);
});

test('finds a trade that has no time at all', () => {
  const candles = walk('2026-11-10T06:00', 4090, 4104, 4070, 4095), spot = locate(candles, sell, ZONE), m = measure(candles, spot, sell);
  assert.deepEqual([wallOf(candles[spot.entryAt].t, ZONE), wallOf(candles[spot.exitAt].t, ZONE)], ['2026-11-10T09:09', '2026-11-10T09:47']);
  assert.deepEqual([spot.fits, spot.sure, m.best, m.reached, m.after], [true, false, 4070, true, null]);
});

test('skips a touch of the entry that would have been stopped out', () => {
  const candles = walk('2026-11-10T06:00', 4095, 4115, 4098, 4100, 4070), spot = locate(candles, sell, ZONE);
  assert.ok(candles[spot.entryAt].t > at('2026-11-10T06:20'));
  assert.equal(spot.fits, true);
});

test('a logged time can be the exit', () => {
  const candles = walk('2026-11-10T06:00', 4095, 4101, 4070, 4105, 4080), spot = locate(candles, {...sell, time: '09:37'}, ZONE);
  assert.equal(wallOf(candles[spot.exitAt].t, ZONE), '2026-11-10T09:36');
});

test('a break-even exit, the best price before it and the target after it', () => {
  const trade = {...sell, exit: 4100}, candles = walk('2026-11-10T06:00', 4095, 4101, 4085, 4102, 4065), spot = locate(candles, trade, ZONE), m = measure(candles, spot, trade);
  assert.equal(m.best, 4085);
  assert.deepEqual([m.after.why, m.reached], ['target', false]);
  const down = walk('2026-11-10T06:00', 4095, 4101, 4085, 4112, 4065), there = locate(down, trade, ZONE);
  assert.equal(measure(down, there, trade).after.why, 'stop');
});

test('a stopped trade', () => {
  const trade = {...sell, exit: 4110}, candles = walk('2026-11-10T06:00', 4095, 4101, 4094, 4111, 4060), m = measure(candles, locate(candles, trade, ZONE), trade);
  assert.deepEqual([m.best, m.worst, m.stopped, m.after], [4094, 4110, true, null]);
});

test('says so when price was never there, and leaves an open trade open', () => {
  assert.equal(locate(walk('2026-11-10T06:00', 4200, 4250), sell, ZONE), null);
  assert.equal(locate(walk('2026-11-10T06:00', 4090, 4104), {...sell, exit: null}, ZONE).exitAt, null);
  assert.equal(locate(walk('2026-11-10T06:00', 4090, 4120), sell, ZONE).fits, false);
});

test('what if', () => {
  const candles = walk('2026-11-10T06:00', 4100, 4088, 4101, 4070), plan = {dir: 'SELL', entry: 4100, stop: 4110, target: 4070}, run = (changes) => { const {why, r} = simulate(candles, 0, {...plan, ...changes}); return [why, r]; };
  assert.deepEqual(run({}), ['target', 3]);
  assert.deepEqual(run({even: 1}), ['even', 0]);
  assert.deepEqual(run({target: 4090}), ['target', 1]);
  assert.deepEqual(run({target: null})[0], 'open');
  assert.deepEqual(simulate([{t: 0, h: 1, l: 1, c: 1}, {t: 1, h: 4111, l: 4060, c: 4080}], 0, plan).why, 'stop');  // both in one candle
  const buy = simulate(walk('2026-11-10T06:00', 4100, 4090), 0, {dir: 'BUY', entry: 4100, stop: 4092, target: 4120});
  assert.deepEqual([buy.why, buy.r], ['stop', -1]);
  assert.deepEqual([lasted(45), lasted(125), lasted(1440 * 2 + 60)], ['45 min', '2 h 5 min', '2 d 1 h']);
});

test('candle files from TradingView and MetaTrader', () => {
  const open = (text, clock) => { const table = candleTable(readCsv(text)); return {zone: knowsZone(table), ...readCandles(table, clock)}; };
  const unix = open('time,open,high,low,close,EMA\n1794304800,4100.5,4101,4100,4100.75,1\n1794304860,4100.75,4102,4100.5,4101.1,1\n1794304920,4101.1,4103,4101,4102,1');
  assert.deepEqual([unix.zone, unix.step, unix.digits, unix.candles.length, utc(unix.candles[0][0])], [true, 1, 2, 3, '2026-11-10T10:00']);
  assert.equal(utc(open('time,open,high,low,close\n2026-11-10T13:00:00+03:00,1.1,1.2,1.0,1.15\n2026-11-10T13:05:00+03:00,1.1,1.2,1.0,1.15').candles[0][0]), '2026-11-10T10:00');
  const mt5 = '<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\n2026.11.10\t12:00:00\t4100.1\t4101.2\t4099.3\t4100.4\t50\n2026.11.10\t12:05:00\t4100.4\t4102\t4100\t4101\t50';
  assert.deepEqual([open(mt5, 120).zone, open(mt5, 120).step, utc(open(mt5, 120).candles[0][0]), utc(open(mt5, 'America/New_York').candles[0][0])], [false, 5, '2026-11-10T10:00', '2026-11-10T17:00']);
  assert.equal(candleTable(readCsv('Symbol,Side,Price\nXAUUSD,Buy,1')), null);
});

test('candles survive the way to the server and back', () => {
  const read = readCandles(candleTable(readCsv('time,open,high,low,close\n2026-11-10T23:59:00Z,1.10001,1.10050,1.09990,1.10020\n2026-11-11T00:00:00Z,1.10020,1.10030,1.10000,1.10010')));
  const days = Object.fromEntries([...packDays(read)].map(([date, data]) => [date, {step: 1, digits: read.digits, data}]));
  assert.deepEqual(Object.keys(days), ['2026-11-10', '2026-11-11']);
  assert.deepEqual(unpack(days).map((k) => [utc(k.t), k.o, k.h, k.l, k.c]), [['2026-11-10T23:59', 1.10001, 1.1005, 1.0999, 1.1002], ['2026-11-11T00:00', 1.1002, 1.1003, 1.1, 1.1001]]);
});

test('two known times are used as they are', () => {
  const candles = walk('2026-11-10T06:00', 4095, 4101, 4085, 4102, 4085, 4102, 4065), even = {...sell, exit: 4100}, guess = locate(candles, even, ZONE);
  const later = candles.findIndex((k, i) => i > guess.exitAt + 5 && k.l <= 4100 && k.h >= 4100), ended = wallOf(candles[later].t, ZONE), time = wallOf(candles[guess.entryAt].t, ZONE).slice(11);
  const spot = locate(candles, {...even, time, ended}, ZONE);
  assert.deepEqual([spot.entryAt, spot.exitAt, spot.sure], [guess.entryAt, later, true]);
  assert.notEqual(locate(candles, {...even, time: '09:00', ended}, ZONE).entryAt, 0, 'price was not there, so the time is not believed');
});
