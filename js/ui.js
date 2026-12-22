// Builds the DOM for each screen. Reads content and strings, never decides branching itself.
import { SKIPPED, isComplete, optionsFor, evalCond, visibleScreens } from './flow.js';
import { groupDigits, parseWhole, parseArea, formatArea } from './format.js';
import { illustrationFor } from './illustrations.js';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---------- shared pieces ----------

export function renderHeader(ctx) {
  const pct = Math.round(ctx.progress * 100);
  const bar = h('div', {
    class: 'progress', role: 'progressbar', 'aria-label': ctx.t('a11y.progress'),
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct)
  }, h('div', { class: 'progress-bar', style: `width:${pct}%` }));

  const langs = ctx.languages.length > 1
    ? h('nav', { class: 'lang', 'aria-label': ctx.t('lang.switch') },
        ctx.languages.map((l, i) => [
          i > 0 ? h('span', { class: 'lang-sep', 'aria-hidden': 'true' }, '·') : null,
          h('button', {
            type: 'button', class: 'lang-btn' + (l === ctx.lang ? ' is-active' : ''),
            lang: l, 'aria-pressed': String(l === ctx.lang),
            onclick: () => ctx.setLang(l)
          }, ctx.t('lang.' + l))
        ]))
    : null;

  // only after a language file failed to load: asks for that language again
  const retry = ctx.langRetry
    ? h('button', { type: 'button', class: 'lang-retry', id: 'lang-retry', 'data-lang': ctx.langRetry, onclick: () => ctx.setLang(ctx.langRetry) }, ctx.retryLabel)
    : null;

  return h('header', { class: 'top' }, ctx.showProgress ? bar : h('div', { class: 'progress progress-empty' }), h('div', { class: 'topbar' }, retry, langs));
}

function counter(ctx, { value, min = 0, max = 99, label, onChange, id }) {
  let v = value;
  const out = h('output', { class: 'counter-value', 'aria-live': 'polite', id }, String(v));
  const dec = h('button', { type: 'button', class: 'counter-btn', 'aria-label': ctx.t('a11y.decrease', { item: label }) }, '−');
  const inc = h('button', { type: 'button', class: 'counter-btn', 'aria-label': ctx.t('a11y.increase', { item: label }) }, '+');
  const sync = () => { out.textContent = String(v); dec.disabled = v <= min; inc.disabled = v >= max; };
  dec.addEventListener('click', () => { if (v > min) { v -= 1; sync(); onChange(v); } });
  inc.addEventListener('click', () => { if (v < max) { v += 1; sync(); onChange(v); } });
  sync();
  return h('div', { class: 'counter' }, dec, out, inc);
}

function numberInput(ctx, { id, value, unit, label, onChange, maxDigits }) {
  const input = h('input', {
    id, type: 'text', inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'next',
    class: 'input input-number', 'aria-label': label || null,
    value: value != null ? groupDigits(value) : ''
  });
  input.addEventListener('input', () => {
    const n = parseWhole(input.value, maxDigits);
    input.value = n == null ? '' : groupDigits(n);
    onChange(n);
  });
  return h('div', { class: 'input-wrap' }, input, unit ? h('span', { class: 'input-unit', 'aria-hidden': 'true' }, ctx.t(unit)) : null);
}

function chip(label, pressed, onclick, extraClass = '') {
  return h('button', { type: 'button', class: 'chip ' + extraClass + (pressed ? ' is-selected' : ''), 'aria-pressed': String(pressed), onclick }, label);
}

function setPressed(btn, on) {
  btn.classList.toggle('is-selected', on);
  btn.setAttribute('aria-pressed', String(on));
}

function optionGroup(ctx, spec, options) {
  const illustrated = options.some((opt) => illustrationFor(ctx, spec, opt.value));
  return h('div', {
    class: 'options' + (illustrated ? ' options-illustrated' : ''),
    role: 'group', 'aria-labelledby': 'q-title'
  });
}

