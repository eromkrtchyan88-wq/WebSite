# Design fee questionnaire

A one-question-per-screen questionnaire for visitors from an Instagram ad. It shows an approximate
**design fee**, calculated in the visitor's browser. The questionnaire is anonymous: no answer is
sent to any server; the published site counts only the names of the steps reached (`js/steps.js`). On the result page the visitor can copy their answers and contact you by phone,
WhatsApp, Viber or email.

- Plain static site: HTML, CSS and JavaScript. **The page needs no build step and no framework.**
  `npm run build` only copies the files to publish into `dist/` (section 9).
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
| `js/config.js` | **Settings**: contact phone and email, languages, how long answers are kept |
| `js/pricing.js` | **Prices**: architecture (fee formula) |
| `js/interior-pricing.js` | **Prices**: interior (formula per package) |
| `js/flow.js` | Navigation and branching logic |
| `js/copy-text.js` | The text copied by "Պատճենել պատասխանները" |
| `js/ui.js`, `js/result.js`, `js/interior-result.js` | Screens |
| `js/contact.js` | Result page: copy button and contact links |
| `apps-script/` | The Google Apps Script of the earlier request version. **No longer used by the site.** |
| `docs/translations-review.md` | All texts in three languages, side by side |
| `docs/interior-deploy.md` | Interior release: order, steps, checks and rollback |
| `tools/build.mjs` | Builds `dist/`, the files to publish (section 9) |
| `tests/` | Automated tests |

---

## 1. Contact details

The contact links on the result page come from `js/config.js`:

```js
contacts: {
  phone: '+37491590700',      // "Զանգահարել" (tel:)
  whatsapp: '37491590700',    // WhatsApp (https://wa.me/…), digits only
  viber: '+37491590700',      // Viber (viber://chat?number=…)
  email: 'mabureau.studio@gmail.com'  // "Էլ․ հասցե" (mailto:)
},
```

The links open the visitor's own app with no message filled in. The site sends nothing itself.

"Պատճենել պատասխանները" copies the chosen service, every answered question with its answer, the
chosen package and the calculated fee, in the page's language. It copies only when tapped. If the
browser blocks copying (some in-app browsers), the text is shown selected, ready to copy by hand.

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
  copied text. `branchFields` lists answers kept on the result page (e.g. `package`) that belong to
  one branch. Interior: the questions for the chosen type of space (01 `spaceType`; a question is
  left out with `showIf`, e.g. no purpose for "Այլ", no dedicated areas for a shop, the number of
  visitors only for a café), then `interiorPayment` (the payment screen with the
  same options, stored separately) and the interior result page (`js/interior-result.js`): four
  packages from `interior` in `questions.json` (names and included services only), and the
  estimate from `js/interior-pricing.js`, calculated in the browser. Interior answer ids never repeat architecture ids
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

If you change prices, also update the price checks in `tests/pricing.test.mjs`.

### Interior prices

`js/interior-pricing.js`, S is the area in m²:

| Package | Total |
|---|---|
| `i1` | S × (8000 + 12000 ÷ (1 + (S ÷ 30)³)) |
| `i2` | S × (9000 + 16000 ÷ (1 + (S ÷ 40)³)) |
| `i3` | S × 20000 – S × 35000 |
| `i4` | S × 30000 – S × 50000 |

Only the final totals are rounded to the nearest 1 000. The formulas are not shown on the page.
If you change them, also update the checks in `tests/interior-pricing.test.mjs`.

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

This runs the unit tests with Node 18+ and needs no installation:

- pricing (architecture with the project total, interior with the 1 m² minimum and exact rounding),
  branching, the gift states, language completeness and the copied text;
- saved answers and the 24-hour limit;
- loading: the 15-second limit and the retry texts (`js/load.js`);
- the publish build (`tools/build.mjs`): only site files, the same bytes every time;
- a check that the site code contacts no other server and loads only its own `content/` files.

Browser walkthroughs (need Playwright with Chromium installed) open the site on a local server and
go through every screen in ՀՅ, РУ and EN: both services, the result and copied text, the gift
states, saved answers, the copy note, the contact links (not opened), the load errors and retries
and fast language switching. Each scenario fails on a page error, a horizontal scroll or any request
to another server.

```bash
node tests/e2e/questionnaire.e2e.mjs
```

```bash
node tests/e2e/questionnaire.e2e.mjs --desktop
```

The first runs at phone size (390×844), the second at 1280×800.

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

Use the plain site address. The site records no link labels (UTM) and has no tracking.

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

## 9. Build the files to publish (Cloudflare Pages or other hosting)

```bash
npm run build
```

This copies into `dist/` only `index.html` and the `css/`, `js/`, `content/` and `assets/` files the
page loads. It finds them from the page's own references: the stylesheet and its fonts (with the font
licence), the modules imported from `js/app.js`, `content/questions.json` and one language file per
language in `js/config.js`, and the illustrations named in `js/illustrations.js`. Docs, tests, tools,
`apps-script/`, settings, `README.md` and `package.json` are left out.

The files are copied unchanged and in a fixed order. The command lists every file with its SHA-256
sum and ends with a `build digest`: the same commit always gives the same list and digest. `dist/` is
not committed (`.gitignore`). To build somewhere else: `node tools/build.mjs <folder>`. The build
refuses a folder that would overwrite the repository.

To check the output locally, serve only `dist/` (for example `cd dist && python3 -m http.server
8080`) and open <http://localhost:8080>: the site works, and paths such as `/README.md` or
`/docs/spec-am.md` answer 404.

For Cloudflare Pages the settings would be: build command `npm run build`, output directory `dist`.
These settings and Cloudflare's own behaviour (headers, caching, 404 page) have **not been tested**:
check them on a private preview before you connect a domain.

## Notes

- Unfinished answers are kept only in the visitor's browser (`localStorage`), so a reload or
  leaving the Instagram browser doesn't lose progress. They are cleared automatically 24 hours after
  the last change (`storageMaxAgeMs` in `js/config.js`), and never leave the device. If you change
  the questions a lot, change `storageKey` in `js/config.js` so old saved answers are ignored.
- No contact details are asked for, and no answers are sent: no Apps Script, Google Sheets, Gmail,
  third-party analytics, cookies or UTM labels.
- No popups, no `alert()`, no new windows: everything happens on the same page, which works inside
  Instagram's in-app browser.
- The site uses no images, no external fonts and no tracking scripts.
