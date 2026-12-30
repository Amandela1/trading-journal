import {api} from './api.js';
import {work} from './calc.js';
import {$, el, fmt, tone} from './format.js';

const NUMBERS = ['entry', 'stop', 'target', 'exit', 'lots', 'size'];
const TEXTS = ['date', 'time', 'pair', 'dir', 'session', 'rating', 'plan', 'emotion', 'reason', 'mistakes', 'lesson', 'url'];
const POINT_VALUES = {XAU: 100, XAG: 5000, NAS: 1};

let current = null;     // the saved trade being edited, or null for a new one
let images = [];
let uploading = 0;
let dirty = false;
let opened = 0;         // counts openings, so a slow upload never lands in the next trade
let handlers = {};

const ticks = () => [...document.querySelectorAll('#f-confluence input')];

function read() {
  const t = {images: [...images], confluence: ticks().filter((b) => b.checked).map((b) => b.value)};
  for (const key of NUMBERS) { const v = $(`f-${key}`).value; t[key] = v === '' ? null : Number(v); }
  for (const key of TEXTS) t[key] = $(`f-${key}`).value.trim();
  t.pair = t.pair.toUpperCase();
  return t;
}

function preview() {
  const t = read(), w = work(t), parts = [];
  const put = (label, value, cls = '') => parts.push(el('span', {textContent: `${label} `}, el('b', {className: cls, textContent: value})));
  if (w.risk !== null) put('Risk', fmt.risk(w.risk));
  if (w.rr !== null) put('Planned R:R', fmt.num(w.rr));
  if (w.r !== null) put('Result', fmt.r(w.r), tone(w.r));
  if (w.pnl !== null) put('P&L', fmt.usd(w.pnl), tone(w.pnl));
  $('preview').replaceChildren(...(parts.length ? parts : [el('span', {className: 'sub', textContent: 'Add an entry and a stop to see your risk and result.'})]));
}

function showImages() {
  $('f-shots').replaceChildren(...images.map((id, i) => {
    const picture = el('button', {type: 'button', className: 'pic', onclick: () => handlers.view(id)}, el('img', {src: `/api/screenshots/${id}`, alt: `Chart screenshot ${i + 1}`}));
    const remove = el('button', {type: 'button', className: 'link', textContent: 'Remove', onclick: () => { images = images.filter((x) => x !== id); dirty = true; showImages(); }});
    return el('figure', {}, picture, remove);
  }));
}

function message(text = '', bad = true) {
  $('form-message').textContent = text;
  $('form-message').className = bad ? 'bad' : 'sub';
}

function open(values) {
  for (const key of [...NUMBERS, ...TEXTS]) $(`f-${key}`).value = values[key] ?? '';
  ticks().forEach((b) => { b.checked = (values.confluence || []).includes(b.value); });
  images = [...(values.images || [])];
  dirty = false;
  opened += 1;
  message();
  $('form-title').textContent = current ? 'Trade details' : 'Log a trade';
  $('delete').hidden = !current;
  $('editor').hidden = false;
  showImages();
  preview();
  $('editor').scrollIntoView({block: 'start'});
}

export function close() {
  $('editor').hidden = true;
  current = null;
  dirty = false;
  opened += 1;
}

const leave = () => !dirty || confirm('Close this trade without saving your changes?');

export function openNew(timezone) {
  if (!$('editor').hidden && !leave()) return;
  const now = new Date().toLocaleString('sv-SE', {timeZone: timezone});
  current = null;
  open({date: now.slice(0, 10), time: now.slice(11, 16), pair: 'XAUUSD', lots: 0.03, size: 100});
}

export function openTrade(trade) {
  if (!$('editor').hidden && !leave()) return;
  current = trade;
  open(trade);
}

async function upload(files) {
  const pictures = [...files].filter((f) => f.type.startsWith('image/')), form = opened;
  if (!pictures.length) return;
  uploading += 1;
  dirty = true;
  message('Uploading the screenshot…', false);
  let problem = '';
  for (const file of pictures) {
    try {
      const {id} = await api('POST', '/screenshots', file);
      if (form === opened) images.push(id);
    } catch (error) { problem = error.message; }
  }
  uploading -= 1;
  if (form === opened) { message(problem); showImages(); }
}

function problemWith(t) {
  if (uploading) return 'Wait for the screenshot to finish uploading, then save.';
  if (!t.date || !t.pair || t.entry === null) return 'Add a date, a pair and an entry price before saving.';
  // A closed trade may have a stop that was moved past the entry to protect profit.
  const wrongSide = t.dir && t.stop !== null && t.exit === null && (t.dir === 'BUY' ? t.stop >= t.entry : t.stop <= t.entry);
  return wrongSide ? 'The stop is on the wrong side of the entry for this direction.' : '';
}

async function busy(button, action) {
  button.disabled = true;
  try { await action(); } catch (error) {
    message(error.status === 409 ? `${error.message} Copy anything you want to keep, close this, then open the trade again.` : error.message);
    if (error.status === 409) handlers.changed();
  } finally { button.disabled = false; }
}

export function setup(options) {
  handlers = options;
  $('trade-form').addEventListener('input', (event) => {
    dirty = true;
    if (event.target.id === 'f-pair') {
      const known = Object.keys(POINT_VALUES).find((name) => event.target.value.toUpperCase().includes(name));
      if (known) $('f-size').value = POINT_VALUES[known];
    }
    preview();
  });
  $('f-files').addEventListener('change', (event) => { upload(event.target.files); event.target.value = ''; });
  $('editor').addEventListener('paste', (event) => {
    const files = [...(event.clipboardData?.files || [])];
    if (files.some((f) => f.type.startsWith('image/'))) { event.preventDefault(); upload(files); }
  });
  $('trade-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const trade = read(), problem = problemWith(trade);
    message(problem);
    if (problem) return;
    busy($('save'), async () => {
      const saved = current ? await api('PUT', `/trades/${current.id}`, {...trade, version: current.version}) : await api('POST', '/trades', trade);
      close();
      handlers.saved(saved);
    });
  });
  $('delete').addEventListener('click', () => busy($('delete'), async () => {
    const trade = current;
    await api('DELETE', `/trades/${trade.id}`);
    close();
    handlers.deleted(trade);
  }));
  $('cancel').addEventListener('click', () => { if (leave()) close(); });
  addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault(); });
}
