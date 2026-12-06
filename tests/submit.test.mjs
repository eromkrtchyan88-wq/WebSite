// Request building, contact validation and the Apps Script (Code.gs run in a sandbox).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPayload, buildSummary, sendRequest } from '../js/submit.js';
import { normalizePhone, normalizeEmail, validateContact } from '../js/validate.js';
import { loadCodeGs, startMock } from './mock-apps-script.mjs';

const content = JSON.parse(readFileSync(new URL('../content/questions.json', import.meta.url), 'utf8'));
const dict = JSON.parse(readFileSync(new URL('../content/i18n/hy.json', import.meta.url), 'utf8'));
const hy = (k) => { if (!(k in dict)) throw new Error('missing hy key ' + k); return dict[k]; };

const houseAnswers = {
  service: 'architecture', type: 'house', land: { value: 600, flag: null }, start: '6m',
  budget: { value: 60000000, currency: 'AMD', flag: null }, landStage: 'own',
  location: { region: 'kotayk', community: 'Ծաղկաձոր' }, priorities: ['light', 'budget'], area: { value: 220, flag: null }, floors: 2,
  'rooms@house': { counts: { bedroom: 3, livingRoom: 1, kitchen: 1 }, custom: [{ name: 'Սաունա', qty: 1 }] },
  'typeA@house': 4, bathrooms: 2,
  roof: 'flat', windows: 'yes', garage: 'one', pool: 'unknown', terrace: 'roof',
  package: 'architecture', payment: 'half', contact: { method: 'whatsapp', code: '+374', phone: '77 123456' }
};
const meta = { lang: 'ru', utm: { utm_source: 'instagram', utm_campaign: 'dec', utm_content: 'post1' }, device: 'mobile', method: 'whatsapp', contact: '+374 77123456' };

test('phone validation: +374 needs 8 digits, leading 0 allowed, code editable', () => {
  assert.equal(normalizePhone('+374', '77 12-34-56'), '+374 77123456');
  assert.equal(normalizePhone('+374', '077123456'), '+374 77123456');
  assert.equal(normalizePhone('+374', '7712345'), null);
  assert.equal(normalizePhone('+374', '77a23456'), null);
  assert.equal(normalizePhone('+7', '9161234567'), '+7 9161234567');
  assert.equal(normalizePhone('1', '(212) 555-0100'), '+1 2125550100');
  assert.equal(normalizePhone('+12345', '1234567'), null);
  assert.equal(normalizePhone('', '77123456'), null);
});

test('email validation', () => {
  assert.equal(normalizeEmail(' a.b@example.am '), 'a.b@example.am');
  assert.equal(normalizeEmail('a@b'), null);
  assert.equal(normalizeEmail('a b@c.com'), null);
  assert.deepEqual(validateContact({ method: 'email', email: 'x@y.com' }), { ok: true, value: 'x@y.com' });
  assert.equal(validateContact({ method: 'telegram', code: '+374', phone: '1' }).error, 'phone');
  assert.equal(validateContact({ method: null }).ok, false);
});

