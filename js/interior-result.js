// Interior result page: "Ի՞նչ է ՁԵԶ պետք։" with four packages. The estimate is calculated in the
// browser (interior-pricing.js) from the area and the chosen package; nothing is asked from a server.
import { h } from './ui.js';
import { activeAnswers } from './flow.js';
import { formatArea, formatFee } from './format.js';
import { interiorEstimate } from './interior-pricing.js';
import { paymentLabel, restartControls } from './result.js';
import { renderReach } from './contact.js';
import { INTERIOR_NOTES } from './result-state.js';

function feeBox(ctx, estimate) {
  const { t } = ctx;
  let body;
  if (!estimate) body = h('p', { class: 'fee-hint' }, t('i.result.hint'));
  else {
    const total = formatFee(estimate.total);
    body = h('p', { class: 'fee', id: 'fee', 'data-total': String(estimate.total), 'data-total-max': String(estimate.totalMax || '') },
      estimate.totalMax
        ? t('i.result.range', { total, totalMax: formatFee(estimate.totalMax) })
        : t('i.result.total', { total }));
  }
  return h('div', { class: 'fee-box', id: 'fee-box', 'aria-live': 'polite', tabindex: '-1' }, body);
}

export function renderInteriorResult(ctx) {
  const { t, content, answers } = ctx;
  const cfg = content.interior;
  const a = activeAnswers(content, answers);
  const chosen = cfg.packages.find((p) => p.value === a.interiorPackage) || null;

  const estimate = chosen ? interiorEstimate(a.areaM2, a.interiorPackage) : null;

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

  return h('section', { class: 'screen result', 'data-screen': 'result', 'aria-labelledby': 'q-title' },
    h('div', { class: 'question-heading' },
      h('h1', { id: 'q-title', tabindex: '-1' }, t('i.result.title'))),
    choices,
    feeBox(ctx, estimate),
    // the copied text adds the same notes
    INTERIOR_NOTES.map((k) => h('p', { class: 'fee-note' }, t(k))),
    summary,
    included,
    h('div', { class: 'result-actions' },
      renderReach(ctx, { enabled: !!estimate }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => ctx.goTo('interiorPayment') }, t('nav.back'))),
    h('div', { class: 'nav-skip' }, restartControls(ctx)));
}
