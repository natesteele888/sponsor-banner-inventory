// Run: node tests/checkin.test.js   (no install needed)
// Checks the past-sponsor check-in and the 14-day follow-up wait. Loads the
// Apps Script files in a sandbox with stand-ins for Google's services, and
// pulls the card logic out of sponsors.js. Every name, address and link
// here is made up. Nothing is sent and nothing talks to Google.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };
const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected true'); };

// ---------- backend ----------
const ctx = { SEASON: '2027', RECEIPT_ORG: 'Lunenburg Youth Baseball & Softball', console,
  isYes_: v => /^\s*(y|yes|true|x|paid)/i.test(String(v == null ? '' : v)),
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) } };
vm.createContext(ctx);
vm.runInContext(read('apps-script/Outreach.gs') + '\n' + read('apps-script/Checkin.gs'), ctx);

const today = '2026-12-08';
t('no reach-out known: due now', () => {
  const d = ctx.checkinDue_({}, today);
  eq([d.due, d.hold], [true, []]);
});
t('his Gmail reached them 8 days ago: not due until day 14', () => {
  const d = ctx.checkinDue_({ lastAt: '2026-11-30', lastDir: 'sent' }, today);
  eq([d.due, d.next], [false, '2026-12-14']);
});
t('14 days since his last email: due', () => {
  eq(ctx.checkinDue_({ lastAt: '2026-11-24', lastDir: 'sent' }, today).due, true);
});
t('a date in the Contacted cell counts as a reach-out', () => {
  const d = ctx.checkinDue_({ cellDay: '2026-12-01' }, today);
  eq([d.due, d.next], [false, '2026-12-15']);
});
t('the later of Gmail and the sheet date wins', () => {
  eq(ctx.checkinDue_({ lastAt: '2026-11-01', lastDir: 'sent', cellDay: '2026-11-30' }, today).next, '2026-12-14');
});
t('they wrote lately: held for him to answer', () => {
  const d = ctx.checkinDue_({ lastAt: '2026-12-01', lastDir: 'received' }, today);
  ok(d.hold.length && /wrote to you/.test(d.hold[0]), JSON.stringify(d.hold));
});
t('a note from them last season does not hold it', () => {
  eq(ctx.checkinDue_({ lastAt: '2026-04-02', lastDir: 'received' }, today).hold, []);
});
t('goes once: already sent is held', () => {
  ok(/went on 2026-12-01/.test(ctx.checkinDue_({ sent: '2026-12-01' }, today).hold[0]));
});
t('set aside for review is held', () => {
  ok(ctx.checkinDue_({ review: true }, today).hold.length === 1);
});
t('Contacted cell dates read as days, other text as none', () => {
  eq([ctx.checkinCellDay_('11/24', today), ctx.checkinCellDay_('2026-11-24', today), ctx.checkinCellDay_('11/24/26', today),
      ctx.checkinCellDay_('Matt', today), ctx.checkinCellDay_('yes', today), ctx.checkinCellDay_('12/20', today)],
     ['2026-11-24', '2026-11-24', '2026-11-24', '', '', '2025-12-20']);
});
t('only past sponsors without his own first email fit', () => {
  eq([ctx.checkinFits_({ prevTier: 'MVP' }, ''), ctx.checkinFits_({ past: 'Yes' }, ''), ctx.checkinFits_({ prevTier: 'MVP' }, '2026-11-20'),
      ctx.checkinFits_({}, '')], [true, true, false, false]);
});

const s = { levels: 'https://example.org/levels', signup: 'https://example.org/signup', sign: 'Pat Example\nBoard Member' };
const text = ctx.checkinText_({ company: 'Sample Hardware, LLC', contact: 'Jordan Sample', prevTier: 'MVP' }, '', s);
t('opens with Hi and a thank-you for last season', () => {
  const p = text.split('\n\n');
  eq(p[0], 'Hi Jordan,');
  ok(/^Thank you again for sponsoring Lunenburg Youth Baseball & Softball last season\. Having Sample Hardware behind our kids means a lot/.test(p[1]), p[1]);
});
t('says someone may have reached out, without stepping on it', () => {
  ok(/may have already reached out about 2027/.test(text));
});
t('links the levels, then the sign-up form with payment after', () => {
  ok(text.indexOf(s.levels) > 0 && text.indexOf(s.signup) > text.indexOf(s.levels));
  ok(/pick your level on this form and send it in\. Your payment can follow after/.test(text));
});
t('an earlier sponsor is thanked without naming last season', () => {
  ok(/sponsoring Lunenburg Youth Baseball & Softball in the past\./.test(ctx.checkinText_({ company: 'Sample Diner', past: 'yes' }, 'Sam', s)));
});
t('ends with his sign-off', () => {
  ok(text.endsWith('Pat Example\nBoard Member'));
});

t('first follow-up now waits 14 days, the second 14 more', () => {
  const fu = read('apps-script/FollowUps.gs');
  ok(/var FOLLOWUP_FIRST_DAYS = 14;/.test(fu) && /var FOLLOWUP_SECOND_DAYS = 14;/.test(fu));
});
t('the app routes the two check-in calls', () => {
  const code = read('apps-script/Code.gs');
  ok(/'checkinPreview'\) return checkinPreview\(data\)/.test(code) && /'checkinSend'\) return checkinSend\(data\)/.test(code));
});

// ---------- the card ----------
const src = read('sponsors.js');
const m = src.match(/  var CI_WAIT_DAYS = 14;[\s\S]*?(?=  function showFollowup)/);
if (!m) throw new Error('check-in card logic not found in sponsors.js');
function card(fu, cd, opts) {
  opts = opts || {};
  return new Function('ppFu', 'contactedDay', 'stageOf', 'canEdit', 'todayDay', 'dayPlus',
    m[0] + '\nreturn { ciHere: ciHere, ciNext: ciNext };')(
    () => fu, () => cd, () => opts.stage || 'contacted', () => opts.edit !== false, () => today,
    (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10));
}
t('card: due check-in with nothing holding shows', () => {
  ok(card({ ci: { due: true, hold: [] } }, null).ciHere({}));
});
t('card: marked contacted in the app 8 days ago waits until day 14', () => {
  const c = card({ ci: { due: true, hold: [], next: '' } }, { day: '2026-11-30', how: 'marked on the sheet' });
  eq([!!c.ciHere({}), c.ciNext({})], [false, '2026-12-14']);
});
t('card: marked 15 days ago shows', () => {
  ok(card({ ci: { due: true, hold: [] } }, { day: '2026-11-23', how: 'marked on the sheet' }).ciHere({}));
});
t('card: held, sent, not due or not editable shows nothing', () => {
  eq([card({ ci: { due: true, hold: ['x'] } }, null).ciHere({}), card({ ci: { due: true, hold: [], sent: '2026-12-01' } }, null).ciHere({}),
      card({ ci: { due: false, hold: [] } }, null).ciHere({}), card({ ci: { due: true, hold: [] } }, null, { edit: false }).ciHere({}),
      card({ n: 0 }, null).ciHere({})], [null, null, null, null, null]);
});
t('card: a check-in uses the same 3-second hold', () => {
  ok(/data-card-ci[\s\S]{0,400}?ms: FU_HOLD_MS/.test(src));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
