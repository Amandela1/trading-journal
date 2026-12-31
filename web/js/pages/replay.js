import {api} from '../api.js';
import {candleTable, knowsZone, packDays, readCandles} from '../candlefile.js';
import {readRows} from '../files.js';
import {fullScreen} from '../fullscreen.js';
import {bucket, group, lasted, locate, measure, minuteOf, offsetAt, simulate, STEPS, unpack, wallOf} from '../replay.js';
import {saveTrade, store} from '../store.js';
import {addDays, attempt, button, day, field, fmt, go, h, input, longDay, maybe, numberIn, plural, select, shortDay, side, toast, tone} from '../ui.js';

const SPEEDS = [[2, 'Slow'], [10, 'Normal'], [30, 'Fast'], [120, 'Very fast']];  // market minutes for each second
const BEFORE = 180;
const window_ = (t) => ({pair: t.pair, start: addDays(t.date, -70), fine: addDays(t.date, -3), end: addDays((t.ended || t.date).slice(0, 10), 6)});
const zone = () => store.settings.timezone;
const signed = (dir) => dir === 'BUY' ? 1 : -1;
const priced = (t) => (v) => v.toFixed(Math.min(5, Math.max(...[t.entry, t.stop, t.target, t.exit].filter((x) => x !== null).map((x) => (String(x).split('.')[1] || '').length), 1)));

/** `near` leaves out the ten weeks before the trade, which only the 4H and Day charts need. */
async function candlesFor(t, near = false) {
  const range = window_(t), read = await api('POST', '/candles/read', near ? {...range, start: range.fine} : range), all = unpack(read.days);
  const has = (list) => list.some((k) => k.step < 60 && Math.abs(k.t - minuteOf(t.date, '12:00', zone())) < 1080);
  if (has(all) || !store.has_feed || !/^[A-Z]{6}$/.test(t.pair)) return has(all) ? all : null;
  const fetched = unpack((await api('POST', '/candles/fetch', range)).days);
  return has(fetched) ? fetched : null;
}

/** Entries and exits marked by hand, kept until the page is reloaded. They are kept as times, because loading more candles moves every position in the list. */
const marked = new Map(), nameOf = (t) => [t.id, t.date, t.dir, t.entry, t.exit].join();
const remember = (t, fine, {entryAt, exitAt}) => marked.set(nameOf(t), {in: entryAt === null ? null : fine[entryAt].t, out: exitAt === null ? null : fine[exitAt].t});
function spotOf(fine, t) {
  const kept = marked.get(nameOf(t)), at = (minute) => fine.findIndex((k) => k.t === minute);
  if (kept && kept.in !== null && at(kept.in) >= 0 && (kept.out === null || at(kept.out) >= 0)) return {entryAt: at(kept.in), exitAt: kept.out === null ? null : at(kept.out), sure: true, fits: true, byHand: true};
  return locate(fine, t, zone());
}
const fineOnly = (all) => all.filter((k) => k.step < 60);

function noCandles(t, problem) {
  return h('section.sheet.stack', h('h2', `No candles for ${t.pair} on ${day(t.date)} yet`), problem ? h('p.bad', {role: 'alert'}, problem) : null,
    h('p', store.has_feed ? 'Your Twelve Data key has none for this trade. Load a file from TradingView or MetaTrader that covers that day.' : 'Load them once, and this trade can be replayed any time.'), h('div.actions', h('a.btn', {href: '#/replay/data'}, 'Load candles')));
}

