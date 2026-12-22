// Result page: "Ի՞նչ է ՁԵԶ պետք։" package choice, the fee for that package in AMD/m², payment
// preference, what is included (gift block for Առանձնատուն, see result-state.js), copy answers and contact links.
import { h } from './ui.js';
import { calculateFee } from './pricing.js';
import { activeAnswers } from './flow.js';
import { formatFee, feeTitle, totalTitle } from './format.js';
import { renderReach } from './contact.js';
import { giftState, giftPackageOptions, feeNotes, archTotal } from './result-state.js';

// Label shown on the result screen for the chosen payment preference.
export function paymentLabel(content, t, value) {
  const screen = content.screens.find((s) => s.id === 'payment');
  const opt = screen && screen.options.find((o) => o.value === value);
  if (!opt) return '';
  return t(opt.short || opt.label);
}

export function disclosure(summary, body, id, cls = '', open = false) {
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
  const active = activeAnswers(content, answers);
  const price = calculateFee(active);
  const chosen = price && cfg.options.find((o) => o.value === price.package);
  const total = archTotal(active, price);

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
          // area × rate, only with a known area; the copied text uses the same calculation
          total ? h('p', { class: 'fee-total', id: 'fee-total', 'data-total': String(total.total), 'data-total-max': String(total.totalMax || '') },
            totalTitle(t, total)) : null,
          // the package notes, then the rate note; the copied text uses the same list
          ...feeNotes(content, price).map((k) => h('p', { class: k === 'result.unknownNote' ? 'fee-extra' : 'fee-note' }, t(k)))
        ]
      : h('p', { class: 'fee-hint' }, t(cfg.hint)));

  const state = giftState(content, active);
  const gift = state === 'gift';
  const giftCfg = content.result.giftIncluded;
  const list = (items) => h('ul', null, items.map((k) => h('li', null, t(k))));
  // what the chosen package includes; hidden until a package is chosen and for "Դեռ չգիտեմ"
  const includes = chosen && chosen.includes;
  const includedList = includes
    ? h('ul', null, includes.map((i) => h('li', { class: i.bold ? 'is-bold' : null }, t(i.label))))
    : null;

  // gift: the interior concept is included, and its 7 items; conditions: only the packages that include it
  const giftCard = gift
    ? h('div', { class: 'gift accent-card', id: 'gift', 'data-gift': state },
        h('p', { class: 'gift-title' }, t('result.giftTitle')),
        disclosure(t('result.giftIncluded'), [h('p', null, t(giftCfg.intro)), list(giftCfg.items)], 'gift-included'))
    : state === 'conditions'
      ? h('div', { class: 'gift accent-card', id: 'gift', 'data-gift': state },
          h('p', { class: 'gift-title' }, t('result.giftConditions')),
          h('ul', { class: 'gift-packages' }, giftPackageOptions(content).map((o) => h('li', null, t(o.label)))))
      : null;
  const included = includes ? disclosure(
    t(gift ? 'result.tariffIncluded' : 'result.designIncluded'), includedList,
    gift ? 'tariff-included' : 'design-included', gift ? '' : ' accent-card', !!ctx.view.includedOpen
  ) : null;

  const restartArea = restartControls(ctx);

  return h('section', { class: 'screen result', 'data-screen': 'result', 'aria-labelledby': 'q-title' },
    giftCard,
    h('div', { class: 'question-heading' },
      h('h1', { id: 'q-title', tabindex: '-1' }, t(cfg.title))),
    choices,
    feeBox,
    answers.payment ? h('p', { class: 'payment-line' },
      t('result.payment', { payment: paymentLabel(content, t, answers.payment) }), ' · ',
      h('button', { type: 'button', class: 'inline-link', onclick: () => ctx.goTo('payment') }, t('result.changePayment'))) : null,
    included,
    h('div', { class: 'result-actions' },
      renderReach(ctx, { enabled: !!price }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => ctx.goTo('payment') }, t('nav.back'))),
    h('div', { class: 'nav-skip' }, restartArea));
}
