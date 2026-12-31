import {button} from './ui.js';

const root = document.documentElement;
const typing = (target) => target.closest?.('input, select, textarea, dialog');

/**
 * Lets one part of a page fill the whole screen, with a button or the F key.
 * The part is stretched with CSS and stays where it is, so a chart in a frame doesn't load again and messages still show on top.
 * iPhones can't hide the browser's own bars, so there it fills the window.
 * `beside` names what stands next to the chart. It can be hidden, and on a small screen it starts hidden.
 */
export function fullScreen(part, beside = '') {
  const toggles = [], isOn = () => part.classList.contains('filling');
  let seen = false;
  const alone = (yes) => { part.classList.toggle('alone', yes); side.textContent = `${yes ? 'Show' : 'Hide'} ${beside}`; };
  const side = button(`Hide ${beside}`, (event) => { alone(!part.classList.contains('alone')); if (event.detail) side.blur(); }, 'btn2.small.if-filling');
  const set = (on) => {
    part.classList.toggle('filling', on); root.classList.toggle('filled', on);
    if (on && beside) alone(matchMedia('(max-width: 820px), (max-height: 560px)').matches);
    for (const node of toggles) { node.textContent = on ? 'Exit full screen' : 'Full screen'; node.setAttribute('aria-pressed', String(on)); }
  };
  const leave = () => { set(false); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  const change = () => { if (isOn()) { leave(); return; } set(true); root.requestFullscreen?.({navigationUI: 'hide'})?.catch(() => {}); };
  const left = () => { if (!document.fullscreenElement && isOn()) set(false); };
  const keys = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
    if (event.key === 'f' || event.key === 'F') { event.preventDefault(); change(); } else if (event.key === 'Escape' && isOn()) leave();
  };
  const gone = new MutationObserver(() => {
    if (part.isConnected) seen = true;
    if (part.isConnected || !seen) return;
    gone.disconnect(); removeEventListener('keydown', keys); document.removeEventListener('fullscreenchange', left);
    if (isOn()) leave();
  });
  addEventListener('keydown', keys); document.addEventListener('fullscreenchange', left);
  gone.observe(document.getElementById('main'), {childList: true, subtree: true});
  return {
    side,
    /** After a click the button lets go of the focus, so Space plays the chart instead of pressing the button again. */
    toggle(kind) {
      const node = button('Full screen', (event) => { change(); if (event.detail) node.blur(); }, kind);
      node.title = 'Press F'; node.setAttribute('aria-pressed', 'false'); toggles.push(node);
      return node;
    },
  };
}
