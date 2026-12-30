// The pages before you are logged in.
import {api} from './api.js';
import {$, attempt, button, field, h, input, toast} from './ui.js';

const password = (now) => input('password', '', {autocomplete: now ? 'current-password' : 'new-password', required: true, maxLength: 200, ...(now ? {} : {minLength: 12})});
const email = (value = '') => input('email', value, {autocomplete: 'username', required: true, maxLength: 254});
let enter = null, signup = 'closed', known = '';

function show(title, note, fields, label, action, links = []) {
  const message = h('p.bad', {role: 'alert'}), save = h('button.btn', {type: 'submit'}, label);
  $('entry-form').replaceChildren(h('form.stack', {onsubmit: async (event) => { event.preventDefault(); await attempt(save, message, action); }}, h('h2', title), note ? h('p.quiet', note) : null, fields, message, save, links.map(([text, run]) => button(text, run, 'link'))));
  $('entry-form').querySelector('input')?.focus();
}

/** Shows a new recovery code once, and waits until it is saved somewhere. */
export function recoveryCode(code) {
  return new Promise((resolve) => {
    const box = h('dialog.notice', h('h2', 'Save your recovery code'), h('p', 'It is the only way back in if you forget your password. Keep it somewhere safe. It is shown once.'),
      h('div.code', h('b', code), button('Copy', () => navigator.clipboard.writeText(code).then(() => toast('Recovery code copied.')))), h('div.actions', button('I saved it', () => box.close(), 'btn')));
    box.addEventListener('cancel', (event) => event.preventDefault());
    box.addEventListener('close', () => { box.remove(); resolve(); });
    document.body.append(box);
    box.showModal();
  });
}

function login() {
  const mail = email(known), pass = password(true);
  show('Log in', null, [field('Email', mail), field('Password', pass)], 'Log in', async () => { await api('POST', '/login', {email: mail.value, password: pass.value}); await enter(); },
    [signup === 'closed' ? null : ['Create an account', create], ['Forgot your password?', recover]].filter(Boolean));
}

function create() {
  const name = input('text', '', {autocomplete: 'given-name', required: true, maxLength: 60}), mail = email(known), pass = password(false), invite = input('text', '', {autocomplete: 'off', required: true, maxLength: 100});
  show('Create your account', 'Your trades are private to you. The person who runs this site can reach the database it is kept in.', [field('Your name', name), field('Email', mail), field('Password, 12 characters or more', pass), signup === 'invite' ? field('Invite code', invite, 'Ask the person who runs this site.') : null], 'Create account', async () => {
    const {recovery_code: code} = await api('POST', '/signup', {name: name.value, email: mail.value, password: pass.value, invite: invite.value});
    await recoveryCode(code);
    await enter();
  }, [['I already have an account', login]]);
}

function recover() {
  const mail = email(known), code = input('text', '', {autocomplete: 'off', required: true, maxLength: 100}), pass = password(false);
  show('Get back in', 'Use the recovery code you saved when you made your account.', [field('Email', mail), field('Recovery code', code), field('New password, 12 characters or more', pass)], 'Save new password', async () => {
    const {recovery_code: next} = await api('POST', '/recover', {email: mail.value, code: code.value, password: pass.value});
    await recoveryCode(next);
    await enter();
  }, [['Back to log in', login], ['I run this site and have the setup code', () => setup(false)]]);
}

function setup(first) {
  const code = input('password', '', {autocomplete: 'off', required: true, maxLength: 200}), mail = email(known), pass = password(false);
  show(first ? 'Create the owner’s account' : 'Reset the owner’s password', 'The setup code is the SETUP_CODE saved in your server’s settings.', [field('Setup code', code), field('Email', mail), field('New password, 12 characters or more', pass)], first ? 'Create account' : 'Save new password',
    async () => { await api('POST', '/setup', {code: code.value, email: mail.value, password: pass.value}); await enter(); }, first ? [] : [['Back to log in', login]]);
}

export function showEntry(me, entered) {
  enter = async () => { $('entry').hidden = true; $('entry-form').replaceChildren(); await entered(); };
  signup = me.signup ?? signup;
  known = me.known || known;
  $('app').hidden = true;
  $('entry').hidden = false;
  if (me.needs_setup) setup(true); else login();
}
