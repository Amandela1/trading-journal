// Run with: node --test "tests/*.test.mjs"
import assert from 'node:assert/strict';
import test from 'node:test';
import {withResults} from '../web/js/calc.js';
import {challenge, discipline, findings, journalScore, management, targets} from '../web/js/insights.js';
import {cleanRun, cost, dayStatus, judge} from '../web/js/rules.js';

const rules = {max_risk: 100, max_daily_loss: 100, stop_wins: 1, stop_losses: 1, stop_breakevens: 2, min_rr: null, plan_from: null, goal_days: 60};
let id = 0;
const trade = (changes = {}) => ({id: String(++id), date: '2026-05-04', time: '10:00', pair: 'XAUUSD', dir: 'SELL', entry: 4000, stop: 4010, target: 3970, exit: 3970, lots: 0.05, size: 100, plan: 'Yes', emotion: 'Calm', session: 'London', confluence: [], tags: [], setup: '', stop_move: '', hit_later: '', best: null, lesson: 'x', ...changes});
const run = (trades, changed = {}, planned) => { const results = withResults(trades); return {results, ...judge(results, {...rules, ...changed}, planned)}; };
const broken = (state) => state.results.map((t) => state.breaks.get(t.id).map((b) => b.rule));

test('risk limit, with a little slack', () => {
  assert.deepEqual(broken(run([trade({stop: 4020})])), [[]]);           // $100.00
  assert.deepEqual(broken(run([trade({stop: 4020.1})])), [[]]);         // $100.50
  assert.deepEqual(broken(run([trade({stop: 4030})])), [['risk']]);     // $150.00
  assert.deepEqual(broken(run([trade({stop: 4030})], {max_risk: null})), [[]]);
});

test('one win, one loss or two break-evens end the day', () => {
  assert.deepEqual(broken(run([trade(), trade({time: '12:00'})])), [[], ['win']]);
  assert.deepEqual(broken(run([trade({exit: 4010}), trade({time: '12:00'})])), [[], ['loss']]);
  const even = (time) => trade({time, exit: 4000});
  assert.deepEqual(broken(run([even('09:00'), even('10:00'), even('11:00')])), [[], [], ['even']]);
  assert.deepEqual(broken(run([trade(), trade({date: '2026-05-05'})])), [[], []]);
});

test('trades without a time are ordered by session', () => {
  const state = run([trade({time: '', session: 'New York', exit: 4000}), trade({time: '', session: 'London', exit: 4010})]);
  assert.deepEqual(state.results.map((t) => t.session), ['London', 'New York']);
  assert.deepEqual(broken(state), [[], ['loss']]);
});

test('daily loss limit, plan and stop rules', () => {
  const small = {stop_losses: null, max_daily_loss: 100};
  assert.deepEqual(broken(run([trade({exit: 4010}), trade({time: '11:00', exit: 4010}), trade({time: '12:00'})], small)), [[], [], ['daily']]);
  assert.deepEqual(broken(run([trade({plan: 'No', stop_move: 'Further away', tags: ['Added to a loser']})])), [['plan', 'stop', 'adding']]);
  assert.deepEqual(broken(run([trade()], {plan_from: '2026-05-04'})), [['written']]);
  assert.deepEqual(broken(run([trade()], {plan_from: '2026-05-04'}, new Set(['2026-05-04']))), [[]]);
  assert.deepEqual(broken(run([trade()], {plan_from: '2026-05-05'})), [[]]);
  assert.deepEqual(broken(run([trade()], {min_rr: 4})), [['reward']]);
});

test('may I trade now?', () => {
  const status = (trades, changed = {}, planned = true) => { const s = run(trades, changed); return dayStatus(s.days.get('2026-05-04'), {...rules, ...changed}, planned, '2026-05-04'); };
  assert.equal(status([]).state, 'clear');
  assert.equal(status([]).left, 100);
  assert.equal(status([], {plan_from: '2026-05-01'}, false).state, 'plan');
  assert.match(status([trade()]).title, /You had your win\. Get off/);
  assert.match(status([trade({exit: 4010})]).title, /one loss/);
  assert.equal(status([trade({exit: 4010})], {stop_losses: null}).left, 50);
  assert.equal(status([trade({exit: 4000})]).state, 'clear');
  assert.equal(status([trade({exit: null})]).state, 'open');
  assert.equal(status([trade({exit: null})]).left, 50);
});

