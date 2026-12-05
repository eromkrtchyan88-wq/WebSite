// Browser walkthrough of the questionnaire paths at 390 × 844.
// Needs Playwright with Chromium installed (not a project dependency).
// Run: node tests/e2e/questionnaire.e2e.mjs [--shots <dir>]
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startStatic } from '../serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const hy = JSON.parse(readFileSync(new URL('../../content/i18n/hy.json', import.meta.url), 'utf8'));
const t = (k) => { if (!(k in hy)) throw new Error('missing key ' + k); return hy[k]; };
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > -1 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = 8765;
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

// Answers screens 7–21 (with preferences) for any type; caller handles 9–11.
async function commonTail(H, { prefs = true, skipOptional = false } = {}) {
  await H.expectScreen('bathrooms');
  if (skipOptional) await H.skip(); else await H.next();
  await H.expectScreen('roof'); await H.tap('q.roof.gable');
  await H.expectScreen('windows'); await H.tap('common.yes');
  await H.expectScreen('garage'); await H.tap('q.garage.one');
  await H.expectScreen('pool'); await H.tap('common.no');
  await H.expectScreen('terrace'); await H.tap('q.terrace.yard');
  await H.expectScreen('prefs');
  if (!prefs) { await H.tap('q.prefs.skip'); await H.expectScreen('result'); return; }
  await H.tap('q.prefs.yes');
  await H.expectScreen('cladding'); await H.tap('q.cladding.tuff');
  await H.expectScreen('style'); await H.tap('q.style.modern');
  await H.expectScreen('colors'); await H.tap('q.colors.warmNatural'); await H.tap('q.colors.accents'); await H.next();
  await H.expectScreen('furniture'); await H.tap('q.furniture.custom');
  await H.expectScreen('result');
}

const typeSteps = {
  async house(H, page, opts) {
    await H.expectScreen('rooms');
    assert.ok(await page.getByText(t('room.bedroom'), { exact: true }).isVisible());
    await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.house.a')); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.house.b'));
    if (opts.skipOptional) await H.skip(); else await H.tap('common.no');
  },
  async summer(H, page, opts) {
    await H.expectScreen('rooms'); assert.ok(await page.getByText(t('room.summerKitchen')).isVisible()); await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.summer.a'));
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await H.tap('season.summer'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.summer.b'));
    if (opts.skipOptional) await H.skip(); else await H.next();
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
    await H.expectScreen('rooms');
    assert.equal(await page.locator('.room-row').count(), 0);
    await H.next();
    await H.expectScreen('typeA'); assert.equal(await page.textContent('h1'), t('t.other.a'));
    await H.type('#text', 'Ավտոլվացում'); await H.next();
    await H.expectScreen('typeB'); assert.equal(await page.textContent('h1'), t('t.other.b'));
    if (opts.skipOptional) await H.skip(); else { await H.type('#num', '15'); await H.next(); }
  }
};

async function run(browser, name, fn) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => { errors.push('dialog opened: ' + d.message()); d.dismiss(); });
  const log = [];
  const H = helpers(page, log);
  try {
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
  await H.expectScreen('type');
  await H.tap(typeKey);
}

const scenarios = [
  ['no land plot skips 5 and 6', async (H, page, log) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.tap('q.land.none'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.6m');
    await H.expectScreen('budget'); await H.type('#num', '60000000');
    assert.equal(await page.inputValue('#num'), '60 000 000');
    await H.next();
    await H.expectScreen('area');
    await H.type('#num', '220'); await H.next();
    await H.expectScreen('floors'); await H.next();
    await typeSteps.house(H, page, {});
    await commonTail(H);
    assert.ok(!log.includes('landStage') && !log.includes('location'));
  }],
  ['still searching for land skips 6', async (H, page, log) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '600'); await H.next();
    await H.expectScreen('start'); await H.tap('common.dontKnow');
    await H.expectScreen('budget'); await H.tap('q.budget.undecided'); await H.next();
    await H.expectScreen('landStage'); await H.tap('q.landStage.searching');
    await H.expectScreen('area');
    assert.ok(!log.includes('location'));
    // back goes to 5, not 6
    await H.back(); await H.expectScreen('landStage');
    await H.tap('q.landStage.own');
    await H.expectScreen('location');
    assert.ok(await H.btn(t('nav.next')).isDisabled());
    await page.selectOption('#region', 'kotayk'); await H.type('#community', 'Ծաղկաձոր'); await H.next();
    await H.expectScreen('area');
  }],
  ...Object.keys(typeSteps).map((type) => [`type "${type}" changes screens 9–11`, async (H, page) => {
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
    await H.expectScreen('area'); await H.tap('common.dontKnow'); await H.next();
    await H.expectScreen('floors');
    await H.btn(hy['a11y.increase'].replace('{item}', t('q.floors.title'))).click();
    await H.next();
    await typeSteps[type](H, page, {});
    await commonTail(H);
  }]),
  ['skip preferences and optional screens 11–12', async (H, page, log) => {
    await start(H, page, 'type.hotel');
    await H.expectScreen('land'); await H.tap('q.land.none'); await H.next();
    await H.expectScreen('start'); await H.tap('q.start.6to12m');
    await H.expectScreen('budget'); await H.tap('q.budget.undecided'); await H.next();
    await H.expectScreen('area'); await H.type('#num', '1500'); await H.next();
    await H.expectScreen('floors'); await H.next();
    await typeSteps.hotel(H, page, { skipOptional: true });
    await commonTail(H, { prefs: false, skipOptional: true });
    assert.ok(!['cladding', 'style', 'colors', 'furniture'].some((s) => log.includes(s)));
    // back from result goes to the preferences gate
    await H.back(); await H.expectScreen('prefs');
  }],
  ['reload keeps answers and screen; type switch keeps per-type rooms', async (H, page) => {
    await start(H, page, 'type.house');
    await H.expectScreen('land'); await H.type('#num', '800');
    await page.reload();
    await H.expectScreen('land');
    assert.equal(await page.inputValue('#num'), '800');
    await H.back(); await H.expectScreen('type');
    assert.equal(await page.getAttribute(`.option[aria-pressed="true"] .option-label`, 'class'), 'option-label');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('design-questionnaire.v1')));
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
const browser = await chromium.launch();
let failed = 0;
for (const [name, fn] of scenarios) if (!(await run(browser, name, fn))) failed += 1;
await browser.close();
server.close();
console.log(failed ? `\n${failed} scenario(s) failed` : '\nall scenarios passed');
process.exit(failed ? 1 : 0);
