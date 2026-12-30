import assert from 'node:assert/strict';
import test from 'node:test';
import {chartZone} from '../web/js/tradingview.js';

test('a time zone TradingView does not know becomes one with the same clock', () => {
  const winter = Date.parse('2026-12-30T13:00Z') / 60_000, summer = Date.parse('2026-07-01T13:00Z') / 60_000;
  for (const now of [winter, summer]) {
    assert.deepEqual(['Africa/Addis_Ababa', 'Asia/Calcutta', 'Europe/Berlin', 'America/Toronto', 'Africa/Accra', 'Asia/Singapore'].map((z) => chartZone(z, now)), ['Africa/Nairobi', 'Asia/Kolkata', 'Europe/Paris', 'America/New_York', 'Etc/UTC', 'Asia/Shanghai']);
    assert.equal(chartZone('Pacific/Marquesas', now), 'Etc/UTC');
  }
});
