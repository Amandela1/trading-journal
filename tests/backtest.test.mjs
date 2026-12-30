import assert from 'node:assert/strict';
import test from 'node:test';
import {work} from '../web/js/calc.js';
import {advance, ema, enter, keyLevels, kindOf, leave, next, problem, sessionAt, toTrade, worth} from '../web/js/backtest.js';
import {minuteOf} from '../web/js/replay.js';

const ZONE = 'Africa/Addis_Ababa', at = (date, time) => minuteOf(date, time, 'UTC');
const k = (t, o, h, l, c) => ({t, o, h, l, c, step: 1});
const order = (dir, kind, entry, stop, target) => ({dir, kind, entry, stop, target, lots: 0.1, placed: 0});
const sell = {...enter(order('SELL', 'limit', 0, 110, 80), k(5, 100, 101, 99, 100))};

test('a price away from the market becomes a limit or a stop order', () => {
  assert.deepEqual(['BUY', 'BUY', 'SELL', 'SELL'].map((d, i) => kindOf(d, i % 2 ? 105 : 95, 100)), ['limit', 'stop', 'stop', 'limit']);
});

test('an order waits, then fills at its price', () => {
  const waiting = order('BUY', 'limit', 95, 90, 110);
  assert.deepEqual(advance({order: waiting}, k(1, 100, 101, 95.1, 96)), {order: waiting, position: null});
  const got = advance({order: waiting}, k(2, 96, 112, 94, 96));
  assert.equal(got.position.entry, 95);
  assert.equal(got.closed, undefined, 'the high of that candle may have come before the entry');
  assert.equal(got.position.best, 96, 'the close is sure to come after it');
  assert.equal(got.order, null);
});

test('one candle can fill an order and stop it out', () => {
  const got = advance({order: order('BUY', 'limit', 95, 90, 110)}, k(2, 96, 97, 89, 91));
  assert.equal(got.closed.exit, 90); assert.equal(got.closed.why, 'stop'); assert.equal(got.position, null);
  assert.equal(advance({order: order('SELL', 'stop', 95, 100, 80)}, k(2, 96, 111, 85, 90)).closed.why, 'stop', 'down first, then up through the stop');
  assert.equal(advance({order: order('SELL', 'stop', 95, 100, 80)}, k(2, 96, 97, 79, 85)).closed.why, 'target');
});

test('the way to a stop order is not the way out', () => {
  const buy = order('BUY', 'stop', 105, 100, 130);
  const got = advance({order: buy}, k(2, 97, 112, 96, 111));
  assert.equal(got.position.entry, 105, 'price came from below the stop and never went back'); assert.equal(got.position.best, 112);
  assert.equal(advance({order: buy}, k(2, 97, 112, 96, 98)).closed.why, 'stop', 'it closed below the stop again');
  assert.equal(advance({order: buy}, k(2, 104, 106, 99, 103)).closed.why, 'stop', 'up first, then down through the stop');
  assert.equal(advance({order: order('BUY', 'limit', 95, 90, 99)}, k(2, 96, 101, 94, 100)).closed.why, 'target', 'a close beyond the target must have passed it');
  assert.equal(advance({order: order('BUY', 'limit', 95, 90, 99)}, k(2, 96, 101, 94, 97)).position.best, 97);
});

test('a jump over the entry gives the first price after it', () => {
  assert.equal(advance({order: order('BUY', 'stop', 105, 100, 120)}, k(2, 107, 109, 106, 108)).position.entry, 107);
  assert.equal(advance({order: order('BUY', 'limit', 95, 90, 110)}, k(2, 93, 94, 92, 94)).position.entry, 93);
  assert.deepEqual(advance({order: order('BUY', 'limit', 95, 90, 110)}, k(2, 88, 94, 87, 94)), {order: null, position: null, cancelled: true});
  assert.equal(advance({order: order('BUY', 'stop', 105, 100, 120)}, k(2, 125, 126, 124, 125)).cancelled, true);
});

test('an open trade ends at its stop or its target', () => {
  assert.equal(sell.entry, 100); assert.equal(sell.opened, 6, 'the close of 5 is the start of 6');
  assert.deepEqual(advance({position: sell}, k(6, 100, 104, 92, 95)).position.best, 92);
  assert.equal(advance({position: sell}, k(6, 100, 111, 79, 95)).closed.why, 'stop', 'both in one candle: the stop counts');
  const won = advance({position: sell}, k(6, 100, 104, 79, 95)).closed;
  assert.deepEqual([won.exit, won.why, won.best, won.closedAt], [80, 'target', 80, 6]);
  assert.equal(advance({position: sell}, k(6, 115, 116, 113, 114)).closed.exit, 115, 'a jump past the stop costs more');
  assert.equal(advance({position: sell}, k(6, 78, 112, 77, 90)).closed.exit, 78, 'opened beyond the target');
  assert.equal(advance({position: {...sell, target: null}}, k(6, 78, 90, 50, 55)).position.best, 50);
});

