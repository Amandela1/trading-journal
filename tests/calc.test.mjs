// Run with: node --test tests/calc.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {breakdown, byDay, curve, lotSize, oandaSymbol, pipSize, running, stats, summary, withResults, work} from '../web/js/calc.js';

const base = {id: '1', date: '2026-05-01', time: '', pair: 'XAUUSD', dir: 'SELL', entry: 4000, stop: 4010, target: 3970, exit: 3970, lots: 0.03, size: 100, plan: 'Yes', emotion: 'Calm', session: 'London', confluence: ['EMA', 'Trend', 'News'], tags: [], best: null};
const make = (changes) => ({...base, ...changes});

test('a winning sell, a losing buy and a break-even', () => {
  assert.deepEqual(work(base), {bestR: null, risk: 30, rr: 3, r: 3, pnl: 90, pips: 300, done: true, won: 1, held: null, outcome: 'Win'});
  assert.deepEqual(work(make({dir: 'BUY', stop: 3990, target: 4020, exit: 3990})), {bestR: null, risk: 30, rr: 2, r: -1, pnl: -30, pips: -100, done: true, won: -1, held: null, outcome: 'Loss'});
  assert.deepEqual(work(make({exit: 4000})), {bestR: null, risk: 30, rr: 3, r: 0, pnl: 0, pips: 0, done: true, won: 0, held: null, outcome: 'Break-even'});
});

test('unfinished trades have no result and stay out of the totals', () => {
  for (const change of [{exit: null}, {dir: ''}, {stop: null}, {stop: 4000}]) assert.equal(work(make(change)).r, null);
  const s = stats(withResults([base, make({id: '2', exit: null})]));
  assert.equal(s.n, 1);
  assert.equal(s.totalR, 3);
});

test('totals, drawdown and breakdowns', () => {
  const results = withResults([base, make({id: '2', date: '2026-05-02', exit: 4010, plan: 'No', emotion: 'FOMO', confluence: []}), make({id: '3', date: '2026-06-02', exit: 4005, plan: ''})]);
  const s = stats(results);
  assert.deepEqual([s.n, s.wins, s.losses, s.be, s.totalR, s.planR, s.offR, s.pnl, s.profitFactor, s.drawdown, s.avgR], [3, 1, 2, 0, 1.5, 3, -1.5, 45, 2, -1.5, 0.5]);
  assert.deepEqual(curve(results).map((t) => t.total), [3, 2, 1.5]);
  assert.deepEqual(results.map((t) => t.score), [100, 20, 60]);
  assert.deepEqual(breakdown(results, 'month').map((g) => [g.name, g.n, g.total]), [['2026-05', 2, 2], ['2026-06', 1, -0.5]]);
  assert.deepEqual(breakdown(results, 'confluence').map((g) => [g.name, g.n]), [['EMA', 2], ['Trend', 2], ['News', 2], ['Not set', 1]]);
});

test('filters by pair and date, and copes with nothing to show', () => {
  assert.equal(withResults([base], {pair: 'NAS100'}).length, 0);
  assert.equal(withResults([base], {from: '2026-05-02'}).length, 0);
  assert.equal(withResults([base], {from: '2026-05-01'}).length, 1);
  assert.deepEqual([stats([]).n, stats([]).winRate, stats([]).drawdown], [0, null, null]);
});

test('lot size never risks more than the limit', () => {
  assert.deepEqual(lotSize({account: 5000, percent: 1, entry: 4000, stop: 4010}), {dist: 10, limit: 50, lots: 0.05, risk: 50, smallest: 10});
  assert.equal(lotSize({account: 5000, percent: 1, entry: 4000, stop: 4011}).lots, 0.04);
  assert.equal(lotSize({account: 500, percent: 1, entry: 4000, stop: 4010}).lots, 0);
  assert.equal(lotSize({account: null, percent: 1, entry: 4000, stop: 4010}).lots, null);
  assert.equal(lotSize({account: 500, percent: 1, entry: 4000, stop: 4000}), null);
});

