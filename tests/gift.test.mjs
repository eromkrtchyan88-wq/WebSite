// The gift rule and the price notes: the result page and the copied text read the same functions
// (js/result-state.js), so for every type, package state and language they say the same thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { giftState, giftPackageOptions, feeNotes, INTERIOR_NOTES, archTotal } from '../js/result-state.js';
import { buildCopyText, estimateText, giftText } from '../js/copy-text.js';
import { calculateFee } from '../js/pricing.js';
import { feeTitle, totalTitle } from '../js/format.js';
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
// the 6 package states of the result page: none chosen yet, then the 5 options
const PACKAGES = [undefined, ...content.result.packages.options.map((o) => o.value)];
const EXPECTED = { undefined: 'conditions', concept: 'none', architecture: 'gift', full: 'gift', supervision: 'gift', unknown: 'conditions' };

const base = (type, pkg, extra = {}) => ({
  service: 'architecture', type, land: { value: 600, flag: null }, start: '6m',
  budget: { value: null, currency: 'AMD', flag: 'undecided' }, landStage: 'own',
  location: { region: 'yerevan', community: '' }, area: { value: 200, flag: null }, floors: 1,
  roof: 'flat', windows: 'yes', garage: 'one', pool: 'no', terrace: 'yard', payment: 'half',
  ...(pkg ? { package: pkg } : {}), ...extra
});

test('content: the interior concept goes with Առանձնատուն and the three packages; it is called a gift', () => {
  assert.deepEqual(content.result.giftTypes, ['house']);
  assert.deepEqual(content.result.giftPackages, ['architecture', 'full', 'supervision']);
  assert.deepEqual(giftPackageOptions(content).map((o) => o.label), ['package.architecture', 'package.full', 'package.supervision']);
  assert.equal(content.result.giftIncluded.items.length, 7);
  assert.equal(dicts.hy['gift.note'], 'Ինտերիերի դիզայնի կոնցեպտը նվեր');
  assert.equal(dicts.ru['gift.note'], 'Концепция дизайна интерьера — в подарок');
  assert.equal(dicts.en['gift.note'], 'Interior design concept as a gift');
  assert.equal(dicts.hy['result.giftTitle'], 'Ինտերիերի դիզայնի կոնցեպտը նվեր տվյալ փաթեթում');
  // only the texts about the interior concept say gift; nothing is called free, nobody is congratulated
  const giftKeys = ['gift.note', 'result.giftTitle', 'result.giftConditions', 'result.giftCopy'];
  for (const lang of ['hy', 'ru', 'en']) {
    for (const [k, v] of Object.entries(dicts[lang])) {
      assert.equal(/նվեր|подар|\bgift\b/i.test(v), giftKeys.includes(k), `${lang}.${k}: ${v}`);
      assert.ok(!/անվճար|շնորհավոր|бесплатн|поздравл|\bfree\b|congrat/i.test(v), `${lang}.${k}: ${v}`);
    }
  }
});

test('gift state: Առանձնատուն × 6 package states, every other type gets nothing', () => {
  for (const type of TYPES) {
    for (const pkg of PACKAGES) {
      const want = type === 'house' ? EXPECTED[pkg] : 'none';
      assert.equal(giftState(content, activeAnswers(content, base(type, pkg))), want, `${type} / ${pkg}`);
    }
  }
});

test('gift state does not depend on the other answers (land, start, budget, priced items)', () => {
  const variants = [
    { land: { value: null, flag: 'none' }, landStage: undefined },
    { land: { value: null, flag: 'unknown' } },
    { start: 'unknown', budget: { value: 50000000, currency: 'AMD', flag: null } },
    { windows: 'unknown', pool: 'indoor', terrace: 'no', garage: 'no' }
  ];
  for (const v of variants) {
    for (const pkg of PACKAGES) {
      assert.equal(giftState(content, activeAnswers(content, base('house', pkg, v))), EXPECTED[pkg], `${JSON.stringify(v)} / ${pkg}`);
    }
  }
});

