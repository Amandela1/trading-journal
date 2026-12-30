import assert from 'node:assert/strict';
import test from 'node:test';
import {lotSize, work} from '../web/js/calc.js';
import {aboutLot, currencies, MARKETS, oandaSymbol, pipSize, pointValue, tidyPair} from '../web/js/markets.js';

const lots = (pair, entry, stop, risk = 60) => lotSize({account: risk, percent: 100, entry, stop, perPoint: pointValue(pair, entry)});

test('sixty dollars of risk gives the right lots on every kind of market', () => {
  assert.equal(lots('XAUUSD', 4000, 4010).lots, 0.06);
  assert.equal(lots('EURUSD', 1.1, 1.098).lots, 0.3, '20 pips at $10 a pip');
  assert.equal(lots('USDJPY', 156, 156.3).lots, 0.31, '30 pips at about $6.41 a pip');
  assert.equal(lots('USDCAD', 1.4, 1.398).lots, 0.42);
  assert.equal(lots('NAS100', 27900, 27850).lots, 1.2);
  assert.equal(lots('BTCUSD', 90000, 89000).lots, 0.06);
  assert.equal(lots('GBPJPY', 210, 210.3), null, 'needs the price of USDJPY, so there is no guess');
  assert.equal(lots('USOIL', 60, 59), null);
});

test('a yen trade is worth what the broker would pay', () => {
  const t = {pair: 'USDJPY', dir: 'BUY', entry: 156, stop: 155.7, target: 156.9, exit: 156.6, lots: 0.3, size: pointValue('USDJPY', 156), tags: [], confluence: []}, w = work(t);
  assert.equal(w.r, 2); assert.equal(w.pips, 60); assert.equal(w.risk, 57.69); assert.equal(w.pnl, 115.38);
});

test('pips', () => {
  assert.deepEqual(['XAUUSD', 'XAGUSD', 'EURUSD', 'USDJPY', 'NAS100', 'BTCUSD', 'EUR/USD', 'EURUSD.m', 'SPXUSD'].map(pipSize), [0.1, 0.01, 0.0001, 0.01, 1, 1, 0.0001, 0.0001, 1]);
  assert.deepEqual([currencies('gbp/jpy'), currencies('BTCUSD'), currencies('US30')], [['GBP', 'JPY'], null, null]);
});

test('what was typed ends up as one name', () => {
  assert.deepEqual(['gold', 'eur/usd', 'ustec', 'Nasdaq', 'NQ', 'xauusd', ' us30 ', 'btc', 'AAPL'].map(tidyPair), ['XAUUSD', 'EURUSD', 'NAS100', 'NAS100', 'NQ', 'XAUUSD', 'US30', 'BTCUSD', 'AAPL']);
});

test('NQ is not guessed: it can be the future or the index', () => {
  assert.equal(pointValue('NQ'), null); assert.match(aboutLot('NQ1!'), /NAS100/); assert.match(aboutLot('MNQH7'), /NAS100/);
  for (const [name] of MARKETS) assert.ok(aboutLot(name).length > 10, name);
  assert.match(aboutLot('USDJPY', 156), /divided by 156/); assert.match(aboutLot('GBPJPY'), /USDJPY/);
});

test('pairs get the name they have on OANDA', () => {
  assert.deepEqual(['XAUUSD', 'xauusd.m', 'EUR/USD', 'NAS100', 'US100.cash', 'US30', 'BTCUSD', 'NQ', 'NQ1!', 'MNQH7', 'ES1!', 'GER40', 'gold', 'USOIL', 'NZDUSD'].map(oandaSymbol),
    ['OANDA:XAUUSD', 'OANDA:XAUUSD', 'OANDA:EURUSD', 'OANDA:NAS100USD', 'OANDA:NAS100USD', 'OANDA:US30USD', 'OANDA:BTCUSD', 'OANDA:NAS100USD', 'OANDA:NAS100USD', 'OANDA:NAS100USD', 'OANDA:SPX500USD', 'OANDA:DE30EUR', 'OANDA:XAUUSD', 'OANDA:WTICOUSD', 'OANDA:NZDUSD']);
});
