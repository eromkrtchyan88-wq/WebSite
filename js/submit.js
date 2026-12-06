// Builds the request and sends it to the Google Apps Script web app.
// The email is always written in Armenian, whatever language the visitor used.
// Numbers use normal spaces (60 000 000) so they stay searchable in Gmail and the Sheet.
import * as flow from './flow.js';
import { calculateFee } from './pricing.js';
import { groupDigits } from './format.js';

const fee = (n) => groupDigits(n);

// Field order follows spec section 4. Returns [[label, value], ...] in Armenian.
export function buildSummary(content, answers, hy, meta) {
  const visible = (id) => flow.isVisible(content, id, answers);
  const screen = (id) => flow.findScreen(content, id);
  const optLabel = (spec, v) => {
    const o = (spec.options || []).find((x) => x.value === v);
    return o ? hy(o.label) : '—';
  };
  const SKIP = hy('mail.skipped');
  const NONE = hy('mail.none');
  const m2 = (n) => `${groupDigits(n)} ${hy('unit.m2')}`;
  const rows = [];
  const add = (key, value) => rows.push([hy(key), value == null || value === '' ? NONE : String(value)]);

  // language and source
  add('mail.lang', hy('lang.' + meta.lang));
  const utm = meta.utm || {};
  const src = ['utm_source', 'utm_campaign', 'utm_content'].map((k) => `${k}=${utm[k] || '—'}`).join(', ');
  add('mail.source', Object.keys(utm).length ? src : NONE);
  add('mail.device', hy('mail.device.' + meta.device));

  // building type
  const typeSpec = screen('type');
  let typeText = optLabel(typeSpec, answers.type);
  if (answers.type === 'other' && answers['type:text']) typeText += ` — ${answers['type:text'].trim()}`;
  add('mail.type', typeText);

  // land area
  const land = answers.land || {};
  add('mail.land', land.flag ? optLabelFlag(screen('land'), land.flag, hy) : land.value ? m2(land.value) : NONE);

  add('mail.start', optLabel(screen('start'), answers.start));

  const b = answers.budget || {};
  add('mail.budget', b.flag ? hy('q.budget.undecided') : b.value ? `${groupDigits(b.value)} ${hy('currency.' + (b.currency || 'AMD'))}` : NONE);

  add('mail.landStage', visible('landStage') ? optLabel(screen('landStage'), answers.landStage) : hy('mail.skippedNoLand'));

  const loc = answers.location || {};
  add('mail.location', visible('location') && loc.region
    ? [hy('region.' + loc.region), (loc.community || '').trim()].filter(Boolean).join(', ')
    : NONE);

  add('mail.priorities', visible('priorities') ? answerText(content, screen('priorities'), 'priorities', answers, hy) : SKIP);

  const area = answers.area || {};
  add('mail.area', area.flag ? hy('common.dontKnow') : area.value ? m2(area.value) : NONE);

  add('mail.floors', typeof answers.floors === 'number' ? answers.floors : NONE);

  // rooms, by group
  const typeDef = content.types[answers.type] || {};
  const groups = (typeDef.rooms && typeDef.rooms.groups) || [];
  const r = answers[`rooms@${answers.type}`] || {};
  const counts = r.counts || {};
  const lines = [];
  for (const g of groups) {
    const items = g.items.filter((id) => counts[id] > 0).map((id) => `${hy('room.' + id)} × ${counts[id]}`);
    if (items.length) lines.push(`${hy(g.label)}: ${items.join(', ')}`);
  }
  const custom = (r.custom || []).filter((c) => c.qty > 0).map((c) => `${c.name} × ${c.qty}`);
  if (custom.length) lines.push(`${hy('rooms.group.custom')}: ${custom.join(', ')}`);
  add('mail.rooms', !visible('rooms') ? SKIP : lines.length ? lines.join('\n') : NONE);

  // type-specific questions A and B
  for (const id of ['typeA', 'typeB']) {
    const spec = flow.resolveScreen(content, screen(id), answers);
    if (!spec) { add('mail.' + id, SKIP); continue; }
    const key = flow.answerKey(spec, answers);
    add('mail.' + id, `${hy(spec.title)} — ${answerText(content, spec, key, answers, hy)}`);
  }

  const bath = answers.bathrooms;
  add('mail.bathrooms', !visible('bathrooms') || bath === flow.SKIPPED ? SKIP : typeof bath === 'number' ? bath : NONE);

  // questions some building types do not have are written as "skipped"
  for (const id of ['roof', 'windows', 'garage', 'pool', 'terrace', 'parking']) {
    add('mail.' + id, visible(id) ? optLabel(screen(id), answers[id]) : SKIP);
  }
  if (visible('parking')) add('mail.parkingSpaces', visible('parkingSpaces') ? answers.parkingSpaces : SKIP);

  // package chosen on the result page and the fee shown for it
  const price = calculateFee(flow.activeAnswers(content, answers));
  const pkg = content.result.packages.options.find((o) => o.value === answers.package);
  add('mail.package', pkg ? hy(pkg.label) : NONE);
  add('mail.fee', !price ? NONE
    : price.feeMax ? feeText(price, hy)
    : `${hy('mail.points').replace('{points}', price.points)} · ${feeText(price, hy)}`
      + (pkg && pkg.note ? ` ${hy(pkg.note)}` : ''));
  add('mail.uncertain', price && price.uncertain.length ? price.uncertain.map((id) => hy('mail.' + id)).join(', ') : NONE);
  add('mail.gift', hy(content.result.giftTypes.includes(answers.type) ? 'common.yes' : 'common.no'));
  add('mail.payment', optLabel(screen('payment'), answers.payment));
  add('mail.contact', `${hy('contact.method.' + meta.method)} · ${meta.contact}`);
  return rows;
}

