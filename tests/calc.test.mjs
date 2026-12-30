// Run with: node --test tests/calc.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {breakdown, curve, lotSize, stats, withResults, work} from '../web/js/calc.js';

const base = {id: '1', date: '2026-05-01', time: '', pair: 'XAUUSD', dir: 'SELL', entry: 4000, stop: 4010, target: 3970, exit: 3970, lots: 0.03, size: 100, plan: 'Yes', emotion: 'Calm', session: 'London', confluence: ['EMA', 'Trend', 'News'], tags: [], best: null};
const make = (changes) => ({...base, ...changes});

test('a winning sell, a losing buy and a break-even', () => {
  assert.deepEqual(work(base), {bestR: null, risk: 30, rr: 3, r: 3, pnl: 90, outcome: 'Win'});
  assert.deepEqual(work(make({dir: 'BUY', stop: 3990, target: 4020, exit: 3990})), {bestR: null, risk: 30, rr: 2, r: -1, pnl: -30, outcome: 'Loss'});
  assert.deepEqual(work(make({exit: 4000})), {bestR: null, risk: 30, rr: 3, r: 0, pnl: 0, outcome: 'Break-even'});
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
