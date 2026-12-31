import {api} from '../api.js';
import {advance, ema, emaAt, enter, keyLevels, kindOf, leave, next, problem, toTrade, worth} from '../backtest.js';
import {breakdown, lotSize, running, summary, withResults} from '../calc.js';
import {equity, groupBars} from '../charts.js';
import {fullScreen} from '../fullscreen.js';
import {aboutLot, pointValue} from '../markets.js';
import {bucket, group, lasted, minuteOf, offsetAt, STEPS, tradingDay, unpack, wallOf} from '../replay.js';
import {dayStatus, judge} from '../rules.js';
import {choose, deleteBacktest, realAccounts, saveBacktest, saveTrade, startBacktest, store, TESTS, today} from '../store.js';
import {addDays, area, attempt, button, day, field, fmt, go, h, hideMoney, input, maybe, numberIn, plural, select, shortDay, side, toast, tone, unitFor} from '../ui.js';
import {CARDS} from './dashboard.js';

const SPEEDS = [[0.5, 'Slow'], [2, 'Normal'], [6, 'Fast'], [20, 'Very fast']];  // candles for each second
const ENDS = {target: 'Your target was hit', stop: 'Stopped out', even: 'Out at break-even', profit: 'Your stop took profit', moved: 'Stopped out', closed: 'You closed it'};
const zone = () => store.settings.timezone;
const tradesOf = (id) => withResults(store.trades.filter((t) => t.backtest === id));
const byItself = (pair) => store.has_feed && /^[A-Z]{6}$/.test(pair);
let settling = Promise.resolve();  // the last save of a backtest that was just left
const utcDay = (minute) => new Date(minute * 60_000).toISOString().slice(0, 10);

/** Hands over candles a week at a time: hourly ones for the past, small ones for the days being played. */
function supply(pair, last) {
  const ask = async (range) => (await api('POST', byItself(pair) ? '/candles/fetch' : '/candles/read', {pair, ...range})).days;
  const source = {
    digits: 2, upTo: '',
    async start(minute) {
      const d = utcDay(minute), end = addDays(d, 5), days = await ask({start: addDays(d, -70), fine: addDays(d, -4), end: end < last ? end : last > d ? last : d});
      source.upTo = end;
      source.digits = Math.max(2, ...Object.values(days).map((x) => x.digits));
      return unpack(days);
    },
    /** The next days that hold small candles, or nothing at the end. */
    async more() {
      while (source.upTo < last) {
        const start = addDays(source.upTo, 1), end = addDays(source.upTo, 7) < last ? addDays(source.upTo, 7) : last, list = unpack(await ask({start, fine: start, end})).filter((k) => k.step < 60);
        source.upTo = end;
        if (list.length) return list;
      }
      return [];
    },
  };
  return source;
}

