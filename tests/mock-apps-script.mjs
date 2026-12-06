// Local stand-in for the deployed Apps Script web app.
// It runs the REAL apps-script/Code.gs in a sandbox with fake MailApp / SpreadsheetApp,
// and imitates Google's behaviour: POST /exec → 302 redirect → GET returns the JSON,
// with Access-Control-Allow-Origin: *, and no answer to CORS preflight (OPTIONS).
//
// Usage: node tests/mock-apps-script.mjs [port]   → endpoint http://localhost:<port>/exec
// Interior estimates need the private Interior.gs, which is not in this repository: pass its path
// in INTERIOR_GS (INTERIOR_GS=/path/to/Interior.gs node tests/mock-apps-script.mjs). Tests pass
// their own made-up stand-in instead (env.extraGs).
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function loadCodeGs(env) {
  const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  const fmt = (date, tz, pattern) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).map((x) => [x.type, x.value]));
    return pattern.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
  };
  const sheetRows = env.sheetRows;
  // one sheet stands in for every tab; renaming a tab (the interior tab when its columns change)
  // is recorded in env.renamedSheets and starts it empty, like the new tab the script then creates
  const sheet = {
    getLastRow: () => sheetRows.length,
    getLastColumn: () => (sheetRows[0] || []).length,
    getRange: (row, col, rows, cols) => ({ getValues: () => sheetRows.slice(row - 1, row - 1 + rows).map((r) => r.slice(col - 1, col - 1 + cols)) }),
    setName: (name) => { (env.renamedSheets ||= []).push(name); sheetRows.length = 0; },
    appendRow: (r) => sheetRows.push(r),
    setFrozenRows: () => {}
  };
  const sandbox = {
    console: { log() {}, warn: (...a) => env.log.push(a.join(' ')), error: (...a) => env.log.push(a.join(' ')) },
    Utilities: { formatDate: fmt },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    MailApp: {
      sendEmail: (m) => {
        if (env.mailFails) throw new Error('Service invoked too many times for one day: email.');
        env.mails.push(m);
      }
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet }),
      openById: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({ text, mime: 'text/plain', setMimeType(m) { this.mime = m; return this; }, getContent() { return this.text; } })
    },
    JSON, Math, String, Array, Object, Date, Error
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'Code.gs' });
  // more files of the same Apps Script project, e.g. the private Interior.gs
  for (const extra of env.extraGs || []) vm.runInContext(extra.code, sandbox, { filename: extra.name });
  return sandbox;
}

// env.quoteFails: every quote is answered {"ok":false}; env.delayFor(body): delay in ms for one request.
export function startMock(port = 8790, { extraGs = [] } = {}) {
  const env = { mails: [], sheetRows: [], log: [], mailFails: false, networkDown: false, preflights: 0, delayMs: 0, extraGs, quoteFails: false, delayFor: null, quotes: 0 };
  const gs = loadCodeGs(env);
  const pending = new Map();
  let n = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'OPTIONS') { env.preflights += 1; res.writeHead(405); return res.end(); }
    if (url.pathname === '/exec' && req.method === 'POST') {
      if (env.networkDown) { req.socket.destroy(); return; }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (e) { /* the real doPost answers this */ }
        const isQuote = !!parsed && parsed.action === 'quote';
        if (isQuote) env.quotes += 1;
        setTimeout(() => {
          const content = isQuote && env.quoteFails ? '{"ok":false}'
            : gs.doPost({ postData: { contents: body, type: req.headers['content-type'] } }).getContent();
          const key = String(++n);
          pending.set(key, content);
          res.writeHead(302, { Location: `/echo?k=${key}`, 'Access-Control-Allow-Origin': '*' });
          res.end();
        }, env.delayFor ? env.delayFor(parsed) : env.delayMs);
      });
      return;
    }
    if (url.pathname === '/echo' && req.method === 'GET') {
      const text = pending.get(url.searchParams.get('k')) || '{"ok":false}';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return res.end(text);
    }
    if (url.pathname === '/exec' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(gs.doGet().getContent());
    }
    res.writeHead(404); res.end();
  });
  // gs: the Apps Script global scope, so a test can change a variable of a stand-in file
  return new Promise((resolve) => server.listen(port, () => resolve({ server, env, gs, endpoint: `http://localhost:${port}/exec` })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.argv[2]) || 8790;
  const extraGs = process.env.INTERIOR_GS ? [{ name: 'Interior.gs', code: readFileSync(process.env.INTERIOR_GS, 'utf8') }] : [];
  startMock(port, { extraGs }).then(({ endpoint, env }) => {
    console.log(`Mock Apps Script at ${endpoint}`);
    setInterval(() => {
      while (env.mails.length) {
        const m = env.mails.shift();
        console.log('\n=== EMAIL ===\nTo: ' + m.to + '\nSubject: ' + m.subject + '\n\n' + m.body);
      }
    }, 500);
  });
}
