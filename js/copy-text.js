// The text the visitor can copy on the result page: the questions on their path with their answers,
// the chosen package, the estimate with the notes shown under it and the gift state, in the interface
// language. Pure functions, no DOM. The gift state and the notes come from result-state.js, as on the page.
// Nothing is sent anywhere: the visitor decides what to do with the copied text.
import * as flow from './flow.js';
import { calculateFee } from './pricing.js';
import { interiorEstimate } from './interior-pricing.js';
import { formatFee, formatArea, feeTitle, totalTitle } from './format.js';
import { giftState, giftPackageOptions, feeNotes, INTERIOR_NOTES, archTotal } from './result-state.js';

const filled = (s) => typeof s === 'string' && s.trim() ? s.trim() : '';
const num = (n) => formatFee(n);

function optionText(t, spec, options, value, key, answers) {
  const o = options.find((x) => x.value === value);
  if (!o) return value && String(value).startsWith('custom:') ? String(value).slice(7) : '';
  let label = o.name != null ? o.name : t(o.label);
  const extra = o.text && filled(answers[key + ':text']);
  if (extra) label += ` (${extra})`;
  return label;
}

// The answer to one screen as text, or '' when there is nothing to show.
function answerText(content, spec, key, answers, t, lang) {
  const v = answers[key];
  if (v === flow.SKIPPED || v == null || v === '') return '';
  const unit = (u) => (u ? ' ' + t(u) : '');
  const flagLabel = (flag) => {
    const f = (spec.flags || []).find((x) => x.value === flag);
    return f ? t(f.label) : '';
  };
  switch (spec.kind) {
    case 'choice':
    case 'gate':
      return optionText(t, spec, spec.options || [], v, key, answers);
    case 'multi': {
      const options = flow.optionsFor(content, spec, answers);
      return (Array.isArray(v) ? v : []).map((x) => optionText(t, spec, options, x, key, answers)).filter(Boolean).join(', ');
    }
    case 'area':
      return formatArea(v, lang) + unit(spec.unit || 'unit.m2');
    case 'numberFlags':
      if (v.flag) return flagLabel(v.flag);
      return typeof v.value === 'number' ? num(v.value) + unit(spec.unit) : '';
    case 'budget':
      if (v.flag) return flagLabel(v.flag);
      return typeof v.value === 'number' ? `${num(v.value)} ${t('currency.' + (v.currency || 'AMD'))}` : '';
    case 'location':
      return v.region ? [t('region.' + v.region), filled(v.community)].filter(Boolean).join(', ') : '';
    case 'counter':
    case 'number':
      return typeof v === 'number' ? String(v) : '';
    case 'text':
      return filled(v);
    case 'rooms': {
      const counts = v.counts || {};
      const lines = [];
      for (const g of spec.groups || []) {
        const items = g.items.filter((id) => counts[id] > 0)
          .map((id) => `${t((spec.labelPrefix || 'room.') + id)} × ${counts[id]}`);
        if (items.length) lines.push(g.label ? `${t(g.label)}: ${items.join(', ')}` : items.join(', '));
      }
      const custom = (v.custom || []).filter((c) => c.qty > 0).map((c) => `${c.name} × ${c.qty}`);
      if (custom.length) lines.push(`${t('rooms.group.custom')}: ${custom.join(', ')}`);
      return lines.join('\n');
    }
    default:
      return '';
  }
}

// The estimate and the notes under it, exactly as the result page shows them at this moment:
// architecture: nothing before a package is chosen, else the fee, the package notes and the rate note;
// interior: the total or range once a package is chosen, and the two notes the page always shows.
export function estimateText(content, answers, t) {
  const a = flow.activeAnswers(content, answers);
  if (a.service === 'interior') {
    const pkg = content.interior.packages.find((p) => p.value === a.interiorPackage);
    const q = pkg ? interiorEstimate(a.areaM2, a.interiorPackage) : null;
    const total = q && num(q.total);
    const line = !q ? '' : q.totalMax ? t('i.result.range', { total, totalMax: num(q.totalMax) }) : t('i.result.total', { total });
    return [line, ...INTERIOR_NOTES.map((k) => t(k))].filter(Boolean).join('\n');
  }
  const price = calculateFee(a);
  if (!price) return '';
  const total = archTotal(a, price);
  return [feeTitle(t, price), total ? totalTitle(t, total) : null, ...feeNotes(content, price).map((k) => t(k))].filter(Boolean).join('\n');
}

// The gift as the result page states it: a short line, the packages that include it, or ''.
export function giftText(content, answers, t) {
  const state = giftState(content, flow.activeAnswers(content, answers));
  if (state === 'gift') return t('result.giftCopy');
  if (state === 'conditions') return [t('result.giftConditions'), ...giftPackageOptions(content).map((o) => t(o.label))].join('\n');
  return '';
}

// The whole text: numbered questions with answers, then the package, the estimate and the gift.
export function buildCopyText(content, answers, t, lang) {
  const a = flow.activeAnswers(content, answers);
  const blocks = [];
  for (const base of flow.visibleScreens(content, a)) {
    const spec = flow.resolveScreen(content, base, a);
    if (!spec) continue;
    const key = flow.answerKey(spec, a);
    let answer = answerText(content, spec, key, a, t, lang);
    if (!answer) continue;
    const extra = spec.extra && flow.evalCond(spec.extra.showIf, a) && filled(a[key + ':extra']);
    if (extra) answer += `\n${t(spec.extra.label)}: ${extra}`;
    blocks.push(`${blocks.length + 1}. ${t(spec.title)}\n${answer}`);
  }
  const interior = a.service === 'interior';
  const pkgValue = interior ? a.interiorPackage : a.package;
  const pkgList = interior ? content.interior.packages : content.result.packages.options;
  const pkg = pkgList.find((p) => p.value === pkgValue);
  if (pkg) blocks.push(`${blocks.length + 1}. ${t(interior ? 'i.result.title' : content.result.packages.title)}\n${t(pkg.label)}`);
  const estimate = estimateText(content, answers, t);
  if (estimate) blocks.push(estimate);
  const gift = giftText(content, answers, t);
  if (gift) blocks.push(gift);
  return blocks.join('\n\n');
}