test('summary follows spec section 4 order, in Armenian', () => {
  const rows = buildSummary(content, houseAnswers, hy, meta);
  const labels = rows.map((r) => r[0]);
  assert.deepEqual(labels, [
    'mail.lang', 'mail.source', 'mail.device', 'mail.type', 'mail.land', 'mail.start', 'mail.budget', 'mail.landStage',
    'mail.location', 'mail.priorities', 'mail.area', 'mail.floors', 'mail.rooms', 'mail.typeA', 'mail.typeB', 'mail.bathrooms', 'mail.roof',
    'mail.windows', 'mail.garage', 'mail.pool', 'mail.terrace', 'mail.parking', 'mail.package', 'mail.fee', 'mail.uncertain', 'mail.gift', 'mail.payment', 'mail.contact'
  ].map(hy));
  const v = Object.fromEntries(rows);
  assert.equal(v[hy('mail.lang')], 'РУ');
  assert.equal(v[hy('mail.source')], 'utm_source=instagram, utm_campaign=dec, utm_content=post1');
  assert.equal(v[hy('mail.device')], 'հեռախոս');
  assert.equal(v[hy('mail.type')], 'Առանձնատուն');
  assert.equal(v[hy('mail.land')], '600 մ²');
  assert.equal(v[hy('mail.budget')], '60 000 000 դրամ (AMD)');
  assert.equal(v[hy('mail.location')], 'Կոտայքի մարզ, Ծաղկաձոր');
  assert.equal(v[hy('mail.priorities')], 'Լույս և տեսարաններ, Բյուջեի խնայողություն');
  assert.equal(v[hy('mail.package')], 'Ճարտարապետական նախագիծ');
  assert.equal(v[hy('mail.rooms')], 'Բնակելի: Ննջասենյակ × 3, Հյուրասենյակ × 1\nՕժանդակ: Խոհանոց × 1\nԱյլ տարածքներ: Սաունա × 1');
  assert.equal(v[hy('mail.typeA')], 'Քանի՞ մարդ է մշտապես ապրելու տանը։ — 4');
  assert.equal(v[hy('mail.typeB')], 'բաց թողնված', 'Առանձնատուն has no question 11');
  assert.equal(v[hy('mail.parking')], 'բաց թողնված');
  assert.equal(v[hy('mail.fee')], '3 միավոր · սկսած 8 000 դրամ/մ²');
  assert.equal(v[hy('mail.uncertain')], 'Լողավազան');
  assert.equal(v[hy('mail.gift')], 'Այո');
  assert.equal(v[hy('mail.payment')], '50% նախագծումը սկսելիս, 50% ավարտին');
  assert.equal(v[hy('mail.contact')], 'WhatsApp · +374 77123456');
});

test('no land, hotel: correct "skipped" values, parking and no gift', () => {
  const a = {
    service: 'architecture', type: 'hotel', land: { value: null, flag: 'none' }, landStage: 'own', start: 'unknown', budget: { flag: 'undecided' },
    area: { value: null, flag: 'unknown' }, floors: 3,
    'rooms@hotel': { counts: { double: 20 } }, 'typeA@hotel': 40, 'typeB@hotel': ['spa', 'other'], 'typeB@hotel:text': 'լողավազան',
    bathrooms: '__skipped', roof: 'unknown', windows: 'no', garage: 'one', pool: 'no', terrace: 'no',
    parking: 'underground', parkingSpaces: 30, package: 'supervision', payment: 'three'
  };
  const v = Object.fromEntries(buildSummary(content, a, hy, { ...meta, utm: {}, method: 'email', contact: 'a@b.am', device: 'desktop' }));
  assert.equal(v[hy('mail.source')], '—');
  assert.equal(v[hy('mail.land')], 'Հողամաս դեռ չեմ ընտրել');
  assert.equal(v[hy('mail.landStage')], 'բաց թողնված՝ հողամաս չկա');
  assert.equal(v[hy('mail.location')], '—');
  assert.equal(v[hy('mail.budget')], 'Դեռ չեմ որոշել');
  assert.equal(v[hy('mail.area')], 'Դեռ չգիտեմ');
  assert.equal(v[hy('mail.typeB')], 'Ի՞նչ հավելյալ ծառայություններ եք նախատեսում։ — Սպա, Այլ (լողավազան)');
  assert.equal(v[hy('mail.bathrooms')], 'բաց թողնված');
  assert.equal(v[hy('mail.garage')], 'բաց թողնված', 'hotel has no garage question; a stale answer is ignored');
  assert.equal(v[hy('mail.parking')], 'Այո, ստորգետնյա');
  assert.equal(v[hy('mail.parkingSpaces')], '30');
  assert.equal(v[hy('mail.gift')], 'Ոչ');
  assert.equal(v[hy('mail.priorities')], '—', 'no answer given');
  assert.equal(v[hy('mail.package')], 'Ամբողջական փաթեթ և հսկողություն շինարարության ընթացքում');
  assert.equal(v[hy('mail.fee')], '0 միավոր · 10 000 դրամ/մ² + կից մասնագետների գնառաջարկ (կոնստրուկտոր, ինժեներ)');
  assert.equal(v[hy('mail.uncertain')], '—');
  assert.equal(v[hy('mail.contact')], 'Էլ․ փոստ · a@b.am');
});

