// Browser walkthrough of the questionnaire paths at 390 × 844 (or 1280 × 800 with --desktop).
// Needs Playwright with Chromium installed (not a project dependency).
// Run: node tests/e2e/questionnaire.e2e.mjs [--desktop] [--shots <dir>]
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startStatic } from '../serve.mjs';
import { startMock } from '../mock-apps-script.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const hy = JSON.parse(readFileSync(new URL('../../content/i18n/hy.json', import.meta.url), 'utf8'));
const t = (k) => { if (!(k in hy)) throw new Error('missing key ' + k); return hy[k]; };
// --desktop runs every scenario at 1280 × 800 instead of a 390 × 844 phone
const DESKTOP = process.argv.includes('--desktop');
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = 8765;
// Made-up interior estimates for these tests only (area × 1000 / 2000 / 3000–4000 / 5000–6000).
// The real rates are private and never in this repository.
const FAKE_INTERIOR_GS = `function quoteInterior_(d) {
  var a = Number(String(d.areaM2).replace(',', '.'));
  if (!(a > 0)) return { ok: false, error: 'areaM2' };
  var r = { i1: [1000], i2: [2000], i3: [3000, 4000], i4: [5000, 6000] }[d.package];
  if (!r) return { ok: false, error: 'package' };
  return { ok: true, total: Math.round(a * r[0]) + FAKE_BUMP, totalMax: r[1] ? Math.round(a * r[1]) + FAKE_BUMP : null, currency: 'AMD', pricingVersion: 'fake' };
}
var FAKE_BUMP = 0;
// checks the price like the real file, then "emails" the request as JSON
function submitInterior_(d) {
  if (d.website) return { ok: false, error: 'invalid' };
  var q = quoteInterior_(d);
  if (!q.ok || contactProblem_(d)) return { ok: false, error: 'invalid' };
  if (q.total !== d.total || q.totalMax !== d.totalMax || q.pricingVersion !== d.pricingVersion) {
    return { ok: false, error: 'priceChanged', total: q.total, totalMax: q.totalMax, currency: 'AMD', pricingVersion: q.pricingVersion };
  }
  MailApp.sendEmail({ to: 'test', subject: 'TEST interior', body: JSON.stringify(d) });
  return { ok: true, id: makeId_(new Date()) };
}`;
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
  assert.ok(await page.locator('#send').isDisabled(), 'send needs a package');
  assert.equal(await page.textContent('#fee-box'), t('result.package.hint'));
  await pickPackage(page, pkg);
  const expected = max
    ? t('result.feeBetween').replace('{fee}', fmt(fee)).replace('{max}', fmt(max))
    : (from ? t('result.feeFrom') : t('result.fee')).replace('{fee}', fmt(fee));
  assert.equal(await page.textContent('#fee'), expected);
  assert.ok(!(await page.locator('#send').isDisabled()));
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
    // never reach the real Apps Script from tests (it would email the owner)
    await page.route(/script\.google(usercontent)?\.com/, (route) => { errors.push('real Apps Script contacted'); return route.abort(); });
    // point the site at the local mock Apps Script (another port = cross-origin, like Google)
    await page.route('**/js/config.js', async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(/endpoint: '[^']*'/, `endpoint: '${MOCK.endpoint}'`)
        .replace(/phones: \[[^\]]*\]/, `phones: ['+374 77 111111', '+374 99 222222']`);
      await route.fulfill({ response: res, body });
    });
    MOCK.env.mailFails = false; MOCK.env.networkDown = false; MOCK.env.delayMs = 0; MOCK.env.mails.length = 0;
    MOCK.env.quoteFails = false; MOCK.env.delayFor = null; MOCK.env.quotes = 0; MOCK.gs.FAKE_BUMP = 0;
    await page.goto(BASE + '?utm_source=instagram&utm_campaign=test&utm_content=post1');
    await fn(H, page, log);
    assert.deepEqual(errors, []);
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
    v: 1, lang: 'hy', screen: 'result', answers: a, utm: { utm_source: 'instagram', utm_campaign: 'test', utm_content: 'post1' }
  })), answers);
  await page.reload();
  await H.expectScreen('result');
  await page.click('#send');
  await H.expectScreen('contact');
}

