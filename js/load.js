// Loading the page files with a time limit, and the texts for a failed load. The texts live here,
// not in content/i18n, so they can be shown even when a language file cannot be loaded.

export const LOAD_TIMEOUT_MS = 15000;

export const LOAD_TEXTS = {
  hy: { error: "Չհաջողվեց բեռնել էջը։", retry: "Կրկին փորձել" },
  ru: { error: "Не удалось загрузить страницу.", retry: "Повторить" },
  en: { error: "The page couldn’t load.", retry: "Try again" }
};

// Fetches a JSON file of the site; fails on an HTTP error or when the answer, body included, takes
// longer than the limit.
export async function fetchJson(url, ms = LOAD_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { cache: 'no-cache', signal: ctrl.signal });
    if (!res.ok) throw new Error(`Cannot load ${url}: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
