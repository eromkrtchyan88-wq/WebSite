// Interior design estimate: asks the Apps Script for a quote (action=quote). The rates and the
// calculation are only on the server; the browser receives the total (or a range) and nothing else.
// sendRequest returns only { ok, id }, so quotes use this separate function.

// Resolves { ok: true, total, totalMax, currency, pricingVersion } or { ok: false, reason }.
export async function requestQuote(endpoint, { areaM2, pkg }, { timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  if (!endpoint) return { ok: false, reason: 'no-endpoint' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      // text/plain keeps this a "simple" request: no CORS preflight, which Apps Script cannot answer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'quote', service: 'interior', areaM2: String(areaM2), package: pkg }),
      redirect: 'follow',
      signal: controller ? controller.signal : undefined
    });
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    return checkQuote(await res.json());
  } catch (e) {
    return { ok: false, reason: 'network' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const amount = (n) => Number.isSafeInteger(n) && n > 0;

// Accepts only a well-formed answer, so a broken one shows the error instead of a wrong price.
export function checkQuote(data) {
  if (!data || data.ok !== true) return { ok: false, reason: 'rejected' };
  const max = data.totalMax == null ? null : data.totalMax;
  if (!amount(data.total) || (max !== null && !(amount(max) && max > data.total))
    || data.currency !== 'AMD' || typeof data.pricingVersion !== 'string' || !data.pricingVersion) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, total: data.total, totalMax: max, currency: 'AMD', pricingVersion: data.pricingVersion };
}
