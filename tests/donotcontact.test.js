// Run: node tests/donotcontact.test.js   (no install needed)
// Checks the "do not contact" mark in apps-script/Outreach.gs with made-up
// rows only. Nothing here talks to Google or holds any real sheet data.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../apps-script/' + f, 'utf8');
const season = read('Season.gs');
const pick = name => { const m = season.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}\\n')); if (!m) throw new Error(name + ' not found'); return m[0]; };

let props = {}, sheetRows = [];
const ctx = {
  SEASON: '2027', APP_URL: 'https://example.org/', WHO: { email: 'editor@example.org' }, console,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  canEditSponsors_: () => true, underRateLimit: () => true, myEmail_: () => 'editor@example.org', allowSettings_: () => ({ ready: false }),
  ok: o => Object.assign({ ok: true }, o), fail: e => ({ ok: false, error: e }),
  dayOf_: () => '2026-12-10', isYes_: v => /^\s*(y|yes|true|x)/i.test(String(v || '')),
  firstEmail_: c => (String(c || '').match(/[^\s,]+@[^\s,]+/) || [''])[0],
};
vm.createContext(ctx);
vm.runInContext(pick('companyKey_') + read('Outreach.gs') + '\noutreachRows_ = function () { return ROWS(); };', ctx);
ctx.ROWS = () => sheetRows;

let pass = 0, failN = 0;
const t = (name, fn) => { try { props = {}; ctx.dncCache_ = null; vm.runInContext('dncCache_ = null', ctx); fn(); pass++; console.log('  PASS  ' + name); } catch (e) { failN++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };
const row = (n, company, status, notes) => ({ row: n, company, contact: '', emailCell: 'info@example.com', status, owner: '', contacted: '', walk: '', paid: '', tier: '', prevTier: '', past: '', notes: notes || '' });

t('marking one sets it for that business only, with no season in the key', () => {
  sheetRows = [row(2, 'Alpha Bakery LLC', 'Not sponsoring'), row(3, 'Beta Tires', 'Contacted')];
  const r = ctx.outreachDoNotContact({ row: 2, company: 'Alpha Bakery LLC', why: 'sponsors another town' });
  eq(r.ok, true);
  const set = JSON.parse(props.SPONSOR_DO_NOT_CONTACT);
  eq(Object.keys(set), ['alphabakery']);
  eq(set.alphabakery.why, 'sponsors another town');
  eq(ctx.isDoNotContact_(row(9, 'Beta Tires', 'Contacted')), false);
});
t('next season: same business with a fresh "Not contacted" row is still held', () => {
  sheetRows = [row(2, 'Alpha Bakery LLC', 'Not sponsoring')];
  ctx.outreachDoNotContact({ row: 2, company: 'Alpha Bakery LLC' });
  vm.runInContext('dncCache_ = null', ctx);
  const next = row(40, 'Alpha Bakery', 'Not contacted');
  const ck = ctx.outreachCheck_(next, [next], {}, { review: {}, linksOk: true });
  eq(ck.hold[0], ctx.DNC_HOLD);
});
t('Notes starting with "Do not contact" count, other notes do not', () => {
  eq(ctx.isDoNotContact_(row(5, 'Gamma Gym', 'Contacted', 'Do not contact (declined Dec 10).')), true);
  eq(ctx.isDoNotContact_(row(5, 'Gamma Gym', 'Contacted', 'Follow up after tax season.')), false);
});
t('the list shows marked rows whatever their Status, held and never ready', () => {
  sheetRows = [row(2, 'Alpha Bakery', 'Not sponsoring'), row(3, 'Beta Tires', 'Not contacted'), row(4, 'Delta Dental', 'Not sponsoring')];
  ctx.outreachDoNotContact({ row: 2, company: 'Alpha Bakery' });
  const L = ctx.outreachList();
  eq(L.items.map(i => i.company), ['Alpha Bakery', 'Beta Tires']);
  eq(!!L.items[0].dnc, true); eq(L.items[1].dnc, null);
});
t('putting one back clears the mark', () => {
  sheetRows = [row(2, 'Alpha Bakery', 'Not sponsoring')];
  ctx.outreachDoNotContact({ row: 2, company: 'Alpha Bakery' });
  const r = ctx.outreachDoNotContact({ row: 2, company: 'Alpha Bakery', undo: true });
  eq(r.ok, true);
  eq(JSON.parse(props.SPONSOR_DO_NOT_CONTACT), {});
});
t('a mismatched row is refused', () => {
  sheetRows = [row(2, 'Alpha Bakery', 'Not sponsoring')];
  eq(ctx.outreachDoNotContact({ row: 2, company: 'Someone Else' }).ok, false);
});
console.log(pass + ' passed, ' + failN + ' failed');
process.exit(failN ? 1 : 0);
