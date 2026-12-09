// Interior result page: "Ի՞նչ է ՁԵԶ պետք։" with four packages. The estimate comes from the server
// (action=quote); this file never calculates a price. A quote is asked again whenever the package
// or the area changes, after a reload and after "Փորձել կրկին"; an answer that arrives for an
// earlier choice is ignored. Sending stays disabled until the current choice has a valid quote.
import { h } from './ui.js';
import { activeAnswers } from './flow.js';
import { formatArea } from './format.js';
import { formatFee, paymentLabel, restartControls } from './result.js';

export const quoteKey = (answers) => (answers.interiorPackage && answers.areaM2
  ? `${answers.interiorPackage}|${answers.areaM2}` : null);

// The quote of the current choice, or null. view.quote = { key, status: 'loading' | 'ok' | 'error', ... }
export function currentQuote(view, answers) {
  const key = quoteKey(answers);
  return key && view.quote && view.quote.key === key ? view.quote : null;
}

function ask(ctx, key, answers) {
  const view = ctx.view;
  const seq = (view.quoteSeq || 0) + 1;
  view.quoteSeq = seq;
  view.quote = { key, status: 'loading' };
  ctx.requestQuote({ areaM2: answers.areaM2, pkg: answers.interiorPackage }).then((res) => {
    // a later choice, another screen, or a newer request: drop this answer
    if (ctx.getView() !== view || view.quoteSeq !== seq || !view.quote || view.quote.key !== key) return;
    view.quote = res.ok
      ? { key, status: 'ok', total: res.total, totalMax: res.totalMax, pricingVersion: res.pricingVersion }
      : { key, status: 'error' };
    ctx.rerender({ keepScroll: true, focusTitle: false });
  });
}

function feeBox(ctx, quote) {
  const { t } = ctx;
  let body;
  if (!quote) body = h('p', { class: 'fee-hint' }, t('i.result.hint'));
  else if (quote.status === 'loading') body = h('p', { class: 'fee-hint', id: 'quote-loading' }, t('i.result.loading'));
  else if (quote.status === 'error') {
    body = [
      h('p', { class: 'field-error', id: 'quote-error' }, t('i.result.error')),
      h('button', { type: 'button', class: 'btn btn-secondary', id: 'retry', onclick: () => {
        ctx.view.quote = null;
        ctx.rerender({ keepScroll: true, focus: '#fee-box' });
      } }, t('i.result.retry'))
    ];
  } else {
    const total = formatFee(quote.total);
    body = h('p', { class: 'fee', id: 'fee', 'data-total': String(quote.total), 'data-total-max': String(quote.totalMax || '') },
      quote.totalMax
        ? t('i.result.range', { total, totalMax: formatFee(quote.totalMax) })
        : t('i.result.total', { total }));
  }
  return h('div', { class: 'fee-box', id: 'fee-box', 'aria-live': 'polite', 'aria-busy': String(!!quote && quote.status === 'loading'), tabindex: '-1' }, body);
}

export function renderInteriorResult(ctx) {
  const { t, content, answers } = ctx;
  const cfg = content.interior;
  const a = activeAnswers(content, answers);
  const chosen = cfg.packages.find((p) => p.value === a.interiorPackage) || null;

  const key = quoteKey(a);
  if (key && !currentQuote(ctx.view, a)) ask(ctx, key, a);
  const quote = currentQuote(ctx.view, a);

  const choices = h('div', { class: 'options', role: 'group', 'aria-labelledby': 'q-title', id: 'packages' },
    cfg.packages.map((p) => {
      const on = a.interiorPackage === p.value;
      return h('button', {
        type: 'button', class: 'option' + (on ? ' is-selected' : ''), 'aria-pressed': String(on), 'data-package': p.value,
        onclick: () => {
          if (on) return;
          ctx.set('interiorPackage', p.value);
          ctx.view.includedOpen = !!document.querySelector('#interior-included[open]');
          ctx.rerender({ keepScroll: true, focus: `[data-package="${p.value}"]` });
        }
      }, h('span', { class: 'option-label' }, t(p.label)));
    }));

  const change = (id, onclick) => h('button', { type: 'button', class: 'inline-link', id, onclick }, t('i.result.change'));
  const summary = h('div', { class: 'summary-lines' },
    h('p', { class: 'payment-line' }, t('i.result.area', { area: formatArea(a.areaM2, ctx.lang) }), ' · ',
      change('change-area', () => ctx.goTo('areaM2', { returnToResult: true }))),
    chosen ? h('p', { class: 'payment-line' }, t('i.result.package', { package: t(chosen.label) }), ' · ',
      change('change-package', () => { const el = document.querySelector('[data-package].is-selected'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } })) : null,
    a.interiorPayment ? h('p', { class: 'payment-line' }, t('result.payment', { payment: paymentLabel(content, t, a.interiorPayment) }), ' · ',
      change('change-payment', () => ctx.goTo('interiorPayment', { returnToResult: true }))) : null);

  const included = chosen
    ? h('details', { class: 'disclosure accent-card', id: 'interior-included', open: !!ctx.view.includedOpen },
        h('summary', null, t('i.result.included')),
        h('div', { class: 'disclosure-body' }, h('ul', null, [...cfg.core, ...chosen.extra].map((k) => h('li', null, t(k))))))
    : null;

  const canSend = !!quote && quote.status === 'ok';
  return h('section', { class: 'screen result', 'data-screen': 'result', 'aria-labelledby': 'q-title' },
    h('div', { class: 'question-heading' },
      h('h1', { id: 'q-title', tabindex: '-1' }, t('i.result.title'))),
    choices,
    feeBox(ctx, quote),
    h('p', { class: 'fee-note' }, t('i.result.revisions')),
    h('p', { class: 'fee-note' }, t('i.result.final')),
    summary,
    included,
    h('div', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'send', disabled: !canSend, onclick: () => ctx.goTo('contact', { quote }) }, t('result.send')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => ctx.goTo('interiorPayment') }, t('nav.back'))),
    h('div', { class: 'nav-skip' }, restartControls(ctx)));
}
