import {api} from './api.js';
import {showEntry} from './entry.js';
import {backtestPage} from './pages/backtest.js';
import {calendarPage} from './pages/calendar.js';
import {dashboardPage} from './pages/dashboard.js';
import {dayPage} from './pages/day.js';
import {importPage} from './pages/import.js';
import {insightsPage} from './pages/insights.js';
import {journalPage} from './pages/journal.js';
import {livePage} from './pages/live.js';
import {notebookPage} from './pages/notebook.js';
import {playbookPage} from './pages/playbook.js';
import {replayPage} from './pages/replay.js';
import {rulesPage} from './pages/rules.js';
import {applyTheme, settingsPage} from './pages/settings.js';
import {tradePage} from './pages/trade.js';
import {tradesPage} from './pages/trades.js';
import {weekPage} from './pages/week.js';
import {load, store, today} from './store.js';
import {$, h, toast, unsaved} from './ui.js';

const isDate = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text || '') && !Number.isNaN(Date.parse(text));
const PAGES = {
  dashboard: dashboardPage, journal: journalPage, notebook: notebookPage, import: importPage, replay: replayPage, backtest: backtestPage, live: livePage,
  today: () => dayPage(today()), day: (date) => isDate(date) ? dayPage(date) : dayPage(today()), calendar: calendarPage, trades: tradesPage, trade: (id) => tradePage(id || 'new'),
  insights: insightsPage, week: (date) => weekPage(isDate(date) ? date : null), playbook: () => playbookPage(), rules: () => rulesPage(), settings: settingsPage,
};
let shown = '';

function render() {
  const [name, id] = location.hash.replace(/^#\/?/, '').split('/'), page = PAGES[name] ? name : 'dashboard';
  $('main').replaceChildren(PAGES[page](id));
  document.querySelectorAll('[data-page]').forEach((a) => { if (a.dataset.page === page || (a.dataset.page === 'trades' && page === 'trade' && id !== 'new') || (a.dataset.page === 'journal' && ['day', 'calendar'].includes(page))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('more').open = false;
  shown = location.hash;
}

async function entered() {
  if (!store.ready || $('main').childElementCount === 0) $('main').replaceChildren(h('p.quiet', {role: 'status'}, 'Opening your journal…'));
  $('app').hidden = false;
  const typing = unsaved.dirty;
  try { await load(); applyTheme(store.settings.theme); if (!typing) render(); } catch (error) { if (error.status !== 401) $('main').replaceChildren(h('p.bad', {role: 'alert'}, error.message)); }
}

addEventListener('hashchange', () => {
  if (location.hash === shown) return;
  if (!unsaved.mayLeave()) { history.replaceState(null, '', shown || '#/dashboard'); return; }
  render();
  scrollTo(0, 0);
  $('main').focus({preventScroll: true});
});
addEventListener('redraw', render);
addEventListener('beforeunload', (event) => { if (unsaved.dirty) event.preventDefault(); });
// A login that ends while a form is open must not lose what was typed, so the page stays as it is behind the login.
addEventListener('logged-out', () => { if ($('entry').hidden) showEntry({known: store.email}, entered); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && store.ready && !unsaved.dirty && !$('app').hidden && ['', '#/today', '#/dashboard'].includes(location.hash)) render(); });

try { applyTheme(localStorage.getItem('theme') || 'system'); } catch { applyTheme('system'); }
try {
  const me = await api('GET', '/me');
  $('starting').hidden = true;
  if (me.email) await entered(); else showEntry(me, entered);
} catch (error) { $('starting').textContent = error.message; toast(error.message); }
