// Starts the questionnaire and connects state, flow and UI.
// Answers stay in the visitor's browser: nothing is sent to any server.
import { CONFIG } from './config.js';
import * as flow from './flow.js';
import { loadState, saveState, setAnswer, clearOldKeys, isExpired } from './state.js';
import { createI18n } from './i18n.js';
import { h, renderHeader, renderQuestion } from './ui.js';
import { renderResult } from './result.js';
import { renderInteriorResult } from './interior-result.js';

// Services whose result page exists (no other service can open the result screen).
const SERVICES_WITH_RESULT = ['architecture', 'interior'];
const storageKey = CONFIG.storageKey;

const root = document.getElementById('app');
let content;
let t;
let state;
let view = {};            // transient UI state for the current screen (not saved)
let changeListeners = [];
let advancing = false;

// Keeps the progress. The 24-hour limit counts from the last real change of an answer (setAnswer),
// so opening, reloading, moving between screens or changing the language does not extend it.
function save() {
  saveState(storageKey, state);
}

function freshState(lang) {
  return { v: 1, lang, screen: content.screens[0].id, answers: {}, updatedAt: new Date().toISOString() };
}

function makeCtx(spec) {
  return {
    content, t, lang: state.lang, languages: CONFIG.languages, config: CONFIG,
    answers: state.answers, spec, view,
    key: spec ? flow.answerKey(spec, state.answers) : null,
    screenId: state.screen,
    progress: flow.progress(content, state.screen, state.answers),
    showProgress: true,
    canBack: !!flow.prevScreenId(content, state.screen, state.answers),
    set(key, value) { setAnswer(state, key, value); save(); },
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
    setLang,
    restart,
    getState: () => state
  };
}

function render(opts = {}) {
  changeListeners = [];
  const scrollY = window.scrollY;
  let main;
  if (state.screen === flow.RESULT && !SERVICES_WITH_RESULT.includes(state.answers.service)) {
    // never show architecture prices or the gift to another service
    state.screen = content.screens[0].id; save(); return render();
  } else if (state.screen === flow.RESULT && state.answers.service === 'interior'
    && flow.firstIncomplete(content, state.answers)) {
    // a question without an answer (e.g. progress saved before the questions changed): ask it first
    state.screen = flow.firstIncomplete(content, state.answers); save(); return render();
  } else if (state.screen === flow.RESULT) {
    main = state.answers.service === 'interior' ? renderInteriorResult(makeCtx(null)) : renderResult(makeCtx(null));
  } else {
    const base = flow.findScreen(content, state.screen);
    const spec = base && flow.resolveScreen(content, base, state.answers);
    if (!spec) { state.screen = content.screens[0].id; save(); return render(); }
    main = renderQuestion(makeCtx(spec));
  }
  const ctx = makeCtx(null);
  document.documentElement.lang = state.lang;
  document.title = t('app.title');
  // the privacy notice: only on the first screen, after its form
  const note = state.screen === content.screens[0].id ? h('p', { class: 'privacy-note' }, t('privacy.note')) : null;
  root.replaceChildren(renderHeader(ctx), h('main', { id: 'main' }, main, note));

  if (opts.keepScroll) window.scrollTo(0, scrollY);
  else window.scrollTo(0, 0);
  const target = (opts.focus && root.querySelector(opts.focus)) || (opts.focusTitle !== false && root.querySelector('h1'));
  if (target && opts.focusTitle !== false) target.focus({ preventScroll: true });
}

// opts.returnToResult: "Փոխել" on the interior result page; "Առաջ" then returns to the result.
function goTo(id, opts = {}) {
  state.returnTo = opts.returnToResult ? flow.RESULT : undefined;
  state.screen = id;
  view = {};
  save();
  render(opts);
}

function goNext() {
  goTo(state.returnTo === flow.RESULT ? flow.RESULT : flow.nextScreenId(content, state.screen, state.answers));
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

function restart() {
  state = freshState(state.lang);
  view = {};
  save();
  render();
}

async function boot() {
  const res = await fetch('content/questions.json', { cache: 'no-cache' });
  content = await res.json();

  clearOldKeys(storageKey);
  const stored = loadState(storageKey, CONFIG.storageMaxAgeMs);
  state = stored || null;
  const defaultLang = CONFIG.languages[0];
  if (!state) state = freshState(defaultLang);
  if (!CONFIG.languages.includes(state.lang)) state.lang = defaultLang;

  // Progress saved before the service question existed is architectural: keep it where it was.
  if (!state.answers.service && Object.keys(state.answers).length > 0) {
    state.answers.service = 'architecture';
  }

  // the contact and confirmation screens of earlier versions no longer exist
  if (state.screen === 'contact') state.screen = flow.RESULT;
  if (!flow.isVisible(content, state.screen, state.answers)) {
    state.screen = content.screens[0].id;
  }
  save();

  t = await createI18n(state.lang);
  render({ focusTitle: false });

  // answers left for longer than the limit are cleared, also when the tab stays open:
  // checked every minute and at once when a hidden or sleeping page comes back
  const expire = () => {
    if (!isExpired(state, CONFIG.storageMaxAgeMs)) return;
    loadState(storageKey, CONFIG.storageMaxAgeMs); // removes only an expired or broken record, nothing else
    state = freshState(state.lang);
    view = {};
    render({ focusTitle: false });
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') expire(); });
  window.addEventListener('pageshow', expire);
  window.addEventListener('focus', expire);
  setInterval(expire, 60 * 1000);
}

boot().catch((err) => {
  console.error(err);
  root.textContent = 'Error loading the page. Please reload.';
});
