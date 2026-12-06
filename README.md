# Design fee questionnaire

A one-question-per-screen questionnaire for visitors from an Instagram ad. It shows an approximate
**design fee in AMD/m²** and lets the visitor send a request, which arrives in your Gmail.

- Plain static site: HTML, CSS and JavaScript. **No build step, no framework.**
- Works on GitHub Pages and on any other static hosting, with no changes.
- Languages: ՀՅ (default) · РУ · EN.
- The spec, which is the single source of truth, is in [`docs/spec-am.md`](docs/spec-am.md).

## Folder map

| Path | What it is |
|---|---|
| `index.html` | The page (loads everything else) |
| `css/styles.css` | Look and feel (one accent colour: `--accent`) |
| `content/questions.json` | **Screens, answer options, branching, room lists and type questions** |
| `content/i18n/hy.json`, `ru.json`, `en.json` | **All texts** in each language |
| `js/config.js` | **Settings**: Apps Script URL, "Գլխավոր էջ" link, your phone numbers, languages |
| `js/pricing.js` | **Prices** (fee formula) |
| `js/flow.js` | Navigation and branching logic |
| `js/submit.js` | Builds the request (Armenian email text) and sends it |
| `js/ui.js`, `js/result.js`, `js/contact.js` | Screens |
| `js/quote.js`, `js/interior-result.js`, `js/interior-submit.js` | Interior: asks the Apps Script for the estimate, result page, request |
| `apps-script/` | The Google Apps Script that emails you; see its [README](apps-script/README.md) |
| `docs/translations-review.md` | All texts in three languages, side by side |
| `docs/interior-deploy.md` | Interior release: order, steps, checks and rollback |
| `tests/` | Automated tests |

---

## 1. Connect Gmail (once)

Follow [`apps-script/README.md`](apps-script/README.md). At the end you paste the web app URL into
`js/config.js`:

```js
endpoint: 'https://script.google.com/macros/s/…/exec',
```

Until this is set, the site works up to the contact screen, but sending shows the error message.

Optional, in the same file: `homeUrl` is where "Գլխավոր էջ" on the confirmation screen leads,
for example your Instagram profile. Empty means "start the questionnaire again".

`phones`: your phone numbers, e.g. `phones: ['+374 77 123456', '+374 99 123456']`. When a visitor
picks "Զանգ" on the contact screen, they appear under the phone field as "Կամ զանգահարեք մեզ՝ …",
and tapping one calls you. Empty means nothing is shown.

## 2. Edit texts

All visible texts are in `content/i18n/`:

- `hy.json`: Armenian (also used as the fallback if a text is missing in another language)
- `ru.json`: Russian
- `en.json`: English

Each line is `"key": "text"`. Change only the text on the right, keep the key on the left.
Keep `{fee}`, `{payment}`, `{item}` exactly as they are (the site fills them in).

Example: change the result note in Russian:

```json
"result.note": "Окончательный тариф мы уточним после обсуждения вашей заявки.",
```

After editing, regenerate the side-by-side review file:

```bash
npm run translations
```

The email you receive is always in Armenian. Its labels are the `mail.*` and `type.short.*` texts in
`hy.json` (they exist only in Armenian).

