import assert from 'node:assert/strict';
import test from 'node:test';
import {chartZone, oandaSymbol} from '../web/js/tradingview.js';

test('pairs get the name they have on OANDA', () => {
  assert.deepEqual(['XAUUSD', 'xauusd.m', 'EUR/USD', 'NAS100', 'US100.cash', 'US30', 'BTCUSD'].map(oandaSymbol), ['OANDA:XAUUSD', 'OANDA:XAUUSD', 'OANDA:EURUSD', 'OANDA:NAS100USD', 'OANDA:NAS100USD', 'OANDA:US30USD', 'OANDA:BTCUSD']);
});

test('a time zone TradingView does not know becomes one with the same clock', () => {
  const winter = Date.parse('2026-12-30T13:00Z') / 60_000, summer = Date.parse('2026-07-01T13:00Z') / 60_000;
  for (const now of [winter, summer]) {
    assert.deepEqual(['Africa/Addis_Ababa', 'Asia/Calcutta', 'Europe/Berlin', 'America/Toronto', 'Africa/Accra', 'Asia/Singapore'].map((z) => chartZone(z, now)), ['Africa/Nairobi', 'Asia/Kolkata', 'Europe/Paris', 'America/New_York', 'Etc/UTC', 'Asia/Shanghai']);
    assert.equal(chartZone('Pacific/Marquesas', now), 'Etc/UTC');
  }
});