test('the broker’s own result wins over the estimate, and a few cents is still a break-even', () => {
  assert.equal(work(make({money: 86.4})).pnl, 86.4);
  assert.deepEqual([work(make({exit: 3999.8, money: -0.3})).won, work(make({exit: 3999.8})).r], [0, 0.02]);
  assert.equal(work(make({exit: 3999, money: -2})).won, -1);  // costs turned a small win into a loss
});

test('a closed trade without a stop has dollars and pips but no R', () => {
  const w = work(make({stop: null})), s = stats(withResults([base, make({id: '2', stop: null})]));
  assert.deepEqual([w.done, w.won, w.r, w.pnl, w.pips], [true, 1, null, 90, 300]);
  assert.deepEqual([s.n, s.wins, s.pnl, s.totalR, s.avgR, s.noStop], [2, 2, 180, 3, 3, 1]);
});

test('pips', () => {
  assert.deepEqual(['XAUUSD', 'XAGUSD', 'EURUSD', 'USDJPY', 'NAS100', 'BTCUSD', 'EUR/USD'].map(pipSize), [0.1, 0.01, 0.0001, 0.01, 1, 1, 0.0001]);
  assert.equal(work(make({pair: 'EURUSD', dir: 'BUY', entry: 1.1, stop: 1.098, exit: 1.1025})).pips, 25);
});

test('the dashboard summary', () => {
  const at = (date, exit, id) => make({id, date, exit}), usd = (t) => t.pnl;
  const results = withResults([at('2026-05-01', 3970, 'a'), at('2026-05-01', 4010, 'b'), at('2026-05-04', 4000, 'c'), at('2026-05-05', 4010, 'd'), at('2026-05-06', 4010, 'e'), at('2026-05-07', null, 'f')]), s = summary(results, usd);
  assert.deepEqual([s.n, s.wins, s.losses, s.evens, s.total, s.average, s.averageWin, s.averageLoss, s.factor, s.drop], [5, 1, 3, 1, 0, 0, 90, 30, 1, -90]);
  assert.deepEqual([s.days, s.upDays, s.downDays, s.evenDays, s.bestDay.total, s.worstDay.total], [4, 1, 2, 1, 60, -30]);
  assert.deepEqual(s.streak, {trades: {now: -3, wins: 1, losses: 3}, days: {now: -2, wins: 1, losses: 2}});
  const days = byDay(results, usd);
  assert.deepEqual([days.get('2026-05-01').n, days.get('2026-05-01').wins, days.get('2026-05-01').r, days.get('2026-05-07').open], [2, 1, 2, 1]);
  assert.deepEqual(running(results.filter((t) => t.done), usd).map((t) => [t.sum, t.below]), [[90, 0], [60, -30], [60, -30], [30, -60], [0, -90]]);
  assert.deepEqual([summary([], usd).total, summary([], usd).winRate, summary([], usd).bestDay], [0, null, null]);
});

test('how long a trade was held', () => {
  const trades = withResults([make({time: '10:00', ended: '2026-05-01T10:40'}), make({id: '2', time: '10:00', ended: '2026-05-03T09:00'}), make({id: '3'})]);
  assert.deepEqual(trades.map((t) => t.held).sort((a, b) => a - b), [null, 40, 2820]);
  assert.deepEqual(breakdown(trades, 'held').map((g) => g.name).sort(), ['15 to 60 min', 'Not set', 'Over a day']);
});

test('pairs get the name they have on OANDA', () => {
  assert.deepEqual(['XAUUSD', 'xauusd.m', 'EUR/USD', 'NAS100', 'US100.cash', 'US30', 'BTCUSD'].map(oandaSymbol), ['OANDA:XAUUSD', 'OANDA:XAUUSD', 'OANDA:EURUSD', 'OANDA:NAS100USD', 'OANDA:NAS100USD', 'OANDA:US30USD', 'OANDA:BTCUSD']);
});
