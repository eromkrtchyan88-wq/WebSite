/**
 * Questionnaire → Gmail + Google Sheet.
 * Web app: Deploy → New deployment → Web app, "Execute as: Me", "Who has access: Anyone".
 * See README.md in this folder.
 */

// ===== Settings =====
// Email that receives the requests. Leave empty to use the Google account that deployed the script.
var RECIPIENT_EMAIL = '';
// ID of the Google Sheet for the request log (the long part of the Sheet URL between /d/ and /edit).
// Leave empty if this script was created from the Sheet (Extensions → Apps Script).
var SPREADSHEET_ID = '';
var SHEET_NAME = 'Հայտեր';
var TIME_ZONE = 'Asia/Yerevan';
// ====================

var TYPES = ['house', 'shop', 'office', 'bizcenter', 'hotel', 'restaurant', 'other'];
var LANGS = ['hy', 'ru', 'en'];
var METHOD_LABELS = { call: 'Զանգ', whatsapp: 'WhatsApp', viber: 'Viber', telegram: 'Telegram', email: 'Էլ․ փոստ' };

function doPost(e) {
  try {
    var data = parseBody_(e);
    if (data && data.action === 'estimateEvent') {
      return json_(updateEstimate_(data.service, data.estimateId, data.space, data.stage));
    }
    // Interior design requests are routed before the architecture checks. A request without
    // "service" (sent before that field existed) or with "service":"architecture" and no "action"
    // follows the original rules below.
    if (data && typeof data === 'object' && (data.service != null || data.action != null)) {
      var routed = route_(data);
      if (routed) {
        if (data.action === 'submit' && routed.ok) recordSubmittedEstimate_('interior', data.estimateId, routed.id);
        return json_(routed);
      }
    }
    var problem = validate_(data);
    if (problem) {
      console.warn('Rejected request: ' + problem);
      return json_({ ok: false });
    }

    var now = new Date();
    var id = makeId_(now);
    var when = Utilities.formatDate(now, TIME_ZONE, 'dd.MM.yyyy HH:mm');
    var rows = [['Հայտի համար', id], ['Ամսաթիվ / ժամ (Երևան)', when]].concat(data.summary);
    var subject = buildSubject_(data);

    var mail = {
      to: recipient_(),
      subject: subject,
      body: rows.map(function (r) { return r[0] + ': ' + r[1]; }).join('\n'),
      htmlBody: buildHtml_(subject, rows),
      name: 'Նախագծման հարցաշար'
    };
    if (data.method === 'email') mail.replyTo = data.contact;
    MailApp.sendEmail(mail); // throws if the email cannot be sent → {"ok": false}
    recordSubmittedEstimate_('architecture', data.estimateId, id);

    // The email is the request. A Sheet problem is logged but does not fail the request.
    try {
      appendRow_(rows);
    } catch (sheetErr) {
      console.error('Sheet append failed: ' + sheetErr);
    }

    return json_({ ok: true, id: id });
  } catch (err) {
    console.error(err);
    return json_({ ok: false });
  }
}

// Returns the answer for an interior request or a refused one, or null to continue with the
// architecture rules.
function route_(data) {
  if (data.service === 'interior') {
    // {"action":"quote"}: an interior design estimate. No email, no spreadsheet row.
    if (data.action === 'quote') return quote_(data);
    // {"action":"submit"}: an interior design request (email, then a row in its own tab)
    if (data.action === 'submit') return submit_(data);
    return { ok: false, error: 'action' };
  }
  if (data.service !== 'architecture' && (data.service != null || data.action != null)) return { ok: false, error: 'service' };
  if (data.action != null) return { ok: false, error: 'action' };
  return null;
}

// The interior estimate is calculated in a separate, private file of this Apps Script project
// (not in this repository). Without it, every quote is refused.
function quote_(data) {
  if (typeof quoteInterior_ !== 'function') return { ok: false, error: 'unavailable' };
  return quoteInterior_(data);
}

function submit_(data) {
  if (typeof submitInterior_ !== 'function') return { ok: false, error: 'unavailable' };
  return submitInterior_(data);
}

// Opening the web app URL in a browser shows this, so you can check the deployment works.
function doGet() {
  return ContentService.createTextOutput('OK: the questionnaire endpoint is running.');
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) throw new Error('Empty body');
  if (e.postData.contents.length > 50000) throw new Error('Body too large');
  return JSON.parse(e.postData.contents);
}