function player(saved, all, source) {
  const z = zone(), {digits} = source, price = (v) => v.toFixed(digits), round = (v) => Number(v.toFixed(digits)), limits = {...store.settings.rules, plan_from: null};
  const fine = all.filter((k) => k.step < 60), old = all.filter((k) => k.step >= 60 && k.t < fine[0].t), base = Math.max(1, Math.min(...fine.map((k) => k.step)));
  let test = saved, {order, position, view} = structuredClone(saved.state), at = Math.max(0, fine.findLastIndex((k) => k.t <= saved.at)), size = Math.max(view.size, base);
  let draft = null, bars = [], curves = [], shownDay = null, draws = null, timer = 0, speed = 2, loading = null, ended = false, news = null, latest = null, arming = false, pulling = '';
  const steps = STEPS.filter(([m]) => m >= base), page = h('div.replay.backtest'), box = h('div.chartbox'), clock = h('b.clock'), state = h('span'), live = h('div.livebar', {role: 'status'}), panel = h('div.stack'), results = h('section.stack'), trouble = h('div.note', {hidden: true, role: 'alert'});
  const seconds = (minute) => (minute + offsetAt(minute, z)) * 60, bar = (k) => ({time: seconds(k.t), open: k.o, high: k.h, low: k.l, close: k.c}), slot = (minute) => bucket(minute, size), done = () => tradesOf(test.id), now = () => fine[at];
  const barAt = (minute) => Math.min(slot(minute), bars.at(-1).t);  // a trade taken right at the close belongs to a candle that isn't there yet

  // --- The chart ---
  const near = (p) => p !== null && Math.abs(p / now().c - 1) < 0.2 ? p : null;  // a price that is still being typed stays off the chart
  const shape = () => position ? {Entry: position.entry, Stop: position.guard, Target: position.target} : order ? {Entry: order.entry, Stop: order.stop, Target: order.target} : draft ? {Entry: near(draft.entry) ?? now().c, Stop: near(draft.stop), Target: near(draft.target)} : {Entry: null, Stop: null, Target: null};
  const drawLevels = () => {
    shownDay = tradingDay(now().t);
    const key = view.levels ? keyLevels([...old, ...fine.slice(0, at + 1)]) : {};
    draws.levels([...Object.entries(key).map(([title, p]) => ({title, price: p})), ...view.lines.map((p) => ({title: '', price: p, own: true}))]);
  };
  const drawMarks = () => {
    const list = done().flatMap((t) => { const up = t.dir === 'BUY'; return [{minute: minuteOf(t.date, t.time, z), up, text: side(t.dir)}, {minute: minuteOf(t.ended.slice(0, 10), t.ended.slice(11), z), up: !up, out: true, text: t.r === null ? 'Out' : fmt.r(t.r)}]; });
    if (position) list.push({minute: position.opened, up: position.dir === 'BUY', text: side(position.dir)});
    draws.marks(list.filter((m) => m.minute >= bars[0].t).map((m) => ({...m, time: seconds(barAt(m.minute))})).sort((a, b) => a.time - b.time));
  };
  const drawTrade = () => {
    const now_ = shape();
    draws.lines(now_);
    draws.zone(now_.Entry === null ? null : {from: seconds(position ? Math.max(barAt(position.opened), bars[0].t) : bars.at(-1).t), to: null, entry: now_.Entry, stop: now_.Stop, target: now_.Target});
    placeHandles();
  };
  const redraw = (count) => {
    bars = group(size >= 60 ? [...old, ...fine.slice(0, at + 1)] : fine.slice(0, at + 1), size);
    curves = view.emas.map((n) => ema(bars, n));
    draws.all(bars.map(bar));
    draws.averages(curves.map((line) => line.map((value, i) => ({time: seconds(bars[i].t), value})).filter((x) => x.value !== null)));
    drawLevels(); drawMarks(); drawTrade(); words();
    if (count) draws.follow(count, bars.length);
  };
  const grow = (k) => { const t = bucket(k.t, Math.max(size, k.step)), b = bars.at(-1); if (b && b.t === t) { b.h = Math.max(b.h, k.h); b.l = Math.min(b.l, k.l); b.c = k.c; } else bars.push({t, o: k.o, h: k.h, l: k.l, c: k.c}); };
  const paint = (from) => {
    if (bars.length - from > 400) { redraw(visible()); return; }
    for (let i = from; i < bars.length; i += 1) {
      draws.last(bar(bars[i]));
      curves.forEach((line, j) => { line[i] = emaAt(bars, line, i, view.emas[j]); if (line[i] !== null) draws.average(j, {time: seconds(bars[i].t), value: line[i]}); });
    }
    if (tradingDay(now().t) !== shownDay) drawLevels();
    drawTrade(); words();
  };
  const visible = () => { const r = draws.chart.timeScale().getVisibleLogicalRange(); return r ? Math.max(20, Math.min(400, Math.round((r.to - r.from) / 1.08))) : 110; };

  // --- Lines that can be pulled ---
  const worthOf = (p) => { const x = position || order || draft, entry = shape().Entry, lots = x === draft ? sized().lots : x.lots; return p === null || !lots ? null : worth({dir: x.dir, entry, stop: x.stop, lots}, p, test).usd; };
  const handles = Object.fromEntries(['Entry', 'Stop', 'Target'].map((name) => {
    const grip = h('button.handle', {type: 'button', hidden: true, class: `of-${name.toLowerCase()}`});
    grip.addEventListener('pointerdown', (event) => { if (event.button) return; event.preventDefault(); stop(); pulling = name; before = held(); grip.setPointerCapture(event.pointerId); });
    grip.addEventListener('pointermove', (event) => { if (pulling !== name) return; const p = draws.priceAt(event.clientY - box.getBoundingClientRect().top); if (p > 0) pull(name, round(p)); });
    for (const kind of ['pointerup', 'pointercancel']) grip.addEventListener(kind, () => { if (pulling === name) { pulling = ''; drop(name); } });
    grip.addEventListener('keydown', (event) => {
      const n = {ArrowUp: 1, ArrowDown: -1}[event.key];
      if (!n) return;
      event.preventDefault(); stop(); before = held();
      pull(name, round(shape()[name] + n * 10 ** -digits * (event.shiftKey ? 100 : 10)));
      drop(name);
    });
    return [name, grip];
  }));
  let before = null;
  const held = () => structuredClone({draft, position});
  const fixed = (name) => Boolean(order) || (position && name === 'Entry');
  const placeHandles = () => {
    const prices = shape();
    for (const [name, grip] of Object.entries(handles)) {
      const p = prices[name], y = p === null || !draws ? null : draws.yOf(p);
      grip.hidden = y === null || y < 6 || y > box.clientHeight - 34;
      if (grip.hidden) continue;
      const usd = name === 'Entry' ? null : worthOf(p), text = `${name}${usd === null ? '' : ` ${fmt.usd(Math.round(usd))}`.replace('.00', '')}`;
      if (grip.textContent !== text) { grip.textContent = text; grip.setAttribute('aria-label', `${name} at ${price(p)}.${fixed(name) ? '' : ' Drag it, or use the up and down arrows.'}`); }
      grip.disabled = fixed(name);
      grip.style.top = `${y}px`;
    }
  };
  /** Moves one line. The entry of a trade that is not placed yet takes its stop and target along. */
  const pull = (name, p) => {
    if (draft) {
      if (name === 'Entry') { const by = p - (draft.entry ?? now().c); draft.entry = p; draft.stop = round(draft.stop + by); if (draft.target !== null) draft.target = round(draft.target + by); } else draft[name.toLowerCase()] = p;
      fillTicket();
    } else if (position) position = {...position, [name === 'Stop' ? 'guard' : 'target']: p};
    drawTrade();
  };
  const drop = (name) => {
    if (!position) return;
    const s = position.dir === 'BUY' ? 1 : -1, c = now().c, wrong = name === 'Stop' ? (c - position.guard) * s <= 0 : (position.target - c) * s <= 0;
    if (wrong) { position = before.position; news = {tone: 'bad', text: `Price is already past that. The ${name.toLowerCase()} stays where it was.`}; } else if (name === 'Stop' && (position.guard - before.position.guard) * s < 0) {
      const back = before.position;
      position = {...position, widened: true};
      news = {tone: 'bad', text: 'You moved the stop further away. That breaks your rule.', undo: () => { position = {...back}; news = null; drawTrade(); show(); sync(); }};
    } else news = null;
    drawTrade(); show(); sync();
  };

  // --- Playing ---
  /** Goes on while `more` agrees, and stops early when an order fills or a trade closes. */
  const move = (more) => {
    const from = bars.length - 1;
    let event = null, moved = 0;
    while (at + 1 < fine.length && more(fine[at + 1], moved)) {
      at += 1; moved += 1;
      grow(now());
      const step = advance({order, position}, now());
      ({order, position} = step);
      if (step.filled || step.closed || step.cancelled) { event = step; break; }
    }
    if (moved) paint(Math.max(0, from));
    if (event) happened(event);
    if (!ended && fine.length - at < 800) load();
    return event;
  };
  const load = () => {
    loading ||= source.more().then((list) => { if (list.length) for (const k of list) fine.push(k); else ended = true; if (trouble.dataset.load) { trouble.hidden = true; delete trouble.dataset.load; } }, (error) => { stop(); complain(error.message, () => load(), true); }).finally(() => { loading = null; words(); });
    return loading;
  };
  const happened = ({filled, closed, cancelled}) => {
    stop();
    if (cancelled) news = {tone: '', text: 'Price jumped past the whole trade, so your order was cancelled.'};
    else if (closed) record(closed);
    else if (filled) news = {tone: '', text: `Your order filled at ${price(position.entry)}.`};
    drawMarks(); drawTrade(); show(); words(); sync();
  };
  /** Plays to a moment, waiting for more candles where needed. */
  const travel = async (more) => {
    if (blocked()) return;
    stop();
    for (;;) {
      if (!page.isConnected || move(more)) return;
      if (at + 1 < fine.length || ended) break;
      state.textContent = 'Loading more candles…';
      await load();
      if (!trouble.hidden) return;
    }
    show(); sync();
  };
  const nextCandle = () => { const first = fine[at + 1] && slot(fine[at + 1].t); if (first === undefined) return travel(() => true); return travel((k) => slot(k.t) === first); };
  const skip = (what) => {
    let goal = next(what, now().t + now().step, z);
    for (let i = 0; i < 10 && fine[at + 1]?.t >= goal; i += 1) goal = next(what, goal, z);  // over a holiday or a weekend
    travel((k) => k.t < goal);
  };
  const stop = () => { if (!timer) return; clearInterval(timer); timer = 0; play.textContent = 'Play'; play.setAttribute('aria-pressed', 'false'); sync(); };
  const blocked = () => Boolean(draft) || !draws || (!trouble.hidden && !trouble.dataset.load);
  const run = () => {
    if (blocked()) return;
    news = null; show();
    play.textContent = 'Pause'; play.setAttribute('aria-pressed', 'true');
    let owed = 0, beats = 0;
    timer = setInterval(() => {
      if (!page.isConnected) { stop(); return; }
      owed = Math.min(owed + speed * size / base / 10, 5000);
      const n = Math.floor(owed);
      if (!n) return;
      owed -= n;
      move((_, moved) => moved < n);
      if (timer && at + 1 >= fine.length && ended) { stop(); show(); }
      beats += 1;
      if (timer && beats % 200 === 0) sync();
    }, 100);
  };

  // --- Saving ---
  const unsent = [], content = () => ({at: now().t, risk: test.risk, state: {order, position, view: {...view, size}}});
  let running_ = null, again = false, kept_ = JSON.stringify(content());
  const complain = (text, retry, isLoad = false) => { trouble.hidden = false; if (isLoad) trouble.dataset.load = 'yes'; else delete trouble.dataset.load; trouble.replaceChildren(h('p.bad', text), h('div.actions', button('Try again', () => { trouble.hidden = true; delete trouble.dataset.load; retry(); }, 'btn2.small'))); };
  const sync = () => { again = true; running_ ||= send_().finally(() => { running_ = null; }); return running_; };
  const send_ = async () => {
    try {
      while (again || unsent.length) {
        again = false;
        const body = content(), text = JSON.stringify(body);
        if (text === kept_ && !unsent.length) break;
        const out = await saveBacktest(test.id, {...body, name: test.name, version: test.version, trade: unsent[0] || null});
        kept_ = text;
        test = {...test, version: out.backtest.version};
        if (out.trade) { unsent.shift(); latest = out.trade.id; if (page.isConnected) { drawMarks(); show(); drawResults(); } }
      }
      if (!trouble.dataset.load) trouble.hidden = true;
    } catch (error) { if (page.isConnected) { stop(); complain(`${unsent.length ? 'Your trade is not saved yet. ' : ''}${error.message}`, sync); } }
  };
  const record = (closed) => { const t = toTrade(closed, test, z, digits); unsent.push(t); news = null; latest = null; pendingText = `${ENDS[closed.why]}. ${fmt.r(worth(closed, closed.exit, test).r)}, ${fmt.usd(worth(closed, closed.exit, test).usd)}.`; };
  let pendingText = '';

  // --- The ticket ---
  const sized = () => { const entry = draft.entry ?? now().c; return lotSize({account: draft.risk, percent: 100, entry, stop: draft.stop, perPoint: test.size}) || {lots: 0, risk: 0}; };
  const begin = (dir) => {
    if (!draws || order || position || unsent.length) return;
    stop();
    const s = dir === 'BUY' ? 1 : -1, last = bars.slice(-14), most = test.risk / (0.01 * test.size) * 0.95, room = Math.min(most, Math.max(last.reduce((sum, b) => sum + b.h - b.l, 0) / last.length * 1.5, 20 * 10 ** -digits)), c = now().c;  // about one and a half candles, and never more than the risk allows
    draft = {dir, entry: null, stop: round(c - s * room), target: round(c + s * room * Math.max(2, limits.min_rr || 0)), risk: test.risk};
    news = null; latest = null;
    drawTrade(); show();
  };
  const fields = {entry: input('number', ''), stop: input('number', ''), target: input('number', '', {placeholder: 'none'}), risk: input('number', '')}, facts = h('div.strip', {role: 'status'}), alarm = h('div.alarm', {hidden: true}), place = h('button.btn', {type: 'submit'}, 'Place it');
  const fillTicket = () => {
    for (const key of ['entry', 'stop', 'target']) if (document.activeElement !== fields[key]) fields[key].value = draft[key] === null ? '' : price(draft[key]);
    if (document.activeElement !== fields.risk) fields.risk.value = draft.risk ?? '';
    fields.entry.placeholder = `now, ${price(now().c)}`;
    const entry = draft.entry ?? now().c, {lots, risk} = sized(), dist = Math.abs(entry - draft.stop), wrong = !draft.risk ? 'Type how many dollars you risk.' : problem({...draft, entry, lots}), rr = draft.target === null || !dist ? null : Math.abs(draft.target - entry) / dist;
    const kind = draft.entry === null ? 'now' : kindOf(draft.dir, entry, now().c);
    const wall = wallOf(now().t, z), trial = {id: 'draft', date: wall.slice(0, 10), time: wall.slice(11), pair: test.pair, dir: draft.dir, entry, stop: draft.stop, target: draft.target, exit: null, lots, size: test.size, plan: '', stop_move: '', tags: [], confluence: [], emotion: ''};
    const broken = wrong ? [] : judge(withResults([...store.trades.filter((t) => t.backtest === test.id), trial]), limits).breaks.get('draft');
    facts.replaceChildren(...(wrong ? [h('span.bad', wrong)] : [h('span', 'Lots ', h('b', lots.toFixed(2))), h('span', 'Risk ', h('b', fmt.cash(risk))), rr === null ? null : h('span', 'Planned ', h('b', `${fmt.num(rr)}R`))].filter(Boolean)));
    alarm.hidden = !broken.length;
    alarm.replaceChildren(h('b', broken.length === 1 ? 'This breaks a rule' : `This breaks ${broken.length} rules`), h('ul', broken.map((b) => h('li', hideMoney(b.text)))));
    place.disabled = Boolean(wrong);
    place.textContent = kind === 'now' ? `${side(draft.dir)} now` : `Place the ${side(draft.dir).toLowerCase()} ${kind}`;
  };
  const typed = () => {
    const v = Object.fromEntries(Object.entries(fields).map(([k, node]) => [k, numberIn(node)]));
    Object.assign(draft, {entry: v.entry, stop: v.stop ?? draft.stop, target: v.target, risk: v.risk});
    fillTicket(); drawTrade();
  };
  const send = (event) => {
    event.preventDefault();
    if (place.disabled) return;
    const {lots} = sized(), {dir, stop: stopAt, target, risk} = draft, plan = {dir, stop: stopAt, target, lots};
    if (draft.entry === null) position = enter(plan, now()); else order = {...plan, entry: draft.entry, kind: kindOf(dir, draft.entry, now().c), placed: now().t};
    test = {...test, risk};
    draft = null; news = null;
    drawMarks(); drawTrade(); show(); words(); sync();
  };
  const ticket = h('form.stack.ticket', {novalidate: true, oninput: typed, onsubmit: send}, h('div.grid.two', field('Entry', fields.entry, 'Empty means now'), field('Risk ($)', fields.risk), field('Stop', fields.stop), field('Target', fields.target)), facts, alarm, h('div.actions', place, button('Cancel', () => { draft = null; drawTrade(); show(); })));

  // --- The panel beside the chart ---
  const change = (what) => { stop(); before = held(); what(); drawTrade(); };
  const noteOn = (t) => {
    const names = store.settings.setups.map((x) => x.name), setup = select([['', 'None'], ...new Set([...names, t.setup].filter(Boolean))], t.setup), plan = select([['', 'Choose'], 'Yes', 'Partially', 'No'], t.plan), reason = area(t.reason, {rows: 2, placeholder: 'What did you see? What would you do again?'}), message = h('p.bad', {role: 'alert'}), save = h('button.btn2', {type: 'submit'}, 'Save the note');
    return h('form.stack', {onsubmit: async (event) => { event.preventDefault(); const current = store.trades.find((x) => x.id === t.id); if (await attempt(save, message, () => saveTrade({...current, setup: setup.value, plan: plan.value, reason: reason.value.trim()}, current))) { latest = null; pendingText = ''; news = {tone: 'good', text: 'Noted.'}; show(); drawResults(); } }},
      h('div.grid.two', names.length ? field('Setup', setup) : null, field('Was it your setup?', plan)), field('In your own words', reason), message, h('div.actions', save, h('a', {href: `#/trade/${t.id}`}, 'Open the trade')));
  };
  const show = () => {
    const parts = [], say = news ? h('p.note', {class: news.tone, role: 'status'}, news.text, news.undo ? [' ', button('Put it back', news.undo, 'link')] : null) : null;
    if (position) {
      const stopAt = input('number', price(position.guard)), target = input('number', position.target === null ? '' : price(position.target), {placeholder: 'none'}), even = position.guard === position.entry;
      const set = (name, node) => () => { const p = numberIn(node); if (name === 'Stop' && !p) { show(); return; } change(() => { position = {...position, [name === 'Stop' ? 'guard' : 'target']: p}; }); if (p === null) { news = null; show(); sync(); } else drop(name); };
      stopAt.addEventListener('change', set('Stop', stopAt)); target.addEventListener('change', set('Target', target));
      parts.push(h('section.panel', h('h2', `${side(position.dir)} ${position.lots.toFixed(2)} lots from ${price(position.entry)}`), say, h('div.grid.two', field('Stop', stopAt), field('Target', target)),
        h('div.actions', even ? null : button('Stop to break-even', () => { change(() => { position = {...position, guard: position.entry}; }); drop('Stop'); }, 'btn2'), button('Close it now', () => { stop(); const out = leave(position, now()); position = null; happened(out); }, 'btn2.bad')), h('p.quiet', 'You can also drag the stop and the target on the chart.')));
    } else if (order) {
      parts.push(h('section.panel', h('h2', `Waiting to ${side(order.dir).toLowerCase()} at ${price(order.entry)}`), say, h('p', `${order.lots.toFixed(2)} lots, stop ${price(order.stop)}${order.target === null ? '' : `, target ${price(order.target)}`}.`),
        h('div.actions', button('Change it', () => { stop(); const {dir, entry, stop: stopAt, target} = order; order = null; draft = {dir, entry, stop: stopAt, target, risk: test.risk}; drawTrade(); show(); sync(); }), button('Cancel the order', () => { stop(); order = null; news = null; drawTrade(); show(); words(); sync(); }, 'btn2.bad'))));
    } else if (draft) {
      parts.push(h('section.panel', h('h2', `${side(draft.dir)} ${test.pair}`), ticket));
      fillTicket();
    } else {
      const wall = wallOf(now().t, z).slice(0, 10), mine = done(), status = dayStatus(judge(mine, limits).days.get(wall), limits, true, wall), last = latest && mine.find((t) => t.id === latest);
      if (last) parts.push(h('section.panel', h('h2', {class: tone(last.won)}, pendingText || 'Trade closed'), noteOn(last)));
      else if (unsent.length) parts.push(h('section.panel', h('h2', pendingText), h('p.quiet', 'Saving…')));
      parts.push(h('section.panel', h('h2', 'Take a trade'), say, status.state === 'done' ? h('div.note', h('p', h('b', status.title), ' Your rules would end the day here.'), h('div.actions', button('Skip to the next day', () => skip('day'), 'btn2.small'))) : null,
        ended && at + 1 >= fine.length ? h('p.note', 'These candles end here. ', h('a', {href: '#/replay/data'}, 'Load more')) : null,
        h('div.duo', h('button.btn.sell', {type: 'button', onclick: () => begin('SELL')}, 'Sell'), h('button.btn.buy', {type: 'button', onclick: () => begin('BUY')}, 'Buy')), h('p.quiet', 'Nothing is placed yet. You set the stop first and see what you risk.')));
    }
    parts.push(looks);
    panel.replaceChildren(...parts);
    play.disabled = Boolean(draft); ahead.disabled = Boolean(draft); jumps.disabled = Boolean(draft);
  };

  /** Averages, levels and own lines. */
  const looks = h('details.panel');
  const drawLooks = () => {
    const first = input('number', view.emas[0], {step: '1', max: '500', placeholder: 'off'}), second = input('number', view.emas[1], {step: '1', max: '500', placeholder: 'off'}), levels = input('checkbox', 'on', {checked: view.levels}), add = button(arming ? 'Now click the chart' : 'Add a line', () => { arming = !arming; box.classList.toggle('arming', arming); drawLooks(); }, 'btn2.small');
    const emas = () => { view = {...view, emas: [first, second].map(numberIn).filter((n) => n && n >= 2 && n <= 500).map(Math.round)}; redraw(0); sync(); };
    first.addEventListener('change', emas); second.addEventListener('change', emas);
    levels.addEventListener('change', () => { view = {...view, levels: levels.checked}; drawLevels(); sync(); });
    looks.replaceChildren(h('summary', 'On the chart'), h('div.stack', h('div.grid.two', field('Blue EMA', first), field('Yellow EMA', second)), h('label.tick', levels, h('span', 'High and low of the day and week before')),
      h('div.actions', add), view.lines.length ? h('ul.plain.tight', view.lines.map((p, i) => h('li', h('span', price(p)), button('Remove', () => { view = {...view, lines: view.lines.filter((_, j) => j !== i)}; drawLevels(); drawLooks(); sync(); }, 'link')))) : null));
  };

  // --- Words around the chart ---
  const words = () => {
    const k = now(), wall = wallOf(k.t + k.step, z), left = size > base ? slot(k.t) + size - k.t - k.step : 0;
    clock.textContent = `${day(wall.slice(0, 10))}, ${wall.slice(11)}`;
    state.textContent = left > 0 ? `This candle closes in ${lasted(left)}` : 'The candle has closed';
    if (position) { const w = worth(position, k.c, test); live.replaceChildren(h('b.big', {class: tone(Math.round(w.r * 100))}, fmt.r(w.r)), h('span', {class: tone(w.usd)}, fmt.usd(w.usd)), h('span.quiet', `price ${price(k.c)}`)); } else live.replaceChildren(h('span.quiet', `Price ${price(k.c)}`));
  };
  const drawResults = () => {
    const mine = done(), closed = mine.filter((t) => t.done), u = unitFor(store.settings.dashboard.unit, test.balance), s = summary(closed, u.value), made = closed.reduce((x, t) => x + (t.pnl || 0), 0), {breaks} = judge(mine, limits), kept = closed.filter((t) => !breaks.get(t.id).length).length;
    const tile = (name, inside, id = '') => h('section.tile', {class: id}, h('h2', name), h('div.inside', inside));
    results.replaceChildren(h('h2', 'How this backtest is going'), h('div.tiles.six',
      tile('Balance', h('div', h('b.big', fmt.cash(test.balance + made)), h('small', `started with ${fmt.cash(test.balance)}`))), ...['net', 'winrate', 'factor', 'winloss'].map((id) => tile(CARDS[id].name, CARDS[id].draw(s, u), `t-${id}`)),
      tile('Rules kept', h('div', h('b.big', closed.length ? `${kept} of ${closed.length}` : '—'), h('small', 'trades that broke none')))));
    if (!closed.length) { results.append(h('p.quiet', 'Your trades appear here. They stay out of your real results.')); return; }
    const recent = closed.toReversed().slice(0, 8);
    results.append(h('div.panels', h('section.panel.span', h('h2', 'Running total'), equity(running(closed, u.value), u, 240)),
      h('section.panel', h('h2', 'Latest trades'), h('ul.rows', recent.map((t) => h('li', h('a', {href: `#/trade/${t.id}`}, h('span', h('b', side(t.dir)), h('small', `${shortDay(t.date)}, ${t.time}`)), h('span.end', h('b', {class: tone(t.won)}, maybe(u.value(t), u.show)), h('small', breaks.get(t.id).length ? 'broke a rule' : t.setup || t.session)))))), button('See them all in Trades', () => { choose(TESTS.id); go('#/trades'); }, 'link')),
      closed.length >= 5 ? h('section.panel.span', h('h2', 'By session'), h('p.quiet', 'Average trade, and how many won'), groupBars(breakdown(closed, 'session', u.value), u)) : null));
  };

  // --- Controls ---
  const play = h('button.btn', {type: 'button', 'aria-pressed': 'false', onclick: () => timer ? (stop(), show()) : run()}, 'Play');
  const ahead = h('button.btn2', {type: 'button', onclick: () => nextCandle()}, 'Next candle');
  const pace = select(SPEEDS.map(([v, name]) => [String(v), name]), String(speed), {'aria-label': 'Speed', onchange: () => { speed = Number(pace.value); }});
  const jumps = select([['', 'Skip to…'], ['london', 'London open'], ['newyork', 'New York open'], ['day', 'Next day']], '', {'aria-label': 'Skip to', onchange: () => { const what = jumps.value; jumps.value = ''; if (what) skip(what); }});
  const frames = h('div.toggle', {role: 'group', 'aria-label': 'Candle size'}, steps.map(([m, name]) => h('button', {type: 'button', 'aria-pressed': String(m === size), onclick: (event) => { if (!draws) return; size = m; for (const b of frames.children) b.setAttribute('aria-pressed', String(b === event.target)); redraw(110); sync(); }}, name)));
  const keys = (event) => {
    if (!page.isConnected) { removeEventListener('keydown', keys); return; }
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input, select, textarea, .handle, dialog')) return;
    if (event.key === ' ' && !event.target.closest?.('button, a, summary')) { event.preventDefault(); play.click(); } else if (event.key === 'ArrowRight') { event.preventDefault(); ahead.click(); } else if (event.key === 'b') begin('BUY'); else if (event.key === 's') begin('SELL'); else if (event.key === 'Escape' && draft) { event.preventDefault(); draft = null; drawTrade(); show(); }
  };
  const leaving = () => { if (document.hidden) { stop(); sync(); } };
  addEventListener('keydown', keys); document.addEventListener('visibilitychange', leaving);

  const stage = h('div.stage'), full = fullScreen(stage, 'the panel');
  stage.append(h('div.deck', h('div.head', frames, h('div.when', clock, state), h('div.actions', full.side, full.toggle('btn2.small'))), box, h('div.controls', play, ahead, pace, jumps), live, trouble, h('p.credit', h('a', {href: 'https://www.tradingview.com/', target: '_blank', rel: 'noopener'}, 'TradingView Lightweight Charts™'), ' © 2026 TradingView, Inc. When one candle holds both your stop and your target, the stop counts.')), h('aside.stack', panel));
  page.append(stage, results);
  drawLooks(); drawResults();
  import('../candlechart.js').then(({candleChart}) => {
    if (!page.isConnected) return;
    draws = candleChart(box, {digits});
    box.append(...Object.values(handles));
    draws.painted(placeHandles);
    draws.clicked((p) => { if (!arming || !(p > 0)) return; arming = false; box.classList.remove('arming'); view = {...view, lines: [...view.lines, round(p)].slice(-20)}; drawLevels(); drawLooks(); sync(); });
    const gone = new MutationObserver(() => { if (page.isConnected) return; gone.disconnect(); stop(); settling = sync(); removeEventListener('keydown', keys); document.removeEventListener('visibilitychange', leaving); draws.remove(); });
    gone.observe(document.getElementById('main'), {childList: true});
    redraw(110); show();
  }, () => { box.replaceChildren(h('p.bad', 'The chart could not be loaded. Reload the page.')); });
  return page;
}