test('a stop that was moved is named by where it was', () => {
  const at_ = (guard, high) => advance({position: {...sell, guard}}, k(7, 90, high, 89, 91)).closed;
  assert.equal(at_(100, 100).why, 'even'); assert.equal(at_(95, 96).why, 'profit'); assert.equal(at_(105, 105).why, 'moved');
  assert.equal(leave(sell, k(8, 90, 92, 88, 91)).closed.exit, 91); assert.equal(leave(sell, k(8, 90, 92, 88, 91)).closed.closedAt, 9);
});

test('what stands in the way of a trade', () => {
  assert.equal(problem({dir: 'SELL', entry: 100, stop: 110, target: 80, lots: 0.1}), '');
  assert.match(problem({dir: 'SELL', entry: 100, stop: 95, target: 80, lots: 0.1}), /above the entry/);
  assert.match(problem({dir: 'BUY', entry: 100, stop: 95, target: 98, lots: 0.1}), /above the entry/);
  assert.match(problem({dir: 'BUY', entry: 100, stop: null, target: null, lots: 0.1}), /Set a stop/);
  assert.match(problem({dir: 'BUY', entry: 100, stop: 95, target: null, lots: 0}), /0\.01 lots/);
});

test('a closed trade reads the same in the journal', () => {
  const opened = at('2026-11-10', '13:33'), done = {...advance({position: {...sell, opened}}, k(opened + 70, 100, 104, 79, 95)).closed}, run = {pair: 'XAUUSD', size: 100, spread: 0.3};
  const t = toTrade(done, run, ZONE, 3), w = work({...t, tags: [], confluence: []});
  assert.deepEqual([t.date, t.time, t.ended, t.session, t.stop_move], ['2026-11-10', '16:33', '2026-11-10T17:43', 'London/NY Overlap', 'Not moved']);
  assert.equal(w.r, 2); assert.equal(w.pnl, 197, 'ten lots of movement less the spread'); assert.equal(w.pnl, Math.round(worth(done, 80, run).usd * 100) / 100);
  assert.equal(toTrade(done, {...run, spread: null}, ZONE, 3).money, null);
  assert.equal(toTrade({...done, guard: 100}, run, ZONE, 3).stop_move, 'To break-even');
  assert.equal(toTrade({...done, guard: 112, widened: true}, run, ZONE, 3).stop_move, 'Further away');
});

test('skipping lands on the next open, summer and winter, past the weekend', () => {
  const show = (m) => new Date(m * 60_000).toISOString().slice(0, 16);
  assert.equal(show(next('london', at('2026-11-10', '08:00'), ZONE)), '2026-11-11T08:00');
  assert.equal(show(next('london', at('2026-07-10', '12:00'), ZONE)), '2026-07-13T07:00');
  assert.equal(show(next('newyork', at('2026-11-10', '08:00'), ZONE)), '2026-11-10T14:30');
  assert.equal(show(next('newyork', at('2026-07-07', '08:00'), ZONE)), '2026-07-07T13:30');
  assert.equal(show(next('day', at('2026-11-10', '08:00'), ZONE)), '2026-11-10T21:00');
  assert.equal(show(next('day', at('2026-11-13', '21:30'), ZONE)), '2026-11-15T21:00');
});

test('sessions follow the clocks of London and New York', () => {
  assert.deepEqual(['03:00', '09:00', '14:00', '18:00', '23:00'].map((time) => sessionAt(at('2026-11-10', time))), ['Asian', 'London', 'London/NY Overlap', 'New York', 'Asian']);
});

test('a moving average starts when it has enough candles', () => {
  const line = ema([1, 2, 3, 4, 5].map((c) => ({c})), 3);
  assert.deepEqual(line, [null, null, 2, 3, 4]);
});

test('levels come from the day and the week before', () => {
  const hour = (date, time, h, l) => ({t: at(date, time), o: l, h, l, c: h});
  const candles = [hour('2026-11-02', '10:00', 50, 40), hour('2026-11-06', '10:00', 60, 45), hour('2026-11-08', '23:00', 70, 65), hour('2026-11-09', '12:00', 72, 61), hour('2026-11-09', '22:00', 90, 80)];
  assert.deepEqual(keyLevels(candles), {PDH: 72, PDL: 61, PWH: 60, PWL: 40});
  assert.deepEqual(keyLevels(candles.slice(0, 1)), {});
  assert.deepEqual(keyLevels([]), {});
});
