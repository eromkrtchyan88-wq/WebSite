// The step counter on the published address (served here from the local files): what is sent, and that
// a blocked, failing or hanging counter changes nothing. Run: node tests/e2e/steps.e2e.mjs [--desktop]
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs'; import assert from 'node:assert/strict';
import { startStatic } from '../serve.mjs'; import { NAMES } from '../../js/steps.js'; import { CONFIG } from '../../js/config.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const hy = JSON.parse(readFileSync(new URL('../../content/i18n/hy.json', import.meta.url), 'utf8'));
const D = process.argv.includes('--desktop'), PORT = Number(process.env.E2E_PORT) || 8767, SITE = `https://${CONFIG.counter.host}/`;
const server = await startStatic(PORT), browser = await chromium.launch({ chromiumSandbox: true, executablePath: process.env.E2E_CHROMIUM || undefined });
const file = (p) => fetch(`http://localhost:${PORT}${p}`);

// Answers every question in turn with the first option, or a number, until the result; returns the visible result text.
async function walk(page, service) {
  await page.waitForSelector('[data-screen="service"]');
  await page.locator('[data-screen="service"] .option').nth(service === 'interior' ? 1 : 0).click();
  for (let n = 0; n < 60; n++) {
    await page.waitForTimeout(230);
    const id = await page.getAttribute('[data-screen]', 'data-screen');
    if (id === 'result') break;
    if (id === 'location') await page.selectOption('#region', 'yerevan');
    const num = page.locator(`[data-screen="${id}"] input[type="text"], [data-screen="${id}"] input[inputmode="numeric"]`).first();
    if (await num.count() && await num.isVisible() && !(await num.inputValue())) await num.fill('300');
    else if (await page.locator(`[data-screen="${id}"] .option[aria-pressed]`).count() && !(await page.locator(`[data-screen="${id}"] .option[aria-pressed="true"]`).count())) await page.locator(`[data-screen="${id}"] .option[aria-pressed]`).first().click();
    await page.waitForTimeout(230);
    if (await page.getAttribute('[data-screen]', 'data-screen') !== id) continue;
    const b = page.locator('button.btn-primary:not([disabled])').last();
    if (await b.count()) await b.click();
    await page.waitForTimeout(60);
    const skip = page.getByRole('button', { name: hy['nav.skip'], exact: true });
    if (await page.getAttribute('[data-screen]', 'data-screen') === id && await skip.count()) await skip.click();
  }
  assert.equal(await page.getAttribute('[data-screen]', 'data-screen'), 'result');
  await page.locator('[data-package], #packages .option').first().click();
  await page.waitForSelector('#fee');
  return (await page.textContent('#fee-box')).replace(/\s+/g, ' ');
}
async function open(mode, stepsFile = 'ok') {
  const context = await browser.newContext(D ? { viewport: { width: 1280, height: 800 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage(); page.setDefaultTimeout(6000); const sent = [], errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.route('**/*', async (route) => {
    const r = route.request(), u = new URL(r.url());
    if (u.origin + '/' === SITE) {
      if (u.pathname === '/js/steps.js' && stepsFile === 'blocked') return route.abort();
      const f = await file(u.pathname); return route.fulfill({ status: f.status, headers: { 'content-type': f.headers.get('content-type') || '' }, body: Buffer.from(await f.arrayBuffer()) });
    }
    if (r.url() !== CONFIG.counter.url) { errors.push('other host ' + r.url()); return route.abort(); }
    sent.push({ method: r.method(), body: r.postData(), headers: await r.allHeaders() });
    if (mode === 'block') return route.abort();
    if (mode === '500') return route.fulfill({ status: 500, body: 'x' });
    if (mode === 'hang') return;
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': SITE.slice(0, -1) } });
  });
  await page.goto(SITE + '?utm_source=secret&fbclid=secret');
  return { page, context, sent, errors };
}
let failed = 0; const ok = async (name, fn) => { try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const fees = {};
await ok('normal: only list names, once each, no cookie, referrer or address', async () => {
  for (const service of ['architecture', 'interior']) {
    const x = await open('ok'); fees[service] = await walk(x.page, service);
    await x.page.evaluate(() => document.querySelectorAll('a[data-contact]').forEach((a) => { a.addEventListener('click', (e) => e.preventDefault()); a.click(); }));
    await x.page.waitForTimeout(200);
    const names = x.sent.flatMap((s) => s.body.split(',')), p = service[0];
    assert.deepEqual([...names].sort(), NAMES.filter((n) => !n.includes('.') || n.startsWith(p + '.')).sort());
    for (const s of x.sent) { assert.equal(s.method, 'POST'); assert.ok(s.body.split(',').length <= 8); assert.ok(!s.headers.cookie && !s.headers.referer); assert.ok(!/secret|300|house/.test(JSON.stringify(s))); }
    assert.deepEqual(x.errors, []);
    const before = x.sent.length; await x.page.reload(); await x.page.waitForSelector('#fee'); await x.page.waitForTimeout(400); assert.equal(x.sent.length, before, 'reload counted nothing');
    assert.deepEqual(await x.context.cookies(), []); assert.deepEqual(await x.page.evaluate(() => [Object.keys(localStorage), sessionStorage.length]), [[CONFIG.storageKey], 0]);
    await x.context.close();
  }
});
await Promise.all([['block'], ['500'], ['hang'], ['ok', 'blocked']].map((m) => ok(`counter ${m.join(' / steps.js ')}: same result, no errors`, async () => {
  for (const service of ['architecture', 'interior']) { const x = await open(...m); assert.equal(await walk(x.page, service), fees[service]); assert.deepEqual(x.errors, []); if (m[1]) assert.equal(x.sent.length, 0); await x.context.close(); }
})));
await ok('privacy sentence in three languages', async () => {
  const x = await open('ok'); await x.page.waitForSelector('.lang-btn');
  for (const l of ['hy', 'ru', 'en']) { await x.page.click(`.lang-btn[lang="${l}"]`); const txt = JSON.parse(readFileSync(new URL(`../../content/i18n/${l}.json`, import.meta.url), 'utf8')); await x.page.waitForFunction((s) => document.body.textContent.includes(s), txt['privacy.info.2']); }
  await x.context.close();
});
console.log('fees', fees); await browser.close(); server.close(); process.exit(failed ? 1 : 0);
