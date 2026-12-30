import {accountOf, filtered, store, unit} from '../store.js';
import {both, button, day, go, h, hideMoney, input, plural, select, side, tone} from '../ui.js';
import {viewBar} from '../viewbar.js';

const filter = {text: '', show: ''};

export function tradesPage(open) {
  if (open === 'todo') filter.show = 'todo';
  const list = h('div'), search = input('search', filter.text, {placeholder: 'Search notes, setups, pairs', 'aria-label': 'Search trades'});
  const show = select([['', 'All trades'], ['win', 'Wins'], ['loss', 'Losses'], ['even', 'Break-evens'], ['open', 'Still open'], ['broke', 'Broke a rule'], ['kept', 'Kept every rule'], ['todo', 'Still need your notes'], ['stop', 'Missing the stop loss'], ['best', 'Missing the best price']], filter.show, {'aria-label': 'Show'});
  const test = {
    '': () => true, win: (t) => t.won > 0, loss: (t) => t.won < 0, even: (t) => t.won === 0, open: (t) => t.exit === null, broke: (t) => store.breaks.get(t.id).length > 0, kept: (t) => !store.breaks.get(t.id).length,
    best: (t) => t.r !== null && t.won <= 0 && t.best === null, stop: (t) => t.stop === null, todo: (t) => !t.emotion && !t.plan && !t.lesson,
  };
  const draw = () => {
    filter.text = search.value; filter.show = show.value;
    const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
    const u = unit(), many = store.settings.accounts.length > 1 && store.account === 'all', found = filtered().toReversed().filter(test[filter.show]).filter((t) => { const all = [t.pair, side(t.dir), t.date, day(t.date), t.setup, t.scenario, t.reason, t.mistakes, t.lesson, t.emotion, t.session, ...t.tags, ...t.confluence].join(' ').toLowerCase(); return words.every((w) => all.includes(w)); });
    list.replaceChildren(h('p.quiet', plural(found.length, 'trade')), h('ul.cards', found.map((t) => {
      const broken = store.breaks.get(t.id), [main, more] = both(t, u);
      return h('li', h('a', {href: `#/trade/${t.id}`}, t.images.length ? h('img', {src: `/api/screenshots/${t.images[0]}`, loading: 'lazy', alt: ''}) : h('span.nopic', 'No chart'),
        h('span.main', h('b', `${side(t.dir)} ${t.pair}`), h('span.quiet', [day(t.date), many ? accountOf(t.account).name : '', t.setup, t.emotion].filter(Boolean).join(', ')), broken.length ? h('small.bad', hideMoney(broken[0].text), broken.length > 1 ? ` And ${broken.length - 1} more.` : '') : null, t.lesson ? h('span.lesson', t.lesson) : null),
        h('span.result', h('b', {class: tone(t.won)}, main), h('small', more))));
    })));
  };
  search.addEventListener('input', draw); show.addEventListener('change', draw);
  draw();
  return h('div.page', h('header.title', h('h1', 'Trades'), h('div.actions', button('Log a trade', () => go('#/trade/new'), 'btn'), h('a.btn2', {href: '#/import'}, 'Import trades'))),
    store.trades.length ? [viewBar(), h('div.filters', search, show), list] : h('section.sheet', h('h2', 'No trades yet'), h('p', 'Log your first one, or import your history from your broker.')));
}
