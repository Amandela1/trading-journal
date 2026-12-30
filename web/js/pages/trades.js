import {store} from '../store.js';
import {day, fmt, go, button, h, input, maybe, plural, select, side, tone} from '../ui.js';

const filter = {text: '', show: ''};

export function tradesPage() {
  const list = h('div'), search = input('search', filter.text, {placeholder: 'Search notes, setups, pairs', 'aria-label': 'Search trades'});
  const show = select([['', 'All trades'], ['win', 'Wins'], ['loss', 'Losses'], ['even', 'Break-evens'], ['open', 'Still open'], ['broke', 'Broke a rule'], ['kept', 'Kept every rule'], ['best', 'Missing the best price']], filter.show, {'aria-label': 'Show'});
  const test = {
    '': () => true, win: (t) => t.r > 0, loss: (t) => t.r < 0, even: (t) => t.r === 0, open: (t) => t.exit === null, broke: (t) => store.breaks.get(t.id).length > 0, kept: (t) => !store.breaks.get(t.id).length,
    best: (t) => t.r !== null && t.r <= 0 && t.best === null,
  };
  const draw = () => {
    filter.text = search.value; filter.show = show.value;
    const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
    const found = store.results.toReversed().filter(test[filter.show]).filter((t) => { const all = [t.pair, side(t.dir), t.date, day(t.date), t.setup, t.scenario, t.reason, t.mistakes, t.lesson, t.emotion, t.session, ...t.tags, ...t.confluence].join(' ').toLowerCase(); return words.every((w) => all.includes(w)); });
    list.replaceChildren(h('p.quiet', plural(found.length, 'trade')), h('ul.cards', found.map((t) => {
      const broken = store.breaks.get(t.id);
      return h('li', h('a', {href: `#/trade/${t.id}`}, t.images.length ? h('img', {src: `/api/screenshots/${t.images[0]}`, loading: 'lazy', alt: ''}) : h('span.nopic', 'No chart'),
        h('span.main', h('b', `${side(t.dir)} ${t.pair}`), h('span.quiet', [day(t.date), t.setup, t.emotion].filter(Boolean).join(', ')), broken.length ? h('small.bad', broken[0].text, broken.length > 1 ? ` And ${broken.length - 1} more.` : '') : null, t.lesson ? h('span.lesson', t.lesson) : null),
        h('span.result', h('b', {class: tone(t.r)}, t.exit === null ? 'Open' : maybe(t.r, fmt.r)), h('small', maybe(t.pnl, fmt.usd)))));
    })));
  };
  search.addEventListener('input', draw); show.addEventListener('change', draw);
  draw();
  return h('div.page', h('header.title', h('h1', 'Trades'), h('div.actions', button('Log a trade', () => go('#/trade/new'), 'btn'))),
    store.trades.length ? [h('div.filters', search, show), list] : h('section.sheet', h('h2', 'No trades yet'), h('p', 'Log your first one, or load a backup on the Settings page.')));
}