/** The player: the chart, its controls and the panels beside it. */
function player(t, all) {
  const z = zone(), fine = fineOnly(all), old = all.filter((k) => k.step >= 60 && k.t < fine[0].t), base = Math.max(1, Math.min(...fine.map((k) => k.step))), price = priced(t), s = signed(t.dir);
  const spot = spotOf(fine, t), risk = t.stop ? Math.abs(t.entry - t.stop) : null, digits = Math.min(5, Math.max(2, price(t.entry).split('.')[1]?.length || 2));
  const start = Math.max(1, fine.findIndex((k) => k.t >= (spot ? fine[spot.entryAt].t : minuteOf(t.date, t.time || '09:00', z)) - BEFORE));
  let {entryAt, exitAt} = spot || {entryAt: null, exitAt: null}, at = start, size = base <= 5 ? 5 : base, speed = 10, timer = 0, told = false, byHand = Boolean(spot?.byHand), draws = null, bars = [];
  const steps = STEPS.filter(([m]) => m >= base), page = h('div.replay'), box = h('div.chartbox'), clock = h('b.clock'), state = h('span'), live = h('div.livebar', {role: 'status'}), story = h('div.stack'), message = h('p.bad', {role: 'alert'});
  const seconds = (minute) => (minute + offsetAt(minute, z)) * 60, bar = (k) => ({time: seconds(k.t), open: k.o, high: k.h, low: k.l, close: k.c});
  const shownBars = () => group(size >= 60 ? [...old, ...fine.slice(0, at + 1)] : fine.slice(0, at + 1), size), inTrade = () => entryAt !== null && at >= entryAt, done = () => exitAt !== null && at >= exitAt;
  const barTime = (index) => seconds(bucket(fine[index].t, Math.max(size, base)));

  const overlay = () => {
    draws.lines(inTrade() ? {Entry: t.entry, Stop: t.stop, Target: t.target} : {Entry: null, Stop: null, Target: null});
    draws.marks([inTrade() ? {time: barTime(entryAt), up: s > 0, text: t.dir === 'BUY' ? 'Buy' : 'Sell'} : null, done() ? {time: barTime(exitAt), up: s < 0, out: true, text: 'Out'} : null].filter(Boolean));
    draws.zone(inTrade() ? {from: barTime(entryAt), to: barTime(done() ? exitAt : at), entry: t.entry, stop: t.stop, target: t.target} : null);
  };
  const words = () => {
    const k = fine[at], wall = wallOf(k.t, z), now = done() ? t.exit : k.c, move = (now - t.entry) * s, dollars = t.lots && t.size ? move * t.lots * t.size : null;
    clock.textContent = `${shortDay(wall.slice(0, 10))}, ${wall.slice(11)}`;
    state.textContent = !inTrade() ? (entryAt === null ? 'Entry not found' : 'Waiting for your entry') : done() ? 'You are out' : 'You are in the trade';
    live.replaceChildren(...(inTrade() ? [h('b.big', {class: tone(Math.round(move * 100))}, risk ? fmt.r(move / risk) : maybe(dollars, fmt.usd)), risk && dollars !== null ? h('span', {class: tone(Math.round(move * 100))}, fmt.usd(dollars)) : null, h('span.quiet', `price ${price(now)}`)].filter(Boolean) : [h('span.quiet', `Price ${price(k.c)}`)]));
    if ((done() || at >= fine.length - 1) && !told) { told = true; tell(); }
  };
  const redraw = (count) => { bars = shownBars(); draws.all(bars.map(bar)); overlay(); words(); if (count) draws.follow(count, bars.length); };
  const move = (to) => {
    if (!draws) return;
    const next = Math.max(1, Math.min(fine.length - 1, to)), was = {in: inTrade(), out: done()};
    if (next === at) { stop(); return; }
    const back = next < at || next - at > 400;
    at = next;
    if (back) { redraw(visible()); return; }
    const old_ = bars.length, fresh = shownBars();
    for (let i = Math.max(0, old_ - 1); i < fresh.length; i += 1) draws.last(bar(fresh[i]));
    bars = fresh;
    if (inTrade() !== was.in || done() !== was.out) overlay(); else if (inTrade() && !done()) draws.zone({from: barTime(entryAt), to: barTime(at), entry: t.entry, stop: t.stop, target: t.target});
    words();
  };
  const visible = () => { const r = draws.chart.timeScale().getVisibleLogicalRange(); return r ? Math.max(20, Math.min(400, Math.round((r.to - r.from) / 1.08))) : 110; };
  const stop = () => { clearInterval(timer); timer = 0; play.textContent = 'Play'; play.setAttribute('aria-pressed', 'false'); };
  const start_ = () => {
    if (at >= fine.length - 1) move(start);
    play.textContent = 'Pause'; play.setAttribute('aria-pressed', 'true');
    let owed = 0;
    // The replay stops by itself at the entry and the exit, because those are the moments worth looking at.
    timer = setInterval(() => {
      if (!page.isConnected) { stop(); return; }
      owed += speed / 5 / base;
      const steps_ = Math.floor(owed);
      if (!steps_) return;
      owed -= steps_;
      let to = at + steps_;
      for (const mark of [entryAt, exitAt]) if (mark !== null && at < mark && to >= mark) { to = mark; move(to); stop(); return; }
      move(to);
    }, 200);
  };
  const jump = (to) => { if (!draws) return; stop(); move(to); draws.follow(visible(), bars.length); };
  const nextBar = (n) => { stop(); const from = bucket(fine[at].t, Math.max(size, base)); let i = at; if (n > 0) { while (i < fine.length - 1 && bucket(fine[i].t, Math.max(size, base)) === from) i += 1; while (i < fine.length - 1 && bucket(fine[i + 1].t, Math.max(size, base)) === bucket(fine[i].t, Math.max(size, base))) i += 1; } else { while (i > 1 && bucket(fine[i].t, Math.max(size, base)) === from) i -= 1; } move(i); };

  const play = h('button.btn', {type: 'button', 'aria-pressed': 'false', onclick: () => timer ? stop() : draws && start_()}, 'Play');
  const pace = select(SPEEDS.map(([v, name]) => [String(v), name]), String(speed), {'aria-label': 'Speed', onchange: () => { speed = Number(pace.value); }});
  const frames = h('div.toggle', {role: 'group', 'aria-label': 'Candle size'}, steps.map(([m, name]) => h('button', {type: 'button', 'aria-pressed': String(m === size), onclick: (event) => { if (!draws) return; size = m; for (const b of frames.children) b.setAttribute('aria-pressed', String(b === event.target)); redraw(110); }}, name)));
  const jumps = h('div.actions.jumps');
  const drawJumps = () => jumps.replaceChildren(button('Start', () => jump(start), 'btn2.small'), ...(entryAt === null ? [] : [button('Entry', () => jump(entryAt), 'btn2.small')]), ...(exitAt === null ? [] : [button('Exit', () => jump(exitAt), 'btn2.small')]), button('End', () => jump(fine.length - 1), 'btn2.small'));

  /** What happened, what could have happened, and what of it is worth keeping. Told only once the replay reaches the exit. */
  const tell = () => {
    story.replaceChildren();
    if (entryAt === null || exitAt === null) {
      story.append(h('section.panel', h('h2', entryAt === null ? 'Where did you get in?' : 'Where did you get out?'), h('p', entryAt === null ? `Price never stood at ${price(t.entry)} on ${day(t.date)} in these candles. Check the date and the entry of the trade.` : t.exit === null ? 'This trade is still open in your journal. Add the exit when it closes.' : 'The exit in your journal doesn’t fit this path. Step to the right candle and mark it below.')), marksPanel());
      if (entryAt !== null && t.stop) story.append(whatIf());
      return;
    }
    const m = measure(fine, {entryAt, exitAt}, t), of = (p) => risk ? `, ${fmt.r((p - t.entry) * s / risk)}` : '';
    const facts = [['In', wallOf(fine[entryAt].t, z).slice(11)], ['Out', `${wallOf(fine[exitAt].t, z).slice(0, 10) === wallOf(fine[entryAt].t, z).slice(0, 10) ? '' : `${shortDay(wallOf(fine[exitAt].t, z).slice(0, 10))}, `}${wallOf(fine[exitAt].t, z).slice(11)}`], ['Held for', lasted(m.minutes)],
      ['Best price', `${price(m.best)}${of(m.best)}`], ['Worst price', `${price(m.worst)}${of(m.worst)}`],
      m.after ? ['After you got out', m.after.why === 'target' ? h('span.bad', `Price reached your target ${lasted(m.after.minutes)} later`) : m.after.why === 'stop' ? h('span.good', 'Price went to your first stop. Getting out was right') : 'Neither your target nor your stop within these days'] : m.reached || m.stopped ? ['How it ended', m.reached ? 'At your target' : 'At your stop'] : null].filter(Boolean);
    story.append(h('section.panel', h('h2', 'What happened'), spot && !spot.sure && !byHand ? h('p.note', 'These times are worked out from the price path. If one is wrong, step to the right candle and mark it below.') : null, h('dl.facts.close', facts.map(([k, v]) => [h('dt', k), h('dd', v)])), keep(m)));
    if (t.stop) story.append(whatIf());
    story.append(marksPanel());
  };
  const keep = (m) => {
    const best = Number(price(m.best)), later = m.after ? (m.after.why === 'target' ? 'Yes' : 'No') : '', entered = wallOf(fine[entryAt].t, z), fields = {time: entered.slice(11), ended: wallOf(fine[exitAt].t, z), best, ...(later ? {hit_later: later} : {})}, now = store.trades.find((x) => x.id === t.id);
    if (Object.entries(fields).every(([k, v]) => now[k] === v)) return h('p.quiet', 'Saved in your trade.');
    const save = h('button.btn', {type: 'button', onclick: async () => {
      const current = store.trades.find((x) => x.id === t.id);
      if (await attempt(save, message, () => saveTrade({...current, ...fields}, current))) { Object.assign(t, fields); remember(t, fine, {entryAt, exitAt}); toast('Saved in your trade.'); tell(); }
    }}, 'Save this to the trade');
    return h('div.stack', h('p.quiet', `Fills in the times${later ? ', the best price and whether your target was hit later' : ' and the best price'}.`), message, h('div.actions', save));
  };
  const marksPanel = () => {
    const note = h('p.bad', {role: 'alert'}), mark = (what) => {
      const k = fine[at], want = what === 'in' ? t.entry : t.exit, gap = Math.max(k.l - want, want - k.h, 0);
      if (gap > want * 0.001) { note.textContent = `Price was not at ${price(want)} here. This candle runs from ${price(k.l)} to ${price(k.h)}.`; return; }
      if (what === 'in') { entryAt = at; if (exitAt !== null && exitAt <= at) exitAt = null; } else { if (entryAt === null || at <= entryAt) { note.textContent = 'The exit has to come after the entry.'; return; } exitAt = at; }
      byHand = true;
      remember(t, fine, {entryAt, exitAt});
      drawJumps(); overlay(); words(); tell();
    };
    return h('section.panel', h('h2', 'Mark it yourself'), h('p.quiet', 'Step to a candle, then say what you did there.'), h('div.actions', button('I got in here', () => mark('in'), 'btn2.small'), t.exit === null ? null : button('I got out here', () => mark('out'), 'btn2.small')), note);
  };
  const whatIf = () => {
    const stopAt = input('number', t.stop), target = input('number', t.target), even = input('number', '', {placeholder: 'never'}), answer = h('p.answer', {role: 'status'});
    const run = (plan) => simulate(fine, entryAt, {dir: t.dir, entry: t.entry, ...plan}), cash = (r, d) => t.lots && t.size ? `, ${fmt.usd(r * d * t.lots * t.size)}` : '';
    const say = (end) => ({target: `target hit after ${lasted(fine[end.at].t - fine[entryAt].t)}`, stop: `stopped after ${lasted(fine[end.at].t - fine[entryAt].t)}`, even: 'out at break-even', open: 'still open where these candles end'})[end.why];
    const line = (name, plan) => { const end = run(plan), d = Math.abs(t.entry - plan.stop); return h('li', h('span', name, h('small', say(end))), h('b', {class: tone(Math.round(end.r * 100))}, fmt.r(end.r), h('small', cash(end.r, d).slice(2)))); };
    const work = () => {
      const plan = {stop: numberIn(stopAt), target: numberIn(target), even: numberIn(even)};
      if (!plan.stop || (t.entry - plan.stop) * s <= 0) { answer.textContent = 'The stop has to be on the losing side of your entry.'; return; }
      if (plan.target !== null && (plan.target - t.entry) * s <= 0) { answer.textContent = 'The target has to be on the winning side of your entry.'; return; }
      const end = run(plan), d = Math.abs(t.entry - plan.stop);
      answer.replaceChildren(h('b', {class: tone(Math.round(end.r * 100))}, `${fmt.r(end.r)}${cash(end.r, d)}`), `, ${say(end)}.`);
    };
    const made = risk && t.exit !== null ? (t.exit - t.entry) * s / risk : null, twice = t.entry + s * risk * 2;
    const panel = h('section.panel', h('h2', 'What if?'), h('ul.plain.tight', made === null ? null : h('li', h('span', 'What you did'), h('b', {class: tone(Math.round(made * 100))}, fmt.r(made))), t.target ? line('Left it alone', {stop: t.stop, target: t.target}) : null, t.target ? line('Stop to break-even at 1R', {stop: t.stop, target: t.target, even: 1}) : null, line('Took profit at 2R', {stop: t.stop, target: twice})),
      h('h3', 'Try your own'), h('div.grid.three', {oninput: work}, field('Stop', stopAt), field('Target', target), field('To even, R', even)), answer);
    work();
    return panel;
  };

  const keys = (event) => {
    if (!page.isConnected) { removeEventListener('keydown', keys); return; }
    if (event.target.closest?.('input, select, textarea, button, a, summary') && event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' || event.target.closest?.('input, select, textarea') || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === ' ') { event.preventDefault(); play.click(); } else if (event.key === 'ArrowRight') { event.preventDefault(); nextBar(1); } else if (event.key === 'ArrowLeft') { event.preventDefault(); nextBar(-1); }
  };
  addEventListener('keydown', keys);

  drawJumps();
  const stage = h('div.stage'), full = fullScreen(stage, 'the notes');
  stage.append(h('div.deck', h('div.head', frames, h('div.when', clock, state), h('div.actions', full.side, full.toggle('btn2.small'))), box, h('div.controls', h('button.btn2.step', {type: 'button', 'aria-label': 'One candle back', onclick: () => nextBar(-1)}, '‹'), play, h('button.btn2.step', {type: 'button', 'aria-label': 'One candle on', onclick: () => nextBar(1)}, '›'), pace, jumps), live, h('p.credit', h('a', {href: 'https://www.tradingview.com/', target: '_blank', rel: 'noopener'}, 'TradingView Lightweight Charts™'), ' © 2026 TradingView, Inc. Prices can differ a little from your broker’s.')),
    h('aside.stack', story));
  page.append(stage);
  story.append(h('section.panel', h('h2', 'Watch it again'), h('p', entryAt === null ? 'Your entry was not found in these candles.' : 'It starts three hours before your entry, with everything after it hidden. It pauses by itself when you get in and when you get out.'), h('p.quiet', 'Space plays and pauses. The arrow keys move one candle. F fills the screen.'), h('div.actions', button('Skip to the end of the trade', () => jump(exitAt ?? fine.length - 1), 'link'))), entryAt === null ? marksPanel() : '');
  import('../candlechart.js').then(({candleChart}) => {
    if (!page.isConnected) return;
    draws = candleChart(box, {digits});
    const gone = new MutationObserver(() => { if (!page.isConnected) { gone.disconnect(); clearInterval(timer); removeEventListener('keydown', keys); draws.remove(); } });
    gone.observe(document.getElementById('main'), {childList: true});
    redraw(110);
  }, () => { box.replaceChildren(h('p.bad', 'The chart could not be loaded. Reload the page.')); });
  return page;
}

const pairOf = (t) => `${side(t.dir)} ${t.pair}`;

function tradeReplay(id) {
  const saved = store.trades.find((x) => x.id === id);
  if (!saved) return h('div.page', h('h1', 'That trade is no longer here'), h('a', {href: '#/replay'}, 'See all replays'));
  const t = {...store.all.find((x) => x.id === id)}, slot = h('div', h('p.quiet', {role: 'status'}, 'Loading the candles…')), list = (t.backtest ? store.all.filter((x) => x.backtest === t.backtest) : store.results).filter((x) => x.dir), i = list.findIndex((x) => x.id === id), near = (x, text) => x ? h('a.btn2', {href: `#/replay/${x.id}`}, text) : null;
  candlesFor(t).then((all) => slot.replaceChildren(all ? player(t, all) : noCandles(t)), (error) => slot.replaceChildren(noCandles(t, error.message)));
  return h('div.page.board', h('header.title', h('div', h('h1', `${pairOf(t)}, ${shortDay(t.date)}`), h('p.quiet', `${t.exit === null ? `In at ${t.entry}` : `${t.entry} to ${t.exit}`}${t.setup ? `, ${t.setup}` : ''}`)), h('div.actions', i < 0 ? null : [near(list[i - 1], 'Trade before'), near(list[i + 1], 'Trade after')], h('a.btn2', {href: `#/trade/${id}`}, 'Open the trade'))), slot);
}

/** Runs through every trade that has candles and lists what the chart knows and the journal doesn't. */
function checkAll(trades) {
  const status = h('p.quiet', {role: 'status'}), out = h('div.stack'), message = h('p.bad', {role: 'alert'});
  const run = async () => {
    start.disabled = true; out.replaceChildren(); message.textContent = '';
    const found = [], z = zone(), queue = [...trades.entries()];
    let missing = 0, unclear = 0, done = 0;
    const check = async (i, t) => {
      let all = null;
      try { all = await candlesFor(t, true); } catch (error) { if (error.status === 429) { message.textContent = error.message; queue.length = 0; return; } }
      if (!all) { missing += 1; return; }
      const fine = fineOnly(all), spot = spotOf(fine, t);
      if (!spot || spot.exitAt === null || !spot.fits && !spot.byHand) { unclear += 1; return; }
      const m = measure(fine, spot, t), price = priced(t), fields = {best: t.best ?? Number(price(m.best)), hit_later: t.hit_later || (m.after ? m.after.why === 'target' ? 'Yes' : 'No' : ''), time: wallOf(fine[spot.entryAt].t, z).slice(11), ended: wallOf(fine[spot.exitAt].t, z)};
      if (Object.entries(fields).some(([k, v]) => t[k] !== v)) found[i] = {t, fields, m, even: t.won === 0 && !spot.byHand};
    };
    const worker = async () => { while (queue.length) { await check(...queue.shift()); done += 1; status.textContent = `Checked ${done} of ${trades.length}…`; } };
    status.textContent = `Checking ${plural(trades.length, 'trade')}…`;
    await Promise.all(Array.from({length: store.has_feed ? 1 : 4}, worker));  // one at a time with a data key, which has a limit for each minute
    const rows = found.filter(Boolean);
    status.textContent = [`${plural(rows.length, 'trade')} can be filled in.`, missing ? `${plural(missing, 'trade')} without candles.` : '', unclear ? `${plural(unclear, 'trade')} where the prices don’t match these candles.` : ''].filter(Boolean).join(' ');
    start.disabled = false;
    if (!rows.length) return;
    const ticks = rows.map((r) => input('checkbox', 'on', {checked: !r.even, 'aria-label': `Fill in ${pairOf(r.t)} of ${day(r.t.date)}`, onchange: () => label()}));
    const label = () => { const n = ticks.filter((x) => x.checked).length; save.textContent = n ? `Fill in ${plural(n, 'trade')}` : 'Nothing ticked'; save.disabled = !n; };
    const save = h('button.btn', {type: 'button', onclick: async () => {
      const chosen = rows.filter((_, i) => ticks[i].checked);
      const ok = await attempt(save, message, async () => { for (const {t, fields} of chosen) { const current = store.trades.find((x) => x.id === t.id); await saveTrade({...current, ...fields}, current); } return true; });
      if (ok) { toast(`${plural(chosen.length, 'trade')} filled in. See Insights for what it adds up to.`); go('#/insights'); }
    }});
    const risk = (t) => Math.abs(t.entry - t.stop);
    out.replaceChildren(rows.some((r) => r.even) ? h('p.note', 'Break-even trades are not ticked. Price can pass your entry more than once, so watch the replay and mark your exit first.') : '',
      h('div.scroll', {tabIndex: 0, role: 'region', 'aria-label': 'What the chart found'}, h('table.plaintable', h('thead', h('tr', ['Add', 'Trade', 'In', 'Out', 'Best price', 'After you got out', ''].map((x) => h('th', x)))), h('tbody', rows.map(({t, fields, m}, i) => h('tr', h('td', ticks[i]), h('td', `${pairOf(t)}, ${shortDay(t.date)}`), h('td', fields.time), h('td', `${fields.ended.slice(0, 10) === t.date ? '' : `${shortDay(fields.ended.slice(0, 10))}, `}${fields.ended.slice(11)}`), h('td', `${fields.best}${t.stop ? `, ${fmt.r(Math.abs(fields.best - t.entry) / risk(t))}` : ''}`), h('td', m.after ? {target: 'Target hit later', stop: 'Went to the stop', open: 'Neither'}[m.after.why] : m.reached ? 'Out at the target' : m.stopped ? 'Out at the stop' : ''), h('td', h('a', {href: `#/replay/${t.id}`}, 'Watch'))))))), message, h('div.actions', save));
    label();
  };
  const start = button('Check my trades', run, 'btn');
  return h('section.sheet.stack', h('div', h('h2', 'Let the chart fill in your trades'), h('p.quiet', 'Finds when you got in and out, the best price each trade reached, and whether your target was hit after you left. You choose what to keep.')), h('div.actions', start), status, message, out);
}

export function replayPage(id) {
  if (id === 'data') return dataPage();
  if (id) return tradeReplay(id);
  const trades = store.results.filter((t) => t.dir).toReversed(), list = h('ul.rows.pick'), more = h('p.quiet');
  const page = h('div.page', h('header.title', h('div', h('h1', 'Trade replay'), h('p.quiet', 'Watch any trade again, candle by candle')), h('a.btn2', {href: '#/replay/data'}, 'Candles')));
  if (!trades.length) { page.append(h('section.sheet', h('h2', 'Nothing to replay yet'), h('p', 'Log or import a trade first.'))); return page; }
  api('GET', '/candles').then((cover) => {
    const ready = (t) => cover.some((c) => c.pair === t.pair && c.step < 60 && c.first <= t.date && c.last >= t.date), n = trades.filter(ready).length, automatic = (t) => store.has_feed && /^[A-Z]{6}$/.test(t.pair);
    if (!n && !store.has_feed) page.append(h('section.sheet', h('h2', 'First, the candles'), h('p', 'A replay needs the prices of that day. Load a file from TradingView or MetaTrader, or connect a free data key and they come by themselves.'), h('div.actions', h('a.btn', {href: '#/replay/data'}, 'Load candles'))));
    else page.append(checkAll(trades.filter((t) => t.exit !== null && (ready(t) || automatic(t))).toReversed()));
    list.append(...trades.map((t) => h('li', h('a', {href: `#/replay/${t.id}`}, h('span', h('b', pairOf(t)), h('small', `${day(t.date)}${t.setup ? `, ${t.setup}` : ''}`)), h('span.end', h('b', {class: tone(t.won)}, t.exit === null ? 'Open' : t.r === null ? maybe(t.pnl, fmt.usd) : fmt.r(t.r)), h('small', ready(t) ? 'Ready' : automatic(t) ? 'Loads by itself' : 'No candles yet'))))));
    page.append(h('section.sheet', h('h2', 'Your trades'), list, more));
  }, (error) => page.append(h('p.bad', {role: 'alert'}, error.message)));
  return page;
}

/** Where candles come from: a file, or the user's own key. */
function dataPage() {
  const cover = h('div', h('p.quiet', 'Loading…')), result = h('div.stack'), problem = h('p.bad', {role: 'alert'}), page = h('div.page');
  const drawCover = () => api('GET', '/candles').then((list) => cover.replaceChildren(list.length ? h('ul.plain.stored', list.map((c) => h('li', h('span', h('b', c.pair), h('small', `${plural(c.days, 'day')}, ${day(c.first)} to ${day(c.last)}, ${c.step}-minute candles`)), button('Remove', () => { if (confirm(`Remove all ${c.pair} candles? Your trades stay.`)) api('DELETE', `/candles/${c.pair}`).then(drawCover, (error) => toast(error.message)); }, 'link')))) : h('p.quiet', 'None yet.')), (error) => cover.replaceChildren(h('p.bad', error.message)));
  const pairs = [...new Set([...store.trades.map((t) => t.pair), store.settings.pair])].sort();

  const open = async (picked) => {
    problem.textContent = ''; result.replaceChildren(h('p.quiet', {role: 'status'}, `Reading ${picked.name}…`));
    try {
      const table = candleTable(await readRows(picked));
      if (!table) throw new Error('No candles were found in that file. It needs columns for time, open, high, low and close.');
      check(table, picked.name.toUpperCase());
    } catch (error) { result.replaceChildren(); problem.textContent = error.message; }
  };
  const check = (table, name) => {
    const guess = pairs.find((p) => name.replace(/[^A-Z0-9]/g, '').includes(p)) || store.settings.pair, pair = input('text', guess, {maxLength: 20, list: 'replay-pairs', autocapitalize: 'characters'}), knows = knowsZone(table);
    const clock = select([['zone', 'My clock'], ['0', 'UTC'], ['60', 'UTC+1'], ['120', 'UTC+2'], ['180', 'UTC+3'], ['America/New_York', 'New York'], ['Europe/London', 'London']], '0'), text = h('div.stack'), message = h('p.bad', {role: 'alert'}), add = h('button.btn', {type: 'button', onclick: () => send()}, 'Load these candles');
    let read = null;
    const draw = () => {
      const zone_ = clock.value === 'zone' ? zone() : /^\d+$/.test(clock.value) ? Number(clock.value) : clock.value, name_ = pair.value.trim().toUpperCase();
      read = readCandles(table, zone_);
      add.disabled = true;
      if (!read) { text.replaceChildren(h('p.bad', 'No row in that file reads as a candle.')); return; }
      if (read.step > 15) { text.replaceChildren(h('p.bad', 'These candles are too large to replay a trade. Export candles of 15 minutes or less.')); return; }
      const [first, last] = [read.candles[0][0], read.candles.at(-1)[0]].map((m) => wallOf(m, zone())), days = new Map();
      for (const [m, p] of read.candles) { const d = wallOf(m, zone()).slice(0, 10), x = days.get(d); if (x) { x[0] = Math.min(x[0], p[2]); x[1] = Math.max(x[1], p[1]); x[2] += read.step; } else days.set(d, [p[2], p[1], read.step]); }
      const mine = store.trades.filter((t) => t.pair === name_ && days.get(t.date)?.[2] >= 720), fit = mine.filter((t) => t.entry >= days.get(t.date)[0] * 0.9998 && t.entry <= days.get(t.date)[1] * 1.0002).length;
      text.replaceChildren(h('p', h('b', `${read.candles.length.toLocaleString('en-US')} candles`), ` of ${plural(read.step, 'minute')}, from ${day(first.slice(0, 10))} to ${day(last.slice(0, 10))}.`),
        mine.length ? h('p', {class: fit === mine.length ? 'good' : fit < mine.length / 2 ? 'bad' : ''}, `${mine.length === 1 ? `Your ${name_} trade from those days ${fit ? 'fits' : 'does not fit'}` : `${fit} of your ${mine.length} ${name_} trades from those days ${fit === 1 ? 'fits' : 'fit'}`} these prices.${fit < mine.length ? ' If that seems low, check the pair and the clock.' : ''}`) : h('p.quiet', `You have no ${name_} trades on the full days in that period.`));
      add.disabled = !name_;
    };
    const send = async () => {
      const days = [...packDays(read)], total = days.length, name_ = pair.value.trim().toUpperCase();
      const ok = await attempt(add, message, async () => { for (let i = 0; i < total; i += 60) { add.textContent = `Loading, ${Math.min(total, i + 60)} of ${total} days`; await api('POST', '/candles', {pair: name_, step: read.step, digits: read.digits, days: Object.fromEntries(days.slice(i, i + 60))}); } return true; });
      add.textContent = 'Load these candles'; drawCover();
      if (ok) { result.replaceChildren(h('section.sheet', h('h2', 'Your candles are in'), h('p', {role: 'status'}, `${plural(total, 'day')} of ${name_}.`), h('div.actions', button('Replay a trade', () => go('#/replay'), 'btn')))); }
    };
    for (const node of [pair, clock]) node.addEventListener('change', draw);
    draw();
    result.replaceChildren(h('section.sheet.stack', h('h2', 'Check what was read'), h('div.grid.two', field('Pair', pair), knows ? null : field('Which clock does the file use?', clock, 'MetaTrader uses its broker’s clock, often UTC+2 or UTC+3')), text, message, h('div.actions', add), h('datalist', {id: 'replay-pairs'}, pairs.map((p) => h('option', {value: p})))));
  };

  const file = h('input', {type: 'file', accept: '.csv,.txt,.tsv,.xlsx', onchange: () => { if (file.files[0]) open(file.files[0]); file.value = ''; }}), key = input('password', '', {autocomplete: 'off', required: true, maxLength: 100}), wrong = h('p.bad', {role: 'alert'}), save = h('button.btn2', {type: 'submit'}, 'Connect');
  const connect = store.has_feed ? h('div.actions', h('p', h('b.good', 'Connected.'), ' New trades in gold and currencies load by themselves.'), button('Disconnect', () => api('PUT', '/candles/key', {key: ''}).then(() => { store.has_feed = false; page.replaceWith(dataPage()); }, (error) => toast(error.message)), 'link'))
    : h('form.stack', {onsubmit: async (event) => { event.preventDefault(); if (await attempt(save, wrong, async () => { await api('PUT', '/candles/key', {key: key.value.trim()}); return true; })) { store.has_feed = true; toast('Connected.'); page.replaceWith(dataPage()); } }}, field('Your Twelve Data key', key), wrong, h('div.actions', save));
  drawCover();
  page.append(h('header.title', h('div', h('h1', 'Candles'), h('p.quiet', 'The prices behind your replays. Only you can see them')), h('a.btn2', {href: '#/replay'}, 'Back to replay')),
    h('section.sheet.stack', h('h2', 'Loaded so far'), cover),
    h('section.sheet.stack', h('div', h('h2', 'From a file'), h('p.quiet', 'Works for every market, NAS100 included. One-minute candles are best, five are fine.')), h('label.drop', h('b', 'Choose a file'), h('span.quiet', 'CSV or Excel'), file), problem, h('details', h('summary', 'Where to get one'), h('dl.facts', [['TradingView', 'Open the chart on 1 or 5 minutes, scroll back to the day you need, then choose Export chart data from the menu. It needs a paid plan.'], ['MetaTrader 5', 'Press Ctrl+U, choose the pair, open Bars, pick M1 and the dates, press Request, then Export Bars. It is free.']].map(([k, v]) => [h('dt', k), h('dd', v)])))),
    result, h('section.sheet.stack', h('div', h('h2', 'By itself, with a free key'), h('p.quiet', 'For gold and currencies. Make a free account at twelvedata.com, copy your API key and paste it here. The journal keeps it on the server and never shows it again.')), connect));
  return page;
}
