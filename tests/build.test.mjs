// The publish build (fix plan A13): only the page and what it loads, the same bytes every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';
import { siteFiles, build, checkTarget, ALLOWED } from '../tools/build.mjs';

const walk = (dir, base = '') => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(dir, e.name), base + e.name + '/') : [base + e.name]).sort();

test('only index.html and the css, js, content and assets files the page uses', async () => {
  const files = await siteFiles();
  assert.ok(files.includes('index.html'));
  for (const f of files) assert.ok(ALLOWED.some((a) => f === a || f.startsWith(a)), f);
  for (const bad of ['docs/', 'tests/', 'tools/', 'apps-script/', 'README', 'package.json', '.nojekyll', '.gitignore', '.git/', '.claude', 'dist/', '.env', '.md']) {
    assert.ok(!files.some((f) => f.startsWith(bad) || f.endsWith(bad)), bad);
  }
  // every module of js/ is imported by the page, so all of them are in; the fonts come with their licence
  assert.deepEqual(files.filter((f) => f.startsWith('js/')), readdirSync(new URL('../js/', import.meta.url)).map((f) => 'js/' + f).sort());
  assert.deepEqual(files.filter((f) => f.startsWith('content/')), ['content/i18n/en.json', 'content/i18n/hy.json', 'content/i18n/ru.json', 'content/questions.json']);
  assert.deepEqual(files.filter((f) => f.startsWith('assets/fonts/')),
    ['assets/fonts/LICENSE', 'assets/fonts/Mardoto-Bold.woff2', 'assets/fonts/Mardoto-Medium.woff2', 'assets/fonts/Mardoto-Regular.woff2']);
  // illustrations: exactly the files named in js/illustrations.js
  const named = new Set([...readFileSync(new URL('../js/illustrations.js', import.meta.url), 'utf8').matchAll(/"([\w.-]+\.webp)"/g)].map((m) => 'assets/illustrations/' + m[1]));
  assert.deepEqual(files.filter((f) => f.startsWith('assets/illustrations/')), [...named].sort());
});

test('the link preview image is published, is a 1200 × 630 PNG and its tags are complete', async () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const og = Object.fromEntries([...html.matchAll(/<meta property="og:([\w:]+)" content="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(og, {
    type: 'website', site_name: 'ma Architects', locale: 'hy_AM', url: 'https://ma-architects.pages.dev/',
    title: 'Նախագծման մոտավոր արժեքը · ma Architects',
    description: 'Պատասխանեք մի քանի հարցի և տեսեք ճարտարապետական նախագծման կամ ինտերիերի դիզայնի մոտավոր արժեքը։',
    image: 'https://ma-architects.pages.dev/assets/og.png', 'image:type': 'image/png', 'image:width': '1200', 'image:height': '630', 'image:alt': 'ma Architects'
  });
  assert.ok((await siteFiles()).includes('assets/og.png'));
  const png = readFileSync(new URL('../assets/og.png', import.meta.url));
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

test('two builds give the same files and bytes; the output holds only the listed files', async () => {
  const a = mkdtempSync(join(tmpdir(), 'build-a-'));
  const b = mkdtempSync(join(tmpdir(), 'build-b-'));
  try {
    const r1 = await build(join(a, 'out'));
    const r2 = await build(join(b, 'out'));
    assert.equal(r1.digest, r2.digest);
    assert.deepEqual(r1.files, r2.files);
    assert.deepEqual(walk(join(a, 'out')), (await siteFiles()));
    for (const m of r1.files) assert.deepEqual(readFileSync(join(a, 'out', m.path)), readFileSync(new URL('../' + m.path, import.meta.url)), m.path);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});

test('the build refuses to write over the repository or its folders', () => {
  for (const p of ['.', 'js', 'assets', 'content', 'docs', '..', '/', 'distx']) assert.throws(() => checkTarget(p), /refusing/, p);
  for (const p of ['dist', 'dist/preview']) assert.ok(checkTarget(p).endsWith(normalize(p)), p);
});
