// Every UI text exists in ՀՅ, РУ and EN, with the same {placeholders}.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const content = load('../content/questions.json');
const dicts = { hy: load('../content/i18n/hy.json'), ru: load('../content/i18n/ru.json'), en: load('../content/i18n/en.json') };
const ARMENIAN_ONLY = /^(mail\.|type\.short\.)/;

test('ru and en have every interface text of hy and nothing extra', () => {
  const need = Object.keys(dicts.hy).filter((k) => !ARMENIAN_ONLY.test(k));
  for (const lang of ['ru', 'en']) {
    const missing = need.filter((k) => !(k in dicts[lang]));
    const extra = Object.keys(dicts[lang]).filter((k) => !(k in dicts.hy));
    assert.deepEqual(missing, [], `${lang} missing`);
    assert.deepEqual(extra, [], `${lang} extra`);
    for (const k of need) assert.ok(String(dicts[lang][k]).trim(), `${lang}.${k} empty`);
  }
});

test('placeholders match in all languages', () => {
  const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');
  for (const k of Object.keys(dicts.hy).filter((x) => !ARMENIAN_ONLY.test(x))) {
    assert.equal(ph(dicts.ru[k]), ph(dicts.hy[k]), 'ru ' + k);
    assert.equal(ph(dicts.en[k]), ph(dicts.hy[k]), 'en ' + k);
  }
});

test('every text key used in questions.json exists in hy', () => {
  const keys = new Set();
  const walk = (o, field) => {
    if (Array.isArray(o)) return o.forEach((x) => walk(x, field));
    if (o && typeof o === 'object') return Object.entries(o).forEach(([k, v]) => walk(v, k));
    if (typeof o === 'string' && ['title', 'subtitle', 'label', 'example', 'note', 'notes', 'info', 'badge', 'nextLabel', 'short', 'intro', 'house'].includes(field)) keys.add(o);
  };
  walk(content);
  for (const g of Object.values(content.types)) for (const gr of (g.rooms ? g.rooms.groups : [])) gr.items.forEach((i) => keys.add('room.' + i));
  content.regions.forEach((r) => keys.add('region.' + r));
  content.result.giftIncluded.items.forEach((k) => keys.add(k));
  content.result.packages.options.forEach((o) => (o.includes || []).forEach((i) => keys.add(i.label)));
  const missing = [...keys].filter((k) => !(k in dicts.hy));
  assert.deepEqual(missing, []);
});

test('result page: copy and contact texts exist in every language', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    for (const k of ['reach.copy', 'reach.copied', 'reach.call', 'reach.whatsapp', 'reach.viber', 'reach.email']) {
      assert.ok(String(dicts[lang][k] || '').trim(), `${lang}.${k}`);
    }
  }
});

test('the "no personal details" line exists in every language, no notice texts are left and no text has an unfilled [field]', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    assert.ok(String(dicts[lang]['common.noPersonal'] || '').trim(), lang);
    assert.deepEqual(Object.keys(dicts[lang]).filter((k) => k.startsWith('privacy.')), [], lang);
    for (const [k, v] of Object.entries(dicts[lang])) assert.ok(!/[[\]]/.test(v), `${lang}.${k}`);
  }
});

test('no texts of the removed request form are left (contact details, sending, email)', () => {
  for (const lang of ['hy', 'ru', 'en']) {
    const left = Object.keys(dicts[lang]).filter((k) => /^(contact\.|confirm\.|mail\.|type\.short\.|i\.revised\.)/.test(k) || k === 'result.send');
    assert.deepEqual(left, [], lang);
  }
});
