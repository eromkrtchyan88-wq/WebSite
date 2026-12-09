// Starts the questionnaire and connects state, flow and UI.
import { CONFIG } from './config.js';
import * as flow from './flow.js';
import { loadState, saveState, clearState, readUtm, detectDevice } from './state.js';
import { createI18n } from './i18n.js';
import { h, renderHeader, renderQuestion } from './ui.js';
import { renderResult } from './result.js';
import { renderInteriorResult, quoteKey } from './interior-result.js';
import { requestQuote } from './quote.js';
import { buildInteriorPayload, sendInteriorRequest } from './interior-submit.js';
import { renderContact, renderConfirm, getContact } from './contact.js';
import { buildPayload, sendRequest } from './submit.js';

const AFTER_RESULT = ['contact', 'confirm'];
// Services whose result page exists (no other service can open the result or contact screens).
const SERVICES_WITH_RESULT = ['architecture', 'interior'];
const estimateTestId = new URLSearchParams(window.location.search).get('estimateTest');
const ESTIMATE_NOTIFICATIONS_ENABLED = false;
const storageKey = estimateTestId ? CONFIG.storageKey + ".test." + estimateTestId : CONFIG.storageKey;

const root = document.getElementById('app');
let content;
let t;
let state;
let view = {};            // transient UI state for the current screen (not saved)
let changeListeners = [];
let advancing = false;
let sendQuote = null;     // the quote shown when "Ուղարկել" was pressed; never saved, so a reload asks again

function save() {
  state.updatedAt = new Date().toISOString();
  saveState(storageKey, state);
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
    getView: () => view,
    requestQuote: (q) => requestQuote(CONFIG.endpoint, q),
    setLang,
    restart,
    submit,
    confirmRevised,
    goHome,
    getState: () => state,
    device: detectDevice(navigator)
  };
}

function render(opts = {}) {
  changeListeners = [];
  const scrollY = window.scrollY;
  let main;
  if ((state.screen === flow.RESULT || state.screen === 'contact') && !SERVICES_WITH_RESULT.includes(state.answers.service)) {
    // never show architecture prices, gift or sending to another service
    state.screen = content.screens[0].id; save(); return render();
  } else if ((state.screen === flow.RESULT || state.screen === 'contact') && state.answers.service === 'interior'
    && flow.firstIncomplete(content, state.answers)) {
    // a question without an answer (e.g. progress saved before the questions changed): ask it first
    state.screen = flow.firstIncomplete(content, state.answers); save(); return render();
  } else if (state.screen === flow.RESULT) {
    main = state.answers.service === 'interior' ? renderInteriorResult(makeCtx(null)) : renderResult(makeCtx(null));
  } else if (state.screen === 'contact' && state.answers.service === 'interior') {
    // only right after a valid quote for the current choice; after a reload the result page asks again
    if (!sendQuote || sendQuote.key !== quoteKey(flow.activeAnswers(content, state.answers))) {
      state.screen = flow.RESULT; save(); return render();
    }
    main = renderContact(makeCtx(null));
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

// opts.returnToResult: "Փոխել" on the interior result page; "Առաջ" then returns to the result.
// opts.quote: the quote shown when the request is about to be sent.
function goTo(id, opts = {}) {
  if (state.screen === flow.RESULT && id === 'contact') recordEstimate('clicked');
  state.returnTo = opts.returnToResult ? flow.RESULT : undefined;
  if (id === 'contact') sendQuote = opts.quote || null;
  state.screen = id;
  view = {};
  save();
  render(opts);
}

function goNext() {
  const target = state.returnTo === flow.RESULT ? flow.RESULT : flow.nextScreenId(content, state.screen, state.answers);
  if (target === flow.RESULT && ['payment', 'interiorPayment'].includes(state.screen)) recordEstimate('viewed');
  goTo(target);
}

function recordEstimate(stage) {
  const { service, type, spaceType } = state.answers;
  if (!SERVICES_WITH_RESULT.includes(service)) return;
  if (!ESTIMATE_NOTIFICATIONS_ENABLED && !estimateTestId) return;
  state.estimateIds ??= {};
  const estimateId = state.estimateIds[service] ||= estimateTestId || crypto.randomUUID();
  save();
  void sendRequest(CONFIG.endpoint, {
    action: 'estimateEvent', estimateId, service, stage, space: service === 'interior' ? spaceType : type
  });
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
  if (state.answers.service === 'interior') return submitInterior(contactValue, honeypot);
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
    res = await sendRequest(CONFIG.endpoint, { ...payload, estimateId: state.estimateIds?.architecture });
  } catch (e) {
    console.error(e);
  }
  view.sending = false;
  if (res.ok) {
    // success: clear the answers, remember only what the confirmation screen needs
    state = { v: 1, lang: state.lang, utm: state.utm, screen: 'confirm', confirmGift: !!payload.gift, requestId: res.id, answers: {} };
    view = {};
    clearState(storageKey);
    save();
    render();
  } else {
    view.failed = true;
    render({ keepScroll: true, focus: '#retry' });
  }
}

// Interior request: sent with the estimate the visitor saw. If the server's price differs, the new
// estimate is shown on the contact screen and sent only after "Ուղարկել նոր արժեքով".
async function submitInterior(contactValue, honeypot) {
  if (view.sending || !sendQuote) return;
  view.sending = true;
  view.failed = false;
  view.pending = { contactValue, honeypot };
  render({ keepScroll: true, focusTitle: false });
  let res = { ok: false };
  try {
    const payload = buildInteriorPayload(content, state.answers, sendQuote, {
      lang: state.lang, utm: state.utm, device: detectDevice(navigator),
      method: getContact(state.answers).method, contact: contactValue, honeypot
    });
    res = await sendInteriorRequest(CONFIG.endpoint, { ...payload, estimateId: state.estimateIds?.interior });
  } catch (e) {
    console.error(e);
  }
  view.sending = false;
  if (res.ok) {
    state = { v: 1, lang: state.lang, utm: state.utm, screen: 'confirm', confirmGift: false, requestId: res.id, showRequestId: true, answers: {} };
    view = {};
    sendQuote = null;
    clearState(storageKey);
    save();
    render();
  } else if (res.reason === 'priceChanged') {
    view.revised = { ...res.quote, key: sendQuote.key };
    render({ keepScroll: true, focus: '#confirm-revised' });
  } else {
    view.failed = true;
    render({ keepScroll: true, focus: '#retry' });
  }
}

function confirmRevised() {
  if (!view.revised || !view.pending) return;
  sendQuote = view.revised;
  view.revised = null;
  submitInterior(view.pending.contactValue, view.pending.honeypot);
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

  const stored = loadState(storageKey);
  state = stored || null;
  const defaultLang = CONFIG.languages[0];
  if (!state) state = freshState(defaultLang);
  if (!CONFIG.languages.includes(state.lang)) state.lang = defaultLang;

  const utm = readUtm(window.location.search);
  if (utm) state.utm = utm;

  // Progress saved before the service question existed is architectural: keep it where it was.
  if (!state.answers.service && Object.keys(state.answers).length > 0) {
    state.answers.service = 'architecture';
  }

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