test('clean days start again after a broken rule', () => {
  const state = run([trade({date: '2026-05-01'}), trade({date: '2026-05-10', plan: 'No'}), trade({date: '2026-05-12'})]);
  const clean = cleanRun(state.days, '2026-05-15', 60);
  assert.equal(clean.days, 5);
  assert.equal(clean.best, 9);
  assert.equal(clean.brokenOn, '2026-05-10');
  assert.deepEqual(clean.beads.map((b) => b.traded), [false, true, false, false, false]);
  assert.equal(cleanRun(state.days, '2026-05-10', 60).days, 0);
  assert.equal(cleanRun(new Map(), '2026-05-10', 60).days, 0);
  assert.equal(cleanRun(state.days, '2026-12-31', 60).beads.length, 60);
});

test('what broken rules cost', () => {
  const state = run([trade(), trade({date: '2026-05-05', plan: 'No', exit: 4010})]), c = cost(state.results, state.breaks);
  assert.deepEqual([c.kept.n, c.kept.total, c.broke.n, c.broke.total], [1, 3, 1, -1]);
  assert.deepEqual(c.byRule.map((x) => [x.rule, x.n]), [['plan', 1]]);
});

test('profit given back, missed and fixed targets', () => {
  const {results} = run([trade({exit: 4000, best: 3980}), trade({date: '2026-05-05', exit: 4000, hit_later: 'Yes'}), trade({date: '2026-05-06'}), trade({date: '2026-05-07', exit: 4010, best: 4005})]);
  const m = management(results);
  assert.deepEqual([m.gaveBack.n, m.gaveBack.total, m.missed.n, m.missed.total, m.unknown.length], [1, 2, 1, 3, 1]);
  assert.deepEqual(targets(results, [1, 2, 3]).map((t) => [t.at, t.total, t.hits]), [[1, 1, 2], [2, 3, 2], [3, 2, 1]]);
});

test('score and findings', () => {
  const state = run([trade(), trade({date: '2026-05-05', plan: 'No', lesson: ''})]), d = discipline(state.results, state.breaks, rules);
  assert.deepEqual(d.parts.map((p) => p.value), [50, 50, 100, 100, 50]);
  assert.equal(d.score, 70);
  assert.deepEqual(findings(state.results, state.breaks), []);
  assert.equal(discipline([], new Map(), rules).score, null);
});

test('the journal score', () => {
  const trades = [3970, 3970, 4010, 3970, 4000].map((exit, i) => trade({date: `2026-05-0${i + 1}`, exit, plan: i === 2 ? 'No' : 'Yes'})), state = run(trades);
  const score = journalScore(state.results, state.breaks);
  assert.deepEqual(score.parts.map((p) => p.value), [100, 100, 100, 100, 83, 80]);
  assert.equal(score.score, 94);
  assert.equal(journalScore(state.results.slice(0, 4), state.breaks), null);
  const losing = run([1, 2, 3, 4, 5].map((i) => trade({date: `2026-05-0${i}`, exit: 4010})));
  assert.deepEqual(journalScore(losing.results, losing.breaks).parts.map((p) => p.value), [0, 0, 0, 0, 0, 100]);
});

test('a prop firm challenge', () => {
  const account = {balance: 10_000, target: 2, daily_loss: 1, total_loss: 5, min_days: 2}, at = (date, money) => trade({date, money});
  const check = (...trades) => challenge(withResults(trades), account);
  assert.equal(check(at('2026-05-01', 150)).state, 'going');
  assert.equal(check(at('2026-05-01', 250)).state, 'going');  // one day more is needed
  assert.equal(check(at('2026-05-01', 150), at('2026-05-02', 60)).state, 'passed');
  assert.equal(check(at('2026-05-01', 150), at('2026-05-02', -100), at('2026-05-03', 200)).state, 'failed');
  assert.deepEqual([check(at('2026-05-01', -40), at('2026-05-01', -30)).worst, challenge([], {balance: null})], [-70, null]);
});
