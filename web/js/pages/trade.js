import {api} from '../api.js';
import {lotSize, work} from '../calc.js';
import {pointValue} from '../markets.js';
import {lotValue, pairBox} from '../pairbox.js';
import {check, chosen, deleteTrade, homeOf, now, restoreTrade, saveTrade, store, TESTS, today} from '../store.js';
import {area, attempt, button, field, fmt, go, h, hideMoney, input, numberIn, select, shortDay, toast, tone, unsaved} from '../ui.js';

const CONFLUENCE = ['Liquidity Sweep', 'Break of Structure', 'Change of Character', 'Fair Value Gap', 'Order Block', 'Support/Resistance', 'EMA', 'Trend', 'Opening Candle', 'News'];
const NOT_PLANNED = 'Not in my plan';

const pills = (options, chosen) => h('div.pills', [...new Set([...options, ...chosen])].map((o) => h('label', input('checkbox', o, {checked: chosen.includes(o)}), h('span', o))));
const picked = (node) => [...node.querySelectorAll('input:checked')].map((b) => b.value);

export function viewer(id) {
  const image = h('img', {src: `/api/screenshots/${id}`, alt: 'Chart screenshot, select to zoom', onclick: () => image.classList.toggle('full')});
  const box = h('dialog.viewer', button('Close', () => box.close(), 'btn'), image);
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}