function feeText(price, hy) {
  if (price.feeMax) return hy('mail.feeRange').replace('{fee}', fee(price.fee)).replace('{max}', fee(price.feeMax));
  return hy(price.startingFrom ? 'mail.feeFrom' : 'mail.feeValue').replace('{fee}', fee(price.fee));
}

function optLabelFlag(spec, flag, hy) {
  const f = (spec.flags || []).find((x) => x.value === flag);
  return f ? hy(f.label) : flag;
}

function answerText(content, spec, key, answers, hy) {
  const v = answers[key];
  if (v === flow.SKIPPED) return hy('mail.skipped');
  if (v == null || v === '') return hy('mail.none');
  switch (spec.kind) {
    case 'choice': {
      const o = spec.options.find((x) => x.value === v);
      return o ? hy(o.label) : hy('mail.none');
    }
    case 'multi': {
      const opts = flow.optionsFor(content, spec, answers);
      return (Array.isArray(v) ? v : []).map((val) => {
        const o = opts.find((x) => x.value === val);
        if (!o) return val.startsWith('custom:') ? val.slice(7) : val;
        let label = o.name != null ? o.name : hy(o.label);
        const extra = o.text && (answers[key + ':text'] || '').trim();
        if (extra) label += ` (${extra})`;
        return label;
      }).join(', ');
    }
    case 'number':
    case 'counter':
      return String(v);
    case 'text':
      return String(v).trim();
    default:
      return String(v);
  }
}

// The JSON body sent to Apps Script.
export function buildPayload(content, answers, hy, meta) {
  const price = calculateFee(flow.activeAnswers(content, answers)) || { fee: null, feeMax: null, points: 0, startingFrom: false };
  const subjectType = answers.type === 'other'
    ? ((answers['type:text'] || '').trim() || hy('type.short.other')).slice(0, 60)
    : hy('type.short.' + answers.type);
  return {
    version: 1,
    lang: meta.lang,
    type: answers.type,
    subjectType,
    package: answers.package || null,
    fee: price.fee,
    feeMax: price.feeMax,
    points: price.points,
    startingFrom: price.startingFrom,
    gift: content.result.giftTypes.includes(answers.type),
    method: meta.method,
    contact: meta.contact,
    utm: meta.utm || {},
    device: meta.device,
    website: meta.honeypot || '',
    summary: buildSummary(content, answers, hy, meta)
  };
}

// Sends the request. Resolves { ok: true, id } only when the server answers {"ok": true}.
export async function sendRequest(endpoint, payload, { timeoutMs = 25000, fetchImpl = globalThis.fetch } = {}) {
  if (!endpoint) return { ok: false, reason: 'no-endpoint' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      // text/plain keeps this a "simple" request: no CORS preflight, which Apps Script cannot answer
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller ? controller.signal : undefined
    });
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    const data = await res.json();
    if (data && data.ok === true) return { ok: true, id: data.id };
    return { ok: false, reason: 'rejected' };
  } catch (e) {
    return { ok: false, reason: 'network' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
