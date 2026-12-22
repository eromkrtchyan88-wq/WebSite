// The text copied on the result page, and the promise that nothing leaves the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildCopyText, estimateText } from '../js/copy-text.js';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const content = load('../content/questions.json');
const dicts = { hy: load('../content/i18n/hy.json'), ru: load('../content/i18n/ru.json'), en: load('../content/i18n/en.json') };
const tFor = (lang) => (key, vars) => {
  let s = dicts[lang][key] ?? dicts.hy[key];
  if (s == null) throw new Error('missing ' + key);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
};
const NB = '\u00A0';

const HOUSE = {
  service: 'architecture', type: 'house', land: { value: 600, flag: null }, start: '6m',
  budget: { value: 60000000, currency: 'AMD', flag: null }, landStage: 'own',
  location: { region: 'kotayk', community: 'Ծաղկաձոր' }, priorities: ['light', 'budget'], area: { value: 220, flag: null }, floors: 2,
  'rooms@house': { counts: { bedroom: 3, kitchen: 1 }, custom: [{ name: 'Սաունա', qty: 1 }] },
  'typeA@house': 4, bathrooms: 2, roof: 'flat', windows: 'yes', garage: 'one', pool: 'no', terrace: 'no',
  payment: 'half', package: 'architecture',
  // left over from the other service: never copied
  spaceType: 'office', areaM2: 99, interiorPackage: 'i4'
};

const INTERIOR = {
  service: 'interior', spaceType: 'apartment', 'purpose@home': 'residence', areaM2: 70.5, condition: 'partial',
  'occupants@people': { value: 3, flag: null }, 'occupants@people:extra': '5 և 9 տարեկան',
  layout: 'keep', constraints: ['none'], retained: 'nothing', 'functions@home': ['none'],
  'systems@home': ['unknown'], style: ['loft'], interiorPriorities: ['comfort'],
  fitoutBudget: { value: null, currency: 'AMD', flag: 'undecided' }, deadline: 'none', interiorPayment: 'half',
  interiorPackage: 'i2',
  // left over from the other service: never copied
  type: 'house', package: 'supervision'
};

test('architecture: service, every answer, package and the fee, in Armenian', () => {
  const t = tFor('hy');
  const text = buildCopyText(content, HOUSE, t, 'hy');
  const blocks = text.split('\n\n');
  assert.equal(blocks[0], `1. ${t('q.service.title')}\n${t('service.architecture')}`);
  assert.ok(text.includes(`${t('q.land.title')}\n600 ${t('unit.m2')}`));
  assert.ok(text.includes(`60${NB}000${NB}000 ${t('currency.AMD')}`));
  assert.ok(text.includes(`${t('region.kotayk')}, Ծաղկաձոր`));
  assert.ok(text.includes(`${t('rooms.group.living')}: ${t('room.bedroom')} × 3`));
  assert.ok(text.includes(`${t('rooms.group.custom')}: Սաունա × 1`));
  assert.ok(text.includes(`${t('q.priorities.light')}, ${t('q.priorities.budget')}`));
  assert.ok(text.includes(t('q.payment.title')));
  assert.ok(blocks.at(-3).endsWith(`${t('result.package.title')}\n${t('package.architecture')}`));
  // the fee, the total for the 220 m² building (not the 600 m² land plot) and the note, then the gift
  assert.equal(blocks.at(-2), `${t('result.fee', { fee: `7${NB}000` })}\n${t('i.result.total', { total: `1${NB}540${NB}000` })}\n${t('result.priceNote')}`);
  assert.equal(blocks.at(-1), t('result.giftCopy'));
  // numbered questions, no interior answers, no contact data
  assert.match(blocks[1], /^2\. /);
  assert.ok(!text.includes(t('i.spaceType.title')));
  assert.ok(!text.includes(t('i.pkg.i4')));
});

test('interior: answers with notes, package and the total, in Russian and English', () => {
  for (const lang of ['ru', 'en']) {
    const t = tFor(lang);
    const text = buildCopyText(content, INTERIOR, t, lang);
    assert.ok(text.startsWith(`1. ${t('q.service.title')}\n${t('service.interior')}`), lang);
    assert.ok(text.includes(`${t('i.areaM2.title')}\n${lang === 'en' ? '70.5' : '70,5'} ${t('unit.m2')}`), lang);
    assert.ok(text.includes(`${t('i.occupants.children')}: 5 և 9 տարեկան`), lang);
    assert.ok(text.includes(`${t('i.result.title')}\n${t('i.pkg.i2')}`), lang);
    // 70.5 m², i2: 70.5 × (9000 + 16000 / (1 + (70.5/40)³)) = 808 7xx → 809 000 after rounding
    assert.ok(text.endsWith([t('i.result.total', { total: `809${NB}000` }), t('i.result.revisions'), t('i.result.final')].join('\n')), lang);
    assert.ok(!text.includes(t('result.giftCopy')) && !text.includes(t('result.giftConditions')), `${lang}: no gift for interior`);
    assert.ok(!text.includes(t('package.supervision')), lang);
    assert.ok(!text.includes(t('q.type.title')), lang);
  }
});

test('interior range packages copy the range shown on the page', () => {
  const t = tFor('hy');
  assert.equal(estimateText(content, { ...INTERIOR, interiorPackage: 'i3', areaM2: 70 }, t),
    [t('i.result.range', { total: `1${NB}400${NB}000`, totalMax: `2${NB}450${NB}000` }), t('i.result.revisions'), t('i.result.final')].join('\n'));
});

test('skipped questions are left out; no package means no package and no price', () => {
  const t = tFor('hy');
  const text = buildCopyText(content, { ...HOUSE, bathrooms: '__skipped', package: undefined }, t, 'hy');
  assert.ok(!text.includes(t('q.bathrooms.title')));
  assert.ok(!text.includes(t('result.package.title')));
  assert.ok(!text.includes('դրամ/մ²'));
});

test('the site sends nothing: no requests to other hosts, no tracking, no forms', () => {
  const dir = new URL('../js/', import.meta.url);
  const src = readdirSync(dir).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]);
  for (const [f, code] of src) {
    assert.ok(!/XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.sendBeacon|document\.cookie/.test(code), f);
    assert.ok(!/script\.google|googleapis|google-analytics|googletagmanager|gtag\(|fbq\(|facebook\.net/.test(code), f);
    assert.ok(!/utm_/.test(code), f);
    // the only fetch is fetchJson in load.js, and every call loads the site's own files (questions and texts)
    for (const m of code.matchAll(/(?<![\w.])fetch\(([^,)]*)/g)) assert.ok(['load.js', 'steps.js'].includes(f) && m[1] === 'url', `${f}: ${m[0]}`); // steps.js: see steps.test.mjs
    for (const m of code.matchAll(/fetchJson\(([^,)]*)/g)) if (f !== 'load.js') assert.match(m[1], /^\s*[`'"]content\//, `${f}: ${m[0]}`);
  }
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/<script[^>]+src="(https?:)?\/\//.test(html));
  assert.ok(!/<form/.test(html));
});