export function tradePage(id) {
  const current = id === 'new' ? null : store.trades.find((t) => t.id === id);
  if (id !== 'new' && !current) return h('div.page', h('h1', 'That trade is no longer here'), h('a', {href: '#/trades'}, 'See all trades'));
  const s = store.settings, stamp = now(), t = current || {date: stamp.slice(0, 10), time: stamp.slice(11, 16), pair: s.pair, lots: s.lots, size: null, confluence: [], tags: [], images: []};
  const practice = Boolean(current) && homeOf(current) === TESTS;
  let images = [...t.images], uploading = 0, alive = true;

  const f = {
    date: input('date', t.date), time: input('time', t.time), pair: pairBox(t.pair),
    dir: select([['', 'Choose'], ['SELL', 'Sell'], ['BUY', 'Buy']], t.dir), entry: input('number', t.entry), stop: input('number', t.stop), target: input('number', t.target),
    lots: input('number', t.lots), exit: input('number', t.exit), ended: input('datetime-local', t.ended), best: input('number', t.best),
    session: select([['', 'Choose'], 'Asian', 'London', 'London/NY Overlap', 'New York'], t.session), emotion: select([['', 'Choose'], 'Calm', 'Confident', 'Anxious', 'FOMO', 'Revenge', 'Bored'], t.emotion),
    plan: select([['', 'Choose'], 'Yes', 'Partially', 'No'], t.plan), rating: select([['', 'Choose'], 'A+', 'A', 'B', 'C', 'D'], t.rating),
    setup: select([['', 'None'], ...new Set([...s.setups.map((x) => x.name), t.setup].filter(Boolean))], t.setup),
    stop_move: select([['', 'Choose'], 'Not moved', 'To break-even', 'Into profit', 'Further away'], t.stop_move), hit_later: select([['', 'Not checked'], 'Yes', 'No'], t.hit_later),
    account: select((practice ? [TESTS] : s.accounts).map((a) => [a.id, a.name]), current ? homeOf(t).id : s.accounts.some((a) => a.id === chosen()?.id) ? chosen().id : s.accounts[0].id), money: input('number', t.money, {min: null, inputMode: 'text'}),
    reason: area(t.reason), mistakes: area(t.mistakes), lesson: area(t.lesson), url: input('url', t.url, {maxLength: 500, placeholder: 'https://'}),
  };
  const perPoint = lotValue(f.pair, f.entry, t.size ?? null);
  f.size = perPoint.box;
  const scenario = select([]), confluence = pills(CONFLUENCE, t.confluence), tags = pills(s.tags, t.tags);
  const strip = h('div.strip', {role: 'status'}), alarm = h('div.alarm', {hidden: true, role: 'status'}), shots = h('div.shots'), message = h('p.bad', {role: 'alert'}), after = h('div.stack'), sizeHint = h('small');

  const drawScenarios = () => {
    const titles = (store.days.get(f.date.value)?.scenarios || []).map((x) => x.title), chosen = scenario.value || t.scenario || (t.plan === 'No' ? NOT_PLANNED : '');
    scenario.replaceChildren(...[['', titles.length ? 'Choose' : 'No scenarios written for this day'], ...[...new Set([...titles, t.scenario].filter(Boolean))].map((x) => [x, x]), [NOT_PLANNED, NOT_PLANNED]].map(([v, text]) => h('option', {value: v}, text)));
    scenario.value = chosen;
  };
  const read = () => {
    const out = {id: current?.id, backtest: current?.backtest || '', images: [...images], confluence: picked(confluence), tags: picked(tags), scenario: scenario.value === NOT_PLANNED ? '' : scenario.value};
    for (const key of ['entry', 'stop', 'target', 'exit', 'lots', 'size', 'best', 'money']) out[key] = numberIn(f[key]);
    for (const key of ['date', 'time', 'pair', 'dir', 'session', 'emotion', 'plan', 'rating', 'setup', 'stop_move', 'hit_later', 'reason', 'mistakes', 'lesson', 'url', 'account', 'ended']) out[key] = f[key].value.trim();
    out.pair = out.pair.toUpperCase();
    return out;
  };
  const fact = (label, value, cls) => h('span', `${label} `, h('b', {class: cls}, value));
  const update = () => {
    const v = read(), w = work(v), {max_risk: limit} = s.rules, facts = [];
    if (w.risk !== null) facts.push(fact('Risk', fmt.cash(w.risk), limit && w.risk > limit * 1.01 ? 'bad' : ''));
    if (v.entry && v.stop && !v.size) facts.push(h('span.bad', 'Fill in $ per point to see your risk in dollars.'));
    if (w.rr !== null) facts.push(fact('Planned', `${fmt.num(w.rr)}R`));
    if (w.r !== null) facts.push(fact('Result', fmt.r(w.r), tone(w.won)));
    if (w.pnl !== null) facts.push(fact(v.money === null ? 'About' : 'Real result', fmt.usd(w.pnl), tone(w.pnl)));
    if (w.r !== null && w.bestR !== null && w.bestR - Math.max(0, w.r) >= 0.1) facts.push(fact('Given back', `${fmt.num(w.bestR - Math.max(0, w.r))}R`, 'bad'));
    strip.replaceChildren(...(facts.length ? facts : [h('span.quiet', 'Add the entry and the stop to see your risk.')]));
    const fit = limit && v.entry && v.stop ? lotSize({account: limit, percent: 100, entry: v.entry, stop: v.stop, perPoint: v.size}) : null;
    sizeHint.replaceChildren(...(fit && fit.lots >= 0.01 && fit.lots !== v.lots ? [button(`Use ${fit.lots.toFixed(2)} for your ${fmt.cash(limit)} limit`, () => { f.lots.value = fit.lots; unsaved.dirty = true; update(); }, 'link')] : []));
    const broken = v.date && v.entry ? check(v) : [];
    alarm.hidden = !broken.length;
    alarm.replaceChildren(h('b', broken.length === 1 ? 'This breaks a rule' : `This breaks ${broken.length} rules`), h('ul', broken.map((b) => h('li', hideMoney(b.text)))),
      !current && v.exit === null && s.warnings.length ? h('details', h('summary', 'Is this one of these?'), h('ul', s.warnings.map((x) => h('li', x)))) : null);
    after.hidden = v.exit === null;
  };
  const drawShots = () => shots.replaceChildren(...images.map((image, i) => h('figure', h('button.pic', {type: 'button', onclick: () => viewer(image)}, h('img', {src: `/api/screenshots/${image}`, alt: `Chart screenshot ${i + 1}`})),
    button('Remove', () => { images = images.filter((x) => x !== image); unsaved.dirty = true; drawShots(); }, 'link'))));
  const upload = async (files) => {
    const pictures = [...files].filter((x) => x.type.startsWith('image/'));
    if (!pictures.length) return;
    uploading += 1; unsaved.dirty = true; message.textContent = 'Uploading the screenshot…';
    let problem = '';
    for (const file of pictures) { try { images.push((await api('POST', '/screenshots', file)).id); } catch (error) { problem = error.message; } }
    uploading -= 1;
    if (alive) { message.textContent = problem; drawShots(); }
  };
  const problem = (v) => uploading ? 'Wait for the screenshot to finish uploading, then save.'
    : !v.date || !v.pair || v.entry === null ? 'Add a date, a pair and an entry price before saving.'
      : v.dir && v.stop !== null && v.exit === null && (v.dir === 'BUY' ? v.stop >= v.entry : v.stop <= v.entry) ? 'The stop is on the wrong side of the entry for this direction.'
        : v.best !== null && v.dir && v.exit !== null && (v.dir === 'BUY' ? v.best < Math.max(v.entry, v.exit) : v.best > Math.min(v.entry, v.exit)) ? 'The best price can’t be worse than the entry or the exit. Leave it empty if you don’t know it.' : '';

  const saveButton = h('button.btn', {type: 'submit'}, 'Save trade');
  const submit = async (event) => {
    event.preventDefault();
    const v = read();
    message.textContent = problem(v);
    if (message.textContent) return;
    const saved = await attempt(saveButton, message, () => saveTrade(v, current));
    if (!saved) return;
    alive = false; unsaved.dirty = false;
    const kept = !store.breaks.get(saved.id).length;
    toast(saved.exit === null ? 'Trade saved. Add the exit when it closes.' : kept ? 'Trade saved. You kept every rule.' : 'Trade saved. Honest entries are how this works.');
    go(homeOf(saved).kind === 'backtest' ? '#/trades' : saved.date === today() ? '#/today' : `#/day/${saved.date}`);
  };
  const remove = async () => {
    if (await attempt(removeButton, message, async () => { await deleteTrade(current.id); return true; })) {
      unsaved.dirty = false; go('#/trades');
      toast('Trade deleted.', {label: 'Undo', run: () => restoreTrade(current.id).then(() => dispatchEvent(new Event('redraw')), (error) => toast(error.message))});
    }
  };
  const removeButton = button('Delete trade', remove, 'btn2.bad');
  const lotsField = field('Lots', f.lots, sizeHint), more = h('div.grid', field('Session', f.session), field('Rating', f.rating), field('TradingView link', f.url));
  /** What a lot is worth sits with the extras when the journal knows it, and next to the lots when only the trader does. */
  const placeSize = () => { if (pointValue(f.pair.value, 1) === null && !(current && current.size && f.pair.value === current.pair)) lotsField.after(perPoint.field); else more.append(perPoint.field); };
  const form = h('form.stack', {novalidate: true, onsubmit: submit,
    oninput: (event) => {
      unsaved.dirty = true;
      if (event.target === f.pair) placeSize();
      if (event.target === f.date) drawScenarios();
      if (event.target === scenario && scenario.value) f.plan.value = scenario.value === NOT_PLANNED ? 'No' : f.plan.value === 'No' || !f.plan.value ? 'Yes' : f.plan.value;
      update();
    },
    onpaste: (event) => { const files = [...(event.clipboardData?.files || [])]; if (files.some((x) => x.type.startsWith('image/'))) { event.preventDefault(); upload(files); } }},
  h('section.sheet.stack', h('h2', 'The trade'), h('div.grid', field('Pair', f.pair), field('Side', f.dir), field('Entry', f.entry), field('Stop loss', f.stop), field('Take profit', f.target), lotsField, field('Date', f.date), field('Time', f.time), s.accounts.length > 1 && !practice ? field('Account', f.account) : null),
    strip, alarm),
  h('section.sheet.stack', h('h2', 'Why you took it'), h('div.grid.two', field('Which scenario from your plan?', scenario), field('Followed the plan?', f.plan), field('Setup', f.setup, s.setups.length ? null : 'Add your setups on the Playbook page'), field('How you felt', f.emotion)),
    h('div', h('h3', 'What lined up'), confluence), field('In your own words', f.reason),
    h('div', field('Chart screenshots', h('input', {type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, onchange: (e) => { upload(e.target.files); e.target.value = ''; }}), 'Or paste one with Ctrl+V'), shots)),
  h('section.sheet.stack', h('h2', 'When it closes'), h('p.quiet', 'Leave this empty while the trade is open.'), h('div.grid.two', field('Exit', f.exit), field('Best price it reached', f.best, 'The furthest it went your way before you were out')),
    h('div.grid.two', field('When it closed', f.ended), field('Real result in dollars, if you know it', f.money, 'From your broker, after costs. Empty means it is worked out from the lots')),
    after, h('details', h('summary', 'More details'), more)),
  message, h('div.actions', saveButton, button('Close without saving', () => { if (unsaved.mayLeave()) history.length > 1 ? history.back() : go('#/today'); }), current ? removeButton : null));
  after.append(h('div.grid.two', field('Did you move the stop?', f.stop_move), field('Did price hit your target after you were out?', f.hit_later)), h('div', h('h3', 'What went wrong, if anything'), tags), h('div.grid.two', field('More about the mistake', f.mistakes), field('What did it teach you?', f.lesson)));
  placeSize(); drawScenarios(); drawShots(); update();
  return h('div.page', h('header.title', h('h1', current ? `${current.pair}, ${shortDay(current.date)}` : 'Log a trade'), current?.dir ? h('div.actions', current.backtest && store.backtests.some((b) => b.id === current.backtest) ? h('a.btn2', {href: `#/backtest/${current.backtest}`}, 'Open its backtest') : null, h('a.btn2', {href: `#/replay/${current.id}`}, 'Replay this trade')) : null), form);
}
