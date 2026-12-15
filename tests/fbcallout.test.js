// Facebook callout done: the day goes in an "FB callout" column (made on first use), as text.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../apps-script/Edits.gs'), 'utf8');
const pick = n => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
function setup(head, row) {
  const v = [head.slice(), row.slice()], writes = [], logs = [];
  const sh = { getMaxColumns: () => 30, insertColumnsAfter() {},
    getRange: (r, c) => { const rg = { setNumberFormat: () => rg, setValue: x => { writes.push([r, c, x]); return rg; } }; return rg; } };
  const ctx = { FBCALLOUT_HEAD: 'FB callout', forgetBoardRows_() {}, canEditSponsors_: () => true, underRateLimit: () => true,
    writableSponsorSheet_: () => sh, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    sponsorHead_: () => ({ h0: 0, head: v[0], v }), companyKey_: x => String(x).toLowerCase().trim(),
    logChanges_: (s, l) => logs.push(...l), Utilities: { formatDate: () => '' }, Session: { getScriptTimeZone: () => 'America/New_York' },
    ok: o => Object.assign({ ok: true }, o), fail: e => ({ ok: false, error: e }), Date };
  vm.createContext(ctx); vm.runInContext(pick('sponsorFbCallout'), ctx);
  return { ctx, writes, logs };
}
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
let t = setup(['Company', 'Amount'], ['Sample Co', '500']);
let r = t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '2026-12-08' });
ok(r.ok && t.writes.some(w => w[0] === 1 && w[1] === 3 && w[2] === 'FB callout'), 'makes the column on first use');
ok(t.writes.some(w => w[0] === 2 && w[1] === 3 && w[2] === '2026-12-08'), 'writes the day as text');
ok(t.logs[0] && t.logs[0].to === '2026-12-08', 'logged');
t = setup(['Company', 'FB callout'], ['Sample Co', '2026-12-08']);
ok(t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '2026-12-08' }).changed === 0, 'same day: nothing changed');
r = t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '' });
ok(r.ok && t.writes.some(w => w[1] === 2 && w[2] === ''), 'clears');
ok(!t.ctx.sponsorFbCallout({ row: 2, company: 'Other Co', day: '2026-12-08' }).ok, 'wrong row refused');
ok(!t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '2099-01-01' }).ok, 'future day refused');
ok(!t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '12/8' }).ok, 'bad day refused');
t = setup(['Company'], ['Sample Co']);
ok(t.ctx.sponsorFbCallout({ row: 2, company: 'Sample Co', day: '' }).changed === 0 && !t.writes.length, 'clearing with no column makes none');
console.log('fbcallout: ' + n + ' checks pass');
