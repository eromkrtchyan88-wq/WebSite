// Browser walkthrough of the questionnaire paths at 390 × 844 (or 1280 × 800 with --desktop).
// Needs Playwright with Chromium installed (not a project dependency); the browser sandbox stays on.
// E2E_CHROMIUM: path of another installed Chromium.
// Run: node tests/e2e/questionnaire.e2e.mjs [--desktop] [--shots <dir>]
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startStatic } from '../serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const hy = JSON.parse(readFileSync(new URL('../../content/i18n/hy.json', import.meta.url), 'utf8'));
const t = (k) => { if (!(k in hy)) throw new Error('missing key ' + k); return hy[k]; };
// --desktop runs every scenario at 1280 × 800 instead of a 390 × 844 phone
const DESKTOP = process.argv.includes('--desktop');
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = Number(process.env.E2E_PORT) || 8765;
const BASE = `http://localhost:${PORT}/`;

function helpers(page, log) {
  const screen = async () => page.getAttribute('[data-screen]', 'data-screen');
  const expectScreen = async (id) => {
    await page.waitForSelector(`[data-screen="${id}"]`, { timeout: 3000 });
    log.push(id);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${log.length.toString().padStart(2, '0')}-${id}.png`, fullPage: true });
  };
  const btn = (name) => page.getByRole('button', { name, exact: true });
  // option buttons may also contain a note, so match the label text inside the button
  const tap = async (key) => page.locator('button').filter({ has: page.getByText(t(key), { exact: true }) }).or(btn(t(key))).first().click();
  const next = async () => btn(t('nav.next')).click();
  const skip = async () => btn(t('nav.skip')).click();
  const back = async () => btn(t('nav.back')).click();
  const type = async (sel, text) => page.fill(sel, text);
  return { screen, expectScreen, btn, tap, next, skip, back, type };
}

// Answers the screens after 9–11 for the given type, then payment. Which questions appear depends on the type:
// garage only for Առանձնատուն; pool for Առանձնատուն and Հյուրանոց; no terrace for Խանութ and Այլ;
// parking for Գրասենյակ, Բիզնես կենտրոն, Հյուրանոց, Ռեստորան and Այլ; Այլ has no 12–14.
async function commonTail(H, type, { skipOptional = false, parking = 'underground' } = {}) {
  if (type !== 'other') {
    await H.expectScreen('bathrooms');
    if (skipOptional) await H.skip(); else await H.next();
    await H.expectScreen('roof'); await H.tap('q.roof.gable');
    await H.expectScreen('windows'); await H.tap('common.yes');
  }
  if (type === 'house') { await H.expectScreen('garage'); await H.tap('q.garage.one'); }
  if (['house', 'hotel'].includes(type)) { await H.expectScreen('pool'); await H.tap('common.no'); }
  if (!['shop', 'other'].includes(type)) { await H.expectScreen('terrace'); await H.tap('q.terrace.yard'); }
  if (['office', 'bizcenter', 'hotel', 'restaurant', 'other'].includes(type)) {
    await H.expectScreen('parking'); await H.tap(parking === 'no' ? 'common.no' : 'q.parking.' + parking);
    if (parking !== 'no') {
      await H.expectScreen('parkingSpaces');
      assert.ok(await H.btn(t('nav.next')).isDisabled());
      await H.type('#num', '20'); await H.next();
    }
  }
  await payment(H);
}

async function payment(H) {
  await H.expectScreen('payment');
  assert.ok(await H.btn(t('q.payment.see')).isDisabled(), 'see-price disabled before choice');
  await H.tap('q.payment.half');
  await H.btn(t('q.payment.see')).click();
  await H.expectScreen('result');
}

const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');

// "Ի՞նչն է ամենակարևորը ՁԵԶ համար։": one or more answers, no upper limit
async function priorities(H, page) {
  await H.expectScreen('priorities');
  assert.ok(await H.btn(t('nav.next')).isDisabled());
  await H.tap('q.priorities.light'); await H.tap('q.priorities.budget'); await H.tap('q.priorities.garden');
  assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 3, 'more than two allowed');
  assert.equal(await page.locator('.option:disabled').count(), 0);
  await H.tap('q.priorities.garden');
  await H.next();
}

// Picks a package on the result page; its fee appears below the options.
async function pickPackage(page, value) {
  await page.click(`[data-package="${value}"]`);
  await page.waitForSelector(`[data-package="${value}"][aria-pressed="true"]`);
}

// Checks the one number, and that the gift appears only for "house".
async function checkResult(page, { fee, max, from = false, gift, pkg = 'architecture' }) {
  assert.equal(await page.textContent('h1'), t('result.package.title'));
  assert.ok(await page.locator('#copy').isDisabled(), 'copy needs a package');
  assert.equal(await page.textContent('#fee-box'), t('result.package.hint'));
  // before a package: Առանձնատուն shows only the packages that include the gift, no congratulation
  assert.equal(await page.locator('#gift[data-gift="conditions"]').count(), gift ? 1 : 0, 'gift conditions before a package');
  assert.ok(!(await page.textContent('main')).includes(t('result.giftTitle')), 'no congratulation before a package');
  await pickPackage(page, pkg);
  const expected = max
    ? t('result.feeBetween').replace('{fee}', fmt(fee)).replace('{max}', fmt(max))
    : (from ? t('result.feeFrom') : t('result.fee')).replace('{fee}', fmt(fee));
  assert.equal(await page.textContent('#fee'), expected);
  assert.ok(!(await page.locator('#copy').isDisabled()));
  const body = await page.textContent('main');
  assert.equal(body.includes(t('result.giftTitle')), gift, 'gift block visibility');
  assert.equal(await page.locator('#gift-included').count(), gift ? 1 : 0);
  assert.equal(await page.locator('#tariff-included').count(), gift ? 1 : 0);
  assert.equal(await page.locator('#design-included').count(), gift ? 0 : 1);
  assert.equal(await page.locator('.accent-card').count(), 1);
  assert.equal(await page.locator(gift ? '#tariff-included li' : '#design-included li').count(), 7, 'architectural design: 7 items');
  assert.ok(body.includes(t('q.payment.half.short')));
  // only one AMD/m² number on the page
  assert.equal((body.match(/դրամ\/մ²/g) || []).length, 1);
}

const typeSteps = {
  async house(H, page, opts) {
    await H.expectScreen('rooms');
    assert.ok(await page.getByText(t('room.bedroom'), { exact: true }).isVisible());
    await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.house.a')); await H.next();
  },
  async shop(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.salesHall')).isVisible()); await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.shop.a'));
    await H.type('#text', 'հագուստ'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.shop.b'));
    if (opts.skipOptional) await H.skip(); else await H.tap('common.yes');
  },
  async office(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.serverRoom')).isVisible()); await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.office.a'));
    await H.type('#num', '25'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.office.b'));
    if (opts.skipOptional) await H.skip(); else await H.tap('t.office.b.10to50');
  },
  async bizcenter(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.officeBlock')).isVisible());
    // + one office block, add a custom space
    await page.getByRole('button', { name: hy['a11y.increase'].replace('{item}', t('room.officeBlock')) }).click();
    await H.btn('+ ' + t('rooms.add')).click();
    await H.type('#custom-name', 'Ֆիթնես սրահ');
    await H.btn(t('rooms.addConfirm')).click();
    assert.ok(await page.getByText('Ֆիթնես սրահ').isVisible());
    await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.bizcenter.a'));
    await H.type('#num', '12'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.bizcenter.b'));
    const opts2 = await page.$$eval('.option-multi .option-label', (els) => els.map((e) => e.textContent));
    assert.deepEqual(opts2, [t('room.officeBlock'), 'Ֆիթնես սրահ']);
    if (opts.skipOptional) await H.skip(); else { await page.getByText('Ֆիթնես սրահ').click(); await H.next(); }
  },
  async hotel(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.suite')).isVisible());
    assert.ok(await page.getByText(t('rooms.group.hotelRooms')).isVisible()); await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.hotel.a'));
    await H.type('#num', '40'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.hotel.b'));
    if (opts.skipOptional) await H.skip();
    else { await H.tap('t.hotel.b.spa'); await H.tap('t.hotel.b.other'); await H.type('#opt-text', 'լողավազան'); await H.next(); }
  },
  async restaurant(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.coldStorage')).isVisible()); await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.restaurant.a'));
    await H.type('#num', '80'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.restaurant.b'));
    if (opts.skipOptional) await H.skip(); else await H.tap('t.restaurant.b.waiter');
  },
  async other(H, page, opts) {
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.other.b'));
    if (opts.skipOptional) await H.skip(); else { await H.type('#num', '15'); await H.next(); }
  }
};

async function run(browser, name, fn) {
  const context = await browser.newContext(DESKTOP
    ? { viewport: { width: 1280, height: 800 } }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // "Failed to load resource" is the browser's own log line for the simulated network failure
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_EMPTY_RESPONSE/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => { errors.push('dialog opened: ' + d.message()); d.dismiss(); });
  const log = [];
  const H = helpers(page, log);
  try {
    // the site must never contact another host (no Apps Script, no analytics, no fonts)
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.route((url) => url.hostname !== 'localhost', (route) => { errors.push('external request: ' + route.request().url()); return route.abort(); });
    await page.goto(BASE + '?utm_source=instagram&utm_campaign=test&utm_content=post1');
    await fn(H, page, log);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests.filter((u) => !u.startsWith(BASE)), [], 'only the site’s own files were loaded');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.ok(!overflow, 'no horizontal overflow');
    console.log(`ok   ${name}\n     ${log.join(' → ')}`);
    return true;
  } catch (e) {
    console.log(`FAIL ${name}\n     ${log.join(' → ')}\n     ${e.message}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/FAIL-${name.replace(/\W+/g, '_')}.png`, fullPage: true });
    return false;
  } finally {
    await context.close();
  }
}

async function start(H, page, typeKey) {
  await H.expectScreen('service');
  await H.tap('service.architecture');
  await H.expectScreen('type');
  await H.tap(typeKey);
}

async function checkResultSimple(page, fee) {
  assert.equal(await page.textContent('#fee'), t('result.fee').replace('{fee}', fmt(fee)));
}

const READY = {
  service: 'architecture', type: 'house', land: { value: 600, flag: null }, start: '6m', budget: { value: 60000000, currency: 'AMD', flag: null },
  landStage: 'own', location: { region: 'kotayk', community: 'Ծաղկաձոր' }, area: { value: 220, flag: null }, floors: 2,
  'rooms@house': { counts: { bedroom: 3 } }, 'typeA@house': 4, bathrooms: 2,
  roof: 'flat', windows: 'yes', garage: 'one', pool: 'no', terrace: 'no', priorities: ['light'], payment: 'half',
  package: 'architecture'
};

async function openResult(page, H, answers) {
  await page.evaluate((a) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
    v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'result', answers: a
  })), answers);
  await page.reload();
  await H.expectScreen('result');
}

const INTERIOR = {
  service: 'interior', spaceType: 'apartment', 'purpose@home': 'residence', areaM2: 70.5, condition: 'partial', 'occupants@people': { value: 3, flag: null },
  layout: 'keep', constraints: ['none'], retained: 'nothing', 'functions@home': ['none'],
  'systems@home': ['unknown'], style: ['loft'], interiorPriorities: ['comfort'], fitoutBudget: { value: null, currency: 'AMD', flag: 'undecided' },
  deadline: 'none', interiorPayment: 'half'
};

async function openInterior(page, H, extra = {}) {
  await page.evaluate((a) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
    v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'result', answers: a
  })), { ...INTERIOR, ...extra });
  await page.reload();
  await H.expectScreen('result');
}

// a saved interior draft that opens on the result page (the app decides which screen to show)
async function openInteriorAt(page, extra) {
  await page.evaluate((a) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
    v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'result', answers: a
  })), { ...INTERIOR, ...extra });
  await page.reload();
  await page.waitForSelector('[data-screen]');
}

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('design-questionnaire.v2')));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const lum = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ([r, g, b]) => 0.2126 * lum(r) + 0.7152 * lum(g) + 0.0722 * lum(b);
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const ru = JSON.parse(readFileSync(new URL('../../content/i18n/ru.json', import.meta.url), 'utf8'));
const en = JSON.parse(readFileSync(new URL('../../content/i18n/en.json', import.meta.url), 'utf8'));
const LANG_CODE = { 'ՀՅ': 'hy', 'РУ': 'ru', 'EN': 'en' };
const switchLang = async (page, label) => {
  await page.locator('.lang-btn', { hasText: label }).click();
  await page.waitForSelector(`html[lang="${LANG_CODE[label]}"]`);
};

// 22: what the result page shows now (gift card and the notes under the fee) and the copied text
const DICTS = { hy, ru, en };
async function screenResult(page) {
  return page.evaluate(() => {
    const gift = document.querySelector('#gift');
    const box = document.querySelector('#fee-box');
    return {
      gift: gift ? gift.dataset.gift : 'none',
      giftTitle: gift ? gift.querySelector('.gift-title').textContent : '',
      giftPackages: gift ? [...gift.querySelectorAll('.gift-packages li')].map((li) => li.textContent) : [],
      giftItems: document.querySelectorAll('#gift-included li').length,
      fee: !!document.querySelector('#fee'),
      // the fee and every note under it, in the order of the page (fee box, then the interior notes)
      feeLines: document.querySelector('#fee')
        ? [...box.querySelectorAll('p'), ...document.querySelectorAll('.result > .fee-note')].map((p) => p.textContent) : [],
      text: document.querySelector('main').textContent
    };
  });
}
async function readCopy(page) {
  await page.evaluate(() => navigator.clipboard.writeText('—'));
  await page.click('#copy');
  for (let i = 0; i < 50; i += 1) {
    const text = await page.evaluate(() => navigator.clipboard.readText().then((x) => x.replace(/\r\n/g, '\n')));
    if (text !== '—') return text;
    await page.waitForTimeout(40);
  }
  throw new Error('nothing copied');
}
// Checks that the copied text says what the page shows: the same fee and notes, the same gift state.
async function sameOnScreenAndCopy(page, lang, where) {
  const d = DICTS[lang];
  const s = await screenResult(page);
  const pkgLabels = [d['package.architecture'], d['package.full'], d['package.supervision']];
  if (s.gift === 'gift') {
    assert.equal(s.giftTitle, d['result.giftTitle'], where); assert.equal(s.giftItems, 7, where);
  } else assert.ok(!s.text.includes(d['result.giftTitle']), `${where}: no congratulation`);
  if (s.gift === 'conditions') {
    assert.equal(s.giftTitle, d['result.giftConditions'], where); assert.deepEqual(s.giftPackages, pkgLabels, where);
    assert.equal(s.giftItems, 0, where);
  } else assert.ok(!s.text.includes(d['result.giftConditions']), where);
  if (!s.fee) {
    assert.ok(await page.locator('#copy').isDisabled(), `${where}: copy needs a package`);
    return { screen: s, copy: null };
  }
  const copy = await readCopy(page);
  const blocks = copy.split('\n\n');
  assert.ok(blocks.includes(s.feeLines.join('\n')), `${where}: fee and notes as on the page\n${s.feeLines.join(' | ')}`);
  for (const k of ['result.priceNote', 'result.noteFrom', 'i.result.revisions', 'i.result.final', 'result.extraSpecialists', 'result.unknownNote']) {
    assert.equal(copy.includes(d[k]), s.feeLines.includes(d[k]), `${where}: ${k} only when shown`);
  }
  const giftBlock = { gift: d['result.giftCopy'], conditions: [d['result.giftConditions'], ...pkgLabels].join('\n'), none: null }[s.gift];
  if (giftBlock) assert.equal(blocks.at(-1), giftBlock, where);
  assert.ok(!copy.includes(d['result.giftCopy']) || s.gift === 'gift', where);
  assert.ok(!copy.includes(d['result.giftConditions']) || s.gift === 'conditions', where);
  assert.ok(!copy.includes(d['result.giftTitle']), `${where}: no congratulation in the copy`);
  return { screen: s, copy };
}
const LANG_LABEL = { hy: 'ՀՅ', ru: 'РУ', en: 'EN' };
const withoutPackage = (a) => { const x = { ...a }; delete x.package; return x; };

const scenarios = [
  ['service screen: two equal options in hy, ru and en, no prices', async (H, page) => {
    await H.expectScreen('service');
    for (const [label, d] of [['ՀՅ', hy], ['РУ', ru], ['EN', en]]) {
      await switchLang(page, label);
      assert.equal(await page.textContent('h1'), d['q.service.title']);
      assert.deepEqual(await page.$$eval('.option .option-label', (els) => els.map((e) => e.textContent)),
        [d['service.architecture'], d['service.interior']]);
      const looks = await page.$$eval('.option', (els) => els.map((e) => {
        const style = getComputedStyle(e);
        return { background: style.backgroundImage, color: style.color, shadow: style.boxShadow, art: !!e.querySelector('img') };
      }));
      assert.deepEqual(looks[0], looks[1]);
      assert.match(looks[0].background, /^linear-gradient/);
      assert.equal(looks[0].color, 'rgb(28, 29, 31)');
      assert.notEqual(looks[0].shadow, 'none');
      assert.equal(looks[0].art, true);
      assert.equal(await page.locator('.option-note').count(), 0, 'no notes');
      const sizes = await page.$$eval('.option', (els) => els.map((e) => [getComputedStyle(e).fontSize, e.offsetWidth, getComputedStyle(e).borderRadius]));
      assert.deepEqual(sizes[0], sizes[1], 'same look and size');
      assert.ok(!/դրամ|руб|AMD|драм|\d{3}/.test(await page.textContent('main')), 'no prices');
      assert.equal(await H.btn(d['nav.back']).count(), 0, 'no Back on the first screen');
    }
  }],
  ['interior apartment: every question, validation, payment, result; no prices', async (H, page) => {
    await H.expectScreen('service'); await H.tap('service.interior');
    // 01 "Այլ" needs the text
    await H.expectScreen('spaceType');
    assert.equal(await page.textContent('h1'), t('i.spaceType.title'));
    await H.tap('common.other');
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await page.fill('#opt-text', 'Ստուդիա');
    await H.back(); await H.expectScreen('service');
    await H.tap('service.interior'); await H.expectScreen('spaceType');
    await H.tap('i.spaceType.apartment');
    await H.expectScreen('purpose');
    assert.equal(await page.getByText(t('i.purpose.ownCompany'), { exact: true }).count(), 0, 'office purposes only for an office');
    await H.tap('i.purpose.residence');
    // 03 decimal area
    await H.expectScreen('areaM2');
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#num', '70,555');
    assert.equal(await page.textContent('#area-error'), t('i.areaM2.error'));
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#num', 'abc'); assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#num', '0'); assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#num', '70,5');
    assert.ok(await page.locator('#area-error').isHidden());
    await H.next();
    await H.expectScreen('condition'); await H.tap('i.condition.renovating');
    // 05 number or "don't know", children field for homes
    await H.expectScreen('occupants');
    assert.ok(await page.getByText(t('i.occupants.children')).isVisible());
    assert.equal(await page.textContent('h1'), t('i.occupants.title'));
    await H.type('#num', '4'); await page.fill('#extra', '3 և 7 տարեկան'); await H.next();
    // no rooms question, no number of visitors
    await H.expectScreen('layout'); await H.tap('i.layout.combine');
    // 08 exclusive answers
    await H.expectScreen('constraints');
    await H.tap('i.constraints.walls'); await H.tap('i.constraints.none');
    assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 1, '"Չկան" clears the others');
    await H.tap('i.constraints.finishes');
    assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 1, 'a specific answer clears "Չկան"');
    assert.deepEqual(await page.$$eval('[data-opt]', (els) => els.map((e) => e.dataset.opt)), ['walls', 'finishes', 'other', 'none', 'unknown']);
    await H.tap('common.other');
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await page.fill('#opt-text', 'Սյուն'); await H.next();
    // 09 notes only when something is kept
    await H.expectScreen('retained');
    await H.tap('i.retained.nothing'); assert.equal(await page.locator('#extra').count(), 0);
    await H.tap('i.retained.both'); assert.ok(await page.locator('#extra').isVisible());
    await page.fill('#extra', 'բազմոց'); await H.next();
    await H.expectScreen('functions');
    assert.deepEqual(await page.$$eval('[data-opt]', (els) => els.map((e) => e.dataset.opt)), ['work', 'storage', 'dressing', 'hobby', 'other', 'none']);
    await H.tap('i.functions.work'); await H.next();
    await H.expectScreen('systems');
    assert.deepEqual(await page.$$eval('[data-opt]', (els) => els.map((e) => e.dataset.opt)),
      ['lighting', 'outlets', 'smart', 'soundproof', 'other', 'none', 'unknown'], 'no heating or air conditioning for a home');
    await H.tap('common.dontKnow'); await H.next();
    // 12 at most two; the exclusive answer stays available
    await H.expectScreen('style');
    assert.equal(await page.textContent('.hint'), t('i.maxTwo'));
    await H.tap('i.style.loft'); await H.tap('i.style.minimalist');
    assert.ok(await page.locator('[data-opt="classical"]').isDisabled(), 'third style disabled');
    assert.ok(!(await page.locator('[data-opt="designer"]').isDisabled()));
    await H.tap('i.style.designer');
    assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 1);
    await H.tap('i.style.loft'); await H.next();
    await H.expectScreen('interiorPriorities');
    await H.tap('i.interiorPriorities.comfort'); await H.tap('i.interiorPriorities.tech');
    assert.ok(await page.locator('[data-opt="looks"]').isDisabled());
    await H.next();
    await H.expectScreen('fitoutBudget');
    assert.ok(await page.getByText(t('i.fitoutBudget.hint')).isVisible());
    await H.type('#num', '8000000'); await H.next();
    await H.expectScreen('deadline'); await H.tap('i.deadline.to3');
    // the existing payment screen, then the temporary page
    await H.expectScreen('interiorPayment');
    assert.equal(await page.textContent('h1'), t('q.payment.title'));
    assert.ok(await H.btn(t('q.payment.see')).isDisabled());
    await H.tap('q.payment.three'); await H.btn(t('q.payment.see')).click();
    await H.expectScreen('result');
    assert.equal(await page.textContent('h1'), t('i.result.title'));
    const body = await page.textContent('main');
    assert.ok(!body.includes('դրամ/մ²') && !body.includes(t('result.giftTitle')), 'no architecture price, no gift');
    const s = await stored(page);
    assert.equal(s.answers.areaM2, 70.5);
    assert.equal(s.answers['purpose@home'], 'residence');
    assert.deepEqual(s.answers['functions@home'], ['work']);
    assert.equal(s.answers.payment, undefined, 'architecture payment untouched');
    await page.getByRole('button', { name: t('nav.back'), exact: true }).click(); await H.expectScreen('interiorPayment');
    assert.equal(await page.textContent('.option[aria-pressed="true"] .option-label'), t('q.payment.three'));
  }],
  ['interior: resume after reload, language switch; office, shop, café and other get their own questions', async (H, page) => {
    const opts = () => page.$$eval('[data-opt]', (els) => els.map((e) => e.dataset.opt));
    const labels = () => page.$$eval('.option .option-label', (els) => els.map((e) => e.textContent));
    await H.expectScreen('service'); await H.tap('service.interior');
    await H.expectScreen('spaceType'); await H.tap('i.spaceType.office');
    await H.expectScreen('purpose');
    assert.deepEqual(await labels(), ['ownCompany', 'privateOffice', 'coworking', 'forRent'].map((k) => t('i.purpose.' + k)).concat(t('common.other')));
    await H.tap('i.purpose.coworking');
    await H.expectScreen('areaM2'); await H.type('#num', '120.25'); await H.next();
    await H.expectScreen('condition');
    await page.reload(); await H.expectScreen('condition');
    await H.back(); await H.expectScreen('areaM2');
    assert.equal(await page.inputValue('#num'), '120,25');
    await switchLang(page, 'EN');
    assert.equal(await page.textContent('h1'), en['i.areaM2.title']);
    assert.equal(await page.inputValue('#num'), '120.25');
    await switchLang(page, 'РУ');
    assert.equal(await page.textContent('h1'), ru['i.areaM2.title']);
    await switchLang(page, 'ՀՅ');
    await H.next(); await H.expectScreen('condition'); await H.tap('i.condition.unfinished');
    await H.expectScreen('occupants');
    assert.equal(await page.textContent('h1'), t('i.occupants.title'));
    assert.equal(await page.locator('#extra').count(), 0, 'no children field for an office');
    await H.tap('common.dontKnow'); await H.next();
    await H.expectScreen('layout'); await H.tap('i.layout.keep');
    await H.expectScreen('constraints'); await H.tap('i.constraints.none'); await H.next();
    await H.expectScreen('retained'); await H.tap('i.retained.nothing'); await H.next();
    await H.expectScreen('functions');
    assert.deepEqual(await opts(), ['reception', 'waiting', 'meeting', 'executive', 'other', 'none', 'undecided']);
    assert.equal(await page.textContent('[data-opt="none"] .option-label'), t('i.functions.noNeed'));
    await H.tap('i.functions.meeting'); await H.tap('i.functions.undecided');
    assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 1, '"Դեռ չեմ կողմնորոշվել" clears the others');
    await H.next();
    await H.expectScreen('systems');
    assert.deepEqual(await opts(), ['lighting', 'outlets', 'climate', 'soundproof', 'other', 'none', 'unknown'], 'no smart home outside homes');

    // shop: what kind of shop (written), staff, no dedicated areas
    for (const id of ['functions', 'retained', 'constraints', 'layout', 'occupants', 'condition', 'areaM2', 'purpose', 'spaceType']) { await H.back(); await H.expectScreen(id); }
    await H.tap('i.spaceType.shop');
    await H.expectScreen('purpose');
    assert.equal(await page.locator('.option').count(), 0, 'no options for a shop');
    assert.equal(await page.textContent('label[for="text"]'), t('i.purpose.shop.label'));
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#text', 'Հագուստի խանութ'); await H.next();
    await H.expectScreen('areaM2'); await H.next();
    await H.expectScreen('condition'); await H.tap('i.condition.unfinished');
    await H.expectScreen('occupants');
    assert.equal(await page.textContent('h1'), t('i.occupants.shopStaff'));
    await H.type('#num', '3'); await H.next();
    await H.expectScreen('layout'); await H.tap('i.layout.keep');
    await H.expectScreen('constraints'); await H.next();
    await H.expectScreen('retained'); await H.next();
    await H.expectScreen('systems', 'no dedicated areas for a shop');
    assert.deepEqual(await opts(), ['lighting', 'outlets', 'climate', 'soundproof', 'other', 'none', 'unknown']);

    // café: its purposes, staff, then the number of people using the space, its own dedicated areas
    for (const id of ['retained', 'constraints', 'layout', 'occupants', 'condition', 'areaM2', 'purpose', 'spaceType']) { await H.back(); await H.expectScreen(id); }
    await H.tap('i.spaceType.cafe');
    await H.expectScreen('purpose');
    assert.deepEqual(await labels(), ['fastFood', 'bar', 'lounge', 'bistro', 'foodCourt', 'banquet'].map((k) => t('i.purpose.' + k)).concat(t('common.other')));
    await H.tap('i.purpose.lounge');
    await H.expectScreen('areaM2'); await H.next();
    await H.expectScreen('condition'); await H.tap('i.condition.unfinished');
    await H.expectScreen('occupants');
    assert.equal(await page.textContent('h1'), t('i.occupants.cafeStaff'));
    await H.type('#num', '8'); await H.next();
    await H.expectScreen('visitors');
    assert.equal(await page.textContent('h1'), t('i.visitors.title'));
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.type('#num', '60'); await H.next();
    await H.expectScreen('layout'); await H.tap('i.layout.keep');
    await H.expectScreen('constraints'); await H.next();
    await H.expectScreen('retained'); await H.next();
    await H.expectScreen('functions');
    assert.deepEqual(await opts(), ['bar', 'outdoor', 'pickup', 'other', 'none', 'undecided']);

    // other: no purpose and no dedicated areas
    for (const id of ['retained', 'constraints', 'layout', 'visitors', 'occupants', 'condition', 'areaM2', 'purpose', 'spaceType']) { await H.back(); await H.expectScreen(id); }
    await H.tap('common.other'); await page.fill('#opt-text', 'Ստուդիա'); await H.next();
    await H.expectScreen('areaM2', 'no purpose question for "Այլ"');
    const s = await stored(page);
    assert.equal(s.answers['purpose@shop'], 'Հագուստի խանութ', 'answers of each type of space are kept for going back');
    assert.equal(s.answers['purpose@cafe'], 'lounge');
  }],
  ['switching branches keeps the architecture answers, transfers nothing', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800'); await H.next();
    await H.expectScreen('start');
    await H.back(); await H.expectScreen('land');
    await H.back(); await H.expectScreen('type'); await H.back(); await H.expectScreen('service');
    await H.tap('service.interior'); await H.expectScreen('spaceType');
    let s = await stored(page);
    assert.equal(s.answers.service, 'interior');
    await H.back(); await H.expectScreen('service');
    await H.tap('service.architecture'); await H.expectScreen('type');
    assert.equal(await page.textContent('.option[aria-pressed="true"] .option-label'), t('type.house'));
    await H.tap('type.house'); await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800', 'architecture answer preserved');
  }],
  ['old saved session without service resumes in architecture', async (H, page) => {
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'land', answers: { type: 'house', land: { value: 700, flag: null } }, utm: {}
    })));
    await page.reload();
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '700');
    assert.equal((await stored(page)).answers.service, 'architecture');
    await H.back(); await H.expectScreen('type'); await H.back(); await H.expectScreen('service');
  }],
  ['interior result: packages, single total, range, included list, notices, no architecture prices', async (H, page) => {
    await openInterior(page, H);
    assert.equal(await page.textContent('#fee-box'), t('i.result.hint'));
    assert.ok(await page.locator('#copy').isDisabled(), 'no package yet');
    assert.equal(await page.locator('[data-package]').count(), 4);
    assert.deepEqual(await page.$$eval('[data-package] .option-label', (els) => els.map((e) => e.textContent)),
      ['i1', 'i2', 'i3', 'i4'].map((p) => t('i.pkg.' + p)));
    await page.click('[data-package="i2"]');
    // calculated in the browser: shown at once, no loading state
    assert.equal(await page.textContent('#fee'), t('i.result.total').replace('{total}', fmt(809000)));
    assert.ok(!(await page.locator('#copy').isDisabled()));
    await page.click('#interior-included summary');
    assert.deepEqual(await page.$$eval('#interior-included li', (els) => els.map((e) => e.textContent)),
      ['consultation', 'measurements', 'zoning', 'furnishing', 'modeling', 'rendering', 'electrical'].map((k) => t('i.inc.' + k)));
    await page.click('[data-package="i1"]');
    assert.equal(await page.getAttribute('#fee', 'data-total'), '625000');
    await page.click('[data-package="i3"]');
    assert.equal(await page.textContent('#fee'), t('i.result.range').replace('{total}', fmt(1410000)).replace('{totalMax}', fmt(2468000)));
    await page.click('[data-package="i4"]');
    assert.equal(await page.textContent('#fee'), t('i.result.range').replace('{total}', fmt(2115000)).replace('{totalMax}', fmt(3525000)));
    assert.equal(await page.locator('#interior-included li').count(), 9, 'list stays open and follows the package');
    const body = await page.textContent('main');
    assert.ok(body.includes(t('i.result.revisions')) && body.includes(t('i.result.final')));
    assert.ok(body.includes(t('i.result.area').replace('{area}', '70,5')));
    assert.ok(body.includes(t('i.result.package').replace('{package}', t('i.pkg.i4'))));
    assert.ok(body.includes(t('result.payment').replace('{payment}', t('q.payment.half.short'))));
    assert.ok(!body.includes('դրամ/մ²') && !body.includes(t('result.giftTitle')) && !body.includes(t('result.package.hint')));
    assert.ok(!/Math|pow|×|\* \d|rate/i.test(body), 'no formulas on the page');
    assert.equal(await page.locator('input:not([type="hidden"])').count(), 0, 'no contact fields');
    await switchLang(page, 'EN');
    assert.equal(await page.textContent('#fee'), en['i.result.range'].replace('{total}', fmt(2115000)).replace('{totalMax}', fmt(3525000)));
    await switchLang(page, 'ՀՅ');
    const s = await stored(page);
    assert.equal(s.answers.interiorPackage, 'i4');
    assert.equal(JSON.stringify(s).includes('2115000'), false, 'the price is not saved');
  }],
  ['interior result: change area and payment; the price follows at once and after reload', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i1' });
    assert.equal(await page.getAttribute('#fee', 'data-total'), '625000');
    await page.click('#change-area'); await H.expectScreen('areaM2');
    assert.equal(await page.inputValue('#num'), '70,5');
    await H.type('#num', '80,25'); await H.next();
    await H.expectScreen('result');
    assert.equal(await page.getAttribute('#fee', 'data-total'), '690000');
    await page.click('#change-payment'); await H.expectScreen('interiorPayment');
    await H.tap('q.payment.custom'); await H.btn(t('q.payment.see')).click();
    await H.expectScreen('result');
    assert.ok((await page.textContent('main')).includes(t('result.payment').replace('{payment}', t('q.payment.custom'))));
    await page.reload(); await H.expectScreen('result');
    assert.equal(await page.getAttribute('#fee', 'data-total'), '690000');
  }],
  ['interior result: start over asks first, then clears the answers', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i3' });
    await page.click('#restart');
    assert.ok(await page.getByText(t('result.restartConfirm')).isVisible());
    await page.click('#restart-no'); await H.expectScreen('result');
    await page.click('#restart'); await page.click('#restart-yes');
    await H.expectScreen('service');
    assert.deepEqual((await stored(page)).answers, {});
  }],
  ['interior session with architecture answers never shows architecture prices', async (H, page) => {
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'result', answers: { service: 'interior', type: 'house', package: 'architecture', payment: 'half' }
    })));
    await page.reload();
    // the interior questions are not answered: the first one is asked, no result page
    await H.expectScreen('spaceType');
    const body = await page.textContent('main');
    assert.ok(!body.includes('դրամ/մ²') && !body.includes(t('result.giftTitle')));
    assert.equal(await page.locator('[data-package="architecture"]').count(), 0);
  }],
  ['language switch keeps answers and the current screen', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land');
    assert.equal(await page.locator('.lang-btn').count(), 3);
    await page.fill('#num', '600');
    await switchLang(page, 'РУ');
    await H.expectScreen('land');
    assert.equal(await page.textContent('h1'), ru['q.land.title']);
    assert.equal(await page.inputValue('#num'), '600');
    assert.equal(await page.getAttribute('html', 'lang'), 'ru');
    await page.getByRole('button', { name: ru['nav.next'] }).click();
    await H.expectScreen('start');
    await page.getByRole('button', { name: ru['q.start.6m'] }).click();
    await H.expectScreen('budget');
    await switchLang(page, 'EN');
    await H.expectScreen('budget');
    assert.equal(await page.textContent('h1'), en['q.budget.title']);
    await page.reload();
    await H.expectScreen('budget');
    assert.equal(await page.textContent('h1'), en['q.budget.title'], 'language survives reload');
    await page.getByRole('button', { name: en['nav.back'] }).click();
    await H.expectScreen('start');
    assert.equal(await page.getAttribute('.option[aria-pressed="true"] .option-label', 'class'), 'option-label');
    assert.equal(await page.textContent('.option[aria-pressed="true"] .option-label'), en['q.start.6m']);
    await switchLang(page, 'ՀՅ');
    assert.equal(await page.textContent('h1'), t('q.start.title'));
  }],
  ['copy answers: Armenian text with service, answers, package and fee; only on tap', async (H, page) => {
    await openResult(page, H, { ...READY, contact: { method: 'call', phone: '77 123456' } });
    await page.evaluate(() => navigator.clipboard.writeText('—'));
    // contact details from an earlier version are dropped when the page opens
    assert.equal((await stored(page)).answers.contact, undefined);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText().then((x) => x.replace(/\r\n/g, '\n'))), '—', 'nothing copied by itself');
    assert.equal(await page.textContent('#copy'), t('reach.copy'));
    // copy sits right above the contact links
    assert.equal(await page.evaluate(() => document.querySelector('#copy').parentElement.lastElementChild.id), 'contact-links');
    await page.click('#copy');
    await page.waitForFunction((x) => document.querySelector('#copy').textContent === x, t('reach.copied'));
    const text = await page.evaluate(() => navigator.clipboard.readText().then((x) => x.replace(/\r\n/g, '\n')));
    const blocks = text.split('\n\n');
    assert.equal(blocks[0], `1. ${t('q.service.title')}\n${t('service.architecture')}`);
    assert.ok(text.includes(`${t('q.type.title')}\n${t('type.house')}`));
    assert.ok(text.includes(`${t('q.location.title')}\n${t('region.kotayk')}, Ծաղկաձոր`));
    assert.ok(text.includes(`${t('q.payment.title')}\n${t('q.payment.half')}`));
    assert.ok(text.includes(`${t('result.package.title')}\n${t('package.architecture')}`));
    assert.equal(blocks.at(-2), `${t('result.fee').replace('{fee}', fmt(7000))}\n${t('i.result.total').replace('{total}', fmt(220 * 7000))}\n${t('result.priceNote')}`);
    assert.equal(blocks.at(-1), t('result.giftCopy'));
    assert.ok(!text.includes('77 123456'), 'no contact details');
    await page.waitForFunction((x) => document.querySelector('#copy').textContent === x, t('reach.copy'), { timeout: 4000 });
  }],
  ['copy answers in Russian and English for interior', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i3' });
    for (const [label, d, area] of [['РУ', ru, '70,5'], ['EN', en, '70.5']]) {
      await switchLang(page, label);
      assert.equal(await page.textContent('#copy'), d['reach.copy']);
      assert.deepEqual(await page.$$eval('[data-contact] .option-label', (els) => els.map((e) => e.textContent)),
        [d['reach.call'], d['reach.whatsapp'], d['reach.viber'], d['reach.email']]);
      await page.click('#copy');
      await page.waitForFunction((x) => document.querySelector('#copy').textContent === x, d['reach.copied']);
      const text = await page.evaluate(() => navigator.clipboard.readText().then((x) => x.replace(/\r\n/g, '\n')));
      assert.ok(text.startsWith(`1. ${d['q.service.title']}\n${d['service.interior']}`), label);
      assert.ok(text.includes(`${d['i.areaM2.title']}\n${area} ${d['unit.m2']}`), label);
      assert.ok(text.includes(`${d['i.result.title']}\n${d['i.pkg.i3']}`), label);
      assert.ok(text.endsWith([d['i.result.range'].replace('{total}', fmt(1410000)).replace('{totalMax}', fmt(2468000)),
        d['i.result.revisions'], d['i.result.final']].join('\n')), label);
      assert.ok(!/[ա-ֆ]{4}/.test(text.replace('5 տարեկան', '')), `${label}: no Armenian texts`);
    }
  }],
  ['contact links: call, WhatsApp, Viber, email with icons; no Telegram', async (H, page) => {
    await openResult(page, H, READY);
    const links = await page.$$eval('[data-contact]', (as) => as.map((a) => ({
      id: a.dataset.contact, href: a.getAttribute('href'), target: a.getAttribute('target'), icon: !!a.querySelector('svg.contact-icon path'),
      label: a.querySelector('.option-label').textContent, w: a.offsetWidth, h: a.offsetHeight
    })));
    assert.deepEqual(links.map((l) => [l.id, l.href, l.label]), [
      ['call', 'tel:+37491763344', t('reach.call')],
      ['whatsapp', 'https://wa.me/37491763344', t('reach.whatsapp')],
      ['viber', 'viber://chat?number=%2B37491763344', t('reach.viber')],
      ['email', 'mailto:amarchstudio1@gmail.com', t('reach.email')]
    ]);
    assert.ok(links.every((l) => l.icon && l.target === null && l.w >= 120 && l.h >= 44), 'icon, same window, tappable size');
    assert.equal(await page.locator('text=Telegram').count(), 0);
    // links open the visitor's own apps: check that the browser would navigate to each one
    for (const id of ['call', 'whatsapp', 'viber', 'email']) {
      const href = await page.evaluate((x) => {
        const a = document.querySelector(`[data-contact="${x}"]`);
        let got = null;
        a.addEventListener('click', (e) => { got = e.defaultPrevented ? null : a.href; e.preventDefault(); }, { once: true });
        a.click();
        return got;
      }, id);
      assert.ok(href && href.length > 10, id);
    }
    assert.equal((await stored(page)).screen, 'result');
  }],
  ['copy falls back when the clipboard is blocked (in-app browsers)', async (H, page) => {
    await openResult(page, H, READY);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) } });
      document.execCommand = () => false;
    });
    await page.click('#copy');
    await page.waitForSelector('#copy-fallback');
    const value = await page.inputValue('#copy-fallback');
    assert.ok(value.startsWith(`1. ${t('q.service.title')}`));
    assert.ok(await page.evaluate(() => document.activeElement.id === 'copy-fallback'));
  }],
  ['unfinished answers are kept 24 hours, then cleared; nothing else is stored', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    let s = await stored(page);
    assert.ok(Date.now() - Date.parse(s.updatedAt) < 60000);
    assert.deepEqual(Object.keys(s).sort(), ['answers', 'lang', 'screen', 'updatedAt', 'v'].concat(s.returnTo === undefined ? [] : ['returnTo']).sort());
    assert.equal(JSON.stringify(s).includes('instagram'), false, 'no ad labels from the link');
    assert.deepEqual(await page.evaluate(() => document.cookie), '');
    // 23 hours later: still there
    await page.evaluate(() => { const x = JSON.parse(localStorage.getItem('design-questionnaire.v2')); x.updatedAt = new Date(Date.now() - 23 * 3600e3).toISOString(); localStorage.setItem('design-questionnaire.v2', JSON.stringify(x)); });
    await page.reload(); await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800');
    // 25 hours later: cleared, start from the beginning
    await page.evaluate(() => { const x = JSON.parse(localStorage.getItem('design-questionnaire.v2')); x.updatedAt = new Date(Date.now() - 25 * 3600e3).toISOString(); localStorage.setItem('design-questionnaire.v2', JSON.stringify(x)); });
    await page.reload(); await H.expectScreen('service');
    assert.deepEqual((await stored(page)).answers, {});
    // also while the tab stays open: the page clears itself once the limit passes
    await page.clock.install();
    await page.reload(); await H.expectScreen('service');
    await H.tap('service.architecture'); await H.expectScreen('type');
    await page.clock.fastForward('23:00:00');
    await H.expectScreen('type');
    await page.clock.fastForward('02:00:00');
    await H.expectScreen('service');
    assert.equal((await stored(page))?.answers?.service, undefined);
  }],
  // ---- the 24-hour limit counts from the last real change of an answer (fix plan A1, T5–T8) ----
  ['T5 open page: 24 h after the last answer the draft is cleared within 60 s', async (H, page) => {
    await page.clock.install();
    await page.reload();
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    const at = Date.parse((await stored(page)).updatedAt);
    await page.clock.pauseAt(at + DAY);                          // exactly 24 hours: still kept
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));   // checked at this very moment
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800');
    await page.clock.runFor('01:00');                            // within the next 60 seconds
    await H.expectScreen('service');
    assert.equal(await page.evaluate(() => localStorage.getItem('design-questionnaire.v2')), null, 'no stored draft');
  }],
  ['T6 reopening at 23 h restores the draft without extending it; at 24 h + 1 min it is gone', async (H, page) => {
    await page.clock.install();
    await page.reload();
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    const at = (await stored(page)).updatedAt;
    await page.goto('about:blank');                              // the page is closed
    await page.clock.pauseAt(Date.parse(at) + 23 * HOUR);
    await page.goto(BASE);                                       // reopened: restored
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800');
    await switchLang(page, 'EN'); await switchLang(page, 'ՀՅ');
    await H.back(); await H.expectScreen('type'); await H.tap('type.house');   // the same answer again
    await page.clock.runFor(500); await H.expectScreen('land');
    await page.reload(); await H.expectScreen('land');
    assert.equal((await stored(page)).updatedAt, at, 'reopening, language and the same answer keep the time');
    await page.goto('about:blank');
    await page.clock.setSystemTime(Date.parse(at) + DAY + 60000);
    await page.goto(BASE);
    await H.expectScreen('service');
    const s = await stored(page);
    assert.deepEqual(s.answers, {});
    assert.notEqual(s.updatedAt, at);
  }],
  ['T7 open page, only moving between screens: cleared at 24 h + 1 min after the answer', async (H, page) => {
    await page.clock.install();
    await page.reload();
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800'); await H.next();
    await H.expectScreen('start');
    const at = (await stored(page)).updatedAt;
    for (const h of [6, 12, 18, 23]) {
      await page.clock.pauseAt(Date.parse(at) + h * HOUR);
      await H.back(); await H.expectScreen('land');
      await H.next(); await H.expectScreen('start');
      await switchLang(page, 'РУ'); await switchLang(page, 'ՀՅ');
      await page.reload(); await H.expectScreen('start');
      assert.equal((await stored(page)).updatedAt, at, `navigation at +${h} h keeps the time`);
    }
    await page.clock.pauseAt(Date.parse(at) + DAY + 1000);
    await page.clock.runFor('01:00');
    await H.expectScreen('service');
    assert.equal(await page.evaluate(() => localStorage.getItem('design-questionnaire.v2')), null);
  }],
  ['T8 a draft saved by the earlier version keeps its own time and still ends 24 h after it', async (H, page) => {
    await page.clock.install();
    const old = new Date(Date.now() - 5 * HOUR).toISOString();
    await page.evaluate((u) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, updatedAt: u, lang: 'hy', screen: 'land', answers: { service: 'architecture', type: 'house', land: { value: 700, flag: null } }
    })), old);
    await page.reload();
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '700');
    assert.equal((await stored(page)).updatedAt, old, 'opening does not renew the time');
    await page.clock.pauseAt(Date.parse(old) + DAY + 1000);
    await page.clock.runFor('01:00');
    await H.expectScreen('service');
    assert.equal(await page.evaluate(() => localStorage.getItem('design-questionnaire.v2')), null);
  }],
  // ---- the privacy notice on the first screen (fix plan A2) ----
  ['privacy notice: only after the first screen’s form, in the chosen language, 13 px #696969', async (H, page) => {
    const note = () => page.locator('#main > p.privacy-note');
    await H.expectScreen('service');
    for (const [label, d] of [['ՀՅ', hy], ['РУ', ru], ['EN', en]]) {
      await switchLang(page, label);
      assert.equal(await note().count(), 1);
      assert.equal(await note().textContent(), d['privacy.note']);
      assert.ok(await note().isVisible());
      const m = await page.evaluate(() => {
        const p = document.querySelector('#main > p.privacy-note'), form = document.querySelector('#main > form.screen');
        const cs = getComputedStyle(p), r = p.getBoundingClientRect(), f = form.getBoundingClientRect();
        let el = p, bg; while (el) { bg = getComputedStyle(el).backgroundColor; if (bg !== 'rgba(0, 0, 0, 0)') break; el = el.parentElement; }
        const hit = document.elementFromPoint(r.left + 4, r.top + 4);
        return {
          prevIsForm: p.previousElementSibling === form, font: cs.fontSize, lh: cs.lineHeight, color: cs.color, mt: cs.marginTop,
          ff: cs.fontFamily, formFf: getComputedStyle(form).fontFamily, bg, width: r.width, formWidth: f.width, left: r.left, formLeft: f.left,
          hitOk: hit === p, fixed: [...document.querySelectorAll('*')].some((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position)),
          bottom: r.bottom, vh: innerHeight, docH: document.documentElement.scrollHeight
        };
      });
      assert.ok(m.prevIsForm, 'right after the form');
      assert.deepEqual([m.font, m.lh, m.color, m.mt], ['13px', '18.85px', 'rgb(105, 105, 105)', '12px']);
      assert.equal(m.ff, m.formFf, 'same font');
      assert.equal(m.bg, 'rgb(233, 233, 233)');
      assert.ok(contrast([105, 105, 105], [233, 233, 233]) >= 4.5);
      assert.ok(Math.abs(m.width - m.formWidth) < 1 && Math.abs(m.left - m.formLeft) < 1, 'same width as the form');
      assert.ok(m.hitOk, 'nothing covers it'); assert.ok(!m.fixed, 'no fixed or sticky layer');
      if (!DESKTOP) assert.ok(m.bottom <= m.vh && m.docH <= m.vh, `fits 390 × 844 without scrolling (${label}): ${m.docH}`);
      // how data is used: closed at first, opens in place with the three texts and the email of config.js
      const info = page.locator('#main > p.privacy-note + details#privacy-info');
      assert.equal(await info.count(), 1);
      assert.equal(await info.getAttribute('open'), null);
      assert.equal(await info.locator('summary').textContent(), d['privacy.infoTitle']);
      await info.locator('summary').click();
      const email = await page.evaluate(async () => (await import('./js/config.js')).CONFIG.contacts.email);
      assert.deepEqual(await info.locator('p').allTextContents(), [d['privacy.info.1'], d['privacy.info.2'], d['privacy.info.3'].replace('{email}', email)]);
      assert.ok(await info.locator('p').last().isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
    }
    await switchLang(page, 'ՀՅ');
    await H.tap('service.architecture'); await H.expectScreen('type');
    assert.equal(await note().count(), 0, 'not on the next screen');
    await H.back(); await H.expectScreen('service');
    assert.equal(await note().count(), 1, 'back on the first screen');
    await H.tap('service.interior'); await H.expectScreen('spaceType');
    assert.equal(await page.locator('.privacy-note').count(), 0);
  }],
  ['31: every free-text field has the "no personal details" line, tied to the field, in the chosen language', async (H, page) => {
    const check = async (sel) => {
      for (const [label, d] of [['РУ', ru], ['EN', en], ['ՀՅ', hy]]) {
        await switchLang(page, label);
        const m = await page.evaluate((s) => {
          const i = document.querySelector(s); const p = document.getElementById(i.getAttribute('aria-describedby'));
          const a = i.getBoundingClientRect(), b = p.getBoundingClientRect();
          return { text: p.textContent, below: b.top >= a.bottom, inside: b.left >= 0 && b.right <= innerWidth && b.height > 0 };
        }, sel);
        assert.deepEqual(m, { text: d['common.noPersonal'], below: true, inside: true }, `${sel} ${label}`);
      }
    };
    const open = async (screen, answers) => {
      await page.evaluate(([s, a]) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: s, answers: a })), [screen, answers]);
      await page.reload(); await H.expectScreen(screen);
    };
    await open('location', READY); await check('#community');
    await open('type', { ...READY, type: 'other' }); await check('#opt-text');
    await open('typeA', { ...READY, type: 'shop' }); await check('#text');
    await open('rooms', READY); await page.click('#add-space');
    assert.equal(await page.locator('#custom-name + .field-privacy').textContent(), hy['common.noPersonal']);
    await open('retained', { ...INTERIOR, retained: 'furniture' }); await check('#extra');
  }],
  ['31: Viber, call and WhatsApp use one number and carry no answers', async (H, page) => {
    await openResult(page, H, READY);
    const links = Object.fromEntries(await page.$$eval('[data-contact]', (els) => els.map((e) => [e.dataset.contact, e.getAttribute('href')])));
    const n = links.call.replace('tel:+', '');
    assert.match(n, /^374\d{8}$/);
    assert.deepEqual([links.viber, links.whatsapp], [`viber://chat?number=%2B${n}`, `https://wa.me/${n}`]);
    assert.match(links.email, /^mailto:[^?]+$/);
  }],
  ['privacy notice is not on the result pages', async (H, page) => {
    await openResult(page, H, READY);
    assert.equal(await page.locator('.privacy-note').count(), 0);
  }],
  ['old progress from the request version opens on the result page without contact data', async (H, page) => {
    await page.evaluate((a) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'contact', estimateIds: { architecture: 'x' },
      utm: { utm_source: 'instagram' }, answers: { ...a, contact: { method: 'email', email: 'client@mail.com' } }
    })), READY);
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2.test.abc', '{}'));
    await page.reload();
    await H.expectScreen('result');
    const s = await stored(page);
    assert.equal(s.answers.contact, undefined);
    assert.equal(s.utm, undefined); assert.equal(s.estimateIds, undefined);
    assert.equal(await page.evaluate(() => localStorage.getItem('design-questionnaire.v2.test.abc')), null);
    assert.ok(!JSON.stringify(s).includes('client@mail.com'));
  }],
  ['no land plot skips 5 and 6', async (H, page, log) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.tap('q.land.none'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.6m');
    await H.expectScreen('budget'); await H.type('#num', '60000000');
    assert.equal(await page.inputValue('#num'), '60 000 000');
    await H.next();
    await priorities(H, page);
    await H.expectScreen('area');
    await H.type('#num', '220'); await H.next();
    await H.expectScreen('floors'); await H.next();
    await typeSteps.house(H, page, {});
    await commonTail(H, 'house');
    assert.ok(!log.includes('landStage') && !log.includes('location'));
  }],
  ['still searching for land skips 6', async (H, page, log) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '600'); await H.next();
    await H.expectScreen('start'); await H.tap('common.dontKnow');
    await H.expectScreen('budget'); await H.tap('q.budget.undecided'); await H.next();
    await H.expectScreen('landStage'); await H.tap('q.landStage.searching');
    await priorities(H, page);
    await H.expectScreen('area');
    assert.ok(!log.includes('location'));
    // back goes to priorities, then 5, not 6
    await H.back(); await H.expectScreen('priorities');
    await H.back(); await H.expectScreen('landStage');
    await H.tap('q.landStage.own');
    await H.expectScreen('location');
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await page.selectOption('#region', 'kotayk'); await H.type('#community', 'Ծաղկաձոր'); await H.next();
    await H.expectScreen('priorities');
    assert.equal(await page.locator('.option[aria-pressed="true"]').count(), 2, 'priorities kept');
    await H.next();
    await H.expectScreen('area');
  }],
  ...Object.keys(typeSteps).map((type) => [`type "${type}": its own questions and fee`, async (H, page, log) => {
    await start(H, page, 'type.' + type);
    if (type === 'other') {
      await H.expectScreen('type');
      assert.ok(await H.btn(t('nav.next')).isDisabled());
      await H.type('#opt-text', 'Ավտոլվացում'); await H.next();
    }
    await H.expectScreen('land'); await H.tap('common.dontKnow'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.1to2y');
    await H.expectScreen('budget');
    await H.btn(t('currency.USD')).click(); await H.type('#num', '150000'); await H.next();
    await H.expectScreen('landStage'); await H.tap('q.landStage.chosen');
    await H.expectScreen('location'); await page.selectOption('#region', 'yerevan'); await H.next();
    if (type !== 'other') await priorities(H, page);
    await H.expectScreen('area'); await H.tap('common.dontKnow'); await H.next();
    await H.expectScreen('floors');
    await H.btn(hy['a11y.increase'].replace('{item}', t('q.floors.title'))).click();
    await H.next();
    await typeSteps[type](H, page, {});
    await commonTail(H, type);
    // windows yes (+1), garage (+1, Առանձնատուն only), pool no, terrace yard (+1, not Խանութ); Այլ: fixed range
    // (architectural design package: 5 000 + 1 000 per point; Այլ has no priced questions)
    const fees = { house: 8000, shop: 6000, office: 7000, bizcenter: 7000, hotel: 7000, restaurant: 7000, other: 5000 };
    await checkResult(page, { fee: fees[type], gift: type === 'house' });
    assert.equal(log.includes('priorities'), type !== 'other');
    assert.ok(!['prefs', 'cladding', 'style', 'colors', 'furniture'].some((s) => log.includes(s)), 'no preference questions');
  }]),
  ['skip optional screens 11–12; parking "no" skips the number of spaces', async (H, page, log) => {
    await start(H, page, 'type.hotel');
    await H.expectScreen('land'); await H.tap('q.land.none'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.6to12m');
    await H.expectScreen('budget'); await H.tap('q.budget.undecided'); await H.next();
    await priorities(H, page);
    await H.expectScreen('area'); await H.type('#num', '1500'); await H.next();
    await H.expectScreen('floors'); await H.next();
    await typeSteps.hotel(H, page, { skipOptional: true });
    await commonTail(H, 'hotel', { skipOptional: true, parking: 'no' });
    assert.ok(!log.includes('parkingSpaces'));
    await checkResult(page, { fee: 7000, gift: false });
    // "Հետ" from the result goes to payment, then to parking
    await H.back(); await H.expectScreen('payment');
    await H.back(); await H.expectScreen('parking');
  }],
  ['"I don\'t know" gives "starting from"; change payment; restart', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.tap('q.land.none'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.6m');
    await H.expectScreen('budget'); await H.tap('q.budget.undecided'); await H.next();
    await priorities(H, page);
    await H.expectScreen('area'); await H.tap('common.dontKnow'); await H.next();
    await H.expectScreen('floors'); await H.next();
    await H.expectScreen('rooms'); await H.next();
    await H.expectScreen('typeA'); await H.next();
    await H.expectScreen('bathrooms'); await H.skip();
    await H.expectScreen('roof'); await H.tap('common.dontKnow');
    await H.expectScreen('windows'); await H.tap('common.dontKnow');
    await H.expectScreen('garage'); await H.tap('common.no');
    await H.expectScreen('pool'); await H.tap('q.pool.indoor');
    await H.expectScreen('terrace'); await H.tap('common.no');
    await payment(H);
    await checkResult(page, { fee: 7000, from: true, gift: true });
    assert.ok((await page.textContent('main')).includes(t('result.noteFrom')));
    // gift "what's included" opens in place
    await page.click('#gift-included summary');
    assert.ok(await page.getByText(t('gift.item.lighting')).isVisible());
    // "Դեռ չգիտեմ" hides "Ի՞նչ է ներառում սակագինը"; the gift card shows only its packages, no congratulation
    await pickPackage(page, 'unknown');
    assert.equal(await page.locator('#tariff-included').count(), 0);
    assert.equal(await page.locator('#gift-included').count(), 0);
    assert.ok(!(await page.textContent('main')).includes(t('result.giftTitle')));
    assert.ok(await page.getByText(t('result.giftConditions')).isVisible());
    await page.reload(); await H.expectScreen('result');
    assert.equal(await page.locator('#tariff-included').count(), 0, 'also hidden when the page opens with it chosen');
    await pickPackage(page, 'architecture');
    // "Փոխել" returns to payment with the choice kept
    await page.getByRole('button', { name: t('result.changePayment') }).click();
    await H.expectScreen('payment');
    await H.tap('q.payment.three'); await H.btn(t('q.payment.see')).click();
    await H.expectScreen('result');
    assert.equal(await page.getAttribute('[data-package="architecture"]', 'aria-pressed'), 'true', 'package kept');
    assert.ok((await page.textContent('main')).includes(t('result.payment').replace('{payment}', t('q.payment.three'))));
    // restart asks first, cancel keeps everything
    await page.click('#restart');
    assert.ok(await page.getByText(t('result.restartConfirm')).isVisible());
    await page.click('#restart-no');
    await H.expectScreen('result');
    await page.click('#restart'); await page.click('#restart-yes');
    await H.expectScreen('service');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('design-questionnaire.v2')));
    assert.deepEqual(saved.answers, {});
    assert.equal(saved.utm, undefined, 'no ad labels stored');
  }],
  ['result is shown without any contact data; copy needs a package', async (H, page) => {
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, updatedAt: new Date().toISOString(), lang: 'hy', screen: 'result',
      answers: { type: 'office', windows: 'yes', garage: 'two', pool: 'outdoor', terrace: 'roof', payment: 'custom' }
    })));
    await page.reload();
    await H.expectScreen('result');
    assert.ok(await page.locator('#copy').isDisabled(), 'no package yet');
    assert.equal(await page.locator('#fee').count(), 0, 'no price before a package is chosen');
    assert.equal(await page.locator('#design-included').count(), 0, 'no "included" list before a package is chosen');
    // windows +1, terrace +1; garage and pool are not asked for an office, so they do not count
    await pickPackage(page, 'architecture');
    await checkResultSimple(page, 7000);
    await page.click('#design-included summary');
    await pickPackage(page, 'concept');
    await checkResultSimple(page, 3800);
    assert.equal(await page.locator('#design-included li').count(), 5);
    assert.equal(await page.locator('#design-included li.is-bold').count(), 0);
    assert.ok(await page.getByText(t('incl.viz3d')).isVisible(), 'list stays open when the package changes');
    await pickPackage(page, 'full');
    await checkResultSimple(page, 7000);
    assert.equal(await page.textContent('.fee-note'), t('result.extraSpecialists'));
    assert.equal(await page.locator('#design-included li').count(), 10);
    await pickPackage(page, 'supervision');
    await checkResultSimple(page, 12000);
    assert.equal(await page.locator('#design-included li').count(), 13);
    assert.equal(await page.locator('#design-included li.is-bold').count(), 9);
    assert.equal(await page.textContent('.fee-note'), t('result.extraSpecialists'));
    await pickPackage(page, 'unknown');
    assert.equal(await page.textContent('#fee'), t('result.feeBetween').replace('{fee}', fmt(3000)).replace('{max}', fmt(15000)));
    assert.equal(await page.textContent('.fee-extra'), t('result.unknownNote'));
    assert.equal(await page.locator('#design-included').count(), 0, '"Դեռ չգիտեմ" hides the list');
    assert.equal(await page.locator('[data-package][aria-pressed="true"]').count(), 1);
    assert.equal(await page.locator('input').count(), 0, 'no input fields on the result screen');
    assert.ok(!(await page.textContent('main')).includes(t('result.giftTitle')), 'office gets no gift');
    assert.ok(!(await page.locator('#copy').isDisabled()));
  }],
  ['22: Առանձնատուն — gift, conditions or nothing; screen and copy agree in 3 languages × 6 package states', async (H, page) => {
    const want = { none: 'conditions', concept: 'none', architecture: 'gift', full: 'gift', supervision: 'gift', unknown: 'conditions' };
    for (const lang of ['hy', 'ru', 'en']) {
      await openResult(page, H, withoutPackage(READY));
      if (lang !== 'hy') await switchLang(page, LANG_LABEL[lang]);
      let r = await sameOnScreenAndCopy(page, lang, `${lang} none`);
      assert.equal(r.screen.gift, want.none);
      for (const pkg of ['concept', 'architecture', 'full', 'supervision', 'unknown']) {
        await pickPackage(page, pkg);
        r = await sameOnScreenAndCopy(page, lang, `${lang} ${pkg}`);
        assert.equal(r.screen.gift, want[pkg], `${lang} ${pkg}`);
      }
    }
    // "starting from": the rate note changes to noteFrom on the page and in the copy
    await openResult(page, H, { ...READY, pool: 'unknown' });
    const r = await sameOnScreenAndCopy(page, 'hy', 'hy from');
    assert.ok(r.screen.feeLines.includes(t('result.noteFrom')) && r.copy.includes(t('result.noteFrom')));
    assert.equal(r.screen.gift, 'gift');
  }],
  ['22: other building types — no gift on the page or in the copy, whatever the package', async (H, page) => {
    for (const type of ['shop', 'office', 'bizcenter', 'hotel', 'restaurant', 'other']) {
      await openResult(page, H, withoutPackage({ ...READY, type }));
      await sameOnScreenAndCopy(page, 'hy', `${type} none`);
      for (const pkg of ['architecture', 'supervision', 'unknown']) {
        await pickPackage(page, pkg);
        const r = await sameOnScreenAndCopy(page, 'hy', `${type} ${pkg}`);
        assert.equal(r.screen.gift, 'none', `${type} ${pkg}`);
      }
    }
  }],
  ['22: interior, also for a house — no gift; the two notes copied as shown', async (H, page) => {
    await openInterior(page, H, { spaceType: 'house', type: 'house', package: 'supervision' });
    let r = await sameOnScreenAndCopy(page, 'hy', 'interior none');
    assert.equal(r.screen.gift, 'none');
    assert.equal(await page.locator('.result > .fee-note').count(), 2, 'both notes on the page before a package');
    for (const lang of ['hy', 'ru', 'en']) {
      if (lang !== 'hy') await switchLang(page, LANG_LABEL[lang]);
      for (const pkg of ['i1', 'i2', 'i3', 'i4']) {
        await pickPackage(page, pkg);
        r = await sameOnScreenAndCopy(page, lang, `interior ${lang} ${pkg}`);
        assert.equal(r.screen.gift, 'none');
        assert.deepEqual(r.screen.feeLines.slice(1), [DICTS[lang]['i.result.revisions'], DICTS[lang]['i.result.final']]);
        assert.ok(r.copy.endsWith(r.screen.feeLines.join('\n')), `interior ${lang} ${pkg}`);
      }
    }
  }],
  ['22: back and changed choices leave nothing of the old result', async (H, page) => {
    await openResult(page, H, { ...READY, package: 'supervision' });
    let r = await sameOnScreenAndCopy(page, 'hy', 'supervision');
    assert.equal(r.screen.gift, 'gift'); assert.ok(r.copy.includes(t('result.extraSpecialists')));
    // package changes in place
    await pickPackage(page, 'concept');
    r = await sameOnScreenAndCopy(page, 'hy', 'concept');
    assert.equal(r.screen.gift, 'none');
    assert.ok(!r.copy.includes(t('result.extraSpecialists')) && !r.copy.includes(t('result.giftCopy')));
    await pickPackage(page, 'unknown');
    r = await sameOnScreenAndCopy(page, 'hy', 'unknown');
    assert.equal(r.screen.gift, 'conditions'); assert.ok(r.copy.includes(t('result.unknownNote')));
    await pickPackage(page, 'full');
    // back to payment and forward again: the same result
    await H.back(); await H.expectScreen('payment');
    await H.btn(t('q.payment.see')).click(); await H.expectScreen('result');
    r = await sameOnScreenAndCopy(page, 'hy', 'full after back');
    assert.equal(r.screen.gift, 'gift');
    // back to the type screen and change the type: the gift is gone from the page and the copy
    for (let i = 0; i < 30 && (await H.screen()) !== 'type'; i += 1) await H.back();
    await H.expectScreen('type');
    await H.tap('type.office');
    await H.expectScreen('land');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('design-questionnaire.v2'));
      localStorage.setItem('design-questionnaire.v2', JSON.stringify({ ...s, screen: 'result' }));
    });
    await page.reload(); await H.expectScreen('result');
    r = await sameOnScreenAndCopy(page, 'hy', 'office after type change');
    assert.equal(r.screen.gift, 'none');
    assert.ok(r.copy.includes(`${t('q.type.title')}\n${t('type.office')}`));
    assert.ok(!r.copy.includes(`${t('q.type.title')}\n${t('type.house')}`));
  }],
  ['23 A6: interior area at least 1 m² with two decimals; an older draft below 1 m² is asked again', async (H, page) => {
    await H.expectScreen('service');
    await H.tap('service.interior'); await H.expectScreen('spaceType');
    await H.tap('i.spaceType.apartment'); await H.expectScreen('purpose');
    await H.tap('i.purpose.residence'); await H.expectScreen('areaM2');
    const state = async () => ({
      error: (await page.locator('#area-error').isHidden()) ? '' : await page.textContent('#area-error'),
      disabled: await H.btn(t('nav.next')).isDisabled(),
      invalid: await page.getAttribute('#num', 'aria-invalid')
    });
    for (const bad of ['0', '0,99', '0.99', '0,5', 'abc', '1,001', '1;5', '100000,01']) {
      await H.type('#num', bad);
      assert.deepEqual(await state(), { error: t('i.areaM2.error'), disabled: true, invalid: 'true' }, bad);
      assert.equal((await stored(page)).answers.areaM2, null, `${bad} is not stored`);
    }
    for (const [text, value] of [['1', 1], ['1,01', 1.01], ['1.01', 1.01], ['1,00', 1], ['100 000', 100000]]) {
      await H.type('#num', text);
      assert.deepEqual(await state(), { error: '', disabled: false, invalid: 'false' }, text);
      assert.equal((await stored(page)).answers.areaM2, value, text);
    }
    await H.type('#num', '0,5');
    for (const lang of ['ru', 'en']) {
      await switchLang(page, LANG_LABEL[lang]);
      assert.equal(await page.textContent('#area-error'), DICTS[lang]['i.areaM2.error'], lang);
    }
    await switchLang(page, LANG_LABEL.hy);
    // a draft saved before the minimum: the result page asks for the area again, the old value is shown with the error
    await openInteriorAt(page, { areaM2: 0.5 });
    await H.expectScreen('areaM2');
    assert.equal(await page.inputValue('#num'), '0,5');
    assert.deepEqual(await state(), { error: t('i.areaM2.error'), disabled: true, invalid: 'true' });
    await H.type('#num', '1'); await H.next();
    await H.expectScreen('condition');
    // with 1 m² the formulas and the rounding are as before
    await openInteriorAt(page, { areaM2: 1, interiorPackage: 'i4' });
    await H.expectScreen('result');
    assert.equal(await page.textContent('#fee'), t('i.result.range').replace('{total}', fmt(30000)).replace('{totalMax}', fmt(50000)));
  }],
  ['23 A7: architecture total = building area × rate for every package, both edges, "from"; follows changes; none without an area', async (H, page) => {
    const totalOf = async () => (await page.locator('#fee-total').count()) ? page.textContent('#fee-total') : null;
    const rate = async () => ({ fee: Number(await page.getAttribute('#fee', 'data-fee')), max: Number(await page.getAttribute('#fee', 'data-max')) || null });
    for (const lang of ['hy', 'ru', 'en']) {
      const d = DICTS[lang];
      const tl = (k, v) => Object.entries(v).reduce((s, [a, b]) => s.split(`{${a}}`).join(b), d[k]);
      await openResult(page, H, withoutPackage({ ...READY, land: { value: 5000, flag: null } }));
      if (lang !== 'hy') await switchLang(page, LANG_LABEL[lang]);
      assert.equal(await totalOf(), null, 'no total before a package');
      for (const pkg of ['concept', 'architecture', 'full', 'supervision', 'unknown']) {
        await pickPackage(page, pkg);
        const r = await rate();
        const want = r.max ? tl('i.result.range', { total: fmt(220 * r.fee), totalMax: fmt(220 * r.max) }) : tl('i.result.total', { total: fmt(220 * r.fee) });
        assert.equal(await totalOf(), want, `${lang} ${pkg}`);
        await sameOnScreenAndCopy(page, lang, `${lang} ${pkg}`);
      }
    }
    // the example of the instruction: 120 m² × 7 000 AMD/m² = 840 000 AMD
    await openResult(page, H, { ...READY, area: { value: 120, flag: null } });
    assert.equal(await page.textContent('#fee'), t('result.fee').replace('{fee}', fmt(7000)));
    assert.equal(await totalOf(), t('i.result.total').replace('{total}', fmt(840000)));
    // "starting from" stays with the total
    await openResult(page, H, { ...READY, pool: 'unknown' });
    const from = await rate();
    assert.equal(await totalOf(), t('result.totalFrom').replace('{total}', fmt(220 * from.fee)));
    await sameOnScreenAndCopy(page, 'hy', 'from');
    // package change in place: the old amount is gone from the page and the copy
    await openResult(page, H, { ...READY, package: 'supervision' });
    const old = fmt(220 * (await rate()).fee);
    await pickPackage(page, 'concept');
    assert.ok(!(await page.textContent('main')).includes(old));
    assert.ok(!(await readCopy(page)).includes(old));
    // back to payment and forward again: the same total
    const shown = await totalOf();
    await H.back(); await H.expectScreen('payment');
    await H.btn(t('q.payment.see')).click(); await H.expectScreen('result');
    assert.equal(await totalOf(), shown);
    // the area changed to "I don't know": no total on the page or in the copy, the rate stays
    await openResult(page, H, { ...READY, area: { value: null, flag: 'unknown' } });
    assert.equal(await totalOf(), null);
    const copy = await readCopy(page);
    assert.ok(!copy.includes(t('i.result.total').split('{total}')[0]) && copy.includes(await page.textContent('#fee')));
  }],
  ['23 A9: after a copy the button says "copied" 2.5 s and the note under it stays 10 s; a new copy restarts; no note on failure', async (H, page) => {
    // the page clock is paused, so only clock.runFor moves the timers
    await page.clock.install();
    await openResult(page, H, READY);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const look = () => page.evaluate(() => {
      const note = document.querySelector('#copy-status');
      return { label: document.querySelector('#copy').textContent, note: note.textContent, visible: note.getBoundingClientRect().height > 0,
        under: document.querySelector('#copy').nextElementSibling === note, role: note.getAttribute('role'), fallback: !!document.querySelector('#copy-fallback') };
    });
    const until = async (check) => { for (let i = 0; i < 100; i += 1) { const s = await look(); if (check(s)) return s; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out: ' + JSON.stringify(await look())); };
    let s = await look();
    assert.deepEqual([s.note, s.visible, s.under, s.role], ['', false, true, 'status'], 'empty and takes no space before a copy');
    await page.click('#copy');
    s = await until((x) => x.label === t('reach.copied'));
    assert.deepEqual([s.note, s.visible, s.under], [t('reach.copiedNote'), true, true]);
    await page.clock.runFor(2400); assert.equal((await look()).label, t('reach.copied'), 'still copied at 2.4 s');
    await page.clock.runFor(200); s = await look();
    assert.deepEqual([s.label, s.note], [t('reach.copy'), t('reach.copiedNote')], 'button back at 2.6 s, note still shown');
    await page.clock.runFor(7300); assert.equal((await look()).note, t('reach.copiedNote'), 'still shown at 9.9 s');
    await page.clock.runFor(200); s = await look();
    assert.deepEqual([s.note, s.visible], ['', false], 'gone at 10.1 s');
    // a second copy at 6 s restarts both times
    await page.click('#copy'); await until((x) => x.note === t('reach.copiedNote'));
    await page.clock.runFor(6000);
    await page.click('#copy'); await until((x) => x.label === t('reach.copied'));
    await page.clock.runFor(2400); assert.equal((await look()).label, t('reach.copied'), 'label restarted');
    await page.clock.runFor(5000); assert.equal((await look()).note, t('reach.copiedNote'), 'note restarted: shown 13.4 s after the first copy');
    await page.clock.runFor(2700); assert.equal((await look()).note, '', 'gone 10.1 s after the second copy');
    // the chosen language
    for (const lang of ['ru', 'en']) {
      await switchLang(page, LANG_LABEL[lang]);
      await page.click('#copy'); s = await until((x) => x.label === DICTS[lang]['reach.copied']);
      assert.equal(s.note, DICTS[lang]['reach.copiedNote'], lang);
      await page.clock.runFor(10100);
    }
    await switchLang(page, LANG_LABEL.hy);
    // a success, then a failure: the success state is removed and the text is offered for copying by hand
    await page.click('#copy'); await until((x) => x.note === t('reach.copiedNote'));
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) } });
      document.execCommand = () => false;
    });
    await page.click('#copy');
    s = await until((x) => x.fallback);
    assert.deepEqual([s.label, s.note, s.visible], [t('reach.copy'), '', false]);
    assert.ok((await page.inputValue('#copy-fallback')).startsWith(`1. ${t('q.service.title')}`));
    await page.clock.runFor(11000);
    s = await look(); assert.deepEqual([s.label, s.note, s.fallback], [t('reach.copy'), '', true], 'no success shown later');
  }],
  ['23 A10: the Armenian email button says «Էլ․ հասցե»; Russian and English and the link unchanged', async (H, page) => {
    await openResult(page, H, READY);
    const email = () => page.evaluate(() => { const a = document.querySelector('[data-contact="email"]'); return { text: a.textContent, href: a.getAttribute('href') }; });
    const hy1 = await email();
    assert.equal(hy1.text, 'Էլ․ հասցե');
    assert.ok(hy1.href.startsWith('mailto:'));
    await switchLang(page, LANG_LABEL.ru); assert.deepEqual(await email(), { text: 'Эл. почта', href: hy1.href });
    await switchLang(page, LANG_LABEL.en); assert.deepEqual(await email(), { text: 'Email', href: hy1.href });
  }],
  // ---- loading with a 15 s limit and a retry (fix plan A11–A12) ----
  ['24 A11: first load 500 → message and retry in the saved language; the retry loads the page', async (H, page) => {
    await H.expectScreen('service');
    for (const [lang, file] of [['hy', 'questions.json'], ['ru', 'ru.json'], ['en', 'hy.json']]) {
      await page.evaluate((l) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), lang: l, screen: 'service', answers: {} })), lang);
      let fail = true;
      await page.route('**/content/**/' + file, (route) => (fail ? route.fulfill({ status: 500, body: 'error' }) : route.continue()));
      await page.route('**/content/' + file, (route) => (fail ? route.fulfill({ status: 500, body: 'error' }) : route.continue()));
      await page.reload();
      await page.waitForSelector('#load-error');
      const L = { hy: ['Չհաջողվեց բեռնել էջը։', 'Կրկին փորձել'], ru: ['Не удалось загрузить страницу.', 'Повторить'], en: ['The page couldn’t load.', 'Try again'] }[lang];
      assert.equal(await page.textContent('#load-error'), L[0], `${lang} ${file}`);
      assert.equal(await page.textContent('#load-retry'), L[1]);
      assert.equal(await page.getAttribute('html', 'lang'), lang);
      assert.ok(await page.evaluate(() => document.activeElement.id === 'load-retry'));
      // a second failure keeps the message; then the files load
      await page.click('#load-retry'); await page.waitForSelector('#load-error');
      fail = false;
      await page.click('#load-retry');
      await H.expectScreen('service');
      assert.equal(await page.getAttribute('html', 'lang'), lang);
      assert.equal(await page.locator('#load-error').count(), 0);
      await page.unroute('**/content/**/' + file); await page.unroute('**/content/' + file);
    }
  }],
  ['24 A11: no answer within 15 s → the retry message; nothing before 15 s', async (H, page) => {
    await H.expectScreen('service');
    // the clock stands still from here, so only runFor moves it, however slow the machine is
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    const held = [];
    await page.route('**/content/questions.json', (route) => { held.push(route); });
    await page.reload();
    await page.waitForSelector('.loading');
    await page.clock.runFor(14900);
    assert.equal(await page.locator('#load-error').count(), 0, 'still waiting at 14.9 s');
    await page.clock.runFor(200);
    await page.waitForSelector('#load-error');
    assert.equal(await page.textContent('#load-error'), 'Չհաջողվեց բեռնել էջը։');
    await page.unroute('**/content/questions.json');
    for (const r of held) await r.abort().catch(() => {});
    await page.click('#load-retry');
    await H.expectScreen('service');
  }],
  ['24 A12: a language file 500 or 15 s late keeps the language, its button and the answers; retry asks for that language', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    const look = () => page.evaluate(() => ({
      lang: document.documentElement.lang, active: document.querySelector('.lang-btn[aria-pressed="true"]').getAttribute('lang'),
      retry: document.querySelector('#lang-retry') ? document.querySelector('#lang-retry').textContent : null,
      value: document.querySelector('#num').value, title: document.querySelector('h1').textContent,
      saved: JSON.parse(localStorage.getItem('design-questionnaire.v2')).lang
    }));
    let fail = true;
    await page.route('**/content/i18n/en.json', (route) => (fail ? route.fulfill({ status: 500, body: 'error' }) : route.continue()));
    await page.locator('.lang-btn', { hasText: 'EN' }).click();
    await page.waitForSelector('#lang-retry');
    assert.deepEqual(await look(), { lang: 'hy', active: 'hy', retry: 'Կրկին փորձել', value: '800', title: t('q.land.title'), saved: 'hy' });
    assert.ok(await page.evaluate(() => document.activeElement.id === 'lang-retry'));
    assert.equal(await page.locator('[role="alert"], .load-error').count(), 0, 'only the retry button, no message');
    // the retry fails again, then works and asks for English, not another language
    await page.click('#lang-retry'); await page.waitForTimeout(200); assert.equal((await look()).retry, 'Կրկին փորձել');
    fail = false;
    await page.click('#lang-retry');
    await page.waitForSelector('html[lang="en"]');
    assert.deepEqual(await look(), { lang: 'en', active: 'en', retry: null, value: '800', title: en['q.land.title'], saved: 'en' });
    // in Russian, 15 s without an answer for English: the retry in Russian; the current language again removes it
    await switchLang(page, 'РУ');
    // the clock stands still from here, so only runFor moves it, however slow the machine is
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);
    const held = [];
    await page.route('**/content/i18n/en.json', (route) => { held.push(route); });
    await page.reload();
    await H.expectScreen('land');
    assert.equal((await look()).lang, 'ru');
    await page.locator('.lang-btn', { hasText: 'EN' }).click();
    await page.clock.runFor(14900);
    assert.equal((await look()).retry, null, 'still waiting at 14.9 s');
    await page.clock.runFor(200);
    await page.waitForSelector('#lang-retry');
    assert.deepEqual(await look(), { lang: 'ru', active: 'ru', retry: 'Повторить', value: '800', title: ru['q.land.title'], saved: 'ru' });
    await page.locator('.lang-btn', { hasText: 'РУ' }).click();
    await page.waitForFunction(() => !document.querySelector('#lang-retry'));
    assert.equal((await look()).lang, 'ru');
    await page.unroute('**/content/i18n/en.json');
    for (const r of held) await r.abort().catch(() => {});
  }],
  ['24 A12: fast switching — a late answer for an older choice never replaces the newer language', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '650');
    const held = [];
    await page.route('**/content/i18n/ru.json', (route) => { held.push(route); });
    await page.locator('.lang-btn', { hasText: 'РУ' }).click();
    for (let i = 0; i < 50 && !held.length; i += 1) await page.waitForTimeout(20);
    await switchLang(page, 'EN');                        // English arrives first
    assert.equal(await page.textContent('h1'), en['q.land.title']);
    await held.shift().continue();                       // then the old Russian answer
    await page.waitForTimeout(400);
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    assert.equal(await page.textContent('h1'), en['q.land.title']);
    assert.equal(await page.getAttribute('.lang-btn[aria-pressed="true"]', 'lang'), 'en');
    // Russian late again, then back to the current language before it arrives: stays English
    await page.unroute('**/content/i18n/ru.json');
    await page.route('**/content/i18n/ru.json', (route) => { held.push(route); });
    await page.reload(); await H.expectScreen('land');
    await page.locator('.lang-btn', { hasText: 'РУ' }).click();
    for (let i = 0; i < 50 && !held.length; i += 1) await page.waitForTimeout(20);
    await page.locator('.lang-btn', { hasText: 'EN' }).click();
    await held.shift().continue();
    await page.waitForTimeout(400);
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    // RU → EN → HY quickly, all answering: the last choice wins and the answer is kept
    await page.unroute('**/content/i18n/ru.json');
    for (const l of ['РУ', 'EN', 'ՀՅ', 'РУ']) await page.locator('.lang-btn', { hasText: l }).click();
    await page.waitForSelector('html[lang="ru"]');
    await page.waitForTimeout(300);
    assert.equal(await page.getAttribute('html', 'lang'), 'ru');
    assert.equal(await page.inputValue('#num'), '650');
    assert.equal((await stored(page)).lang, 'ru');
  }],
  ['screen 1: Առանձնատուն is the highlighted option, no summer house', async (H, page) => {
    await H.expectScreen('service'); await H.tap('service.architecture');
    await H.expectScreen('type');
    const first = page.locator('.option').first();
    assert.equal(await first.locator('.option-label').textContent(), t('type.house'));
    assert.match(await first.getAttribute('class'), /option-accent/);
    assert.equal(await first.locator('.option-note').textContent(), t('gift.note'));
    assert.equal(await page.locator('.option-accent').count(), 1);
    assert.equal(await page.locator('.option').count(), 7);
  }],
  ['reload keeps answers and screen; type switch keeps per-type rooms', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    await page.reload();
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800');
    await H.back(); await H.expectScreen('type');
    assert.equal(await page.getAttribute(`.option[aria-pressed="true"] .option-label`, 'class'), 'option-label');
    await H.back(); await H.expectScreen('service');
    assert.equal(await page.textContent('.option[aria-pressed="true"] .option-label'), t('service.architecture'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('design-questionnaire.v2')));
    assert.equal(saved.utm, undefined, 'link labels are not stored');
  }],
  ['keyboard: Enter submits a number screen', async (H, page) => {
    await start(H, page, 'type.office');
    await H.expectScreen('land');
    await page.focus('#num'); await page.keyboard.type('500'); await page.keyboard.press('Enter');
    await H.expectScreen('start');
  }]
];

const server = await startStatic(PORT);
const browser = await chromium.launch({ chromiumSandbox: true, executablePath: process.env.E2E_CHROMIUM || undefined });
let failed = 0;
for (const [name, fn] of scenarios) if (!(await run(browser, name, fn))) failed += 1;
await browser.close();
server.close();
console.log(failed ? `\n${failed} scenario(s) failed` : '\nall scenarios passed');
process.exit(failed ? 1 : 0);
