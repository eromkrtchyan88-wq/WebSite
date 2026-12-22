# Receiving requests in Gmail: deploying the Google Apps Script

When a visitor sends a request, the site sends it to a small Google Apps Script program running on your
Google account. The script:

1. checks the request,
2. sends you **one email** in Armenian with all the answers,
3. adds **one row** to a Google Sheet (a log of all requests),
4. tells the site "accepted". Only then does the visitor see the confirmation screen.

It is free and needs no server. You do this once; it takes about 10 minutes.

---

## Step 1. Create the Google Sheet

1. Open <https://sheets.google.com> with the Google account whose Gmail should receive the requests.
2. Click **Blank spreadsheet**. Name it, for example, `Հայտեր · կայք`.

The script will create a tab named `Հայտեր` with a header row on the first request.

## Step 2. Create the script inside the Sheet

1. In the Sheet, open the menu **Extensions → Apps Script**. A new tab opens with the script editor.
2. At the top left, click **Untitled project** and rename it, for example `Questionnaire`.
3. In the editor you see a file `Code.gs` with a few lines (`function myFunction() …`). **Delete everything** in it.
4. Open the file [`Code.gs`](Code.gs) from this folder, copy **all** of its text and paste it into the editor.
5. Press **Ctrl + S** (Mac: **⌘ + S**) to save.

## Step 3. Set the recipient email (optional)

At the top of the code you will see:

```js
var RECIPIENT_EMAIL = '';
var SPREADSHEET_ID = '';
```

- **RECIPIENT_EMAIL**: leave it empty to receive the emails on the same Google account. To send them
  somewhere else, write the address between the quotes, e.g. `var RECIPIENT_EMAIL = 'amarchstudio1@gmail.com';`
- **SPREADSHEET_ID**: leave it empty, because the script was created from the Sheet in Step 2.
  (Only if you created the script separately: open the Sheet, copy the long part of its address between
  `/d/` and `/edit`, and paste it between the quotes.)

Save again (**Ctrl + S**).

## Step 4. Give permission and send yourself a test email

1. In the toolbar above the code, choose the function **testSetup** in the drop-down list next to **▶ Run**.
2. Click **▶ Run**.
3. Google asks for permission: **Review permissions** → choose your account.
   You may see "Google hasn't verified this app". That is normal for your own script:
   click **Advanced** → **Go to Questionnaire (unsafe)** → **Allow**.
   The script asks for: sending email as you, and editing the Sheet.
4. Check your Gmail: an email with the subject `Նոր հայտ · Առանձնատուն · 7 000 դրամ/մ² · WhatsApp`
   should arrive within a minute, and a row should appear in the Sheet (tab `Հայտեր`).
   You can delete this test row.

## Step 5. Deploy as a web app

1. At the top right, click **Deploy → New deployment**.
2. Next to "Select type", click the gear icon ⚙ and choose **Web app**.
3. Fill in:
   - **Description**: `v1`
   - **Execute as**: **Me** (your email)
   - **Who has access**: **Anyone**
4. Click **Deploy**.
5. Copy the **Web app URL**. It looks like
   `https://script.google.com/macros/s/AKfycb…/exec`.

"Anyone" is needed so that visitors of your site can send requests without a Google login. Visitors
cannot see your emails or the Sheet; they can only send a request that passes the checks in the script.

**Check:** open the URL in your browser. You should see
`OK: the questionnaire endpoint is running.`

## Step 6. Put the URL into the site

1. Open `js/config.js` in the site.
2. Paste the URL between the quotes on the `endpoint` line:

   ```js
   endpoint: 'https://script.google.com/macros/s/AKfycb…/exec',
   ```

3. Save, commit and publish the site (see the main `README.md`).

Then fill in the questionnaire once on your phone and check that the email arrives.

---

## Changing the script later

