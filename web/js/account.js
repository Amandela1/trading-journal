import {api} from './api.js';
import {$, el, day, side} from './format.js';

let creating = false;

function show(view) {
  for (const id of ['login-form', 'setup-form']) $(id).hidden = id !== view;
  $(view).querySelector('input').focus();
}

/** Shows the login page, or the first-time page when the journal has no account yet. */
export function showEntry({needsSetup = false, email = ''} = {}) {
  creating = needsSetup;
  $('setup-title').textContent = needsSetup ? 'Create your account' : 'Set a new password';
  $('setup-save').textContent = needsSetup ? 'Create account' : 'Save new password';
  $('back-to-login').hidden = needsSetup;
  $('app').hidden = true;
  $('toast').hidden = true;
  $('entry').hidden = false;
  $('login-email').value ||= email;
  show(needsSetup ? 'setup-form' : 'login-form');
}

async function run(form, messageId, action) {
  const button = form.querySelector('button[type=submit]');
  $(messageId).textContent = '';
  button.disabled = true;
  try { await action(); } catch (error) { $(messageId).textContent = error.message; } finally { button.disabled = false; }
}

async function listDeleted() {
  const trades = await api('GET', '/trades?deleted=true');
  $('deleted').replaceChildren(...(trades.length ? trades.map((t) => {
    const row = el('p', {className: 'row', textContent: `${day(t.date)}, ${t.pair} ${side(t.dir)} at ${t.entry}`});
    row.append(el('button', {type: 'button', className: 'btn2', textContent: 'Put back', onclick: async (event) => {
      event.target.disabled = true;
      try { await api('POST', `/trades/${t.id}/restore`); dispatchEvent(new Event('trades-changed')); row.remove(); } catch (error) { $('account-message').textContent = error.message; event.target.disabled = false; }
    }}));
    return row;
  }) : [el('p', {className: 'sub', textContent: 'Nothing deleted in the last 30 days.'})]));
}

export function setup({entered}) {
  $('login-form').addEventListener('submit', (event) => {
    event.preventDefault();
    run(event.target, 'login-message', async () => {
      const {email} = await api('POST', '/login', {email: $('login-email').value, password: $('login-password').value});
      $('login-password').value = '';
      $('entry').hidden = true;
      await entered(email);
    });
  });
  $('setup-form').addEventListener('submit', (event) => {
    event.preventDefault();
    run(event.target, 'setup-message', async () => {
      const {email} = await api('POST', '/setup', {code: $('setup-code').value, email: $('setup-email').value, password: $('setup-password').value});
      event.target.reset();
      $('entry').hidden = true;
      await entered(email, creating);
    });
  });
  $('forgot').addEventListener('click', () => { $('setup-email').value = $('login-email').value; show('setup-form'); });
  $('back-to-login').addEventListener('click', () => show('login-form'));

  $('open-account').addEventListener('click', () => {
    $('account-message').textContent = '';
    $('password-message').textContent = '';
    $('load-message').textContent = '';
    $('account').showModal();
    listDeleted().catch((error) => { $('account-message').textContent = error.message; });
  });
  $('close-account').addEventListener('click', () => $('account').close());
  $('password-form').addEventListener('submit', (event) => {
    event.preventDefault();
    run(event.target, 'password-message', async () => {
      await api('POST', '/password', {current: $('password-current').value, new: $('password-new').value});
      event.target.reset();
      $('password-message').textContent = 'Password changed. Your other devices are logged out.';
    });
  });
  $('load-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    $('load-message').textContent = 'Loading your trades…';
    event.target.disabled = true;
    try {
      const {added, skipped} = await api('POST', '/backup', file);
      $('load-message').textContent = added + skipped === 0
        ? 'That backup has no trades in it. Choose a different file.'
        : `${added} ${added === 1 ? 'trade' : 'trades'} added.${skipped ? ` ${skipped} already here, left as they were.` : ''}`;
      dispatchEvent(new Event('trades-changed'));
    } catch (error) { $('load-message').textContent = error.message; }
    event.target.value = '';
    event.target.disabled = false;
  });
  $('logout').addEventListener('click', async () => {
    try { await api('POST', '/logout'); location.reload(); } catch (error) { $('account-message').textContent = error.message; }
  });
}