What each package includes ("Ի՞նչ է ներառում սակագինը" for Առանձնատուն, "Ի՞նչ է ներառված նախագծման
մեջ" for the other types) is the `includes` list of each package in `content/questions.json` →
`result.packages.options`. Each line is `{ "label": "incl.…", "bold": true }` (leave out `bold` for
normal text); the texts are the `incl.*` keys in the three language files. A package without
`includes` ("Դեռ չգիտեմ") shows no list.

## 3. Edit questions and options

Everything is in `content/questions.json`:

- **`screens`**: the screens in order. Each has an `id`, a `kind` and text keys:
  - `choice`: one answer. With `"auto": true` it moves on as soon as an option is tapped.
  - `multi`: several answers. An option with `"exclusive": true` (e.g. "Դեռ չգիտեմ") clears the others.
    `"max": 2` would allow at most two (the others are disabled once two are chosen).
  - `numberFlags`: number + buttons such as "Դեռ չգիտեմ" (screens 2 and 7).
  - `budget`, `location`, `counter` (− / +), `number`, `text`, `rooms`, `gate` (two big buttons).
  - `"optional": true` adds the "Բաց թողնել" button.
  - `title`, `subtitle`, `example`, `note`, `info` (the ⓘ text), `badge` are keys in the language files.
- **`showIf`**: when a screen appears. Example from screen 5:
  `{ "path": "land.flag", "ne": "none" }` means "not shown when the plot is 'not chosen yet'".
  Conditions: `eq`, `ne`, `in`, `notIn`, combined with `all`, `any`, `not`.
  Example: the pool screen has `{ "path": "type", "in": ["house", "hotel"] }`, so only
  Առանձնատուն and Հյուրանոց see it.
- **`branch`**: the first screen (`service`) chooses the service: `architecture` or `interior`.
  A screen with `"branch": "architecture"` appears only on that path. Answers of the other branch
  stay saved (switching back restores them) but are never used for the price, the gift or the
  request. `branchFields` lists answers kept on the result page (e.g. `package`) that belong to
  one branch. Interior: the questions for the chosen type of space (01 `spaceType`; a question is
  left out with `showIf`, e.g. no purpose for "Այլ", no dedicated areas for a shop, the number of
  visitors only for a café), then `interiorPayment` (the payment screen with the
  same options, stored separately) and the interior result page (`js/interior-result.js`): four
  packages from `interior` in `questions.json` (names and included services only), and the
  estimate asked from the Apps Script (`js/quote.js`, `"action": "quote"`). No interior price is
  calculated or stored in the site. Interior answer ids never repeat architecture ids
  (e.g. `interiorPriorities`).
- **`area`** kind: m² with up to two decimals (70,5 or 70.5); invalid input shows `error`.
- **`variants`**: a screen whose options, title or kind depend on earlier answers. The interior
  questions use it for the type of space: 02 purpose (homes, office, café; a shop writes its kind in a
  text field), 05 the number of people (staff for a shop or a café), 10 dedicated areas and 11
  technical requirements. Each variant has a `key`, a `showIf` (the last one is the default) and
  the fields it replaces (`options`, `title`, `kind`, `label`, `example`). The answer is stored per
  variant (`purpose@office`), so changing the type of space starts that question afresh.
  `"required": true` on a `rooms` screen needs at least one room.
- **`extra`**: an optional note field under the answer, shown when its `showIf` holds, stored as
  `<id>:extra` (children's ages for an apartment or a house, items to keep).
- **`max`** with **`hint`**: e.g. at most two styles. Options with `"exclusive": true` ("Չկան",
  "Դեռ չգիտեմ") stay selectable and clear the others.
- **`types`**: per building type, the room groups for screen 9 (`rooms.groups[].items`), and the
  questions for screen 10 (`typeA`) and 11 (`typeB`). Every room id needs a `room.<id>` text in the
  three language files. Leave `rooms`, `typeA` or `typeB` out of a type to drop that question for it
  (Առանձնատուն has no `typeB`; Այլ has only `typeB`).
- An option with `"accent": true` is drawn as a filled button in the accent colour (Առանձնատուն on the
  building-type screen, Ճարտարապետական նախագծում on the service screen); `"dark": true` draws it black
  with white text (Ինտերիերի դիզայն).
- **`result.giftTypes`**: building types that get the gift block (only `house`).
- **`regions`**: the province list (texts `region.<id>`).

To add an option: add `{ "value": "newvalue", "label": "q.roof.newvalue" }` to the screen's
`options`, then add `"q.roof.newvalue": "…"` to `hy.json`, `ru.json` and `en.json`.
Run `npm test` afterwards: it reports any text that is missing in a language.

> Don't change the `value` of options used by pricing (`windows`, `garage`, `pool`, `terrace`)
> without also changing `js/pricing.js`.

## 4. Change prices

On the result page the visitor answers "Ի՞նչ է ՁԵԶ պետք։". Each package has a range; the points
from the answers place the fee inside it. Open `js/pricing.js`:

```js
export const PRICING = {
  items: [                                   // points
    { id: 'pool', points: 2, yes: ['outdoor', 'indoor'] },
    { id: 'terrace', points: 1, yes: ['yard', 'roof'] },
    { id: 'garage', points: 1, yes: ['one', 'two'] },
    { id: 'windows', points: 1, yes: ['yes'] }
  ],
  packages: {                                // AMD/m²
    concept:      { min: 3000, max: 5000 },
    architecture: { min: 5000, max: 10000 },
    full:         { min: 5000, max: 10000 },
    supervision:  { min: 10000, max: 15000 },
    unknown:      { min: 3000, max: 15000, range: true }
  },
  roundTo: 100
};
```

Fee = `min + (max − min) × points ÷ 5`, rounded to 100: 0 points gives `min`, all 5 give `max`.
For example 2 points: concept 3 800, architectural design 7 000, full package with supervision
12 000. Each item counts once, and only if the question was on the visitor's path. If one of them
was answered "Դեռ չգիտեմ", the fee shows as "սկսած …". `range: true` ("Դեռ չգիտեմ" package) shows
the whole range. Parking does not change the fee.

The package names, their order and the extra lines under the price (`note`) are in
`content/questions.json` → `result.packages`.

If you change prices, also update:

- the price checks in `tests/pricing.test.mjs`,
- the allowed range in `apps-script/Code.gs` (`d.fee < 3000 || d.fee > 15000`), then redeploy the
  script as a new version (see its README).

## 5. Try it on your computer

The site must be opened through a local web server (double-clicking `index.html` won't load the
questions). With Python or Node installed:

```bash
npm run serve
```

Then open <http://localhost:8080>. Alternative: `node tests/serve.mjs 8080`.

To clear saved progress while testing, use the "Սկսել նորից" link, or a private browser window.

## 6. Run the tests

```bash
npm test
```

This runs pricing, branching, language-completeness, request-building and Apps Script tests
(no installation needed, only Node 18+).

Browser walkthroughs (need Playwright with Chromium installed):

```bash
node tests/e2e/questionnaire.e2e.mjs
```

```bash
node tests/e2e/questionnaire.e2e.mjs --desktop
```

## 7. Publish on GitHub Pages

1. Merge the work into `main` (open a pull request from the working branch and merge it).
2. On GitHub: **Settings → Pages**.
3. **Source: Deploy from a branch**. **Branch: `main`**, folder **`/ (root)`**. **Save**.
4. After a minute the site is at `https://<your-username>.github.io/<repository-name>/`,
   for this repository `https://eromkrtchyan88-wq.github.io/WebSite/`.

> **Private repository:** GitHub Pages for a private repository needs a paid plan (GitHub Pro or
> Team). On a free account, either make the repository public (**Settings → General → Danger Zone →
> Change visibility**), or keep it private and host the files elsewhere (see section 9).
> A public repository makes the code and `docs/spec-am.md` readable by anyone; there are no
> passwords or keys in it.

Every later push to `main` updates the site within a minute or two.

### Link for the Instagram ad

Use the site address with UTM labels, for example:

```
https://eromkrtchyan88-wq.github.io/WebSite/?utm_source=instagram&utm_campaign=design_dec&utm_content=post1
```

`utm_source`, `utm_campaign` and `utm_content` appear in every request email.

## 8. Connect your own domain later

Nothing in the site needs to change: all paths are relative.

1. Buy a domain (e.g. `example.am`) or use a subdomain (e.g. `design.example.am`).
2. GitHub: **Settings → Pages → Custom domain**, enter it, **Save**.
   GitHub adds a `CNAME` file to the repository; keep it.
3. At your domain registrar, in the DNS settings:
   - **Subdomain** (`design.example.am`): add a `CNAME` record from `design` to
     `eromkrtchyan88-wq.github.io`.
   - **Main domain** (`example.am`): add four `A` records pointing to
     `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
     (and optionally `www` as a `CNAME` to `eromkrtchyan88-wq.github.io`).
4. Wait for DNS (minutes to a few hours), then tick **Enforce HTTPS** in Settings → Pages.
5. Update the link in your Instagram ad.

The Apps Script URL stays the same; no change in `js/config.js` is needed.

## 9. Moving to other hosting

Upload these files and folders as they are to any static hosting (Netlify, Cloudflare Pages, your
own server…): `index.html`, `css/`, `js/`, `content/`, and optionally `.nojekyll`. Folders
`apps-script/`, `docs/`, `tests/`, `tools/` and `package.json` are not needed by the site.

## Notes

- Answers are saved in the visitor's browser (`localStorage`), so a reload or leaving the Instagram
  browser doesn't lose progress. They are cleared after a successful request. If you change the
  questions a lot, change `storageKey` in `js/config.js` so old saved answers are ignored.
- No popups, no `alert()`, no new windows: everything happens on the same page, which works inside
  Instagram's in-app browser.
- The site uses no images, no external fonts and no tracking scripts.