function optionImage(ctx, spec, value) {
  const src = illustrationFor(ctx, spec, value);
  return src ? h('span', { class: 'option-art' }, h('img', { src, alt: '', decoding: 'async' })) : null;
}

// ---------- body renderers by kind ----------

// "No name, phone, address …" under a free-text field, read out with the field.
function noPersonal(ctx, input) {
  const id = input.id + '-privacy';
  input.setAttribute('aria-describedby', id);
  return h('p', { class: 'field-privacy', id }, ctx.t('common.noPersonal'));
}

const bodies = {
  choice(ctx, spec) {
    const key = ctx.key;
    const value = ctx.answers[key];
    const group = optionGroup(ctx, spec, spec.options);
    const buttons = [];
    for (const opt of spec.options) {
      const selected = value === opt.value;
      const btn = h('button', {
        type: 'button', class: 'option' + (opt.accent ? ' option-accent' : '') + (opt.dark ? ' option-dark' : '') + (selected ? ' is-selected' : ''), 'aria-pressed': String(selected),
        onclick: () => {
          ctx.set(key, opt.value);
          if (opt.text) { ctx.rerender({ focus: '#opt-text' }); return; }
          buttons.forEach((b) => setPressed(b, b === btn));
          if (spec.auto) ctx.advance(); else if (spec.options.some((o) => o.text) || spec.extra) ctx.rerender({ keepScroll: true }); else ctx.changed();
        }
      },
      optionImage(ctx, spec, opt.value),
      h('span', { class: 'option-copy' },
        h('span', { class: 'option-label' }, ctx.t(opt.label)),
        opt.note ? h('span', { class: 'option-note' }, ctx.t(opt.note)) : null));
      buttons.push(btn);
      group.append(btn);
      if (opt.text && selected) {
        const input = h('input', {
          id: 'opt-text', type: 'text', class: 'input', maxlength: '200', autocomplete: 'off',
          'aria-label': ctx.t(opt.text.label), placeholder: ctx.t(opt.text.label),
          value: ctx.answers[key + ':text'] || ''
        });
        input.addEventListener('input', () => { ctx.set(key + ':text', input.value); ctx.changed(); });
        group.append(h('div', { class: 'option-extra' }, h('label', { class: 'field-label', for: 'opt-text' }, ctx.t(opt.text.label)), input, noPersonal(ctx, input)));
      }
    }
    return group;
  },

  multi(ctx, spec) {
    const key = ctx.key;
    const options = optionsFor(ctx.content, spec, ctx.answers);
    const current = () => (Array.isArray(ctx.answers[key]) ? ctx.answers[key] : []);
    const group = optionGroup(ctx, spec, options);
    // with "max", the options not chosen are disabled once the limit is reached
    const full = !!spec.max && current().filter((v) => !options.some((o) => o.value === v && o.exclusive)).length >= spec.max;
    for (const opt of options) {
      const selected = current().includes(opt.value);
      const btn = h('button', {
        type: 'button', class: 'option option-multi' + (selected ? ' is-selected' : ''), 'aria-pressed': String(selected),
        disabled: full && !selected && !opt.exclusive,
        onclick: () => {
          let list = current().filter((v) => options.some((o) => o.value === v));
          if (list.includes(opt.value)) list = list.filter((v) => v !== opt.value);
          else if (opt.exclusive) list = [opt.value];
          else list = [...list.filter((v) => !options.find((o) => o.value === v && o.exclusive)), opt.value];
          ctx.set(key, list);
          ctx.rerender(opt.text && list.includes(opt.value) ? { focus: '#opt-text' } : { keepScroll: true, focus: `[data-opt="${opt.value}"]` });
        },
        'data-opt': opt.value
      },
      h('span', { class: 'check', 'aria-hidden': 'true' }),
      optionImage(ctx, spec, opt.value),
      h('span', { class: 'option-label' }, opt.name != null ? opt.name : ctx.t(opt.label)));
      group.append(btn);
      if (opt.text && selected) {
        const input = h('input', {
          id: 'opt-text', type: 'text', class: 'input', maxlength: '200', autocomplete: 'off',
          value: ctx.answers[key + ':text'] || ''
        });
        input.addEventListener('input', () => { ctx.set(key + ':text', input.value); ctx.changed(); });
        group.append(h('div', { class: 'option-extra' }, h('label', { class: 'field-label', for: 'opt-text' }, ctx.t(opt.text.label)), input, noPersonal(ctx, input)));
      }
    }
    const hint = spec.hint || (spec.max ? null : 'common.multiHint');
    return h('div', null, hint ? h('p', { class: 'hint' }, ctx.t(hint)) : null, group);
  },

  numberFlags(ctx, spec) {
    const key = ctx.key;
    const v = ctx.answers[key] || {};
    const flagBtns = [];
    let input;
    const field = numberInput(ctx, {
      id: 'num', value: v.value, unit: spec.unit, label: ctx.t(spec.title), maxDigits: spec.maxDigits,
      onChange: (n) => {
        ctx.set(key, { value: n, flag: null });
        flagBtns.forEach((b) => setPressed(b, false));
        ctx.changed();
      }
    });
    input = field.querySelector('input');
    const flags = h('div', { class: 'chips' }, spec.flags.map((f) => {
      const b = chip(ctx.t(f.label), v.flag === f.value, () => {
        const cur = ctx.answers[key] || {};
        const on = cur.flag !== f.value;
        ctx.set(key, { value: null, flag: on ? f.value : null });
        input.value = '';
        flagBtns.forEach((x) => setPressed(x, on && x === b));
        ctx.changed();
      });
      flagBtns.push(b);
      return b;
    }));
    return h('div', { class: 'stack' }, field, flags);
  },

  budget(ctx, spec) {
    const key = ctx.key;
    const get = () => ({ value: null, currency: spec.currencies[0], flag: null, ...(ctx.answers[key] || {}) });
    const v = get();
    let flagBtn;
    const field = numberInput(ctx, {
      id: 'num', value: v.value, label: ctx.t('q.budget.amount'),
      onChange: (n) => { ctx.set(key, { ...get(), value: n, flag: null }); setPressed(flagBtn, false); ctx.changed(); }
    });
    const curBtns = spec.currencies.map((c) => chip(ctx.t('currency.' + c), v.currency === c, () => {
      ctx.set(key, { ...get(), currency: c });
      curBtns.forEach((b, i) => setPressed(b, spec.currencies[i] === c));
      ctx.changed();
    }, 'chip-seg'));
    const f = spec.flags[0];
    flagBtn = chip(ctx.t(f.label), v.flag === f.value, () => {
      const on = get().flag !== f.value;
      ctx.set(key, { ...get(), value: on ? null : get().value, flag: on ? f.value : null });
      if (on) field.querySelector('input').value = '';
      setPressed(flagBtn, on);
      ctx.changed();
    });
    return h('div', { class: 'stack' },
      h('label', { class: 'field-label', for: 'num' }, ctx.t('q.budget.amount')),
      field,
      h('div', { class: 'segmented', role: 'group', 'aria-label': ctx.t('q.budget.currency') }, curBtns),
      h('div', { class: 'chips' }, flagBtn));
  },

  location(ctx) {
    const key = ctx.key;
    const get = () => ({ region: '', community: '', ...(ctx.answers[key] || {}) });
    const v = get();
    const select = h('select', { id: 'region', class: 'input select' },
      h('option', { value: '' }, ctx.t('q.location.regionPlaceholder')),
      ctx.content.regions.map((r) => {
        const o = h('option', { value: r }, ctx.t('region.' + r));
        if (r === v.region) o.selected = true;
        return o;
      }));
    select.addEventListener('change', () => { ctx.set(key, { ...get(), region: select.value }); ctx.changed(); });
    const input = h('input', { id: 'community', type: 'text', class: 'input', maxlength: '120', autocomplete: 'off', value: v.community });
    input.addEventListener('input', () => { ctx.set(key, { ...get(), community: input.value }); ctx.changed(); });
    return h('div', { class: 'stack' },
      h('label', { class: 'field-label', for: 'region' }, ctx.t('q.location.region')), select,
      h('label', { class: 'field-label', for: 'community' }, ctx.t('q.location.community')), input, noPersonal(ctx, input));
  },

  counter(ctx, spec) {
    const key = ctx.key;
    const cur = ctx.answers[key];
    const value = typeof cur === 'number' ? cur : spec.start;
    return h('div', { class: 'counter-big' }, counter(ctx, {
      id: 'counter', value, min: spec.min, max: spec.max, label: ctx.t(spec.title),
      onChange: (n) => { ctx.set(key, n); ctx.changed(); }
    }));
  },

  number(ctx, spec) {
    const key = ctx.key;
    return numberInput(ctx, {
      id: 'num', value: ctx.answers[key], label: ctx.t(spec.title),
      onChange: (n) => { ctx.set(key, n); ctx.changed(); }
    });
  },

  text(ctx, spec) {
    const key = ctx.key;
    const input = h('input', {
      id: 'text', type: 'text', class: 'input', maxlength: '200', autocomplete: 'off',
      'aria-label': spec.label ? null : ctx.t(spec.title), value: typeof ctx.answers[key] === 'string' ? ctx.answers[key] : ''
    });
    input.addEventListener('input', () => { ctx.set(key, input.value); ctx.changed(); });
    // a visible label above the field (interior 02 for a shop: what kind of shop)
    return h('div', null, spec.label ? h('label', { class: 'field-label', for: 'text' }, ctx.t(spec.label)) : null, input, noPersonal(ctx, input));
  },

  rooms(ctx, spec) {
    const key = ctx.key;
    const get = () => {
      const r = ctx.answers[key] || {};
      return { counts: { ...(r.counts || {}) }, custom: (r.custom || []).map((c) => ({ ...c })) };
    };
    const wrap = h('div', { class: 'rooms' });
    const changedRooms = () => ctx.changed();
    for (const g of spec.groups || []) {
      if (g.label) wrap.append(h('h2', { class: 'group-title' }, ctx.t(g.label)));
      const list = h('ul', { class: 'room-list' });
      for (const id of g.items) {
        const label = ctx.t((spec.labelPrefix || 'room.') + id);
        list.append(h('li', { class: 'room-row' },
          h('span', { class: 'room-label' }, label),
          counter(ctx, {
            value: get().counts[id] || 0, min: 0, max: 99, label,
            onChange: (n) => { const r = get(); r.counts[id] = n; ctx.set(key, r); changedRooms(); }
          })));
      }
      wrap.append(list);
    }
    const custom = get().custom;
    if (custom.length) {
      wrap.append(h('h2', { class: 'group-title' }, ctx.t('rooms.group.custom')));
      const list = h('ul', { class: 'room-list' });
      custom.forEach((c, idx) => {
        list.append(h('li', { class: 'room-row' },
          h('span', { class: 'room-label' }, c.name),
          counter(ctx, {
            value: c.qty, min: 0, max: 99, label: c.name,
            onChange: (n) => {
              const r = get();
              if (n === 0) { r.custom.splice(idx, 1); ctx.set(key, r); ctx.rerender({ keepScroll: true }); }
              else { r.custom[idx].qty = n; ctx.set(key, r); changedRooms(); }
            }
          })));
      });
      wrap.append(list);
    }
    // "Add another space": name + quantity
    if (ctx.view.adding) {
      let qty = 1;
      const name = h('input', { id: 'custom-name', type: 'text', class: 'input', maxlength: '80', autocomplete: 'off' });
      const addBtn = h('button', { type: 'button', class: 'btn btn-secondary', disabled: true }, ctx.t('rooms.addConfirm'));
      name.addEventListener('input', () => { addBtn.disabled = !name.value.trim(); });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!addBtn.disabled) addBtn.click(); } });
      addBtn.addEventListener('click', () => {
        const r = get();
        const nm = name.value.trim();
        const existing = r.custom.find((c) => c.name.toLowerCase() === nm.toLowerCase());
        if (existing) existing.qty = Math.min(99, existing.qty + qty); else r.custom.push({ name: nm, qty });
        ctx.set(key, r);
        ctx.view.adding = false;
        ctx.rerender({ keepScroll: true, focus: '#add-space' });
      });
      wrap.append(h('div', { class: 'add-form' },
        h('label', { class: 'field-label', for: 'custom-name' }, ctx.t(spec.addName || 'rooms.addName')), name, noPersonal(ctx, name),
        h('div', { class: 'add-qty' }, h('span', { class: 'field-label' }, ctx.t('rooms.addQty')),
          counter(ctx, { value: 1, min: 1, max: 99, label: ctx.t('rooms.addQty'), onChange: (n) => { qty = n; } })),
        h('div', { class: 'add-actions' },
          h('button', { type: 'button', class: 'btn btn-link', onclick: () => { ctx.view.adding = false; ctx.rerender({ keepScroll: true, focus: '#add-space' }); } }, ctx.t('rooms.addCancel')),
          addBtn)));
    } else {
      wrap.append(h('button', {
        type: 'button', id: 'add-space', class: 'btn btn-add',
        onclick: () => { ctx.view.adding = true; ctx.rerender({ keepScroll: true, focus: '#custom-name' }); }
      }, '+ ' + ctx.t(spec.addLabel || 'rooms.add')));
    }
    return wrap;
  },

  // area with up to two decimals: the typed text stays as typed; an error shows for invalid input
  area(ctx, spec) {
    const key = ctx.key;
    const text = ctx.view.areaText != null ? ctx.view.areaText : formatArea(ctx.answers[key], ctx.lang);
    const input = h('input', {
      id: 'num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'next',
      class: 'input input-number', 'aria-label': ctx.t(spec.title), 'aria-describedby': 'area-error', value: text
    });
    const error = h('p', { class: 'field-error', id: 'area-error', role: 'alert' });
    const check = () => {
      const bad = input.value.trim() !== '' && parseArea(input.value) == null;
      error.textContent = bad ? ctx.t(spec.error) : '';
      error.hidden = !bad;
      input.setAttribute('aria-invalid', String(bad));
    };
    input.addEventListener('input', () => {
      ctx.view.areaText = input.value;
      ctx.set(key, parseArea(input.value));
      check();
      ctx.changed();
    });
    check();
    return h('div', { class: 'stack' },
      h('div', { class: 'input-wrap' }, input, spec.unit ? h('span', { class: 'input-unit', 'aria-hidden': 'true' }, ctx.t(spec.unit)) : null),
      error);
  },

  gate(ctx, spec) {
    const key = ctx.key;
    return h('div', { class: 'gate-actions' }, spec.options.map((o) =>
      h('button', {
        type: 'button', class: 'btn ' + (o.primary ? 'btn-primary' : 'btn-secondary') + ' btn-block',
        onclick: () => { ctx.set(key, o.value); ctx.next(); }
      }, ctx.t(o.label))));
  }
};

