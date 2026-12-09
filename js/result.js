// Result page: "Ի՞նչ է ՁԵԶ պետք։" package choice, the fee for that package in AMD/m², payment
// preference, what is included (gift block for Առանձնատուն) and actions.
import { h } from './ui.js';
import { calculateFee } from './pricing.js';
import { activeAnswers } from './flow.js';
import { groupDigits, NBSP } from './format.js';

export function formatFee(n) {
  return groupDigits(n, NBSP);
}

export function hasGift(content, answers) {
  return answers.service === 'architecture' && content.result.giftTypes.includes(answers.type);
}

// Label shown on the result screen for the chosen payment preference.
export function paymentLabel(content, t, value) {
  const screen = content.screens.find((s) => s.id === 'payment');
  const opt = screen && screen.options.find((o) => o.value === value);
  if (!opt) return '';
  return t(opt.short || opt.label);
}

// The fee line for a price from calculateFee.
export function feeTitle(t, price) {
  const fee = formatFee(price.fee);
  if (price.feeMax) return t('result.feeBetween', { fee, max: formatFee(price.feeMax) });
  return t(price.startingFrom ? 'result.feeFrom' : 'result.fee', { fee });
}

function disclosure(summary, body, id, cls = '', open = false) {
  return h('details', { class: 'disclosure' + cls, id, open },
    h('summary', null, summary),
    h('div', { class: 'disclosure-body' }, body));
}

// "Սկսել նորից" with its confirmation, shared by both result pages.
export function restartControls(ctx) {
  const { t } = ctx;
  return ctx.view.confirmRestart
    ? h('div', { class: 'confirm-box', role: 'group', 'aria-labelledby': 'restart-q' },
        h('p', { id: 'restart-q' }, t('result.restartConfirm')),
        h('div', { class: 'confirm-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', id: 'restart-no',
            onclick: () => { ctx.view.confirmRestart = false; ctx.rerender({ keepScroll: true, focus: '#restart' }); } }, t('result.restartNo')),
          h('button', { type: 'button', class: 'btn btn-secondary', id: 'restart-yes', onclick: () => ctx.restart() }, t('result.restartYes'))))
    : h('button', { type: 'button', class: 'btn btn-link', id: 'restart',
        onclick: () => { ctx.view.confirmRestart = true; ctx.rerender({ keepScroll: true, focus: '#restart-no' }); } }, t('result.restart'));
}

export function renderResult(ctx) {
  const { t, content, answers } = ctx;
  const cfg = content.result.packages;
  const price = calculateFee(activeAnswers(content, answers));
  const chosen = price && cfg.options.find((o) => o.value === price.package);

  // package choice: tapping one shows its fee right below, in place
  const choices = h('div', { class: 'options', role: 'group', 'aria-labelledby': 'q-title' },
    cfg.options.map((o) => {
      const on = answers.package === o.value;
      return h('button', {
        type: 'button', class: 'option' + (on ? ' is-selected' : ''), 'aria-pressed': String(on), 'data-package': o.value,
        onclick: () => {
          ctx.set('package', o.value);
          // keep the "what is included" list open if it was open
          ctx.view.includedOpen = !!document.querySelector('#tariff-included[open], #design-included[open]');
          ctx.rerender({ keepScroll: true, focus: `[data-package="${o.value}"]` });
        }
      }, h('span', { class: 'option-label' }, t(o.label)));
    }));

  const feeBox = h('div', { class: 'fee-box', id: 'fee-box', 'aria-live': 'polite' },
    price
      ? [
          h('p', { class: 'fee', id: 'fee', 'data-fee': String(price.fee), 'data-max': String(price.feeMax || ''), 'data-from': String(price.startingFrom) },
            feeTitle(t, price)),
          chosen.note ? h('p', { class: 'fee-extra' }, t(chosen.note)) : null,
          price.feeMax ? null : h('p', { class: 'fee-note' }, t(price.startingFrom ? 'result.noteFrom' : 'result.note'))
        ]
      : h('p', { class: 'fee-hint' }, t(cfg.hint)));

  const gift = hasGift(content, activeAnswers(content, answers));
  const giftCfg = content.result.giftIncluded;
  const list = (items) => h('ul', null, items.map((k) => h('li', null, t(k))));
  // what the chosen package includes; hidden until a package is chosen and for "Դեռ չգիտեմ"
  const includes = chosen && chosen.includes;
  const includedList = includes
    ? h('ul', null, includes.map((i) => h('li', { class: i.bold ? 'is-bold' : null }, t(i.label))))
    : null;

  const included = gift
    ? [
        h('div', { class: 'gift accent-card' },
          h('p', { class: 'gift-title' }, t('result.giftTitle')),
          disclosure(t('result.giftIncluded'), [h('p', null, t(giftCfg.intro)), list(giftCfg.items)], 'gift-included')),
        includes ? disclosure(t('result.tariffIncluded'), includedList, 'tariff-included', '', !!ctx.view.includedOpen) : null
      ]
    : includes ? disclosure(t('result.designIncluded'), includedList, 'design-included', ' accent-card', !!ctx.view.includedOpen) : null;

  const restartArea = restartControls(ctx);

  return h('section', { class: 'screen result', 'data-screen': 'result', 'aria-labelledby': 'q-title' },
    h('div', { class: 'question-heading' },
      h('h1', { id: 'q-title', tabindex: '-1' }, t(cfg.title))),
    choices,
    feeBox,
    answers.payment ? h('p', { class: 'payment-line' },
      t('result.payment', { payment: paymentLabel(content, t, answers.payment) }), ' · ',
      h('button', { type: 'button', class: 'inline-link', onclick: () => ctx.goTo('payment') }, t('result.changePayment'))) : null,
    included,
    h('div', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'send', disabled: !price, onclick: () => ctx.goTo('contact') }, t('result.send')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => ctx.goTo('payment') }, t('nav.back'))),
    h('div', { class: 'nav-skip' }, restartArea));
}