function openTest(id) {
  let test = store.backtests.find((b) => b.id === id);
  if (!test) return h('div.page', h('h1', 'That backtest is no longer here'), h('a', {href: '#/backtest'}, 'See your backtests'));
  const slot = h('div', h('p.quiet', {role: 'status'}, 'Loading the candles…')), none = (text) => slot.replaceChildren(h('section.sheet.stack', h('h2', `No candles for ${test.pair} here yet`), h('p', text), h('div.actions', h('a.btn', {href: '#/replay/data'}, 'Load candles'))));
  settling.then(() => api('GET', '/candles')).then(async (cover) => {
    test = store.backtests.find((b) => b.id === id);
    const last = byItself(test.pair) ? today() : cover.find((c) => c.pair === test.pair)?.last;
    if (!last) { none('This backtest needs the prices of its pair. Your trades in it are safe.'); return; }
    const source = supply(test.pair, last), all = await source.start(test.at);
    if (!all.some((k) => k.step < 60)) all.push(...await source.more());
    if (all.some((k) => k.step < 60)) slot.replaceChildren(player(test, all, source)); else none('There are no small candles after this point. Load a file that goes further.');
  }).catch((error) => none(error.message));
  const remove = button('Delete it', async () => {
    const n = store.trades.filter((t) => t.backtest === id).length;
    if (!confirm(`Delete this backtest${n ? ` and its ${plural(n, 'practice trade')}` : ''}? This can’t be undone. Your real trades stay.`)) return;
    try { await deleteBacktest(id); go('#/backtest'); toast('Backtest deleted.'); } catch (error) { toast(error.message); }
  }, 'btn2.bad');
  return h('div.page.board', h('header.title', h('div', h('h1', test.name), h('p.quiet', 'Practice. The future is hidden, and you can’t go back')), h('div.actions', h('a.btn2', {href: '#/backtest'}, 'All backtests'), remove)), slot);
}

