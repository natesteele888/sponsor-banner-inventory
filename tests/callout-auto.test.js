// Scheduled callouts mark themselves posted once their time has passed, with sample sponsors only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../apps-script/CalloutAuto.gs'), 'utf8');
const Utilities = { parseDate: (s) => new Date(s.replace(' ', 'T') + ':00-05:00') };
function run(head, rows, nowIso) {
  const v = [head].concat(rows), writes = [], logs = [];
  const sh = { getMaxColumns: () => 30, insertColumnsAfter() {},
    getRange: (r, c) => { const rg = { setNumberFormat: () => rg, setValue: x => { writes.push([r, c, x]); return rg; } }; return rg; } };
  const ctx = { Utilities, FBCALLOUT_HEAD: 'FB callout', WHO: null, writableSponsorSheet_: () => sh,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    sponsorHead_: () => ({ h0: 0, head: v[0], v }), logChanges_: (s, l) => logs.push(...l.map(e => Object.assign({ who: ctx.WHO.email }, e))),
    forgetBoardRows_() {}, console: { log() {} }, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(nowIso); } } };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  ctx.markScheduledCalloutsPosted();
  return { writes, logs, ctx };
}
const H = ['Company', 'Amount', 'FB callout', 'FB plan', 'FB scheduled'];
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
// Thu Dec 17 2026, 9 AM ET post; Sat Dec 19, 8 AM ET post
let t = run(H, [
  ['Sample Fields', '750', '', '2026-12-17', 'Yes'],
  ['Example Realty', '500', '', '2026-12-19', 'Yes'],
  ['Planned Only Co', '500', '', '2026-12-15', ''],
  ['Already Done Co', '500', '2026-12-15', '2026-12-15', 'Yes']
], '2026-12-18T20:00:00Z');
ok(t.writes.length === 1 && t.writes[0][0] === 2 && t.writes[0][1] === 3 && t.writes[0][2] === '2026-12-17', 'past scheduled one marked posted on its day');
ok(t.logs.length === 1 && t.logs[0].who === 'auto: scheduled in Meta' && t.logs[0].to === '2026-12-17', 'logged as automatic');
ok(t.ctx.WHO === null, 'WHO put back');
t = run(H, [['Sample Fields', '750', '', '2026-12-17', 'Yes']], '2026-12-17T14:15:00Z'); // 9:15 AM ET, inside the grace
ok(!t.writes.length, 'waits for the grace after 9 AM');
t = run(H, [['Sample Fields', '750', '', '2026-12-17', 'Yes']], '2026-12-17T14:31:00Z');
ok(t.writes.length === 1, 'flips just after the grace');
t = run(H, [['Example Realty', '500', '', '2026-12-19', 'Yes']], '2026-12-19T13:31:00Z'); // Sat 8:31 AM ET
ok(t.writes.length === 1, 'Saturday goes at 8 AM');
t = run(['Company', 'Amount', 'FB plan', 'FB scheduled'], [['Sample Fields', '750', '2026-12-17', 'Yes']], '2026-12-18T20:00:00Z');
ok(t.writes.some(w => w[0] === 1 && w[1] === 5 && w[2] === 'FB callout') && t.writes.some(w => w[0] === 2 && w[1] === 5), 'makes the FB callout column if missing');
t = run(['Company', 'Amount'], [['Sample Fields', '750']], '2026-12-18T20:00:00Z');
ok(!t.writes.length, 'nothing to do without plan columns');
console.log('callout-auto: ' + n + ' checks passed');
