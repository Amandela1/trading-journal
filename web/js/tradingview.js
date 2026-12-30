// What TradingView's chart has to be told: the pair and the time zone, in its own words.
import {offsetAt} from './replay.js';

const OANDA_NAMES = {NAS100: 'NAS100USD', US100: 'NAS100USD', US30: 'US30USD', SPX500: 'SPX500USD', US500: 'SPX500USD', GER40: 'DE30EUR', UK100: 'UK100GBP', USOIL: 'WTICOUSD'};
/** What TradingView calls a pair on OANDA's feed. Endings that brokers add, as in XAUUSD.m, are left out. */
export function oandaSymbol(pair) {
  const name = pair.toUpperCase().replace(/[^A-Z0-9]/g, ''), known = Object.keys(OANDA_NAMES).find((k) => name.startsWith(k));
  return `OANDA:${known ? OANDA_NAMES[known] : /^[A-Z]{6}/.test(name) ? name.slice(0, 6) : name}`;
}

const ZONES = [
  'Etc/UTC', 'Africa/Nairobi', 'Africa/Cairo', 'Africa/Casablanca', 'Africa/Johannesburg', 'Africa/Lagos', 'America/Anchorage', 'America/Bogota', 'America/Chicago', 'America/Los_Angeles', 'America/Mexico_City',
  'America/New_York', 'America/Phoenix', 'America/Santiago', 'America/Sao_Paulo', 'Asia/Bangkok', 'Asia/Dhaka', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kathmandu', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tehran', 'Asia/Tokyo',
  'Asia/Yangon', 'Atlantic/Azores', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Sydney', 'Europe/Athens', 'Europe/London', 'Europe/Paris', 'Pacific/Auckland', 'Pacific/Honolulu', 'US/Mountain',
];
/** TradingView knows only some time zones and shows UTC for the rest. This finds one it knows whose clock reads the same all year. */
export function chartZone(zone, minute) {
  const clock = (name) => [0, 91, 182, 273].map((days) => offsetAt(minute + days * 1440, name)).join(), wanted = clock(zone);
  return ZONES.find((name) => clock(name) === wanted) || 'Etc/UTC';
}
