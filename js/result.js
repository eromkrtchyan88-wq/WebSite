// Result screen: one fee in AMD/m², payment preference, gift block (residential only) and actions.
import { h } from './ui.js';
import { calculateFee } from './pricing.js';
import { groupDigits, NBSP } from './format.js';

export function formatFee(n) {
  return groupDigits(n, NBSP);
}

export function hasGift(content, answers) {
  return content.result.giftTypes.includes(answers.type);
}

// Label shown on the result screen for the chosen payment preference.
export function paymentLabel(content, t, value) {
  const screen = content.screens.find((s) => s.id === 'payment');
  const opt = screen && screen.options.find((o) => o.value === value);
  if (!opt) return '';
  return t(opt.short || opt.label);
}

function disclosure(summary, body, id) {
  return h('details', { class: 'disclosure', id },
    h('summary', null, summary),
    h('div', { class: 'disclosure-body' }, body));
}

export function renderResult(ctx) {
  const { t, content, answers } = ctx;
  const price = calculateFee(answers);
  const fee = formatFee(price.fee);

  const gift = hasGift(content, answers);
  const giftCfg = content.result.giftIncluded;
  const designCfg = content.result.designIncluded;

  const included = gift
    ? h('div', { class: 'gift' },
        h('p', { class: 'gift-title' }, t('gift.note')),
        disclosure(t('result.giftIncluded'), [
          h('p', null, t(giftCfg.intro)),
          h('ul', null, giftCfg.items.map((k) => h('li', null, t(k))))
        ], 'gift-included'))
    : disclosure(t('result.designIncluded'),
        h('ul', null, designCfg.items.map((k) => h('li', null, t(k)))), 'design-included');

  const restartArea = ctx.view.confirmRestart
    ? h('div', { class: 'confirm-box', role: 'group', 'aria-labelledby': 'restart-q' },
        h('p', { id: 'restart-q' }, t('result.restartConfirm')),
        h('div', { class: 'confirm-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', id: 'restart-no',
            onclick: () => { ctx.view.confirmRestart = false; ctx.rerender({ keepScroll: true, focus: '#restart' }); } }, t('result.restartNo')),
          h('button', { type: 'button', class: 'btn btn-secondary', id: 'restart-yes', onclick: () => ctx.restart() }, t('result.restartYes'))))
    : h('button', { type: 'button', class: 'btn btn-link', id: 'restart',
        onclick: () => { ctx.view.confirmRestart = true; ctx.rerender({ keepScroll: true, focus: '#restart-no' }); } }, t('result.restart'));

  return h('section', { class: 'screen result', 'data-screen': 'result', 'aria-labelledby': 'q-title' },
    h('h1', { id: 'q-title', tabindex: '-1', class: 'fee', 'data-fee': String(price.fee), 'data-from': String(price.startingFrom) },
      t(price.startingFrom ? 'result.feeFrom' : 'result.fee', { fee })),
    h('p', { class: 'subtitle' }, t(price.startingFrom ? 'result.noteFrom' : 'result.note')),
    answers.payment ? h('p', { class: 'payment-line' },
      t('result.payment', { payment: paymentLabel(content, t, answers.payment) }), ' · ',
      h('button', { type: 'button', class: 'inline-link', onclick: () => ctx.goTo('payment') }, t('result.changePayment'))) : null,
    included,
    h('div', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'send', onclick: () => ctx.goTo('contact') }, t('result.send')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => ctx.goTo('payment') }, t('nav.back'))),
    h('div', { class: 'nav-skip' }, restartArea));
}

// Contact screen comes in stage 4.
export function renderContact(ctx) {
  return h('section', { class: 'screen', 'data-screen': 'contact' },
    h('h1', { tabindex: '-1' }, '…'),
    h('div', { class: 'nav' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => ctx.goTo('result') }, ctx.t('nav.back'))));
}