test('payload carries type short name, fee and UTM', () => {
  const p = buildPayload(content, houseAnswers, hy, meta);
  assert.equal(p.subjectType, 'Առանձնատուն');
  assert.equal(p.fee, 8000);
  assert.equal(p.startingFrom, true);
  assert.equal(p.gift, true);
  assert.deepEqual(p.utm, meta.utm);
  assert.equal(p.package, 'architecture');
  assert.equal(p.feeMax, null);
  const other = buildPayload(content, { ...houseAnswers, type: 'other', 'type:text': ' Ավտոլվացում ', package: 'unknown' }, hy, meta);
  assert.equal(other.subjectType, 'Ավտոլվացում');
  assert.equal(other.gift, false);
  assert.deepEqual([other.package, other.fee, other.feeMax, other.startingFrom], ['unknown', 3000, 15000, false]);
  const otherRows = Object.fromEntries(other.summary);
  assert.equal(otherRows[hy('mail.package')], 'Դեռ չգիտեմ');
  assert.equal(otherRows[hy('mail.fee')], '3 000–15 000 դրամ/մ²');
  assert.equal(otherRows[hy('mail.rooms')], 'բաց թողնված');
  assert.equal(otherRows[hy('mail.priorities')], 'բաց թողնված', 'Այլ has no priorities question');
  const concept = buildPayload(content, { ...houseAnswers, package: 'concept' }, hy, meta);
  assert.equal(concept.fee, 4200, 'concept: 3 000 + 3 points × 400');
});

test('Code.gs: fee range in the subject; fee limits 3 000–15 000', () => {
  const gs = loadCodeGs({ mails: [], sheetRows: [], log: [] });
  const p = buildPayload(content, { ...houseAnswers, type: 'other', 'type:text': 'Ավտոլվացում', package: 'unknown' }, hy, meta);
  assert.equal(gs.buildSubject_(p), 'Նոր հայտ · Ավտոլվացում · 3 000–15 000 դրամ/մ² · WhatsApp');
  assert.equal(gs.validate_(p), '');
  assert.equal(gs.validate_({ ...p, feeMax: 2000 }), 'feeMax');
  assert.equal(gs.validate_({ ...p, fee: 2900, feeMax: null }), 'fee');
  assert.equal(gs.validate_({ ...p, fee: 4200, feeMax: null }), '');
});

test('Code.gs: valid request sends one email with the spec subject and appends a row', () => {
  const env = { mails: [], sheetRows: [], log: [] };
  const gs = loadCodeGs(env);
  const p = buildPayload(content, houseAnswers, hy, meta);
  const out = JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(p) } }).getContent());
  assert.equal(out.ok, true);
  assert.match(out.id, /^\d{8}-\d{4}-[A-Z2-9]{4}$/);
  assert.equal(env.mails.length, 1);
  assert.equal(env.mails[0].subject, 'Նոր հայտ · Առանձնատուն · սկսած 8 000 դրամ/մ² · WhatsApp');
  assert.equal(env.mails[0].to, 'owner@example.com');
  assert.ok(env.mails[0].body.startsWith('Հայտի համար: ' + out.id + '\nԱմսաթիվ / ժամ (Երևան): '));
  assert.ok(env.mails[0].htmlBody.includes('Սաունա × 1'));
  assert.equal(env.sheetRows.length, 2, 'header + one row');
  assert.equal(env.sheetRows[0][0], 'Հայտի համար');
  assert.equal(env.sheetRows[1][env.sheetRows[1].length - 1], "'WhatsApp · +374 77123456".slice(1));
  // second request: no second header
  gs.doPost({ postData: { contents: JSON.stringify(p) } });
  assert.equal(env.sheetRows.length, 3);
});

