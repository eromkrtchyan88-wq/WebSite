// Loads UI strings from content/i18n/<lang>.json. Missing keys fall back to Armenian.

const cache = {};

async function loadDict(lang) {
  if (cache[lang]) return cache[lang];
  const res = await fetch(`content/i18n/${lang}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Cannot load language ' + lang);
  cache[lang] = await res.json();
  return cache[lang];
}

export async function createI18n(lang, fallback = 'hy') {
  const base = await loadDict(fallback);
  const dict = lang === fallback ? base : await loadDict(lang).catch(() => base);
  const t = (key, vars) => {
    let s = dict[key] ?? base[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
  t.lang = lang;
  t.has = (key) => key in dict || key in base;
  return t;
}