test('interior (also for a house) and an old saved draft without a service: nothing about the gift', () => {
  for (const spaceType of ['apartment', 'house', 'office', 'shop', 'cafe', 'other']) {
    for (const interiorPackage of [undefined, ...content.interior.packages.map((p) => p.value)]) {
      const a = { service: 'interior', spaceType, areaM2: 120, interiorPackage, type: 'house', package: 'architecture' };
      assert.equal(giftState(content, activeAnswers(content, a)), 'none', `${spaceType} / ${interiorPackage}`);
      for (const lang of ['hy', 'ru', 'en']) assert.equal(giftText(content, a, tFor(lang)), '');
    }
  }
  assert.equal(giftState(content, { type: 'house', package: 'architecture' }), 'none');
});

test('copy: 3 languages × every type × 6 package states — gift and price notes as on the page', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    const t = tFor(lang);
    for (const type of TYPES) {
      for (const pkg of PACKAGES) {
        const a = base(type, pkg);
        const text = buildCopyText(content, a, t, lang);
        const state = giftState(content, activeAnswers(content, a));
        const where = `${lang} ${type} ${pkg}`;
        // the gift
        const conditions = [t('result.giftConditions'), t('package.architecture'), t('package.full'), t('package.supervision')].join('\n');
        if (state === 'gift') assert.ok(text.endsWith('\n\n' + t('result.giftCopy')), where);
        if (state === 'conditions') assert.ok(text.endsWith('\n\n' + conditions), where);
        if (state === 'none') assert.ok(!text.includes(t('result.giftCopy')) && !text.includes(t('result.giftConditions')), where);
        assert.ok(!text.includes(t('result.giftTitle')), `${where}: no congratulation in the copy`);
        for (const k of content.result.giftIncluded.items) assert.ok(!text.includes(t(k)), `${where}: no gift items in the copy`);
        // the fee and its notes, in the order of the page
        const price = calculateFee(activeAnswers(content, a));
        const est = estimateText(content, a, t);
        if (!price) assert.equal(est, '', where);
        else {
          const total = archTotal(activeAnswers(content, a), price);
          assert.equal(est, [feeTitle(t, price), totalTitle(t, total), ...feeNotes(content, price).map((k) => t(k))].join('\n'), where);
          assert.ok(text.includes('\n\n' + est), where);
          // exactly one price note; the separate fee of the constructor and engineer only with their packages
          const notes = ['result.priceNote', 'result.extraSpecialists'].filter((k) => text.includes(t(k)));
          assert.deepEqual(notes, [['full', 'supervision'].includes(pkg) ? 'result.extraSpecialists' : 'result.priceNote'], where);
        }
      }
    }
  }
});

test('copy: "I don\'t know" on a priced question gives "starting from" and its note', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    const t = tFor(lang);
    const a = base('house', 'architecture', { pool: 'unknown' });
    const price = calculateFee(activeAnswers(content, a));
    assert.equal(price.startingFrom, true);
    const est = estimateText(content, a, t);
    assert.equal(est.split('\n')[0], feeTitle(t, price), lang);
    assert.ok(est.endsWith(t('result.noteFrom')), lang);
  }
});

test('copy: interior notes are the two the page shows, after the total', () => {
  assert.deepEqual(INTERIOR_NOTES, ['i.result.revisions', 'i.result.final']);
  const t = tFor('en');
  const est = estimateText(content, { service: 'interior', spaceType: 'apartment', areaM2: 50, interiorPackage: 'i1' }, t);
  const lines = est.split('\n');
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.slice(1), [t('i.result.revisions'), t('i.result.final')]);
});

test('copy: changing the package or the type leaves nothing of the previous result', () => {
  const t = tFor('hy');
  const gift = buildCopyText(content, base('house', 'supervision'), t, 'hy');
  const concept = buildCopyText(content, base('house', 'concept'), t, 'hy');
  const unknown = buildCopyText(content, base('house', 'unknown'), t, 'hy');
  const office = buildCopyText(content, base('office', 'supervision'), t, 'hy');
  assert.ok(gift.includes(t('result.giftCopy')) && gift.includes(t('result.extraSpecialists')));
  assert.ok(!concept.includes(t('result.giftCopy')) && !concept.includes(t('result.extraSpecialists')) && !concept.includes(t('result.giftConditions')));
  assert.ok(unknown.includes(t('result.giftConditions')) && unknown.includes(t('result.unknownNote')) && !unknown.includes(t('result.giftCopy')));
  assert.ok(!office.includes(t('result.giftCopy')) && !office.includes(t('result.giftConditions')));
});