test('Code.gs: exact-fee subject and email reply-to', () => {
  const env = { mails: [], sheetRows: [], log: [] };
  const gs = loadCodeGs(env);
  const a = { ...houseAnswers, pool: 'no' };
  const p = buildPayload(content, a, hy, { ...meta, method: 'email', contact: 'client@mail.am' });
  JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(p) } }).getContent());
  assert.equal(env.mails[0].subject, 'Նոր հայտ · Առանձնատուն · 8 000 դրամ/մ² · Էլ․ փոստ');
  assert.equal(env.mails[0].replyTo, 'client@mail.am');
});

test('Code.gs: phone starting with + is stored as text in the sheet', () => {
  const env = { mails: [], sheetRows: [], log: [] };
  const gs = loadCodeGs(env);
  const p = buildPayload(content, houseAnswers, hy, meta);
  p.summary.push(['Test', '+374 1']);
  gs.doPost({ postData: { contents: JSON.stringify(p) } });
  assert.equal(env.sheetRows[1].at(-1), "'+374 1");
});

test('Code.gs: rejects honeypot, bad fields and broken JSON with {"ok": false} and no email', () => {
  const env = { mails: [], sheetRows: [], log: [] };
  const gs = loadCodeGs(env);
  const good = buildPayload(content, houseAnswers, hy, meta);
  const bad = [
    { ...good, website: 'http://spam' },
    { ...good, type: 'castle' },
    { ...good, fee: 16000 },
    { ...good, method: 'fax' },
    { ...good, contact: '' },
    { ...good, method: 'email', contact: 'not-an-email' },
    { ...good, contact: '77123456' },
    { ...good, summary: [] }
  ];
  for (const b of bad) {
    const out = gs.doPost({ postData: { contents: JSON.stringify(b) } }).getContent();
    assert.equal(out, '{"ok":false}');
  }
  assert.equal(gs.doPost({ postData: { contents: '{oops' } }).getContent(), '{"ok":false}');
  assert.equal(gs.doPost({}).getContent(), '{"ok":false}');
  assert.equal(env.mails.length, 0);
});

test('Code.gs: email failure → {"ok": false}; sheet failure still → ok', () => {
  const env = { mails: [], sheetRows: [], log: [], mailFails: true };
  const gs = loadCodeGs(env);
  const p = buildPayload(content, houseAnswers, hy, meta);
  assert.equal(gs.doPost({ postData: { contents: JSON.stringify(p) } }).getContent(), '{"ok":false}');
  assert.equal(env.sheetRows.length, 0);
  env.mailFails = false;
  env.sheetRows.push = () => { throw new Error('sheet broken'); };
  const out = JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(p) } }).getContent());
  assert.equal(out.ok, true);
  assert.equal(env.mails.length, 1);
});

test('sendRequest: success only on ok:true; text/plain; failures handled', async () => {
  const { server, env, endpoint } = await startMock(8791);
  try {
    const p = buildPayload(content, houseAnswers, hy, meta);
    const ok = await sendRequest(endpoint, p);
    assert.equal(ok.ok, true);
    assert.ok(ok.id);
    assert.equal(env.preflights, 0);
    env.mailFails = true;
    assert.equal((await sendRequest(endpoint, p)).ok, false);
    env.mailFails = false;
    env.networkDown = true;
    assert.equal((await sendRequest(endpoint, p)).ok, false);
    env.networkDown = false;
    env.delayMs = 300;
    assert.equal((await sendRequest(endpoint, p, { timeoutMs: 100 })).ok, false, 'timeout');
    assert.equal((await sendRequest('', p)).ok, false, 'no endpoint configured');
  } finally {
    server.close();
  }
});