const INTERIOR = {
  service: 'interior', spaceType: 'apartment', 'purpose@home': 'residence', areaM2: 70.5, condition: 'partial', 'occupants@people': { value: 3, flag: null },
  layout: 'keep', constraints: ['none'], retained: 'nothing', 'functions@home': ['none'],
  'systems@home': ['unknown'], style: ['loft'], interiorPriorities: ['comfort'], fitoutBudget: { value: null, currency: 'AMD', flag: 'undecided' },
  deadline: 'none', interiorPayment: 'half'
};

async function openInterior(page, H, extra = {}) {
  await page.evaluate((a) => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
    v: 1, lang: 'hy', screen: 'result', answers: a, utm: {}
  })), { ...INTERIOR, ...extra });
  await page.reload();
  await H.expectScreen('result');
}

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('design-questionnaire.v2')));

const ru = JSON.parse(readFileSync(new URL('../../content/i18n/ru.json', import.meta.url), 'utf8'));
const en = JSON.parse(readFileSync(new URL('../../content/i18n/en.json', import.meta.url), 'utf8'));
const LANG_CODE = { 'ՀՅ': 'hy', 'РУ': 'ru', 'EN': 'en' };
const switchLang = async (page, label) => {
  await page.locator('.lang-btn', { hasText: label }).click();
  await page.waitForSelector(`html[lang="${LANG_CODE[label]}"]`);
};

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
    assert.equal(MOCK.env.mails.length, 0, 'nothing sent');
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
      v: 1, lang: 'hy', screen: 'land', answers: { type: 'house', land: { value: 700, flag: null } }, utm: {}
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
    assert.ok(await page.locator('#send').isDisabled(), 'no package yet');
    assert.equal(await page.locator('[data-package]').count(), 4);
    assert.deepEqual(await page.$$eval('[data-package] .option-label', (els) => els.map((e) => e.textContent)),
      ['i1', 'i2', 'i3', 'i4'].map((p) => t('i.pkg.' + p)));
    assert.equal(MOCK.env.quotes, 0, 'no quote before a package is chosen');
    await page.click('[data-package="i2"]');
    await page.waitForSelector('#fee');
    assert.equal(await page.textContent('#fee'), t('i.result.total').replace('{total}', fmt(141000)));
    assert.ok(!(await page.locator('#send').isDisabled()));
    await page.click('#interior-included summary');
    assert.deepEqual(await page.$$eval('#interior-included li', (els) => els.map((e) => e.textContent)),
      ['consultation', 'measurements', 'zoning', 'furnishing', 'modeling', 'rendering', 'electrical'].map((k) => t('i.inc.' + k)));
    await page.click('[data-package="i4"]');
    await page.waitForSelector('#fee[data-total="352500"]');
    assert.equal(await page.textContent('#fee'), t('i.result.range').replace('{total}', fmt(352500)).replace('{totalMax}', fmt(423000)));
    assert.equal(await page.locator('#interior-included li').count(), 9, 'list stays open and follows the package');
    const body = await page.textContent('main');
    assert.ok(body.includes(t('i.result.revisions')) && body.includes(t('i.result.final')));
    assert.ok(body.includes(t('i.result.area').replace('{area}', '70,5')));
    assert.ok(body.includes(t('i.result.package').replace('{package}', t('i.pkg.i4'))));
    assert.ok(body.includes(t('result.payment').replace('{payment}', t('q.payment.half.short'))));
    assert.ok(!body.includes('դրամ/մ²') && !body.includes(t('result.giftTitle')) && !body.includes(t('result.package.hint')));
    await switchLang(page, 'EN');
    await page.waitForSelector('#fee');
    assert.equal(await page.textContent('#fee'), en['i.result.range'].replace('{total}', fmt(352500)).replace('{totalMax}', fmt(423000)));
    await switchLang(page, 'ՀՅ');
    const s = await stored(page);
    assert.equal(s.answers.interiorPackage, 'i4');
    assert.equal(JSON.stringify(s).includes('352500'), false, 'the price is not saved');
  }],
  ['interior result: loading, error, retry, stale answers ignored', async (H, page) => {
    MOCK.env.quoteFails = true;
    await openInterior(page, H);
    await page.click('[data-package="i1"]');
    await page.waitForSelector('#quote-error');
    assert.equal(await page.textContent('#quote-error'), t('i.result.error'));
    assert.ok(await page.locator('#send').isDisabled(), 'no sending after an error');
    MOCK.env.quoteFails = false;
    MOCK.env.delayFor = (b) => (b && b.action === 'quote' ? 600 : 0);
    await page.click('#retry');
    assert.ok(await page.locator('#quote-loading').isVisible());
    assert.ok(await page.locator('#send').isDisabled(), 'no sending while loading');
    await page.waitForSelector('#fee');
    assert.ok(!(await page.locator('#send').isDisabled()));
    // a slow answer for i1 arrives after the quick one for i2: i2 stays
    MOCK.env.delayFor = (b) => (b && b.package === 'i3' ? 1200 : 100);
    await page.click('[data-package="i3"]');
    await page.click('[data-package="i2"]');
    await page.waitForSelector('#fee[data-total="141000"]');
    const asked = MOCK.env.quotes;
    // record every price the page shows while the slow answer arrives
    await page.evaluate(() => {
      window.__shown = [];
      new MutationObserver(() => { const f = document.querySelector('#fee'); window.__shown.push(f ? f.dataset.total : null); })
        .observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await page.waitForTimeout(1400);
    assert.equal(await page.getAttribute('#fee', 'data-total'), '141000');
    assert.deepEqual(await page.evaluate(() => window.__shown), [], 'the late answer changes nothing on the page');
    assert.equal(MOCK.env.quotes, asked, 'and causes no new request');
    assert.equal(await page.getAttribute('[data-package="i2"]', 'aria-pressed'), 'true');
  }],
  ['interior result: change area and payment, reload asks again, contact needs a fresh quote', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i1' });
    await page.waitForSelector('#fee[data-total="70500"]');
    await page.click('#change-area'); await H.expectScreen('areaM2');
    assert.equal(await page.inputValue('#num'), '70,5');
    await H.type('#num', '80,25'); await H.next();
    await H.expectScreen('result');
    await page.waitForSelector('#fee[data-total="80250"]');
    await page.click('#change-payment'); await H.expectScreen('interiorPayment');
    await H.tap('q.payment.custom'); await H.btn(t('q.payment.see')).click();
    await H.expectScreen('result');
    assert.ok((await page.textContent('main')).includes(t('result.payment').replace('{payment}', t('q.payment.custom'))));
    await page.waitForSelector('#fee');
    const before = MOCK.env.quotes;
    await page.reload(); await H.expectScreen('result');
    await page.waitForSelector('#fee[data-total="80250"]');
    assert.equal(MOCK.env.quotes, before + 1, 'recalculated after reload');
    await page.click('#send'); await H.expectScreen('contact');
    assert.equal(await page.textContent('h1'), t('contact.title'));
    assert.equal(MOCK.env.mails.length, 0);
    await page.reload(); await H.expectScreen('result');
    await page.waitForSelector('#fee');
    await page.click('#send'); await H.expectScreen('contact');
    await H.back(); await H.expectScreen('result');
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
  ['interior request: contact, one request on double click, confirmation with its number', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i3', 'occupants@people:extra': '5 տարեկան', 'spaceType:text': 'stale', 'purpose@office': 'coworking' });
    await page.waitForSelector('#fee');
    await page.click('#send'); await H.expectScreen('contact');
    assert.equal(await page.textContent('h1'), t('contact.title'));
    await page.getByRole('button', { name: t('contact.method.whatsapp'), exact: true }).click();
    await page.fill('#phone', '77 12');
    await page.click('#submit');
    assert.ok(await page.getByText(t('contact.errPhone')).isVisible());
    assert.equal(MOCK.env.mails.length, 0);
    await page.fill('#phone', '77 000000');
    MOCK.env.delayMs = 400;
    await page.click('#submit');
    await page.click('#submit', { force: true, timeout: 1000 }).catch(() => {});
    await H.expectScreen('confirm');
    assert.equal(MOCK.env.mails.length, 1, 'one request');
    const id = (await page.textContent('#request-id')).split('՝ ')[1];
    assert.match(id, /^\d{8}-\d{4}-[A-Z2-9]{4}$/);
    assert.ok(!(await page.textContent('main')).includes(t('gift.note')), 'no gift');
    const d = JSON.parse(MOCK.env.mails[0].body);
    assert.deepEqual(Object.keys(d).sort(), ['action', 'answers', 'areaM2', 'contact', 'device', 'lang', 'method', 'package', 'payment',
      'pricingVersion', 'service', 'total', 'totalMax', 'utm', 'website'].sort());
    assert.deepEqual([d.action, d.service, d.areaM2, d.package, d.payment, d.total, d.totalMax, d.method, d.contact],
      ['submit', 'interior', '70.5', 'i3', 'half', 211500, 282000, 'whatsapp', '+374 77000000']);
    assert.deepEqual(Object.keys(d.answers).filter((k) => !/Text$|children|Notes$/.test(k)),
      ['spaceType', 'purpose', 'condition', 'occupants', 'visitors', 'layout', 'constraints', 'retained', 'functions', 'systems', 'style',
        'priorities', 'fitoutBudget', 'deadline'], 'every answer but the area');
    assert.equal(d.answers.areaM2, undefined, 'area stored once');
    assert.equal(d.answers.spaceTypeText, null, 'stale text dropped');
    assert.equal(d.answers.children, '5 տարեկան');
    assert.equal(d.answers.purpose, 'residence', 'the apartment’s purpose, not the office one');
    assert.deepEqual([d.answers.occupants, d.answers.visitors], [{ value: 3, flag: null }, null], 'no visitors for an apartment');
    assert.deepEqual([d.answers.functions, d.answers.systems], [['none'], ['unknown']]);
    assert.equal(d.answers.zones, undefined, 'no rooms question');
    assert.deepEqual(d.utm, { utm_source: 'instagram', utm_campaign: 'test', utm_content: 'post1' });
    assert.deepEqual((await stored(page)).answers, {}, 'answers cleared');
    await page.reload(); await H.expectScreen('confirm');
    await page.click('#new-request'); await H.expectScreen('service');
  }],
  ['interior request: send failure keeps everything, retry works', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i1', contact: { method: 'email', email: 'client@example.com' } });
    await page.waitForSelector('#fee');
    await page.click('#send'); await H.expectScreen('contact');
    assert.equal(await page.inputValue('#email'), 'client@example.com');
    MOCK.env.mailFails = true;
    await page.click('#submit');
    await page.waitForSelector('#send-error');
    assert.equal(await page.textContent('#send-error'), t('contact.failed'));
    assert.equal((await stored(page)).answers.interiorPackage, 'i1', 'answers kept');
    MOCK.env.mailFails = false;
    await page.click('#retry');
    await H.expectScreen('confirm');
    assert.equal(MOCK.env.mails.length, 1);
  }],
  ['interior request: a changed price is shown and sent only after confirmation', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i2' });
    await page.waitForSelector('#fee[data-total="141000"]');
    await page.click('#send'); await H.expectScreen('contact');
    MOCK.gs.FAKE_BUMP = 500;
    await page.getByRole('button', { name: t('contact.method.call'), exact: true }).click();
    await page.fill('#phone', '99 000000');
    await page.click('#submit');
    await page.waitForSelector('#revised');
    assert.equal(await page.textContent('#revised-fee'), t('i.result.total').replace('{total}', fmt(141500)));
    assert.equal(await page.locator('#submit').count(), 0, 'no plain send while a new price waits');
    assert.equal(MOCK.env.mails.length, 0, 'nothing sent at the new price yet');
    await page.click('#confirm-revised');
    await H.expectScreen('confirm');
    assert.equal(MOCK.env.mails.length, 1);
    assert.equal(JSON.parse(MOCK.env.mails[0].body).total, 141500);
  }],
  ['interior request in Russian: the confirmation follows the language', async (H, page) => {
    await openInterior(page, H, { interiorPackage: 'i1' });
    await switchLang(page, 'РУ');
    await page.waitForSelector('#fee');
    await page.click('#send'); await H.expectScreen('contact');
    assert.equal(await page.textContent('h1'), ru['contact.title']);
    await page.getByRole('button', { name: ru['contact.method.telegram'], exact: true }).click();
    await page.fill('#phone', '77 000000');
    await page.click('#submit');
    await H.expectScreen('confirm');
    assert.equal(await page.textContent('h1'), ru['confirm.title']);
    assert.ok((await page.textContent('#request-id')).startsWith(ru['confirm.requestId'].split('{id}')[0]));
    assert.equal(JSON.parse(MOCK.env.mails[0].body).lang, 'ru');
  }],
  ['interior session with architecture answers never shows architecture prices', async (H, page) => {
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, lang: 'hy', screen: 'result', answers: { service: 'interior', type: 'house', package: 'architecture', payment: 'half' }, utm: {}
    })));
    await page.reload();
    // the interior questions are not answered: the first one is asked, no result page
    await H.expectScreen('spaceType');
    const body = await page.textContent('main');
    assert.ok(!body.includes('դրամ/մ²') && !body.includes(t('result.giftTitle')));
    assert.equal(await page.locator('[data-package="architecture"]').count(), 0);
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('design-questionnaire.v2')); s.screen = 'contact'; localStorage.setItem('design-questionnaire.v2', JSON.stringify(s)); });
    await page.reload();
    await H.expectScreen('spaceType');
    assert.equal(MOCK.env.mails.length, 0);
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
  ['RU/EN result, contact and confirmation; email stays Armenian', async (H, page) => {
    await openResult(page, H, READY);
    await H.back(); await H.expectScreen('result');
    await switchLang(page, 'EN');
    await H.expectScreen('result');
    assert.equal(await page.textContent('h1'), en['result.package.title']);
    assert.equal(await page.textContent('#fee'), en['result.fee'].replace('{fee}', '7\u00A0000'));
    assert.ok((await page.textContent('main')).includes(en['result.giftTitle']), 'gift line in EN');
    await page.click('#send'); await H.expectScreen('contact');
    await page.getByRole('button', { name: en['contact.method.email'], exact: true }).click();
    await page.fill('#email', 'client@mail.com');
    await switchLang(page, 'РУ');
    await H.expectScreen('contact');
    assert.equal(await page.textContent('h1'), ru['contact.title']);
    assert.equal(await page.inputValue('#email'), 'client@mail.com', 'contact value kept on switch');
    await page.click('#submit');
    await H.expectScreen('confirm');
    assert.equal(await page.textContent('h1'), ru['confirm.title']);
    assert.ok(await page.getByText(ru['gift.note']).isVisible());
    const mail = MOCK.env.mails[0];
    assert.equal(mail.subject, 'Նոր հայտ · Առանձնատուն · 7 000 դրամ/մ² · Էլ․ փոստ');
    assert.ok(mail.body.includes('Ինտերֆեյսի լեզու: РУ'));
    assert.ok(mail.body.includes('Շինարարության մեկնարկ: Առաջիկա 6 ամսում'), 'answers in Armenian');
    assert.ok(mail.body.includes('Ինչ է պետք: Ճարտարապետական նախագիծ'));
    assert.ok(mail.body.includes('Ամենակարևորը: Լույս և տեսարաններ'));
  }],
  ['contact: WhatsApp, phone validation, send, confirmation', async (H, page) => {
    await openResult(page, H, READY);
    // no name field, no pre-filled method
    assert.equal(await page.locator('input[autocomplete="name"], input[name="name"]').count(), 0);
    assert.ok(await page.locator('#submit').isDisabled());
    await page.getByRole('button', { name: t('contact.method.whatsapp'), exact: true }).click();
    assert.equal(await page.inputValue('#code'), '+374');
    assert.equal(await page.locator('#email').count(), 0, 'exactly one field');
    await page.fill('#phone', '77 1234');
    await page.click('#submit');
    assert.ok(await page.getByText(t('contact.errPhone')).isVisible());
    assert.equal(await page.textContent('#submit'), t('contact.send'), 'button text never changes');
    assert.equal(MOCK.env.mails.length, 0);
    await page.fill('#phone', '77 123456');
    assert.ok(!(await page.getByText(t('contact.errPhone')).isVisible()), 'error clears when valid');
    await page.click('#submit');
    await H.expectScreen('confirm');
    assert.equal(await page.textContent('h1'), t('confirm.title'));
    assert.ok(await page.getByText(t('gift.note')).isVisible(), 'house: gift line on confirmation');
    assert.equal(MOCK.env.mails.length, 1);
    const mail = MOCK.env.mails[0];
    assert.equal(mail.subject, 'Նոր հայտ · Առանձնատուն · 7 000 դրամ/մ² · WhatsApp');
    assert.ok(mail.body.includes('Կապի միջոց: WhatsApp · +374 77123456'));
    assert.ok(mail.body.includes('utm_source=instagram, utm_campaign=test, utm_content=post1'));
    assert.ok(mail.body.includes('Ինտերֆեյսի լեզու: ՀՅ'));
    const s = await stored(page);
    assert.deepEqual(s.answers, {}, 'answers cleared after success');
    // reload stays on confirmation; new request starts over
    await page.reload(); await H.expectScreen('confirm');
    await page.click('#new-request'); await H.expectScreen('service');
  }],
  ['contact: email for a shop, country code editable for phone', async (H, page) => {
    await openResult(page, H, { ...READY, type: 'shop', 'rooms@shop': {}, 'typeA@shop': 'հագուստ' });
    assert.equal(await page.locator('#call-us').count(), 0, 'own numbers only with "Զանգ"');
    await page.getByRole('button', { name: t('contact.method.viber'), exact: true }).click();
    await page.fill('#code', '+7'); await page.fill('#phone', '916 123 45 67');
    await page.getByRole('button', { name: t('contact.method.email'), exact: true }).click();
    assert.equal(await page.locator('#phone').count(), 0, 'switching method shows only the email field');
    await page.fill('#email', 'client@mail');
    await page.click('#submit');
    assert.ok(await page.getByText(t('contact.errEmail')).isVisible());
    await page.fill('#email', 'client@mail.ru');
    await page.click('#submit');
    await H.expectScreen('confirm');
    assert.ok(!(await page.textContent('main')).includes(t('gift.note')), 'shop: no gift');
    // windows +1; the garage answer left from Առանձնատուն does not count for a shop
    assert.equal(MOCK.env.mails[0].subject, 'Նոր հայտ · Խանութ · 6 000 դրամ/մ² · Էլ․ փոստ');
    assert.ok(MOCK.env.mails[0].body.includes('Ավտոտնակ: բաց թողնված'));
    assert.ok(MOCK.env.mails[0].body.includes('Նվերի իրավունք: Ոչ'));
    await page.click('#home'); await H.expectScreen('service');
  }],
  ['send failure shows the error, keeps answers, retry works', async (H, page) => {
    await openResult(page, H, READY);
    MOCK.env.mailFails = true;
    await page.getByRole('button', { name: t('contact.method.call'), exact: true }).click();
    assert.equal(await page.textContent('#call-us'), t('contact.callUs') + ' +374 77 111111, +374 99 222222');
    assert.deepEqual(await page.$$eval('#call-us a', (as) => as.map((a) => a.getAttribute('href'))), ['tel:+37477111111', 'tel:+37499222222']);
    await page.fill('#phone', '091234567');
    await page.click('#submit');
    await page.waitForSelector('#send-error');
    assert.equal(await page.textContent('#send-error'), t('contact.failed'));
    assert.equal(await page.textContent('#retry'), t('contact.retry'));
    assert.equal(await page.getAttribute('[data-screen]', 'data-screen'), 'contact');
    const s = await stored(page);
    assert.equal(s.answers.type, 'house'); assert.equal(s.answers.contact.phone, '091234567');
    // network down too
    MOCK.env.mailFails = false; MOCK.env.networkDown = true;
    await page.click('#retry');
    await page.waitForSelector('#retry:not([disabled])');
    assert.ok(await page.locator('#send-error').isVisible());
    MOCK.env.networkDown = false;
    await page.click('#retry');
    await H.expectScreen('confirm');
    assert.equal(MOCK.env.mails.length, 1);
    assert.ok(MOCK.env.mails[0].body.includes('Զանգ · +374 91234567'));
  }],
  ['contact "Հետ" returns to the result with everything kept', async (H, page) => {
    await openResult(page, H, READY);
    await page.getByRole('button', { name: t('contact.method.telegram'), exact: true }).click();
    await page.fill('#phone', '55 555555');
    await H.back(); await H.expectScreen('result');
    await page.click('#send'); await H.expectScreen('contact');
    assert.equal(await page.inputValue('#phone'), '55 555555');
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
    // "Դեռ չգիտեմ" hides only "Ի՞նչ է ներառում սակագինը"; the gift block stays
    await pickPackage(page, 'unknown');
    assert.equal(await page.locator('#tariff-included').count(), 0);
    assert.ok(await page.getByText(t('result.giftTitle')).isVisible());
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
    assert.ok(saved.utm, 'UTM kept after restart');
  }],
  ['result is shown before any contact data; send button leads to contact', async (H, page) => {
    await page.evaluate(() => localStorage.setItem('design-questionnaire.v2', JSON.stringify({
      v: 1, lang: 'hy', screen: 'result',
      answers: { type: 'office', windows: 'yes', garage: 'two', pool: 'outdoor', terrace: 'roof', payment: 'custom' }
    })));
    await page.reload();
    await H.expectScreen('result');
    assert.ok(await page.locator('#send').isDisabled(), 'no package yet');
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
    assert.equal(await page.textContent('.fee-extra'), t('result.extraSpecialists'));
    assert.equal(await page.locator('#design-included li').count(), 10);
    await pickPackage(page, 'supervision');
    await checkResultSimple(page, 12000);
    assert.equal(await page.locator('#design-included li').count(), 13);
    assert.equal(await page.locator('#design-included li.is-bold').count(), 9);
    assert.equal(await page.textContent('.fee-extra'), t('result.extraSpecialists'));
    await pickPackage(page, 'unknown');
    assert.equal(await page.textContent('#fee'), t('result.feeBetween').replace('{fee}', fmt(3000)).replace('{max}', fmt(15000)));
    assert.equal(await page.textContent('.fee-extra'), t('result.unknownNote'));
    assert.equal(await page.locator('#design-included').count(), 0, '"Դեռ չգիտեմ" hides the list');
    assert.equal(await page.locator('[data-package][aria-pressed="true"]').count(), 1);
    assert.equal(await page.locator('input').count(), 0, 'no input fields on the result screen');
    assert.ok(!(await page.textContent('main')).includes(t('result.giftTitle')), 'office gets no gift');
    await page.click('#send');
    await H.expectScreen('contact');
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
    assert.deepEqual(saved.utm, { utm_source: 'instagram', utm_campaign: 'test', utm_content: 'post1' });
  }],
  ['keyboard: Enter submits a number screen', async (H, page) => {
    await start(H, page, 'type.office');
    await H.expectScreen('land');
    await page.focus('#num'); await page.keyboard.type('500'); await page.keyboard.press('Enter');
    await H.expectScreen('start');
  }]
];

const server = await startStatic(PORT);
const MOCK = await startMock(8792, { extraGs: [{ name: 'Interior.gs (test stand-in)', code: FAKE_INTERIOR_GS }] });
const browser = await chromium.launch();
let failed = 0;
for (const [name, fn] of scenarios) if (!(await run(browser, name, fn))) failed += 1;
await browser.close();
server.close();
MOCK.server.close();
assert.equal(MOCK.env.preflights, 0, 'no CORS preflight was sent');
console.log(failed ? `\n${failed} scenario(s) failed` : '\nall scenarios passed');
process.exit(failed ? 1 : 0);
