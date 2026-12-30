import {api} from './api.js';
import * as calc from './calc.js';
import * as charts from './charts.js';
import * as account from './account.js';
import * as form from './form.js';
import {$, el, fmt, day, side, tone, maybe} from './format.js';

let trades = [];
let timezone = 'Africa/Addis_Ababa';
let allReviews = false;
let restorable = null;
let toastTimer = 0;

const today = () => new Date().toLocaleDateString('sv-SE', {timeZone: timezone});
const openById = (id) => { const t = trades.find((x) => x.id === id); if (t) form.openTrade(t); };
const link = (text, id) => el('button', {type: 'button', className: 'link', textContent: text, onclick: () => openById(id)});

function periodStart() {
  const days = Number($('period').value);
  if (!days) return '';
  const start = new Date(`${today()}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days);
  return start.toISOString().slice(0, 10);
}

function render() {
  const results = calc.withResults(trades, {pair: $('pair').value, from: periodStart()});
  const line = calc.curve(results), numbers = calc.stats(results);
  document.querySelectorAll('[data-stat]').forEach((node) => { node.textContent = maybe(numbers[node.dataset.stat], fmt[node.dataset.format]); });
  charts.equity($('equity'), line);
  for (const by of ['plan', 'emotion', 'session', 'confluence']) charts.bars($(`by-${by}`), calc.breakdown(results, by));
  charts.months($('by-month'), calc.breakdown(results, 'month'));
  charts.risks($('risk'), line);
  const newest = results.toReversed();
  renderReviews(newest);
  renderTable(newest);
}

function renderReviews(newest) {
  $('more').hidden = allReviews || newest.length <= 6;
  $('reviews').replaceChildren(...(newest.length ? (allReviews ? newest : newest.slice(0, 6)).map((t) => el('article', {},
    t.images.length ? el('button', {type: 'button', className: 'pic', onclick: () => openById(t.id)}, el('img', {src: `/api/screenshots/${t.images[0]}`, loading: 'lazy', alt: `Chart for ${t.pair} on ${day(t.date)}`})) : null,
    el('div', {}, link(day(t.date), t.id), ` ${t.pair} ${side(t.dir)} `, el('b', {className: tone(t.r), textContent: maybe(t.r, fmt.r)})),
    el('p', {className: t.lesson ? '' : 'sub', textContent: t.lesson || 'No lesson written yet.'}),
  )) : [el('p', {className: 'sub', textContent: 'No trades here yet.'})]));
}

function renderTable(newest) {
  const cell = (text, cls = '') => el('td', {className: cls, textContent: text});
  $('rows').replaceChildren(...newest.map((t) => el('tr', {},
    el('td', {}, link(day(t.date), t.id)), cell(t.pair), cell(side(t.dir)), cell(t.outcome),
    cell(maybe(t.r, fmt.r), `r ${tone(t.r)}`), cell(maybe(t.pnl, fmt.usd), `r ${tone(t.pnl)}`), cell(maybe(t.risk, fmt.risk), 'r'), cell(maybe(t.rr, fmt.num), 'r'),
    cell(String(t.score), 'r'), cell(t.plan || '—'), cell(t.emotion || '—'), cell(t.missing.length ? `Missing ${t.missing.join(', ')}` : 'OK', t.missing.length ? 'bad' : 'sub'),
  )));
}

function setTrades(next) {
  trades = next;
  const chosen = $('pair').value, pairs = [...new Set(trades.map((t) => t.pair))].sort();
  $('pair').replaceChildren(new Option('All pairs', ''), ...pairs.map((p) => new Option(p, p)));
  $('pair').value = pairs.includes(chosen) ? chosen : '';
  $('empty').hidden = trades.length > 0;
  render();
}

async function load() { setTrades(await api('GET', '/trades')); }

function toast(text, undo = null) {
  clearTimeout(toastTimer);
  restorable = undo;
  $('toast-text').textContent = text;
  $('undo').hidden = !undo;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 15_000 : 4_000);
}

async function enter(email) {
  $('account-email').textContent = email;
  $('app').hidden = false;
  try { await load(); } catch (error) { if (error.status !== 401) toast(error.message); }
}

function setUpTools() {
  $('checklist').addEventListener('change', () => {
    const all = [...document.querySelectorAll('#checklist input')].every((box) => box.checked);
    $('verdict').textContent = all ? 'All six of your rules are met.' : 'Not every rule is met yet.';
    $('verdict').className = all ? 'verdict good' : 'verdict';
  });
  const value = (id) => $(id).value === '' ? null : Number($(id).value);
  const size = () => {
    const s = calc.lotSize({account: value('c-account'), percent: value('c-percent'), entry: value('c-entry'), stop: value('c-stop')});
    const note = (textContent, className = 'sub') => el('p', {textContent, className});
    let lines;
    if (!s) lines = [note('Enter an entry and a stop to see your risk.')];
    else if (s.lots === null) lines = [note(`0.03 lots would risk ${fmt.risk(s.smallest * 3)} on this stop.`), note('Add your account size and risk to get a lot size.')];
    else if (s.lots < 0.01) lines = [note(`Even 0.01 lots risks ${fmt.risk(s.smallest)}, more than your ${fmt.risk(s.limit)} limit.`, 'verdict bad')];
    else lines = [note(`${s.lots.toFixed(2)} lots`, 'big'), note(`Risks ${fmt.risk(s.risk)} of your ${fmt.risk(s.limit)} limit.`)];
    $('size').replaceChildren(...lines);
  };
  $('calculator').addEventListener('input', size);
  size();
}

function setUpViewer() {
  const picture = $('viewer-image');
  $('viewer-close').addEventListener('click', () => $('viewer').close());
  picture.addEventListener('click', () => picture.classList.toggle('full'));
}
function view(id) {
  $('viewer-image').src = `/api/screenshots/${id}`;
  $('viewer-image').classList.remove('full');
  $('viewer').showModal();
}

async function start() {
  account.setup({entered: async (email, isNew) => { await enter(email); if (isNew) $('open-account').click(); }});
  form.setup({
    view,
    changed: () => load().catch(() => {}),
    saved: (trade) => { setTrades([...trades.filter((t) => t.id !== trade.id), trade]); toast('Trade saved.'); },
    deleted: (trade) => { setTrades(trades.filter((t) => t.id !== trade.id)); toast('Trade deleted.', trade.id); },
  });
  setUpTools();
  setUpViewer();
  $('new-trade').addEventListener('click', () => form.openNew(timezone));
  $('empty-load').addEventListener('click', () => $('open-account').click());
  $('period').addEventListener('change', render);
  $('pair').addEventListener('change', render);
  $('more').addEventListener('click', () => { allReviews = true; render(); });
  $('undo').addEventListener('click', async () => {
    try { const trade = await api('POST', `/trades/${restorable}/restore`); setTrades([...trades, trade]); toast('Trade put back.'); } catch (error) { toast(error.message, restorable); }
  });
  addEventListener('trades-changed', () => load().catch((error) => toast(error.message)));
  addEventListener('logged-out', () => { $('account').close(); account.showEntry({email: $('account-email').textContent}); });
  let width = innerWidth, timer = 0;
  addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!$('app').hidden) render(); }, 150);
  });

  try {
    const me = await api('GET', '/me');
    timezone = me.timezone;
    $('starting').hidden = true;
    if (me.email) await enter(me.email); else account.showEntry({needsSetup: me.needs_setup});
  } catch (error) {
    $('starting').textContent = error.message;
  }
}

start();