// An optional note under the answer (e.g. children's ages, items to keep), stored as '<key>:extra'.
function extraField(ctx, spec) {
  const key = ctx.key + ':extra';
  const input = h('input', {
    id: 'extra', type: 'text', class: 'input', maxlength: '300', autocomplete: 'off',
    value: typeof ctx.answers[key] === 'string' ? ctx.answers[key] : ''
  });
  input.addEventListener('input', () => { ctx.set(key, input.value); });
  return h('div', { class: 'option-extra' }, h('label', { class: 'field-label', for: 'extra' }, ctx.t(spec.extra.label)), input, noPersonal(ctx, input));
}

function showsNext(ctx, spec) {
  if (spec.kind === 'gate') return false;
  if (spec.kind === 'choice' && spec.auto) {
    const opt = spec.options.find((o) => o.value === ctx.answers[ctx.key]);
    return !!(opt && opt.text);
  }
  return true;
}

export function renderQuestion(ctx) {
  const spec = ctx.spec;
  const t = ctx.t;
  const titleId = 'q-title';
  const info = spec.info ? h('p', { class: 'info', id: 'q-info', hidden: true }, t(spec.info)) : null;
  const infoBtn = spec.info ? h('button', {
    type: 'button', class: 'info-btn', 'aria-label': t('a11y.info'), 'aria-expanded': 'false', 'aria-controls': 'q-info',
    onclick: (e) => { const open = info.hidden; info.hidden = !open; e.currentTarget.setAttribute('aria-expanded', String(open)); }
  }, 'ⓘ') : null;

  const typeNote = spec.typeNotes && spec.typeNotes[ctx.answers.type];
  const body = bodies[spec.kind](ctx, spec);
  const screens = visibleScreens(ctx.content, ctx.answers).filter((screen) => screen.branch);
  const step = screens.findIndex((screen) => screen.id === spec.id) + 1;
  const questionImage = illustrationFor(ctx, spec);
  const extra = spec.extra && evalCond(spec.extra.showIf, ctx.answers) ? extraField(ctx, spec) : null;

  const next = showsNext(ctx, spec)
    ? h('button', { type: 'submit', class: 'btn btn-primary', id: 'next' }, t(spec.nextLabel || 'nav.next'))
    : null;
  const refresh = () => { if (next) next.disabled = !isComplete(ctx.content, spec, ctx.answers); };
  ctx.onChange(refresh);
  refresh();

  const back = ctx.canBack ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => ctx.back() }, t('nav.back')) : null;
  const skip = spec.optional ? h('button', {
    type: 'button', class: 'btn btn-link', onclick: () => { ctx.set(ctx.key, SKIPPED); ctx.next(); }
  }, t('nav.skip')) : null;

  const form = h('form', {
    class: 'screen', novalidate: true, 'aria-labelledby': titleId, 'data-screen': spec.id,
    onsubmit: (e) => {
      e.preventDefault();
      if (!next || next.disabled) return;
      if (spec.kind === 'counter' && typeof ctx.answers[ctx.key] !== 'number') ctx.set(ctx.key, spec.start);
      ctx.next();
    }
  },
  h('div', { class: 'question-heading' },
  step ? h('div', { class: 'question-meta' },
    h('span', null, t('nav.step') + ' ' + step + ' / ' + screens.length),
    h('span', null, t('app.estimate')),
    h('span', {
      class: 'question-meter', 'aria-hidden': 'true',
      style: '--step-progress:' + (100 * step / screens.length) + '%'
    })) : null,
  spec.badge ? h('p', { class: 'badge' }, t(spec.badge)) : null,
  h('div', { class: 'title-row' }, h('h1', { id: titleId, tabindex: '-1' }, t(spec.title)), infoBtn),
  info,
  spec.subtitle ? h('p', { class: 'subtitle' }, t(spec.subtitle)) : null,
  typeNote ? h('p', { class: 'subtitle' }, t(typeNote)) : null,
  spec.example ? h('p', { class: 'example' }, t(spec.example)) : null,
  spec.note ? h('p', { class: 'example' }, t(spec.note)) : null),
  h('div', { class: 'body' },
    questionImage ? h('img', { src: questionImage, alt: '', class: 'question-art', decoding: 'async' }) : null,
    body, extra),
  h('div', { class: 'nav' + (back ? '' : ' nav-no-back') }, back, next),
  skip ? h('div', { class: 'nav-skip' }, skip) : null);
  return form;
}
