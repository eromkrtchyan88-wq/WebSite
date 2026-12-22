// Builds the files to publish (for Cloudflare Pages or any static hosting) into dist/.
// Run: node tools/build.mjs [output directory]      (default: dist)
//
// Copies only what the page uses, found from its references: index.html, the stylesheet and the
// fonts it loads (with the font licence), the JavaScript modules imported from js/app.js, the
// questions and the language files of CONFIG.languages, and the illustrations named in
// js/illustrations.js, and the link preview image (og:image). Nothing else of the repository (docs, tests, tools, apps-script, settings,
// README, package.json) is copied. Files are copied byte for byte and listed in a fixed order, so
// the same commit always gives the same output; the list with SHA-256 sums is printed at the end.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, normalize, posix, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// the only top-level places a published file may come from
export const ALLOWED = ['index.html', 'css/', 'js/', 'content/', 'assets/'];

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const local = (ref) => ref && !/^([a-z]+:|\/\/|#)/i.test(ref);
const clean = (p) => posix.normalize(p.split(/[?#]/)[0]);

// Every file the page needs, as repository-relative paths, sorted.
export async function siteFiles() {
  const files = new Set(['index.html']);
  const html = read('index.html');
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) if (local(m[1])) files.add(clean(m[1]));

  // the link preview image: its address is absolute, og:url + the path in the repository
  const og = (name) => (html.match(new RegExp(`<meta property="og:${name}" content="([^"]+)"`)) || [])[1];
  if (og('image')) {
    if (!og('url') || !og('image').startsWith(og('url'))) throw new Error('og:image is not under og:url');
    files.add(clean(og('image').slice(og('url').length)));
  }

  // stylesheets and what they load (fonts); a font folder's licence goes with its fonts
  for (const css of [...files].filter((f) => f.endsWith('.css'))) {
    for (const m of read(css).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      if (!local(m[1])) continue;
      const f = clean(posix.join(posix.dirname(css), m[1]));
      files.add(f);
      const licence = posix.join(posix.dirname(f), 'LICENSE');
      if (existsSync(join(ROOT, licence))) files.add(licence);
    }
  }

  // JavaScript modules: static and dynamic imports, starting from the scripts of index.html
  const queue = [...files].filter((f) => f.endsWith('.js'));
  while (queue.length) {
    const js = queue.shift();
    for (const m of read(js).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm)) {
      const f = clean(posix.join(posix.dirname(js), m[1]));
      if (!files.has(f)) { files.add(f); queue.push(f); }
    }
  }

  // content: the questions and one text file per language of the site
  const { CONFIG } = await import(pathToFileURL(join(ROOT, 'js/config.js')).href);
  files.add('content/questions.json');
  for (const lang of CONFIG.languages) files.add(`content/i18n/${lang}.json`);

  // illustrations named in js/illustrations.js (shown by illustrationFor)
  for (const m of read('js/illustrations.js').matchAll(/"([\w.-]+\.webp)"/g)) files.add(`assets/illustrations/${m[1]}`);

  const list = [...files].sort();
  for (const f of list) {
    if (isAbsolute(f) || f.startsWith('..') || !ALLOWED.some((a) => f === a || f.startsWith(a))) throw new Error('not a site file: ' + f);
    if (!existsSync(join(ROOT, f)) || !statSync(join(ROOT, f)).isFile()) throw new Error('missing: ' + f);
  }
  return list;
}

// The output folder, or an error before anything is removed: inside the repository only dist/ (or a
// folder in it) is allowed; outside it, any folder that does not contain the repository.
export function checkTarget(out) {
  const target = resolve(out);
  const root = resolve(ROOT);
  const inRepo = relative(root, target);
  const outside = inRepo.startsWith('..') || isAbsolute(inRepo);
  const ok = outside ? relative(target, root).startsWith('..') : /^dist([\\/]|$)/.test(inRepo);
  if (!ok) throw new Error('refusing to build into ' + target);
  return target;
}

export async function build(out = join(ROOT, 'dist')) {
  const target = checkTarget(out);
  const list = await siteFiles();
  rmSync(target, { recursive: true, force: true });
  const manifest = [];
  for (const f of list) {
    const data = readFileSync(join(ROOT, f));
    const dest = join(target, normalize(f));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    manifest.push({ path: f, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
  }
  const digest = createHash('sha256').update(manifest.map((m) => `${m.sha256}  ${m.path}\n`).join('')).digest('hex');
  return { out: target, files: manifest, digest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await build(process.argv[2] ? resolve(process.argv[2]) : undefined);
  for (const m of result.files) console.log(`${m.sha256}  ${m.path}`);
  console.log(`\n${result.files.length} files, ${result.files.reduce((s, m) => s + m.bytes, 0)} bytes → ${relative(process.cwd(), result.out) || '.'}`);
  console.log(`build digest ${result.digest}`);
}
