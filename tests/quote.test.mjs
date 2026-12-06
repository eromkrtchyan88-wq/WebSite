// The interior quote request (js/quote.js). Amounts here are made up: the real rates are only on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestQuote, checkQuote } from '../js/quote.js';

const answer = (data, status = 200) => async () => ({ ok: status === 200, status, json: async () => data });

test('sends action=quote with service, areaM2 and package as text/plain', async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = { url, init }; return { ok: true, status: 200, json: async () => ({ ok: true, total: 1234500, totalMax: null, currency: 'AMD', pricingVersion: 'test-v' }) }; };
  const r = await requestQuote('https://example.invalid/exec', { areaM2: 70.5, pkg: 'i2' }, { fetchImpl });
  assert.deepEqual(r, { ok: true, total: 1234500, totalMax: null, currency: 'AMD', pricingVersion: 'test-v' });
  assert.equal(sent.init.method, 'POST');
  assert.equal(sent.init.headers['Content-Type'], 'text/plain;charset=utf-8');
  assert.deepEqual(JSON.parse(sent.init.body), { action: 'quote', service: 'interior', areaM2: '70.5', package: 'i2' });
});

test('a range keeps both totals', async () => {
  const r = await requestQuote('x', { areaM2: 10, pkg: 'i3' }, { fetchImpl: answer({ ok: true, total: 100, totalMax: 200, currency: 'AMD', pricingVersion: 'v' }) });
  assert.deepEqual(r, { ok: true, total: 100, totalMax: 200, currency: 'AMD', pricingVersion: 'v' });
});

test('errors, refusals and malformed answers are never shown as a price', async () => {
  assert.equal((await requestQuote('', { areaM2: 1, pkg: 'i1' })).ok, false);
  assert.equal((await requestQuote('x', { areaM2: 1, pkg: 'i1' }, { fetchImpl: answer({}, 500) })).ok, false);
  assert.equal((await requestQuote('x', { areaM2: 1, pkg: 'i1' }, { fetchImpl: async () => { throw new Error('offline'); } })).reason, 'network');
  assert.equal((await requestQuote('x', { areaM2: 1, pkg: 'i1' }, { fetchImpl: answer({ ok: false, error: 'areaM2' }) })).ok, false);
  for (const bad of [
    { ok: true, total: '100', totalMax: null, currency: 'AMD', pricingVersion: 'v' },
    { ok: true, total: 0, totalMax: null, currency: 'AMD', pricingVersion: 'v' },
    { ok: true, total: 100.5, totalMax: null, currency: 'AMD', pricingVersion: 'v' },
    { ok: true, total: 100, totalMax: 50, currency: 'AMD', pricingVersion: 'v' },
    { ok: true, total: 100, totalMax: null, currency: 'USD', pricingVersion: 'v' },
    { ok: true, total: 100, totalMax: null, currency: 'AMD' },
    null
  ]) assert.equal(checkQuote(bad).ok, false, JSON.stringify(bad));
});
