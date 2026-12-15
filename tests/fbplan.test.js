// Callouts tab: the planned day goes in "FB plan" (text) and "Scheduled in Meta" in "FB scheduled", both made on first use.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../apps-script/Edits.gs'), 'utf8');
const pick = n => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
function setup(head, row) {
  const v = [head.slice(), row.slice()], writes = [], logs = [];
  const sh = { getMaxColumns: () => 30, insertColumnsAfter() {},
    getRange: (r, c) => { const rg = { setNumberFormat: () => rg, setValue: x => { writes.push([r, c, x]); return rg; } }; return rg; } };
  const ctx = { FBPLAN_HEAD: 'FB plan', FBSCHED_HEAD: 'FB scheduled', forgetBoardRows_() {}, canEditSponsors_: () => true, underRateLimit: () => true,
    writableSponsorSheet_: () => sh, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    sponsorHead_: () => ({ h0: 0, head: v[0], v }), companyKey_: x => String(x).toLowerCase().trim(),
    logChanges_: (s, l) => logs.push(...l), Utilities: { formatDate: () => '' }, Session: { getScriptTimeZone: () => 'America/New_York' },
    ok: o => Object.assign({ ok: true }, o), fail: e => ({ ok: false, error: e }), Date };
  vm.createContext(ctx); vm.runInContext(pick('sponsorFbPlan'), ctx);
  return { ctx, writes, logs };
}
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
let t = setup(['Company', 'Amount'], ['Sample Co', '500']);
let r = t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: day(3), scheduled: true });
ok(r.ok && t.writes.some(w => w[0] === 1 && w[1] === 3 && w[2] === 'FB plan'), 'makes the plan column on first use');
ok(t.writes.some(w => w[0] === 1 && w[1] === 4 && w[2] === 'FB scheduled'), 'makes the scheduled column next to it');
ok(t.writes.some(w => w[0] === 2 && w[1] === 3 && w[2] === day(3)) && t.writes.some(w => w[0] === 2 && w[1] === 4 && w[2] === 'Yes'), 'writes the day and Yes');
ok(t.logs.length === 2, 'both changes logged');
t = setup(['Company', 'Amount'], ['Sample Co', '500']);
t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: day(3), scheduled: false });
ok(!t.writes.some(w => w[2] === 'FB scheduled'), 'no scheduled column when not scheduled');
t = setup(['Company', 'FB plan', 'FB scheduled'], ['Sample Co', day(3), 'Yes']);
ok(t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: day(3), scheduled: true }).changed === 0, 'same: nothing changed');
r = t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: day(5), scheduled: false });
ok(r.ok && r.changed === 2 && t.writes.some(w => w[1] === 2 && w[2] === day(5)) && t.writes.some(w => w[1] === 3 && w[2] === ''), 'moves the day and unticks scheduled');
r = t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: '', scheduled: true });
ok(r.ok && t.writes.some(w => w[1] === 2 && w[2] === '') && t.writes.some(w => w[1] === 3 && w[2] === ''), 'clearing takes off the day and the scheduled mark');
ok(!t.ctx.sponsorFbPlan({ row: 2, company: 'Other Co', day: day(3) }).ok, 'wrong row refused');
ok(!t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: '12/17' }).ok, 'bad day refused');
ok(!t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: '2026-02-30' }).ok, 'impossible day refused');
t = setup(['Company'], ['Sample Co']);
ok(t.ctx.sponsorFbPlan({ row: 2, company: 'Sample Co', day: '' }).changed === 0 && !t.writes.length, 'clearing with no columns makes none');
console.log('fbplan: ' + n + ' checks pass');
