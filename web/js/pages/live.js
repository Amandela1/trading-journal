import {fullScreen} from '../fullscreen.js';
import {oandaSymbol} from '../markets.js';
import {pairChoices} from '../pairbox.js';
import {dayStatus} from '../rules.js';
import {store, today} from '../store.js';
import {chartZone} from '../tradingview.js';
import {h, select} from '../ui.js';
import {rulesStrip} from './dashboard.js';
import {checkBeforeTrade} from './day.js';

const HOST = 'https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en';
let pair = '';

/** TradingView's own chart in a frame. The frame is another website, so it can't see anything in the journal. */
function chart(symbol) {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches, {theme, timezone} = store.settings, emas = store.backtests[0]?.state.view.emas || [50, 200];
  const wanted = {
    symbol, interval: '15', timezone: chartZone(timezone, Math.floor(Date.now() / 60_000)), theme: theme === 'system' ? (dark ? 'dark' : 'light') : theme, style: '1', autosize: true, width: '100%', height: '100%',
    allow_symbol_change: true, hide_side_toolbar: innerWidth < 700, hide_top_toolbar: false, hide_legend: false, hide_volume: true, withdateranges: innerWidth >= 700, save_image: true,
    studies: emas.map((length) => ({id: 'MAExp@tv-basicstudies', inputs: {length}})),
  };
  return h('iframe', {src: `${HOST}#${encodeURIComponent(JSON.stringify(wanted))}`, title: `Live chart of ${symbol}`, allow: 'fullscreen; clipboard-write', referrerPolicy: 'no-referrer', sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads'});
}

export function livePage() {
  const date = today(), pairs = pairChoices(), status = dayStatus(store.dayStats.get(date), store.settings.rules, store.days.get(date)?.planned, date);
  if (!pairs.some(([name]) => name === pair)) pair = pairs[0][0];
  const tools = status.state === 'clear' ? checkBeforeTrade(status.left, pair) : null;
  const box = h('div.live'), full = fullScreen(box), close = full.toggle('btn2.small.if-filling'), open = h('a.btn2', {target: '_blank', rel: 'noopener'}, 'Open in TradingView');
  const draw = () => {
    const symbol = oandaSymbol(pair);
    open.href = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;
    box.replaceChildren(chart(symbol), h('div.foot', h('p.credit', h('a', {href: `https://www.tradingview.com/symbols/${symbol.replace(':', '-')}/`, target: '_blank', rel: 'noopener'}, 'Chart by TradingView'), ', prices from OANDA. The candle here moves about every 5 seconds. On TradingView itself it moves about once a second, so time your entry there.'), close));
  };
  const choose = select(pairs.map(([name, label]) => [name, label ? `${name}, ${label}` : name]), pair, {'aria-label': 'Pair', onchange: () => { pair = choose.value; draw(); tools?.usePair(pair); }});
  draw();
  return h('div.page.board', h('header.title', h('div', h('h1', 'Live chart'), h('p.quiet', 'The market now, next to your rules')), h('div.actions', choose, full.toggle(), open, h('a.btn', {href: '#/trade/new'}, 'Log a trade'))),
    rulesStrip(), box, tools);
}
