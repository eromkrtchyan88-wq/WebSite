// Result screen. Stage 2 placeholder: the payment screen, fee and gift block come in stage 3.
import { h } from './ui.js';

export function renderResult(ctx) {
  return h('section', { class: 'screen', 'data-screen': 'result' },
    h('h1', { tabindex: '-1' }, '…'),
    h('div', { class: 'nav' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => ctx.back() }, ctx.t('nav.back'))));
}