If you change `Code.gs` (for example the recipient), save, then **Deploy → Manage deployments**,
click the pencil ✎ on your deployment, set **Version: New version**, and **Deploy**.
This keeps **the same URL**, so you don't need to change `js/config.js`.
(If you use "New deployment" instead, you get a new URL and must update `js/config.js`.)

## What the email contains

Subject: `Նոր հայտ · <type> · <fee> · <contact method>`, e.g.
`Նոր հայտ · Առանձնատուն · 7 000 դրամ/մ² · WhatsApp`, or `… · սկսած 6 000 դրամ/մ² · …`
when a pricing question was answered "Դեռ չգիտեմ".

Body, in this order: request number, date and time (Yerevan), interface language, source (UTM),
device, building type, land area, construction start, budget, land stage, province and community, priorities,
building area, floors, rooms and spaces, type questions A and B, bathrooms, roof, windows, garage,
pool, terrace, parking (and number of spaces), chosen package, points and the fee shown,
uncertain pricing fields, gift eligibility, payment preference, contact method and value.

If the visitor chose email as the contact method, pressing **Reply** in Gmail replies to the visitor.

## Limits and troubleshooting

- A personal Gmail account can send about **100 emails per day** through Apps Script
  (Google Workspace: about 1 500). Above that, sending fails and the visitor sees the error message
  with "Փորձել կրկին"; the answers are kept.
- The site shows the confirmation **only** when the script answers `{"ok": true}`, which happens only
  after the email was sent. If the Sheet is unavailable, the email is still sent and the request counts
  as accepted.
- Spam protection: the form has a hidden field that people never see; requests where it is filled
  are rejected without an email.
- Errors are visible in the script editor under **Executions** (left menu, ☰ icon).
- If the site always shows the error: check that `js/config.js` has the URL ending in `/exec`, and
  that the deployment has "Who has access: **Anyone**".

## Testing without Google (for developers)

`tests/mock-apps-script.mjs` runs this same `Code.gs` locally with a fake Gmail and Sheet:

```bash
node tests/mock-apps-script.mjs 8790
```

Then set `endpoint: 'http://localhost:8790/exec'` in `js/config.js` (don't commit that), serve the site
with `npm run serve`, and the emails are printed in the terminal.

## Interior design estimates (`"action": "quote"`)

Request `{"action":"quote","service":"interior","areaM2":"70,5","package":"i2"}`, answer
`{"ok":true,"total":…,"totalMax":null,"currency":"AMD","pricingVersion":"…"}` (for a range,
`totalMax` is the upper total). Requests with `"service":"interior"` are routed before the
architecture checks; unknown services and actions are refused. `doPost` sends the quote to `quoteInterior_`, which lives in a second,
**private** file of the same Apps Script project (`Interior.gs`). That file holds the interior
rates and is deliberately not in this repository or the published site: add it in the script
editor (**+** → Script) next to `Code.gs`. Without it every quote is answered `{"ok": false,
"error": "unavailable"}`. A quote never sends an email and never writes a spreadsheet row.

`{"action":"submit","service":"interior", …}` (an interior request) goes to `submitInterior_` in
the same private file. It checks every field and the contact like the architecture requests,
recalculates the price and, if it differs from what the visitor saw, answers
`{"ok":false,"error":"priceChanged","total":…,"totalMax":…}` without sending anything; the site
then asks the visitor to confirm the new estimate. Otherwise it sends the Armenian email (the
email confirms the request) and adds a row to the **Ինտերիերի հայտեր** tab, with fixed columns
(a question not asked for that type of space shows "—"). If the columns change in a new version,
the old tab is renamed «Ինտերիերի հայտեր (մինչև …)» and kept, and a new tab is started.
Which questions and options each type of space gets is generated into `Interior.gs` from
`content/questions.json`, so after changing interior questions the private file must be
regenerated and deployed together with the site.
A spreadsheet problem is logged and does not fail the request. All other requests follow the
original rules unchanged.