/** The form that starts a new run. */
function starter(cover) {
  const ready = cover.filter((c) => c.step < 60), pairs = [...new Set([...ready.map((c) => c.pair), ...(store.has_feed ? [store.settings.pair, 'XAUUSD', 'EURUSD', 'GBPUSD'].filter(byItself) : [])])], favourite = pairs.includes(store.settings.pair) ? store.settings.pair : pairs[0];
  const edges = (name) => { const c = ready.find((x) => x.pair === name); return byItself(name) ? [addDays(today(), -700), addDays(today(), -3)] : [addDays(c.first, 1), c.last]; };
  const pair = select(pairs, favourite), from = input('date', '', {required: true}), name = input('text', '', {maxLength: 60, placeholder: 'Named after the pair and the day'}), balance = input('number', realAccounts().find((a) => a.balance)?.balance ?? 1000, {required: true}), risk = input('number', store.settings.rules.max_risk ?? 10, {required: true}), size = input('number', pointValue(favourite)), worth_ = h('small'), more = h('details'), spread = input('number', '', {placeholder: 'none'}), hint = h('small'), message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, 'Start');
  const random = () => {
    const [first, last] = edges(pair.value), days = [];
    for (let d = first; d <= last; d = addDays(d, 1)) if (new Date(`${d}T00:00:00Z`).getUTCDay() % 6) days.push(d);
    const room = Math.min(14, Math.floor(days.length / 3)), middle = days.slice(room, days.length - room);  // some past to look at, some future to play
    from.value = middle[Math.floor(Math.random() * middle.length)] || first;
  };
  const fit = () => { const [first, last] = edges(pair.value); from.min = first; from.max = last; if (!from.value || from.value < first || from.value > last) random(); hint.textContent = `Any day from ${day(first)} to ${day(last)}`; size.value = pointValue(pair.value) ?? ''; worth_.textContent = aboutLot(pair.value); more.open = !size.value; };
  more.append(h('summary', 'More'), h('div.grid', field('Name', name), field('Spread', spread, 'What your broker charges, as a price. It comes off every result'), field('$ per point, 1 lot', size, worth_)));
  pair.addEventListener('change', fit);
  fit();
  return h('section.sheet.stack', h('div', h('h2', 'Start a new one'), h('p.quiet', 'Pick a day you don’t remember. That keeps it honest.')), h('form.stack', {onsubmit: async (event) => {
    event.preventDefault();
    if (!numberIn(size)) { more.open = true; size.focus(); message.textContent = `Fill in what 1 lot of ${pair.value} is worth, under $ per point.`; return; }
    const at = minuteOf(from.value, '00:00', zone()), view = store.backtests[0]?.state.view;
    const made = await attempt(save, message, () => startBacktest({name: name.value.trim() || `${pair.value} from ${day(from.value)}`, pair: pair.value, started: at, at, balance: numberIn(balance), risk: numberIn(risk), size: numberIn(size), spread: numberIn(spread) || null, ...(view ? {state: {view: {...view, lines: []}}} : {})}));
    if (made) go(`#/backtest/${made.id}`);
  }}, h('div.grid', field('Pair', pair), h('div.stack.close', h('label.field', h('span', 'Start on'), from, hint), button('Surprise me', random, 'link')), field('Balance ($)', balance), field('Risk on each trade ($)', risk, store.settings.rules.max_risk ? 'From your rules' : null)),
  more, message, h('div.actions', save)));
}

