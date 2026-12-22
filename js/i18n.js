// Loads UI strings from content/i18n/<lang>.json. Missing keys fall back to Armenian.
// A file that cannot be loaded (error or 15 s limit) makes createI18n fail, so the caller decides.
import { fetchJson } from './load.js';

const cache = {};

async function loadDict(lang) {
  if (cache[lang]) return cache[lang];
  const dict = await fetchJson(`content/i18n/${lang}.json`);
  cache[lang] = dict;
  return dict;
}

export async function createI18n(lang, fallback = 'hy') {
  const base = await loadDict(fallback);
  const dict = lang === fallback ? base : await loadDict(lang);
  const t = (key, vars) => {
    let s = dict[key] ?? base[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
  t.lang = lang;
  t.has = (key) => key in dict || key in base;
  return t;
}
