// The time zone of TradingView's chart, in the words it knows.
import {offsetAt} from './replay.js';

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
