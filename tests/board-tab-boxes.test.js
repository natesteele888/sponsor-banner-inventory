// The two boxes on the season sponsors tab: a note or follow-up typed there lands on the
// right row of "Enter sponsors here" and the box empties. Sample sponsors only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '../apps-script');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const pickFn = (src, n) => { const i = src.indexOf('function ' + n + '('); assert(i >= 0, n); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
const edits = read('Edits.gs'), season = read('Season.gs');

// A tiny stand-in for a spreadsheet: tabs are 2-D arrays, rows and columns 1-based.
function Tab(name, grid) {
  const notes = {};
  const t = {
    name, grid, notes,
    getName: () => name, getParent: () => book, getMaxRows: () => grid.length, getMaxColumns: () => Math.max(...grid.map(r => r.length)),
    getDataRange: () => t.getRange(1, 1, grid.length, t.getMaxColumns()),
    getRange(r, c, nr = 1, nc = 1) {
      const cells = () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] || [])[c - 1 + j] ?? ''));
      return {
        getRow: () => r, getColumn: () => c, getLastRow: () => r + nr - 1, getLastColumn: () => c + nc - 1, getSheet: () => t,
        getDisplayValues: () => cells().map(x => x.map(String)), getValues: cells,
        getFormula: () => String((grid[r - 1] || [])[c - 1] ?? '').startsWith('=') ? 'x' : '',
        setValue(v) { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = v; return this; },
        getCell: (i, j) => t.getRange(r + i - 1, c + j - 1),
        setNote(n) { notes[r + ',' + c] = n; }, clearNote() { delete notes[r + ',' + c]; }
      };
    }
  };
  return t;
}
const entry = Tab('Enter sponsors here', [
  ['Company', 'Status', 'Last follow-up', 'Notes'],
  ['Sample Ice Cream', 'Contacted', '', 'Dec 1, Nate: left a packet'],
  ['Example Realty', 'Paid', '2026-12-01 Payment reminder', ''],
  ['Twice Co', 'Contacted', '', ''], ['Twice Co', 'Contacted', '', '']
]);
const season27 = Tab('2027 sponsors', [
  ['HOW TO USE', '1. ...'], ['', '2. ...'], ['', '3. Don’t type on this tab. Tick names...'], ['COLORS'], ['SHOW OWNERS'], ['SPONSOR'],
  ['Company', 'Status', 'Last follow-up', 'Notes', 'Add a note', 'Log a follow-up'],
  ['SPONSORS', '', '', '', '', ''],
  ['Example Realty', 'Paid', '', '', '', ''],
  ['PROSPECTS', '', '', '', '', ''],
  ['Sample Ice Cream', 'Contacted', '', '', '', ''],
  ['Twice Co', 'Contacted', '', '', '', ''],
  ['Not There Co', 'Contacted', '', '', '', '']
]);
const book = { getSheetByName: n => ({ 'Enter sponsors here': entry, '2027 sponsors': season27 })[n] || null, getName: () => 'sample' };
const logged = [];
const ctx = {
  WHO: null, SPONSOR_TAB: '2027 sponsors', ENTRY_TAB: 'Enter sponsors here', NOTE_MAX: 500, NOTES_CELL_MAX: 5000, props: {},
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => ctx.props[k] || null }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  Utilities: { formatDate: (d, z, f) => f === 'MMM d' ? 'Dec 16' : '2026-12-16' },
  SpreadsheetApp: { flush() {} }, console: { log() {} },
  sponsorTabName_: () => 'Enter sponsors here', sponsorMe_: () => (ctx.WHO && ctx.WHO.email === 'matt@example.com' ? 'Matt' : ''),
  logChanges_: (sh, e) => logged.push(...e), forgetBoardRows_: () => { ctx.forgot = (ctx.forgot || 0) + 1; },
  dayOf_: () => '2026-12-16',
  canEditSponsors_: () => ctx.canEdit !== false, underRateLimit: () => true,
  sponsorSpreadsheet_: () => book, fail: m => ({ ok: false, error: m }), ok: o => Object.assign({ ok: true }, o)
};
vm.createContext(ctx);
vm.runInContext([pickFn(season, 'companyKey_'), pickFn(season, 'headerRow_'), pickFn(edits, 'sponsorHead_'), read('BoardTab.gs').replace(/^var (BOX_\w+)/gm, 'var $1')].join('\n'), ctx);

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const type = (row, col, text, email) => {
  season27.grid[row - 1][col - 1] = text;
  ctx.boardTabEdit({ range: season27.getRange(row, col), user: email ? { getEmail: () => email } : undefined });
};
type(11, 5, 'Talked to the owner, wants MVP', 'matt@example.com');
ok(entry.grid[1][3] === 'Dec 16, Matt: Talked to the owner, wants MVP\nDec 1, Nate: left a packet', 'note goes on top of Notes with day and name, old notes kept');
ok(season27.grid[10][4] === '', 'box empties after saving');
ok(logged.length === 1 && logged[0].what === 'Notes' && ctx.forgot === 1, 'logged and the app copy refreshed');
type(9, 6, 'Called, check in the mail');
ok(entry.grid[2][2] === '2026-12-16 Called, check in the mail', 'follow-up sets Last follow-up with the day');
ok(entry.grid[2][3] === 'Dec 16: Follow-up: Called, check in the mail', 'and adds a Follow-up line to Notes, no name when Google does not say');
ok(season27.grid[8][5] === '', 'follow-up box empties');
type(11, 6, 'yes', 'matt@example.com');
ok(entry.grid[1][2] === '2026-12-16 Followed up (Matt)', 'a plain yes logs "Followed up"');
type(12, 5, 'hello');
ok(season27.grid[11][4] === 'hello' && /more than once/.test(season27.notes['12,5']), 'a name on Enter twice is not guessed: text stays, note says why');
type(13, 5, 'hello');
ok(season27.grid[12][4] === 'hello' && /Could not find Not There Co/.test(season27.notes['13,5']), 'unknown sponsor: text stays with a note');
type(10, 5, 'oops');
ok(/sponsor’s line/.test(season27.notes['10,5']), 'heading lines are refused');
type(11, 4, 'typed in Notes itself');
ok(!entry.grid[1][3].includes('typed in Notes itself'), 'other columns are ignored');
ctx.props.SPONSOR_EDITS = 'off'; type(9, 5, 'while off');
ok(season27.grid[8][4] === 'while off' && /turned off/.test(season27.notes['9,5']), 'SPONSOR_EDITS off stops it');
ctx.props = {};
const before = JSON.stringify(entry.grid);
ctx.boardTabEdit({ range: entry.getRange(2, 4) });
ok(JSON.stringify(entry.grid) === before, 'edits on other tabs do nothing');
type(11, 5, '=HYPERLINK("x")');
ok(entry.grid[1][3].startsWith('Dec 16: =HYPERLINK'), 'a formula-looking note is stored as text (day comes first)');
// The app's "I sent it" on My sponsors.
ctx.WHO = { email: 'matt@example.com' };
let res = ctx.sponsorFollowupLog({ company: 'Sample Ice Cream', text: 'Follow-up email from my Gmail: Checking in' });
ok(res.ok && /Logged on Sample Ice Cream/.test(res.message), 'app log saves');
const sic = entry.grid.findIndex(r => r[0] === 'Sample Ice Cream');
ok(entry.grid[sic][3].startsWith('Dec 16, Matt: Follow-up: Follow-up email from my Gmail: Checking in'), 'app log puts the line on top of Notes');
ok(entry.grid[sic][2] === '2026-12-16 Follow-up email from my Gmail: Checking in (Matt)', 'app log sets Last follow-up');
ctx.canEdit = false;
res = ctx.sponsorFollowupLog({ company: 'Sample Ice Cream', text: 'x' });
ok(!res.ok && /editors/.test(res.error), 'app log is for editors only');
ctx.canEdit = true;
res = ctx.sponsorFollowupLog({ company: 'Not On The Sheet', text: 'x' });
ok(!res.ok && /Could not find/.test(res.error), 'app log refuses a sponsor not on the sheet');
ctx.WHO = null;
console.log('board tab boxes: ' + n + ' checks pass');
