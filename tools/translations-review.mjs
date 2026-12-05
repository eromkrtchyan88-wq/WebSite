// Writes docs/translations-review.md: every UI text in ՀՅ / РУ / EN side by side.
// Run after editing content/i18n/*.json:  npm run translations
import { readFileSync, writeFileSync } from 'node:fs';

const load = (l) => JSON.parse(readFileSync(new URL(`../content/i18n/${l}.json`, import.meta.url), 'utf8'));
const hy = load('hy'); const ru = load('ru'); const en = load('en');
const cell = (s) => (s == null ? '**MISSING**' : String(s).replace(/\|/g, '\\|').replace(/\n/g, '<br>'));
const row = (k) => `| \`${k}\` | ${cell(hy[k])} | ${cell(ru[k])} | ${cell(en[k])} |`;
const head = '| Key | ՀՅ | РУ | EN |\n|---|---|---|---|';

const KEY_TEXTS = ['gift.note', 'q.prefs.houseNote', 'result.giftIncluded', 'result.giftIntro',
  'result.fee', 'result.feeFrom', 'result.note', 'result.noteFrom', 'confirm.title', 'contact.failed', 'contact.privacy',
  'q.payment.subtitle'];

const SECTIONS = [
  ['Interface and navigation', /^(app|lang|a11y|nav|common|unit)\./],
  ['Screen 1 · building type', /^(q\.type|type)\./],
  ['Screens 2–8 · land, start, budget, location, area, floors', /^(q\.(land|start|budget|landStage|location|area|floors)|currency|region)\./],
  ['Screen 9 · rooms and spaces', /^(q\.rooms|rooms|room)\./],
  ['Screens 10–11 · type-specific questions', /^(t|season)\./],
  ['Screens 12–17 · bathrooms, roof, windows, garage, pool, terrace', /^q\.(bathrooms|roof|windows|garage|pool|terrace)\./],
  ['Preferences · screens 18–21', /^q\.(prefs|cladding|style|colors|furniture)\./],
  ['Screen 22 · payment', /^q\.payment\./],
  ['Result screen', /^(result|gift|design|_TODO)/],
  ['Contact screen', /^contact\./],
  ['Confirmation screen', /^confirm\./]
];

const keys = Object.keys(hy).filter((k) => !k.startsWith('mail.') && !k.startsWith('type.short.'));
const used = new Set();
let md = `# Translations for review · ՀՅ · РУ · EN

Generated from \`content/i18n/hy.json\`, \`ru.json\` and \`en.json\` by \`npm run translations\`.
To change a text, edit the JSON file of that language (same key), then run the command again.

\`{fee}\`, \`{payment}\`, \`{item}\` are filled in by the site; keep them as they are.

The email to you is always in Armenian, so the \`mail.*\` and \`type.short.*\` texts exist only in \`hy.json\`
and are not listed here.

## Check these first (gift condition, result, confirmation)

${head}
${KEY_TEXTS.map(row).join('\n')}
`;
for (const [title, re] of SECTIONS) {
  const ks = keys.filter((k) => re.test(k) && !used.has(k));
  ks.forEach((k) => used.add(k));
  if (ks.length) md += `\n## ${title}\n\n${head}\n${ks.map(row).join('\n')}\n`;
}
const rest = keys.filter((k) => !used.has(k));
if (rest.length) md += `\n## Other\n\n${head}\n${rest.map(row).join('\n')}\n`;
writeFileSync(new URL('../docs/translations-review.md', import.meta.url), md);
console.log(`docs/translations-review.md: ${keys.length} texts`);
