// The architecture total (fix plan A7): area of the building to be designed × the rate, on the result
// page and in the copied text from the same function (archTotal in js/result-state.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { archTotal } from '../js/result-state.js';
import { estimateText, buildCopyText } from '../js/copy-text.js';
import { calculateFee, PRICING } from '../js/pricing.js';
import { feeTitle, totalTitle, formatFee } from '../js/format.js';
import { activeAnswers } from '../js/flow.js';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const content = load('../content/questions.json');
const dicts = { hy: load('../content/i18n/hy.json'), ru: load('../content/i18n/ru.json'), en: load('../content/i18n/en.json') };
const tFor = (lang) => (key, vars) => {
  let s = dicts[lang][key];
  if (s == null) throw new Error(`missing ${lang} ${key}`);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
};
const TYPES = content.screens.find((s) => s.id === 'type').options.map((o) => o.value);
const PACKAGES = content.result.packages.options.map((o) => o.value);
const base = (extra = {}) => ({
  service: 'architecture', type: 'house', land: { value: 900, flag: null }, start: '6m',
  budget: { value: null, currency: 'AMD', flag: 'undecided' }, landStage: 'own',
  location: { region: 'yerevan', community: '' }, area: { value: 120, flag: null }, floors: 1,
  roof: 'flat', windows: 'no', garage: 'none', pool: 'outdoor', terrace: 'no', payment: 'half', package: 'architecture', ...extra
});

test('example of the instruction: 120 m² × 7 000 AMD/m² = 840 000 AMD', () => {
  const a = base();
  const price = calculateFee(activeAnswers(content, a));
  assert.equal(price.fee, 7000);
  assert.deepEqual(archTotal(a, price), { total: 840000, totalMax: null, startingFrom: false });
  assert.equal(totalTitle(tFor('hy'), archTotal(a, price)), 'ՁԵՐ նախագծի նախնական արժեքը՝ 840\u00A0000 դրամ։');
  assert.equal(totalTitle(tFor('ru'), archTotal(a, price)), 'Предварительная стоимость вашего проекта: 840\u00A0000 драмов.');
  assert.equal(totalTitle(tFor('en'), archTotal(a, price)), 'Estimated cost of your design project: 840\u00A0000 AMD.');
});

test('every type, package and language: total = building area × rate; both edges of a range; "starting from" kept', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    const t = tFor(lang);
    for (const type of TYPES) {
      for (const pkg of PACKAGES) {
        for (const extra of [{}, { pool: 'unknown' }, { area: { value: 1, flag: null } }, { area: { value: 2500, flag: null } }]) {
          const a = activeAnswers(content, base({ type, package: pkg, ...extra }));
          const price = calculateFee(a);
          const tot = archTotal(a, price);
          const S = a.area.value;
          const where = `${lang} ${type} ${pkg} ${JSON.stringify(extra)}`;
          assert.equal(tot.total, S * price.fee, where);
          assert.equal(tot.totalMax, price.feeMax ? S * price.feeMax : null, where);
          if (PRICING.packages[pkg].range) {
            assert.equal(tot.total, S * PRICING.packages[pkg].min, where);
            assert.equal(tot.totalMax, S * PRICING.packages[pkg].max, where);
            assert.equal(totalTitle(t, tot), t('i.result.range', { total: formatFee(tot.total), totalMax: formatFee(tot.totalMax) }), where);
          } else if (price.startingFrom) {
            assert.equal(totalTitle(t, tot), t('result.totalFrom', { total: formatFee(tot.total) }), where);
          } else {
            assert.equal(totalTitle(t, tot), t('i.result.total', { total: formatFee(tot.total) }), where);
          }
          // the copied estimate: rate, the same total line, then the notes
          const lines = estimateText(content, a, t).split('\n');
          assert.equal(lines[0], feeTitle(t, price), where);
          assert.equal(lines[1], totalTitle(t, tot), where);
        }
      }
    }
  }
});

test('never the land plot: the land area does not change the total', () => {
  const a = base({ land: { value: 5000, flag: null } });
  const b = base({ land: { value: null, flag: 'none' } });
  assert.deepEqual(archTotal(a, calculateFee(a)), archTotal(b, calculateFee(b)));
  assert.equal(archTotal(a, calculateFee(a)).total, 120 * 7000);
});

test('unknown area, no package or no rate: no total and no guessed number', () => {
  const t = tFor('hy');
  for (const area of [{ value: null, flag: 'unknown' }, { value: 300, flag: 'unknown' }, undefined, null, { value: 0, flag: null }, { value: NaN, flag: null }]) {
    const a = base({ area });
    assert.equal(archTotal(a, calculateFee(a)), null, JSON.stringify(area));
    const text = estimateText(content, a, t);
    assert.ok(!text.includes(t('i.result.total', { total: '' }).slice(0, 20)), JSON.stringify(area));
    assert.equal(text.split('\n')[0], feeTitle(t, calculateFee(a)));
  }
  assert.equal(archTotal(base(), null), null);
  assert.equal(archTotal(base(), { fee: 0, feeMax: null, startingFrom: false }), null);
  const none = base(); delete none.package;
  assert.equal(estimateText(content, none, t), '');
});

test('changing the package or the area replaces the total; the old amount is gone from the copy', () => {
  const t = tFor('hy');
  const a = base({ package: 'supervision' });
  const before = buildCopyText(content, a, t, 'hy');
  assert.ok(before.includes(formatFee(120 * 12000)));
  const after = buildCopyText(content, { ...a, package: 'concept' }, t, 'hy');
  assert.ok(after.includes(formatFee(120 * 3800)) && !after.includes(formatFee(120 * 12000)));
  const smaller = buildCopyText(content, { ...a, area: { value: 80, flag: null } }, t, 'hy');
  assert.ok(smaller.includes(formatFee(80 * 12000)) && !smaller.includes(formatFee(120 * 12000)));
  const unknown = buildCopyText(content, { ...a, area: { value: null, flag: 'unknown' } }, t, 'hy');
  assert.ok(!unknown.includes(formatFee(120 * 12000)) && !unknown.includes(t('i.result.total', { total: '' }).slice(0, 20)));
});

test('the interior estimate is unchanged by the architecture total', () => {
  const t = tFor('hy');
  const text = estimateText(content, { service: 'interior', spaceType: 'apartment', areaM2: 120, interiorPackage: 'i3', area: { value: 999, flag: null }, package: 'supervision' }, t);
  assert.equal(text.split('\n')[0], t('i.result.range', { total: formatFee(2400000), totalMax: formatFee(4200000) }));
  assert.ok(!text.includes(dicts.hy['result.fee'].slice(0, 15)));
});
