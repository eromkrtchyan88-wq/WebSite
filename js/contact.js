// Contact screen (one method + one matching field) and confirmation screen.
import { h } from './ui.js';
import { METHODS, PHONE_METHODS, validateContact } from './validate.js';
import { formatFee } from './result.js';

export const DEFAULT_CODE = '+374';

export function getContact(answers) {
  return { method: null, code: DEFAULT_CODE, phone: '', email: '', ...(answers.contact || {}) };
}

export function renderContact(ctx) {
  const { t } = ctx;
  const get = () => getContact(ctx.answers);
  const c = get();
  const update = (patch) => ctx.set('contact', { ...get(), ...patch });
  const showErrors = !!ctx.view.attempted;
  const check = validateContact(c);

  const methods = h('div', { class: 'options options-grid', role: 'group', 'aria-labelledby': 'q-title' },
    METHODS.map((m) => {
      const on = c.method === m;
      return h('button', {
        type: 'button', class: 'option option-compact' + (on ? ' is-selected' : ''), 'aria-pressed': String(on),
        'data-method': m,
        onclick: () => {
          if (get().method === m) return;
          update({ method: m });
          ctx.view.attempted = false;
          ctx.view.failed = false;
          ctx.rerender({ keepScroll: true, focus: m === 'email' ? '#email' : '#phone' });
        }
      }, h('span', { class: 'option-label' }, t('contact.method.' + m)));
    }));

  let field = null;
  let errorEl = null;
  // after a failed attempt, the error disappears as soon as the value becomes valid
  const live = (inputs) => {
    if (!ctx.view.attempted || !errorEl) return;
    const ok = validateContact(get()).ok;
    errorEl.hidden = ok;
    inputs.forEach((i) => (ok ? i.removeAttribute('aria-invalid') : i.setAttribute('aria-invalid', 'true')));
  };
  if (c.method && PHONE_METHODS.includes(c.method)) {
    const invalid = showErrors && !check.ok;
    errorEl = invalid ? h('p', { class: 'field-error', id: 'contact-error' }, t('contact.errPhone')) : null;
    const code = h('input', {
      id: 'code', type: 'tel', inputmode: 'tel', class: 'input input-code', maxlength: '6', autocomplete: 'tel-country-code',
      'aria-label': t('contact.countryCode'), value: c.code, 'aria-invalid': invalid && !/^\+?\d{1,4}$/.test(String(c.code).trim()) ? 'true' : null
    });
    const phone = h('input', {
      id: 'phone', type: 'tel', inputmode: 'tel', class: 'input', maxlength: '20', autocomplete: 'tel-national',
      'aria-invalid': invalid ? 'true' : null, 'aria-describedby': invalid ? 'contact-error' : null, value: c.phone
    });
    code.addEventListener('input', () => { update({ code: code.value }); live([phone]); });
    phone.addEventListener('input', () => { update({ phone: phone.value }); live([phone]); });
    const phones = c.method === 'call' ? (ctx.config.phones || []).filter((p) => String(p).trim()) : [];
    const callUs = phones.length
      ? h('p', { class: 'call-us', id: 'call-us' }, t('contact.callUs'), ' ',
          phones.map((p, i) => [i ? ', ' : null, h('a', { href: 'tel:' + String(p).replace(/[^\d+]/g, '') }, String(p).trim())]))
      : null;
    field = h('div', { class: 'stack' },
      h('label', { class: 'field-label', for: 'phone' }, t('contact.phone')),
      h('div', { class: 'phone-row' }, code, phone),
      errorEl,
      callUs);
  } else if (c.method === 'email') {
    const invalid = showErrors && !check.ok;
    errorEl = invalid ? h('p', { class: 'field-error', id: 'contact-error' }, t('contact.errEmail')) : null;
    const email = h('input', {
      id: 'email', type: 'email', inputmode: 'email', class: 'input', maxlength: '254', autocomplete: 'email',
      autocapitalize: 'off', spellcheck: 'false',
      'aria-invalid': invalid ? 'true' : null, 'aria-describedby': invalid ? 'contact-error' : null, value: c.email
    });
    email.addEventListener('input', () => { update({ email: email.value }); live([email]); });
    field = h('div', { class: 'stack' }, h('label', { class: 'field-label', for: 'email' }, t('contact.email')), email, errorEl);
  }

  // Honeypot: invisible to people, bots tend to fill it. The server rejects requests where it is filled.
  const honeypot = h('div', { class: 'hp', 'aria-hidden': 'true' },
    h('label', { for: 'website' }, 'Website'),
    h('input', { id: 'website', name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off', value: ctx.view.honeypot || '' }));
  honeypot.querySelector('input').addEventListener('input', (e) => { ctx.view.honeypot = e.target.value; });

  const sending = !!ctx.view.sending;
  // interior: the server's estimate changed since the result page; send only after confirmation
  const revised = ctx.view.revised;
  const revisedBox = revised
    ? h('div', { class: 'confirm-box', role: 'alert', id: 'revised' },
        h('p', null, t('i.revised.title')),
        h('p', { class: 'fee', id: 'revised-fee' }, revised.totalMax
          ? t('i.result.range', { total: formatFee(revised.total), totalMax: formatFee(revised.totalMax) })
          : t('i.result.total', { total: formatFee(revised.total) })),
        h('p', null, t('i.revised.question')),
        h('div', { class: 'confirm-actions' },
          h('button', { type: 'button', class: 'btn btn-primary', id: 'confirm-revised', onclick: () => ctx.confirmRevised() }, t('i.revised.send'))))
    : null;
  const submitBtn = revised ? null : ctx.view.failed
    ? h('button', { type: 'submit', class: 'btn btn-primary btn-block' + (sending ? ' is-busy' : ''), id: 'retry', disabled: sending, 'aria-busy': String(sending) }, t('contact.retry'))
    : h('button', { type: 'submit', class: 'btn btn-primary btn-block' + (sending ? ' is-busy' : ''), id: 'submit', disabled: sending || !c.method, 'aria-busy': String(sending) }, t('contact.send'));

  return h('form', {
    class: 'screen', 'data-screen': 'contact', novalidate: true, 'aria-labelledby': 'q-title',
    onsubmit: (e) => {
      e.preventDefault();
      if (ctx.view.sending) return;
      const result = validateContact(get());
      if (!result.ok) {
        ctx.view.attempted = true;
        ctx.rerender({ keepScroll: true, focus: get().method === 'email' ? '#email' : '#phone' });
        return;
      }
      ctx.submit(result.value, ctx.view.honeypot || '');
    }
  },
  h('div', { class: 'question-heading' },
    h('h1', { id: 'q-title', tabindex: '-1' }, t('contact.title')),
    h('p', { class: 'subtitle' }, t('contact.subtitle'))),
  h('div', { class: 'body stack-lg' }, methods, field, honeypot),
  h('p', { class: 'privacy' }, t('contact.privacy')),
  ctx.view.failed ? h('div', { class: 'send-error', role: 'alert', id: 'send-error' }, t('contact.failed')) : null,
  revisedBox,
  h('p', { class: 'sr-only', role: 'status' }, sending ? t('contact.sending') : ''),
  h('div', { class: 'result-actions' },
    submitBtn,
    h('button', { type: 'button', class: 'btn btn-ghost btn-block', disabled: sending, onclick: () => ctx.goTo('result') }, t('nav.back'))));
}

export function renderConfirm(ctx) {
  const { t } = ctx;
  const gift = !!ctx.getState().confirmGift;
  return h('section', { class: 'screen confirm', 'data-screen': 'confirm', 'aria-labelledby': 'q-title' },
    h('div', { class: 'question-heading' },
      h('div', { class: 'confirm-mark', 'aria-hidden': 'true' }, '✓'),
      h('h1', { id: 'q-title', tabindex: '-1' }, t('confirm.title')),
      gift ? h('p', { class: 'subtitle' }, t('gift.note')) : null,
      ctx.getState().showRequestId && ctx.getState().requestId
        ? h('p', { class: 'subtitle', id: 'request-id' }, t('confirm.requestId', { id: ctx.getState().requestId })) : null),
    h('div', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'home', onclick: () => ctx.goHome() }, t('confirm.home')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', id: 'new-request', onclick: () => ctx.restart() }, t('confirm.new'))));
}
