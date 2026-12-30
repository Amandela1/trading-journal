import {FIELDS, findTable, toTrades, twin} from '../broker.js';
import {work} from '../calc.js';
import {readRows} from '../files.js';
import {chosen, homeOf, importTrades, store} from '../store.js';
import {attempt, button, day, field, fmt, go, h, input, maybe, plural, select, side, toast, tone, unsaved} from '../ui.js';

const HELP = [
  ['MetaTrader 5', 'Open the History tab, right-click a trade, choose Report, then Open XML or HTML.'],
  ['MetaTrader 4', 'Open the Account History tab, right-click a trade and choose Save as Report.'],
  ['TradingView', 'In the trading panel open History, then choose Export data.'],
  ['OANDA and other websites', 'Find the transaction history and download it as CSV or Excel.'],
];
const SHOWN = 400;

export function importPage() {
  const result = h('div.stack'), problem = h('p.bad', {role: 'alert'}), file = h('input', {type: 'file', accept: '.csv,.txt,.tsv,.htm,.html,.xlsx', onchange: () => { if (file.files[0]) open(file.files[0]); }});
  const drop = h('label.drop', h('b', 'Choose a file'), h('span.quiet', 'or drop it here. CSV, Excel or HTML'), file);
  drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => { event.preventDefault(); drop.classList.remove('over'); if (event.dataTransfer.files[0]) open(event.dataTransfer.files[0]); });

  const open = async (picked) => {
    problem.textContent = ''; result.replaceChildren(h('p.quiet', {role: 'status'}, `Reading ${picked.name}…`));
    try {
      const rows = await readRows(picked), table = findTable(rows);
      if (!table || !table.body.length) throw new Error('No table of trades was found in that file. It needs headings such as Symbol, Type, Volume and Price, with at least one trade under them.');
      check(table);
    } catch (error) { result.replaceChildren(); problem.textContent = error.message; }
    file.value = '';
  };

  /** Shows what was read, lets the columns be corrected, and adds only what is ticked. */
  const check = (table) => {
    const accounts = store.settings.accounts, first = toTrades(table, table.map), map = {...table.map};
    const account = select(accounts.map((a) => [a.id, a.name]), accounts.some((a) => a.id === chosen()?.id) ? chosen().id : accounts[0].id), shift = select(Array.from({length: 25}, (_, i) => { const n = i - 12; return [String(n), n ? `${n > 0 ? 'Add' : 'Take off'} ${plural(Math.abs(n), 'hour')}` : 'Same as my clock']; }), '0');
    const units = select([['lots', 'Lots'], ['units', 'Units']], first.units ? 'units' : 'lots'), order = first.sure ? null : select([['dmy', 'Day first, 31/12'], ['mdy', 'Month first, 12/31']], first.order);
    const columns = Object.entries(FIELDS).map(([key, name]) => { const node = select([['', 'Not in the file'], ...table.heading.map((text, i) => [String(i), text || `Column ${i + 1}`])], map[key] === undefined ? '' : String(map[key]), {onchange: () => { if (node.value === '') delete map[key]; else map[key] = Number(node.value); draw(); }}); return field(name, node); });
    const summary = h('div'), body = h('tbody'), message = h('p.bad', {role: 'alert'}), add = h('button.btn', {type: 'button', onclick: () => send()});
    let list = [];
    const count = () => { const n = list.filter((x) => x.on).length; add.textContent = n ? `Add ${plural(n, 'trade')}` : 'Nothing to add'; add.disabled = !n; };
    const draw = () => {
      const read = toTrades(table, map, {account: account.value, shift: Number(shift.value), units: units.value === 'units', order: order?.value || null}), mine = store.trades.map((t) => ({...t, account: homeOf(t).id}));
      list = read.trades.map((t) => { const same = twin(t, mine); return {t, same, on: !same}; });
      const twins = list.filter((x) => x.same).length, noStop = list.filter((x) => !x.t.stop).length, total = list.reduce((s, x) => s + (work(x.t).pnl || 0), 0);
      summary.replaceChildren(h('p', h('b', plural(list.length, 'trade')), ` found, ${fmt.usd(total)} in all.`, read.left ? ` ${plural(read.left, 'row')} left out, such as deposits and cancelled orders.` : ''),
        twins ? h('p', `${plural(twins, 'trade')} ${twins === 1 ? 'looks' : 'look'} like one you already logged, so ${twins === 1 ? 'it is' : 'they are'} not ticked.`) : '', noStop ? h('p.quiet', `${plural(noStop, 'trade')} ${noStop === 1 ? 'has' : 'have'} no stop loss in the file. ${noStop === 1 ? 'It counts' : 'They count'} in dollars and pips, but not in R until you add the stop.`) : '',
        list.length ? '' : h('p.bad', 'With these columns no row reads as a trade. Check the columns below.'));
      body.replaceChildren(...list.slice(0, SHOWN).map((x) => { const w = work(x.t), tick = input('checkbox', 'on', {checked: x.on, 'aria-label': `Add ${side(x.t.dir)} ${x.t.pair} of ${day(x.t.date)}`, onchange: () => { x.on = tick.checked; count(); }});
        return h('tr', h('td', tick), h('td', `${day(x.t.date)} ${x.t.time}`), h('td', `${side(x.t.dir)} ${x.t.pair}`), h('td.num', String(x.t.lots)), h('td.num', String(x.t.entry)), h('td.num', maybe(x.t.exit, String)), h('td.num', {class: tone(w.won)}, x.t.exit === null ? 'Open' : maybe(w.pnl, fmt.usd)), h('td', x.same ? h('a', {href: `#/trade/${x.same.id}`, target: '_blank'}, 'Already logged') : '')); }));
      count();
    };
    const send = async () => {
      const total = await attempt(add, message, () => importTrades(list.filter((x) => x.on).map((x) => x.t), (n) => { add.textContent = `Adding, ${n} done`; }));
      if (!total) { count(); return; }
      unsaved.dirty = false;
      const text = [total.added ? `${plural(total.added, 'trade')} added.` : '', total.closed ? `${plural(total.closed, 'open trade')} closed.` : '', total.skipped ? `${total.skipped} already here, left as they were.` : ''].filter(Boolean).join(' ');
      result.replaceChildren(h('section.sheet', h('h2', 'Your trades are in'), h('p', {role: 'status'}, text), h('p', 'The broker knows the prices. Only you know why you took each trade and how you felt, and that is where the lessons are.'),
        h('div.actions', button('See the dashboard', () => go('#/dashboard'), 'btn'), total.added ? button('Add my notes', () => go('#/trades/todo')) : null)));
      toast(text);
    };
    for (const node of [account, shift, units, order].filter(Boolean)) node.addEventListener('change', draw);
    draw();
    result.replaceChildren(h('section.sheet.stack', h('h2', 'Check what was read'), summary, h('div.grid', accounts.length > 1 ? field('Into which account?', account) : null, field('Time in the file', shift, 'Brokers often use their own clock'), field('Size is counted in', units), order ? field('Dates are written', order) : null),
      h('details', {open: !list.length}, h('summary', 'Which column holds what'), h('div.grid', columns)),
      list.length ? h('div.scroll', {tabIndex: 0, role: 'region', 'aria-label': 'Trades in the file'}, h('table', h('thead', h('tr', ['Add', 'Opened', 'Trade', 'Lots', 'Entry', 'Exit', 'Result', ''].map((x) => h('th', x)))), body)) : null,
      list.length > SHOWN ? h('p.quiet', `The first ${SHOWN} are shown. All ${list.length} are added.`) : null, message, h('div.actions', add, button('Choose another file', () => { result.replaceChildren(); file.click(); }))));
  };

  return h('div.page', h('header.title', h('div', h('h1', 'Import trades'), h('p.quiet', 'Loading the same file twice never adds a trade twice'))), h('section.sheet.stack', drop, problem, h('details', {open: true}, h('summary', 'Where to find the file'), h('dl.facts', HELP.map(([k, v]) => [h('dt', k), h('dd', v)])))), result);
}
