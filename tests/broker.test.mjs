import assert from 'node:assert/strict';
import test from 'node:test';
import {findTable, guess, moment, number, pairName, readCsv, toTrades, twin} from '../web/js/broker.js';

const read = (text, options) => { const table = findTable(readCsv(text)); return toTrades(table, table.map, options); };
const short = (t) => [t.date, t.time, t.pair, t.dir, t.lots, t.entry, t.exit, t.stop, t.target, t.size, t.money];

test('a MetaTrader 5 report, where Time and Price come twice', () => {
  const rows = [['Trade History Report'], ['Account:', '123', '', ''], ['Positions'],
    ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Time', 'Price', 'Commission', 'Swap', 'Profit'],
    ['2026.11.10 12:15:09', '9001', 'XAUUSD.r', 'sell', '0.03', '4 120.50', '4 132.00', '4 085.00', '2026.11.10 18:40:11', '4 085.00', '-0.21', '0.00', '106.50'],
    ['2026.11.11 09:00:00', '9002', 'EURUSD', 'buy', '0.10', '1.10000', '', '', '2026.11.11 10:00:00', '1.09900', '-0.70', '-0.10', '-10.00'],
    ['Orders'], ['Open Time', 'Order', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Time', 'State', '', 'Comment'], ['2026.11.10 12:15:09', '1', 'XAUUSD.r', 'sell', '0.03 / 0.03', 'market', '', '', '2026.11.10 12:15:09', 'filled', '', '']];
  const table = findTable(rows), {trades, left, units} = toTrades(table, table.map, {shift: 1});
  assert.deepEqual([left, units], [0, false]);
  assert.deepEqual(trades.map(short), [
    ['2026-11-10', '13:15', 'XAUUSD', 'SELL', 0.03, 4120.5, 4085, 4132, 4085, 100, 106.29],
    ['2026-11-11', '10:00', 'EURUSD', 'BUY', 0.1, 1.1, 1.099, null, null, 100000, -10.8]]);
  assert.equal(trades[0].ref, '9001');
});

test('a MetaTrader 4 statement leaves out deposits and pending orders', () => {
  const {trades, left} = read(`Ticket,Open Time,Type,Size,Item,Price,S / L,T / P,Close Time,Price,Commission,Taxes,Swap,Profit
1,2026.05.01 10:00,balance,,,,,,,,,,,1000.00
2,2026.05.01 11:00,buy,0.05,xauusd,4000.00,3990.00,4020.00,2026.05.01 12:00,4020.00,0.00,0.00,0.00,100.00
3,2026.05.01 11:00,sell limit,0.05,xauusd,4100.00,0.00,0.00,2026.05.01 12:00,4000.00,0,0,0,cancelled`);
  assert.equal(left, 2);
  assert.deepEqual(trades.map(short), [['2026-05-01', '11:00', 'XAUUSD', 'BUY', 0.05, 4000, 4020, 3990, 4020, 100, 100]]);
});

test('one row for each fill, in units, as OANDA counts them', () => {
  const {trades, units, perFill} = read(`Transaction ID,Transaction Date,Transaction Type,Instrument,Units,Direction,Price,PL,Financing
101,2026-11-12 08:00:00,ORDER_FILL,XAU/USD,2,Sell,3950.0,0.0,0.0
102,2026-11-12 08:05:00,ORDER_FILL,XAU/USD,1,Sell,3944.0,0.0,0.0
103,2026-11-12 08:06:00,STOP_LOSS_ORDER,XAU/USD,,,3960.0,,
104,2026-11-12 14:00:00,ORDER_FILL,XAU/USD,3,Buy,3918.0,90.0,-0.5
105,2026-11-13 09:00:00,ORDER_FILL,NAS100/USD,0.5,Buy,24800,0,0`);
  assert.deepEqual([units, perFill], [true, true]);
  assert.deepEqual(trades.map(short), [
    ['2026-11-12', '08:00', 'XAUUSD', 'SELL', 0.03, 3948, 3918, null, null, 100, 89.5],
    ['2026-11-13', '09:00', 'NAS100', 'BUY', 0.5, 24800, null, null, null, 1, null]]);
});

test('TradingView orders: the fill price and time count, limit and stop prices do not', () => {
  const {trades, left} = read(`Symbol,Side,Type,Qty,Limit Price,Stop Price,Fill Price,Status,Commission,Placing Time,Closing Time,Order ID
OANDA:XAUUSD,Sell,Limit,3,4000,,4000,Filled,,2026-12-01 07:00:00,2026-12-01 09:30:00,11
OANDA:XAUUSD,Buy,Stop,3,,4010,,Cancelled,,2026-12-01 09:30:00,2026-12-01 12:00:00,12
OANDA:XAUUSD,Buy,Limit,3,3970,,3970,Filled,,2026-12-01 09:30:00,2026-12-01 12:00:00,13`, {units: true});
  assert.equal(left, 1);
  assert.deepEqual(trades.map(short), [['2026-12-01', '09:30', 'XAUUSD', 'SELL', 0.03, 4000, 3970, null, null, 100, null]]);
});

test('a fill that closes one position and opens the opposite one', () => {
  const {trades} = read('Symbol,Side,Qty,Fill Price,Closing Time\nEURUSD,Buy,1,1.10,2026-12-01 09:00\nEURUSD,Sell,3,1.12,2026-12-01 10:00\nEURUSD,Buy,2,1.11,2026-12-01 11:00', {units: false});
  assert.deepEqual(trades.map((t) => [t.dir, t.lots, t.entry, t.exit]), [['BUY', 1, 1.1, 1.12], ['SELL', 2, 1.12, 1.11]]);
});

test('the broker’s profit corrects the contract size', () => {
  const {trades} = read('Symbol;Side;Volume;Open time;Open price;Close time;Close price;Profit\nUSTEC;Buy;1,00;03.12.2026 10:00;24 800,0;03.12.2026 11:00;24 810,0;200,00\nUSDJPY;Sell;0,10;04.12.2026 10:00;150,000;04.12.2026 11:00;149,000;67,11');
  assert.deepEqual(trades.map((t) => [t.pair, t.date, t.size, t.money]), [['NAS100', '2026-12-03', 20, 200], ['USDJPY', '2026-12-04', 671.1, 67.11]]);
});

test('numbers, dates and names', () => {
  assert.deepEqual(['1,234.50', '1.234,50', '4 120.5', '(12.5)', '−3', '$1,000', '0,03', '', 'market', '1,250'].map((x) => number(x)), [1234.5, 1234.5, 4120.5, -12.5, -3, 1000, 0.03, null, null, 1250]);
  const day = (text, order) => { const m = moment(text, order); return m === null ? null : new Date(m * 60000).toISOString().slice(0, 16); };
  assert.deepEqual([day('2026.11.10 12:15:09'), day('03/04/2026 1:05 PM', 'mdy'), day('03/04/2026', 'dmy'), day('12 Nov 2026 08:00'), day('Nov 12, 2026, 8:00 AM'), day('2026-11-10T07:00:00.000Z'), day('nothing')],
    ['2026-11-10T12:15', '2026-03-04T13:05', '2026-04-03T00:00', '2026-11-12T08:00', '2026-11-12T08:00', '2026-11-10T07:00', null]);
  assert.deepEqual(['XAU_USD', 'XAUUSDm', 'gold', 'OANDA:XAUUSD', 'NAS100_USD', 'US30USD', 'EUR/USD', 'GBPJPY.pro'].map(pairName), ['XAUUSD', 'XAUUSD', 'XAUUSD', 'XAUUSD', 'NAS100', 'US30', 'EURUSD', 'GBPJPY']);
  assert.equal(guess(['Comment', 'Magic']).pair, undefined);
  assert.equal(findTable(readCsv('a,b\n1,2')), null);
});

test('month first is noticed, and a doubt is reported', () => {
  const file = (a, b) => `Symbol,Side,Qty,Open time,Open price,Close time,Close price\nEURUSD,Buy,1,${a} 10:00,1.1,${a} 11:00,1.2\nEURUSD,Buy,1,${b} 10:00,1.1,${b} 11:00,1.2`;
  assert.deepEqual([read(file('03/04/2026', '03/14/2026')).trades[1].date, read(file('03/04/2026', '03/14/2026')).sure], ['2026-03-14', true]);
  assert.equal(read(file('03/04/2026', '05/04/2026')).sure, false);
  assert.equal(read(file('03/04/2026', '05/04/2026'), {order: 'mdy'}).trades[0].date, '2026-03-04');
});

test('finds the trade that was already typed in', () => {
  const typed = {id: 'x', account: 'main', date: '2026-11-10', pair: 'XAUUSD', dir: 'SELL', entry: 4120};
  const from = (changes) => ({account: 'main', date: '2026-11-10', pair: 'XAUUSD', dir: 'SELL', entry: 4120.8, stop: null, ...changes});
  assert.equal(twin(from({}), [typed]), typed);
  for (const change of [{entry: 4125}, {dir: 'BUY'}, {date: '2026-11-11'}, {account: 'prop'}]) assert.equal(twin(from(change), [typed]), null);
});