// Returns a problem description, or '' when the request is valid.
function validate_(d) {
  if (!d || typeof d !== 'object') return 'not an object';
  if (d.website) return 'honeypot filled';
  if (TYPES.indexOf(d.type) === -1) return 'type';
  if (LANGS.indexOf(d.lang) === -1) return 'lang';
  if (typeof d.fee !== 'number' || d.fee % 100 !== 0 || d.fee < 3000 || d.fee > 15000) return 'fee';
  if (d.feeMax != null && (typeof d.feeMax !== 'number' || d.feeMax % 100 !== 0 || d.feeMax <= d.fee || d.feeMax > 15000)) return 'feeMax';
  if (typeof d.startingFrom !== 'boolean') return 'startingFrom';
  var contactProblem = contactProblem_(d);
  if (contactProblem) return contactProblem;
  if (typeof d.subjectType !== 'string' || !d.subjectType.trim() || d.subjectType.length > 60) return 'subjectType';
  if (!Array.isArray(d.summary) || d.summary.length < 10 || d.summary.length > 60) return 'summary';
  for (var i = 0; i < d.summary.length; i++) {
    var r = d.summary[i];
    if (!Array.isArray(r) || r.length !== 2 || typeof r[0] !== 'string' || typeof r[1] !== 'string') return 'summary row ' + i;
    if (r[0].length > 100 || r[1].length > 3000) return 'summary row too long ' + i;
  }
  return '';
}

// Contact method and value, shared by architecture and interior requests.
function contactProblem_(d) {
  if (!METHOD_LABELS[d.method]) return 'method';
  if (typeof d.contact !== 'string' || !d.contact.trim()) return 'contact';
  if (d.method === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.contact) || d.contact.length > 254) return 'email';
  } else {
    var digits = d.contact.replace(/\D/g, '');
    if (!/^\+\d{1,4} \d{5,14}$/.test(d.contact) || digits.length > 15) return 'phone';
  }
  return '';
}

function buildSubject_(d) {
  var fee = groupDigits_(d.fee) + (d.feeMax ? '–' + groupDigits_(d.feeMax) : '') + ' դրամ/մ²';
  if (d.startingFrom) fee = 'սկսած ' + fee;
  var type = d.subjectType.replace(/[\r\n]+/g, ' ').trim();
  return 'Նոր հայտ · ' + type + ' · ' + fee + ' · ' + METHOD_LABELS[d.method];
}

