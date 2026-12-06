// Starts the questionnaire and connects state, flow and UI.
import { CONFIG } from './config.js';
import * as flow from './flow.js';
import { loadState, saveState, clearState, readUtm, detectDevice } from './state.js';
import { createI18n } from './i18n.js';
import { h, renderHeader, renderQuestion } from './ui.js';
import { renderResult } from './result.js';
import { renderContact, renderConfirm, getContact } from './contact.js';
import { buildPayload, sendRequest } from './submit.js';

const AFTER_RESULT = ['contact', 'confirm'];

const root = document.getElementById('app');
let content;
let t;
let state;
let view = {};            // transient UI state for the current screen (not saved)
let changeListeners = [];
let advancing = false;

function save() {
  state.updatedAt = new Date().toISOString();
  saveState(CONFIG.storageKey, state);
}

function freshState(lang) {
  return { v: 1, lang, screen: content.screens[0].id, answers: {}, utm: state ? state.utm : null };
}

function makeCtx(spec) {
  return {
    content, t, lang: state.lang, languages: CONFIG.languages, config: CONFIG,
    answers: state.answers, spec, view,
    key: spec ? flow.answerKey(spec, state.answers) : null,
    screenId: state.screen,
    progress: AFTER_RESULT.includes(state.screen) ? 1 : flow.progress(content, state.screen, state.answers),
    showProgress: state.screen !== 'confirm',
    canBack: !AFTER_RESULT.includes(state.screen) && !!flow.prevScreenId(content, state.screen, state.answers),
    set(key, value) { state.answers[key] = value; save(); },
    changed() { changeListeners.forEach((fn) => fn()); },
    onChange(fn) { changeListeners.push(fn); },
    rerender: (opts) => render(opts),
    next: goNext,
    back: goBack,
    advance() {
      if (advancing) return;
      advancing = true;
      setTimeout(() => { advancing = false; goNext(); }, 180);
    },
    goTo,
    setLang,
    restart,
    submit,
    goHome,
    getState: () => state,
    device: detectDevice(navigator)
  };
}

function render(opts = {}) {
  changeListeners = [];
  const scrollY = window.scrollY;
  let main;
  if (state.screen === flow.RESULT) {
    main = renderResult(makeCtx(null));
  } else if (state.screen === 'contact' && !state.answers.package) {
    // the result page needs a package choice before the request can be sent
    state.screen = flow.RESULT; save(); return render();
  } else if (state.screen === 'contact') {
    main = renderContact(makeCtx(null));
  } else if (state.screen === 'confirm') {
    main = renderConfirm(makeCtx(null));
  } else {
    const base = flow.findScreen(content, state.screen);
    const spec = base && flow.resolveScreen(content, base, state.answers);
    if (!spec) { state.screen = content.screens[0].id; save(); return render(); }
    main = renderQuestion(makeCtx(spec));
  }
  const ctx = makeCtx(null);
  document.documentElement.lang = state.lang;
  document.title = t('app.title');
  root.replaceChildren(renderHeader(ctx), h('main', { id: 'main' }, main));

  if (opts.keepScroll) window.scrollTo(0, scrollY);
  else window.scrollTo(0, 0);
  const target = (opts.focus && root.querySelector(opts.focus)) || (opts.focusTitle !== false && root.querySelector('h1'));
  if (target && opts.focusTitle !== false) target.focus({ preventScroll: true });
}

function goTo(id, opts) {
  state.screen = id;
  view = {};
  save();
  render(opts);
}

function goNext() {
  goTo(flow.nextScreenId(content, state.screen, state.answers));
}

function goBack() {
  const prev = flow.prevScreenId(content, state.screen, state.answers);
  if (prev) goTo(prev);
}

async function setLang(lang) {
  if (!CONFIG.languages.includes(lang) || lang === state.lang) return;
  t = await createI18n(lang);
  state.lang = lang;
  save();
  render({ keepScroll: true, focus: `.lang-btn[lang="${lang}"]` });
}

async function submit(contactValue, honeypot) {
  view.sending = true;
  view.failed = false;
  render({ keepScroll: true, focusTitle: false });
  let res = { ok: false };
  let payload = null;
  try {
    const hy = await createI18n('hy');
    payload = buildPayload(content, state.answers, hy, {
      lang: state.lang, utm: state.utm, device: detectDevice(navigator),
      method: getContact(state.answers).method, contact: contactValue, honeypot
    });
    res = await sendRequest(CONFIG.endpoint, payload);
  } catch (e) {
    console.error(e);
  }
  view.sending = false;
  if (res.ok) {
    // success: clear the answers, remember only what the confirmation screen needs
    state = { v: 1, lang: state.lang, utm: state.utm, screen: 'confirm', confirmGift: !!payload.gift, requestId: res.id, answers: {} };
    view = {};
    clearState(CONFIG.storageKey);
    save();
    render();
  } else {
    view.failed = true;
    render({ keepScroll: true, focus: '#retry' });
  }
}

function goHome() {
  restart();
  if (CONFIG.homeUrl) window.location.assign(CONFIG.homeUrl);
}

function restart() {
  state = freshState(state.lang);
  view = {};
  save();
  render();
}

async function boot() {
  const res = await fetch('content/questions.json', { cache: 'no-cache' });
  content = await res.json();

  const stored = loadState(CONFIG.storageKey);
  state = stored || null;
  const defaultLang = CONFIG.languages[0];
  if (!state) state = freshState(defaultLang);
  if (!CONFIG.languages.includes(state.lang)) state.lang = defaultLang;

  const utm = readUtm(window.location.search);
  if (utm) state.utm = utm;

  if (!AFTER_RESULT.includes(state.screen) && !flow.isVisible(content, state.screen, state.answers)) {
    state.screen = content.screens[0].id;
  }
  save();

  t = await createI18n(state.lang);
  render({ focusTitle: false });
}

boot().catch((err) => {
  console.error(err);
  root.textContent = 'Error loading the page. Please reload.';
});
