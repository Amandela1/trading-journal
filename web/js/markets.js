// What the journal knows about the markets people trade: their names, their pips and what one lot is worth.

const CURRENCIES = new Set('USD EUR GBP JPY CHF CAD AUD NZD SGD HKD NOK SEK DKK ZAR MXN TRY PLN CNH HUF CZK ILS INR'.split(' '));

/** Shown as suggestions. Any other name can be typed too. */
export const MARKETS = [
  ['XAUUSD', 'Gold'], ['XAGUSD', 'Silver'], ['EURUSD', 'Euro, US dollar'], ['GBPUSD', 'Pound, US dollar'], ['USDJPY', 'US dollar, yen'], ['AUDUSD', 'Australian dollar, US dollar'], ['NZDUSD', 'New Zealand dollar, US dollar'],
  ['USDCAD', 'US dollar, Canadian dollar'], ['USDCHF', 'US dollar, Swiss franc'], ['EURJPY', 'Euro, yen'], ['GBPJPY', 'Pound, yen'], ['EURGBP', 'Euro, pound'],
  ['NAS100', 'Nasdaq 100, NQ'], ['US30', 'Dow Jones'], ['SPX500', 'S&P 500'], ['GER40', 'DAX'], ['BTCUSD', 'Bitcoin'], ['ETHUSD', 'Ether'], ['USOIL', 'US oil'],
];

const plain = (pair) => String(pair ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The two currencies of a currency pair, or null for anything else. */
export function currencies(pair) {
  const name = plain(pair), two = [name.slice(0, 3), name.slice(3, 6)];
  return name.length >= 6 && two.every((c) => CURRENCIES.has(c)) ? two : null;
}

/** What traders call one pip. Gold counts in 0.1, indices and crypto in whole points. */
export function pipSize(pair) {
  if (pair.includes('XAU')) return 0.1;
  if (pair.includes('XAG')) return 0.01;
  const two = currencies(pair);
  return !two ? 1 : two[1] === 'JPY' ? 0.01 : 0.0001;
}

const ONE = /^(NAS|US100|USTEC|NDX|US30|DJ30|WS30|SPX|US500|SP500)|^(BTC|ETH)USD/;
/**
 * Dollars for one lot when price moves by 1.00. Null when it can't be known from the name, so nobody trades on a guess.
 * A pair that starts with the dollar is paid in the other currency, so it needs the price too.
 */
export function pointValue(pair, price = null) {
  const name = plain(pair), two = currencies(name);
  if (name.startsWith('XAUUSD')) return 100;
  if (name.startsWith('XAGUSD')) return 5000;
  if (two) return two[1] === 'USD' ? 100_000 : two[0] === 'USD' && price > 0 ? Number((100_000 / price).toFixed(4)) : null;
  return ONE.test(name) ? 1 : null;
}

const isNq = (pair) => /^M?NQ([A-Z]?\d{0,4})$/.test(plain(pair));
/** One line about what a lot is worth: what was filled in, or how to find it. */
export function aboutLot(pair, price = null) {
  const two = currencies(pair), value = pointValue(pair, price);
  if (isNq(pair)) return 'On MetaTrader NQ is called NAS100. For the futures contract itself, type 20 ($2 for the micro).';
  if (two && two[0] === 'USD' && two[1] !== 'USD') return value ? `Worked out from your entry: 100,000 divided by ${price}.` : 'Filled in when you type the entry.';
  if (two && !value) return two[1] === 'JPY' ? 'Type 100,000 divided by the price of USDJPY.' : `Type 100,000 times what one ${two[1]} costs in dollars.`;
  if (value === 1) return 'Usual for this market. Your broker may differ: in MetaTrader right-click the pair and open Specification.';
  return value ? `${value.toLocaleString('en-US')} for ${plain(pair)}.` : 'What you make with 1 lot when price moves by 1.00. In MetaTrader, right-click the pair and open Specification.';
}

const NICKNAMES = {GOLD: 'XAUUSD', XAU: 'XAUUSD', SILVER: 'XAGUSD', XAG: 'XAGUSD', US100: 'NAS100', USTEC: 'NAS100', NASDAQ: 'NAS100', NASDAQ100: 'NAS100', NDX: 'NAS100', NAS: 'NAS100', BITCOIN: 'BTCUSD', BTC: 'BTCUSD', ETH: 'ETHUSD', DOW: 'US30', DAX: 'GER40'};
/** The name the journal uses for what was typed, so that gold and XAU/USD end up as one market. */
export function tidyPair(text) {
  const typed = String(text ?? '').trim().toUpperCase(), name = plain(typed);
  return NICKNAMES[name] || (/^[A-Z]{3}[/ _-][A-Z]{3}$/.test(typed) ? name : typed);
}

const OANDA = [
  [/^(NAS|US100|USTEC|NDX)|^M?NQ([A-Z]?\d{0,4})$/, 'NAS100USD'], [/^(US30|DJ30|WS30)|^M?YM([A-Z]?\d{0,4})$/, 'US30USD'], [/^(SPX|US500|SP500)|^M?ES([A-Z]?\d{0,4})$/, 'SPX500USD'], [/^(GER|DE)[34]0|^DAX/, 'DE30EUR'], [/^UK100/, 'UK100GBP'],
  [/^(JP225|JPN225)/, 'JP225USD'], [/^(USOIL|WTI|XTI)|^M?CL([A-Z]?\d{0,4})$/, 'WTICOUSD'], [/^(UKOIL|BRENT|XBR)/, 'BCOUSD'], [/^M?GC([A-Z]?\d{0,4})$/, 'XAUUSD'],
];
/** What TradingView calls a pair on OANDA's feed. Endings that brokers add, as in XAUUSD.m, are left out. */
export function oandaSymbol(pair) {
  const name = plain(tidyPair(pair)), known = OANDA.find(([test]) => test.test(name));
  return `OANDA:${known ? known[1] : /^[A-Z]{6}/.test(name) ? name.slice(0, 6) : name}`;
}