function groupDigits_(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function makeId_(date) {
  var stamp = Utilities.formatDate(date, TIME_ZONE, 'yyyyMMdd-HHmm');
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var suffix = '';
  for (var i = 0; i < 4; i++) suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  return stamp + '-' + suffix;
}

function recipient_() {
  return RECIPIENT_EMAIL || Session.getEffectiveUser().getEmail();
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildHtml_(subject, rows) {
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c1d1f">';
  html += '<h2 style="font-size:17px;margin:0 0 12px">' + escapeHtml_(subject) + '</h2>';
  html += '<table cellpadding="6" cellspacing="0" style="border-collapse:collapse;max-width:720px">';
  rows.forEach(function (r) {
    html += '<tr><td style="border-bottom:1px solid #e3e5e8;color:#6a6e73;vertical-align:top;white-space:nowrap">' +
      escapeHtml_(r[0]) + '</td><td style="border-bottom:1px solid #e3e5e8;vertical-align:top">' +
      escapeHtml_(r[1]).replace(/\n/g, '<br>') + '</td></tr>';
  });
  return html + '</table></div>';
}

function appendRow_(rows) {
  var ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No spreadsheet: set SPREADSHEET_ID');
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(rows.map(function (r) { return r[0]; }));
    sheet.setFrozenRows(1);
  }
  // A leading = + - @ would be read as a formula (e.g. "+374 …"), so it is stored as text.
  sheet.appendRow(rows.map(function (r) { return /^[=+\-@]/.test(r[1]) ? "'" + r[1] : r[1]; }));
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run this once from the editor (▶ Run) to grant permissions and receive a test email.
function testSetup() {
  var e = { postData: { contents: JSON.stringify({
    version: 1, lang: 'hy', type: 'house', subjectType: 'Առանձնատուն', fee: 7000, points: 2,
    startingFrom: false, gift: true, method: 'whatsapp', contact: '+374 77123456', utm: {}, device: 'mobile', website: '',
    summary: [
      ['Ինտերֆեյսի լեզու', 'ՀՅ'], ['Աղբյուր', '—'], ['Սարք', 'հեռախոս'], ['Շինության տեսակ', 'ՓՈՐՁԱՐԿՈՒՄ'],
      ['Հողամասի մակերես', '600 մ²'], ['Շինարարության մեկնարկ', '—'], ['Շինարարության բյուջե', '—'],
      ['Հողամասի փուլ', '—'], ['Մարզ և համայնք', '—'], ['Միավորներ և ցուցադրված սակագին', '2 միավոր · 7 000 դրամ/մ²'],
      ['Կապի միջոց', 'WhatsApp · +374 77123456']
    ]
  }) } };
  var out = doPost(e).getContent();
  console.log(out);
}

var ESTIMATE_NOTIFICATIONS_ENABLED = false;
var ESTIMATE_TEST_ID = ''; // Set only in the deployed project for a private test.
var ESTIMATE_SHEET_NAME = 'Արժեքի հարցումներ';
var ESTIMATE_STATUS = {
  viewed: 'Բացել է արժեքի էջը',
  clicked: 'Սեղմել է «Ուղարկել հայտը մասնագետին»',
  submitted: 'Հայտը ուղարկվել է'
};

function recordSubmittedEstimate_(service, key, requestId) {
  if (!key) return;
  try {
    updateEstimate_(service, key, '', 'submitted', requestId);
  } catch (err) {
    console.error('Estimate status update failed: ' + err);
  }
}

function updateEstimate_(service, key, space, stage, requestId) {
  if (!ESTIMATE_NOTIFICATIONS_ENABLED && (!ESTIMATE_TEST_ID || key !== ESTIMATE_TEST_ID)) return { ok: false };
  var spaces = service === 'interior' ? ['apartment', 'house', 'office', 'shop', 'cafe', 'other'] : TYPES;
  var stages = ['viewed', 'clicked', 'submitted'];
  var rank = stages.indexOf(stage);
  if (['interior', 'architecture'].indexOf(service) < 0 || typeof key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key) ||
      rank < 0 || (requestId ? stage !== 'submitted' : rank === 2 || spaces.indexOf(space) < 0)) return { ok: false };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(ESTIMATE_SHEET_NAME);
    if (!sheet && requestId) return { ok: false };
    if (!sheet) {
      sheet = ss.insertSheet(ESTIMATE_SHEET_NAME);
      sheet.appendRow(['Հարցման համար', 'Ծառայություն', 'Տարածքի տեսակ', 'Ամսաթիվ / ժամ (Երևան)', 'Կարգավիճակ',
        'Սեղմել է ուղարկելու կոճակը', 'Վերջնական հայտի համար', 'Ծանուցումն ուղարկվել է']);
      sheet.setFrozenRows(1);
    }
    var last = sheet.getLastRow();
    var cell = last > 1 ? sheet.getRange(2, 1, last - 1, 1).createTextFinder(key).matchEntireCell(true).findNext() : null;
    if (!cell && requestId) return { ok: false };
    var serviceLabel = service === 'interior' ? 'Ինտերիերի դիզայն' : 'Ճարտարապետական նախագծում';
    var label = { apartment: 'Բնակարան', house: 'Առանձնատուն', office: 'Գրասենյակ', shop: 'Խանութ',
      cafe: 'Սրճարան', bizcenter: 'Բիզնես կենտրոն', hotel: 'Հյուրանոց', restaurant: 'Ռեստորան', other: 'Այլ' };
    var row = cell ? cell.getRow() : last + 1;
    var created = Utilities.formatDate(new Date(), TIME_ZONE, 'dd.MM.yyyy HH:mm');
    if (!cell) sheet.appendRow([key, serviceLabel, label[space], created, ESTIMATE_STATUS[stage], rank > 0 ? 'Այո' : 'Ոչ', '', '']);
    var details = sheet.getRange(row, 1, 1, 8).getValues()[0];
    if (details[1] !== serviceLabel) return { ok: false };
    if (rank > stages.map(function (name) { return ESTIMATE_STATUS[name]; }).indexOf(details[4])) {
      sheet.getRange(row, 5, 1, 3).setValues([[ESTIMATE_STATUS[stage], 'Այո', requestId || '']]);
    }
    if (!details[7]) {
      var subject = 'Դիտել է մոտավոր արժեքը · ' + serviceLabel + ' · ' + details[2];
      var url = ss.getUrl().split('#')[0] + '#gid=' + sheet.getSheetId() + '&range=A' + row + ':G' + row;
      var rows = [['Հարցման համար', key], ['Ծառայություն', serviceLabel], ['Տարածքի տեսակ', details[2]], ['Ամսաթիվ / ժամ (Երևան)', details[3]]];
      MailApp.sendEmail({
        to: recipient_(),
        subject: subject,
        body: rows.map(function (r) { return r.join(': '); }).join('\n') + '\nՏեսնել կարգավիճակը: ' + url,
        htmlBody: buildHtml_(subject, rows) + '<p><a href="' + escapeHtml_(url) + '">Տեսնել կարգավիճակը</a></p>',
        name: 'Նախագծման հարցաշար'
      });
      sheet.getRange(row, 8).setValue('Այո');
    }
    SpreadsheetApp.flush();
    return { ok: true, id: key };
  } finally {
    lock.releaseLock();
  }
}
