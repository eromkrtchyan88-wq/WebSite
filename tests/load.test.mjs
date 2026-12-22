// Loading with a time limit (fix plan A11–A12): js/load.js and the language loader in js/i18n.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchJson, LOAD_TEXTS, LOAD_TIMEOUT_MS } from '../js/load.js';

const realFetch = globalThis.fetch;
const withFetch = async (impl, fn) => { globalThis.fetch = impl; try { return await fn(); } finally { globalThis.fetch = realFetch; } };
const ok = (body) => async () => ({ ok: true, status: 200, json: async () => body });

test('the limit is 15 s and the failure texts exist in all three languages, outside the language files', () => {
  assert.equal(LOAD_TIMEOUT_MS, 15000);
  assert.deepEqual(LOAD_TEXTS, {
    hy: { error: 'Չհաջողվեց բեռնել էջը։', retry: 'Կրկին փորձել' },
    ru: { error: 'Не удалось загрузить страницу.', retry: 'Повторить' },
    en: { error: 'The page couldn’t load.', retry: 'Try again' }
  });
});

test('fetchJson: the site file, no cache, a signal; HTTP errors fail', async () => {
  let seen;
  const body = await withFetch(async (url, opts) => { seen = { url, opts }; return ok({ a: 1 })(); }, () => fetchJson('content/x.json'));
  assert.deepEqual(body, { a: 1 });
  assert.equal(seen.url, 'content/x.json');
  assert.equal(seen.opts.cache, 'no-cache');
  assert.ok(seen.opts.signal instanceof AbortSignal);
  for (const status of [404, 500, 503]) {
    await assert.rejects(withFetch(async () => ({ ok: false, status, json: async () => ({}) }), () => fetchJson('content/x.json')), new RegExp(String(status)));
  }
  await assert.rejects(withFetch(async () => { throw new TypeError('network'); }, () => fetchJson('content/x.json')), /network/);
});

test('fetchJson: an answer slower than the limit is aborted, also when only the body is slow', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  const t0 = Date.now();
  await assert.rejects(withFetch(hang, () => fetchJson('content/x.json', 50)), { name: 'AbortError' });
  assert.ok(Date.now() - t0 < 1000);
  const slowBody = async (url, { signal }) => ({ ok: true, status: 200, json: () => hang(url, { signal }) });
  await assert.rejects(withFetch(slowBody, () => fetchJson('content/x.json', 50)), { name: 'AbortError' });
});

test('createI18n fails when the language file fails, so the page can keep its language', async () => {
  const { createI18n } = await import('../js/i18n.js?fail');
  const dicts = { hy: { a: 'ա' }, ru: { a: 'а' } };
  await withFetch(async (url) => {
    if (url.endsWith('en.json')) return { ok: false, status: 500, json: async () => ({}) };
    return ok(dicts[url.match(/(\w+)\.json$/)[1]])();
  }, async () => {
    assert.equal((await createI18n('ru'))('a'), 'а');
    await assert.rejects(createI18n('en'), /500/);
  });
});
