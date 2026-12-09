// Interior design request (action=submit). The browser sends the answers, the estimate it showed
// and the contact; the server checks everything, recalculates the price and writes the Armenian
// email itself. If the price changed, the server answers with the new estimate and nothing is
// sent until the visitor confirms it.
import * as flow from './flow.js';
import { checkQuote } from './quote.js';

const text = (a, key) => {
  const v = typeof a[key] === 'string' ? a[key].trim() : '';
  return v || null;
};

// The answers other than the area, in the shape the server validates. Which questions are asked,
// and with which options, depends on the type of space (questions.json, 'variants' and 'showIf');
// a question that was not asked is sent as null.
export function interiorAnswers(content, answers) {
  const a = flow.activeAnswers(content, answers);
  const asked = (id) => flow.isVisible(content, id, a);
  const keyOf = (id) => flow.answerKey(flow.findScreen(content, id), a);
  const kindOf = (id) => flow.resolveScreen(content, flow.findScreen(content, id), a).kind;
  const number = (v) => (!v ? null : v.flag ? { value: null, flag: v.flag } : { value: v.value, flag: null });
  // a choice with "Այլ" text, or a text answer (a shop's kind on 02): [value, text]
  const choice = (id) => {
    if (!asked(id)) return [null, null];
    const k = keyOf(id);
    return kindOf(id) === 'text' ? [null, text(a, k)] : [a[k], text(a, k + ':text')];
  };
  const multi = (id) => (asked(id) ? [a[keyOf(id)], text(a, keyOf(id) + ':text')] : [null, null]);
  const [purpose, purposeText] = choice('purpose');
  const [functions, functionsText] = multi('functions');
  const [systems, systemsText] = multi('systems');
  const occKey = keyOf('occupants');
  const budget = a.fitoutBudget || {};
  return {
    spaceType: a.spaceType, spaceTypeText: text(a, 'spaceType:text'),
    purpose, purposeText,
    condition: a.condition, conditionText: text(a, 'condition:text'),
    occupants: number(a[occKey]),
    children: text(a, occKey + ':extra'),
    visitors: asked('visitors') ? number(a.visitors) : null,
    layout: a.layout,
    constraints: a.constraints, constraintsText: text(a, 'constraints:text'),
    retained: a.retained, retainedNotes: text(a, 'retained:extra'),
    functions, functionsText,
    systems, systemsText,
    style: a.style, styleText: text(a, 'style:text'),
    priorities: a.interiorPriorities,
    fitoutBudget: budget.flag ? { value: null, currency: budget.currency || 'AMD', flag: budget.flag }
      : { value: budget.value, currency: budget.currency || 'AMD', flag: null },
    deadline: a.deadline
  };
}

// quote: the estimate the visitor saw ({ total, totalMax, pricingVersion })
export function buildInteriorPayload(content, answers, quote, meta) {
  const a = flow.activeAnswers(content, answers);
  return {
    action: 'submit',
    service: 'interior',
    areaM2: String(a.areaM2),
    package: a.interiorPackage,
    payment: a.interiorPayment,
    total: quote.total,
    totalMax: quote.totalMax == null ? null : quote.totalMax,
    pricingVersion: quote.pricingVersion,
    answers: interiorAnswers(content, answers),
    lang: meta.lang,
    method: meta.method,
    contact: meta.contact,
    utm: meta.utm || {},
    device: meta.device,
    website: meta.honeypot || ''
  };
}

// Resolves { ok: true, id }, { ok: false, reason: 'priceChanged', quote } or { ok: false, reason }.
export async function sendInteriorRequest(endpoint, payload, { timeoutMs = 25000, fetchImpl = globalThis.fetch } = {}) {
  if (!endpoint) return { ok: false, reason: 'no-endpoint' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller ? controller.signal : undefined
    });
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    const data = await res.json();
    if (data && data.ok === true && typeof data.id === 'string' && data.id) return { ok: true, id: data.id };
    if (data && data.error === 'priceChanged') {
      const q = checkQuote({ ...data, ok: true });
      if (q.ok) return { ok: false, reason: 'priceChanged', quote: q };
    }
    return { ok: false, reason: 'rejected' };
  } catch (e) {
    return { ok: false, reason: 'network' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
