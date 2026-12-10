// Run: node tests/packetprefill.test.js   (no install needed)
// A sponsor's packet page opens with the email and phone the board's sheet
// already has for them. Every name and address here is made up. Nothing
// talks to Google.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };

const HEAD = ['Company', 'Contact', 'Email', 'Phone', 'Status', 'Tier Selected 2027', 'Amount', 'Paid?', 'Found online: phone'];
const tab = { headers: HEAD, rows: [
  { row: 2, cells: ['Example School', 'Pat Sample', 'pat@example.org', '555-010-0100', 'Paid', 'MVP', '$500', 'Yes', '555-999-9999'] },
  { row: 3, cells: ['Unpaid Shop', 'Lee Test', 'lee@example.com', '555-010-0200', 'Signed up', 'MVP', '$500', '', ''] },
  { row: 4, cells: ['No Mail Co', 'Kim Demo', '', '', 'Paid', 'Gameday', '$100', 'Yes', ''] },
] };

const store = {};
const ctx = {
  console, APP_URL: 'https://example.test/', SEASON: '2027', PREV_SEASON: '2026', INFO_DEADLINE: 'March 20', RECEIPT_ORG: 'Example League',
  BOARD_ROWS_TTL: 600, ok: o => Object.assign({ ok: true }, o), fail: m => ({ ok: false, error: m }),
  isYes_: v => /^\s*(y|yes|true|x|paid)/i.test(String(v == null ? '' : v)),
  companyKey_: s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''),
  parseAmount_: v => Number(String(v || '').replace(/[^0-9.]/g, '')) || 0,
  firstEmail_: s => (String(s || '').match(/[^\s,;<>]+@[^\s,;<>]+\.[A-Za-z]{2,}/) || [''])[0],
  sponsorSpreadsheet_: () => ({}), sponsorTabName_: () => 'x', bookTab_: () => tab, boardRowsGen_: () => '1',
  pageCache_: () => ({ get: k => store[k] || null, put: (k, v) => { store[k] = v; } }),
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
};
// The real helpers from Season.gs, so the test reads levels the way the app does.
const fnFrom = (file, name) => {
  const m = read(file).match(new RegExp('\\nfunction ' + name + '\\([\\s\\S]*?\\n\\}\\n'));
  if (!m) throw new Error(name + ' not found in ' + file);
  return m[0];
};
vm.createContext(ctx);
['tierFromText_', 'tierFromAmount_'].forEach(n => vm.runInContext(fnFrom('apps-script/Season.gs', n), ctx));
vm.runInContext(read('apps-script/SponsorPage.gs'), ctx);
ctx.pageRecQuick_ = token => ({ token, key: token === 'a' ? 'exampleschool' : 'nomailco' });

t('a paid row keeps its own email and phone, not the found-online phone', () => {
  const m = ctx.boardRowsFrom_(tab);
  eq([m.exampleschool.email, m.exampleschool.phone], ['pat@example.org', '555-010-0100']);
});
t('an unpaid row carries no email or phone', () => {
  const m = ctx.boardRowsFrom_(tab);
  eq([m.unpaidshop.email, m.unpaidshop.phone], [undefined, undefined]);
});
t('the packet page gets that sponsor\'s email and phone to fill in', () => {
  const r = ctx.sponsorPageGet({ t: 'a' });
  eq([r.ok, r.contactName, r.contactEmail, r.contactPhone], [true, 'Pat Sample', 'pat@example.org', '555-010-0100']);
});
t('nothing on file sends empty boxes, not an error', () => {
  const r = ctx.sponsorPageGet({ t: 'b' });
  eq([r.ok, r.contactEmail, r.contactPhone], [true, '', '']);
});
t('the page fills email and phone only while the boxes are empty', () => {
  const src = read('sponsor-page.js');
  if (!/res\.contactEmail && !\$\('contactEmail'\)\.value/.test(src)) throw new Error('email fill missing');
  if (!/res\.contactPhone && !\$\('contactPhone'\)\.value/.test(src)) throw new Error('phone fill missing');
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
