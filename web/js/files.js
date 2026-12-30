// Opens the file someone picked and gives back its rows of text. Nothing from the file is ever shown as HTML.
import {readCsv} from './broker.js';

function decode(bytes) {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (a !== undefined && b === 0) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** MetaTrader hides empty cells in its reports, and one cell can stretch over several columns. */
function readHtml(text) {
  const page = new DOMParser().parseFromString(text, 'text/html');
  return [...page.querySelectorAll('tr')].map((row) => [...row.children].filter((c) => !c.classList.contains('hidden')).flatMap((c) => [c.textContent.trim(), ...Array(Math.min(20, Math.max(0, c.colSpan - 1))).fill('')])).filter((r) => r.some(Boolean));
}

const unzip = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());

/** The files inside a ZIP, read from the list at its end. */
function zipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), entries = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip');
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i += 1) {
    const size = view.getUint32(at + 20, true), name = view.getUint16(at + 28, true), start = view.getUint32(at + 42, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), {
      packed: view.getUint16(at + 10, true) === 8,
      data: () => { const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true); return bytes.subarray(from, from + size); },
    });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** The first sheet of an Excel file. */
async function readExcel(bytes) {
  const entries = zipEntries(bytes);
  const open = async (name) => { const e = entries.get(name); return e ? new DOMParser().parseFromString(new TextDecoder().decode(e.packed ? await unzip(e.data()) : e.data()), 'text/xml') : null; };
  const text = (node) => [...node.getElementsByTagName('t')].map((t) => t.textContent).join('');
  const shared = [...((await open('xl/sharedStrings.xml'))?.getElementsByTagName('si') || [])].map(text);
  const first = [...entries.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', {numeric: true}))[0], sheet = await open(first);
  return [...sheet.getElementsByTagName('row')].map((row) => {
    const cells = [];
    for (const c of row.getElementsByTagName('c')) {
      const letters = (c.getAttribute('r') || '').replace(/\d/g, ''), at = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length, raw = c.getElementsByTagName('v')[0]?.textContent ?? '';
      if (at > 200) break;
      while (cells.length < at) cells.push('');
      cells[at] = (c.getAttribute('t') === 's' ? shared[Number(raw)] ?? '' : c.getAttribute('t') === 'inlineStr' ? text(c) : raw).trim();
    }
    return cells;
  }).filter((r) => r.some(Boolean));
}

export async function readRows(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('That file is over 25 MB. Export a shorter period and load it in parts.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return await readExcel(bytes);
  } catch { throw new Error('That Excel file can’t be read. Save it as CSV and try again.'); }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('That is an old Excel file (.xls). Open it, save it as .xlsx or CSV, and try again.');
  if (String.fromCharCode(...bytes.subarray(0, 4)) === '%PDF') throw new Error('A PDF can’t be read. Export the history as CSV, Excel or HTML.');
  const text = decode(bytes);
  return /<table|<html/i.test(text.slice(0, 5000)) ? readHtml(text) : readCsv(text);
}