export function backtestPage(id) {
  if (id) return openTest(id);
  const page = h('div.page', h('header.title', h('div', h('h1', 'Backtest'), h('p.quiet', 'Play old charts forward and practise your setup, with the future hidden')), h('a.btn2', {href: '#/replay/data'}, 'Candles')));
  const list = store.backtests.map((b) => { const closed = tradesOf(b.id).filter((t) => t.done), s = summary(closed, (t) => t.r); return h('li', h('a', {href: `#/backtest/${b.id}`}, h('span', h('b', b.name), h('small', `${b.state.position ? 'In a trade' : b.state.order ? 'Order waiting' : 'Now'} on ${day(wallOf(b.at, zone()).slice(0, 10))}`)), h('span.end', h('b', {class: tone(s.total)}, closed.length ? fmt.r(s.total) : 'No trades yet'), closed.length ? h('small', `${plural(s.n, 'trade')}, ${fmt.pct(s.winRate)} won`) : null))); });
  if (list.length) page.append(h('section.sheet', h('h2', 'Carry on'), h('ul.rows.pick', list)));
  api('GET', '/candles').then((cover) => {
    if (cover.some((c) => c.step < 60) || store.has_feed) { page.append(starter(cover)); return; }
    page.append(h('section.sheet', h('h2', 'First, the candles'), h('p', 'A backtest needs old prices to play. Load a file from TradingView or MetaTrader, or connect a free data key and they come by themselves.'), h('div.actions', h('a.btn', {href: '#/replay/data'}, 'Load candles'))));
  }, (error) => page.append(h('p.bad', {role: 'alert'}, error.message)));
  return page;
}
