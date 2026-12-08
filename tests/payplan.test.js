// Run: node tests/payplan.test.js   (no install needed)
// The website's "How would you like to pay?" pick: the public door only adds
// one cleaned line to its own tab and answers nothing back.
// Every name here is made up. Nothing talks to Google.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected true'); };

function setup() {
  const rows = [], store = {};
  let made = 0;
  const tab = {
    appendRow: r => rows.push(r), getLastRow: () => rows.length + 1,
    getRange: (r, c, n, w) => ({ getValues: () => rows.slice(r - 2, r - 2 + n), setValues: () => ({ setFontWeight: () => {} }) }),
    setFrozenRows: () => {}
  };
  let exists = false;
  const ss = { getSheetByName: () => (exists ? tab : null), insertSheet: () => { exists = true; made++; return tab; } };
  const ctx = {
    console, rows,
    sponsorSpreadsheet_: () => ss,
    ok: o => Object.assign({ ok: true }, o), fail: m => ({ ok: false, error: m }),
    clean: (v, max) => { const s = String(v == null ? '' : v).slice(0, max || 300); return /^[=+\-@]/.test(s) ? "'" + s : s; },
    CacheService: { getScriptCache: () => ({ get: k => store[k] || null, put: (k, v) => { store[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { formatDate: () => '2026120812', base64EncodeWebSafe: b => Buffer.from(b).toString('base64'),
      computeDigest: (a, s) => Array.from(require('crypto').createHash('sha256').update(s).digest()), DigestAlgorithm: { SHA_256: 1 } }
  };
  vm.createContext(ctx);
  vm.runInContext(read('apps-script/PayPlan.gs'), ctx);
  return { ctx, rows, made: () => made };
}

t('check pick adds one line with business, email, level and plan', () => {
  const { ctx, rows, made } = setup();
  const r = ctx.sponsorPayPlan({ choice: 'check', business: 'Example Bakery', email: 'pat@example.test', level: 'MVP' });
  ok(r.ok, 'ok'); ok(rows.length === 1, 'one line'); ok(made() === 1, 'tab made once');
  ok(rows[0][1] === 'Example Bakery' && rows[0][2] === 'pat@example.test' && rows[0][3] === 'MVP' && rows[0][4] === 'Check or money order');
  ok(Object.keys(r).join() === 'ok', 'answers nothing back');
});
t('only the three picks', () => {
  const { ctx, rows } = setup();
  ok(!ctx.sponsorPayPlan({ choice: 'refund', business: 'Example Bakery' }).ok); ok(!rows.length);
  ['online', 'later', 'check'].forEach((c, i) => ctx.sponsorPayPlan({ choice: c, business: 'Shop ' + i }));
  ok(rows.map(r => r[4]).join('|') === 'Pay online|Pay later|Check or money order');
});
t('formula text is made plain, bad email and level dropped', () => {
  const { ctx, rows } = setup();
  ctx.sponsorPayPlan({ choice: 'later', business: '=HYPERLINK("x")', email: 'not an email', level: 'Platinum' });
  ok(rows[0][1].startsWith("'="), 'formula escaped'); ok(rows[0][2] === '' && rows[0][3] === '');
});
t('same email and pick only once in ten minutes', () => {
  const { ctx, rows } = setup();
  ctx.sponsorPayPlan({ choice: 'online', business: 'Example Bakery', email: 'pat@example.test' });
  ctx.sponsorPayPlan({ choice: 'online', business: 'Example Bakery', email: 'pat@example.test' });
  ctx.sponsorPayPlan({ choice: 'check', business: 'Example Bakery', email: 'pat@example.test' });
  ok(rows.length === 2, 'duplicate skipped, changed pick kept');
  ctx.sponsorPayPlan({ choice: 'online', business: 'Example Bakery', email: 'pat@example.test' });
  ok(rows.length === 3 && rows[2][4] === 'Pay online', 'switching back is saved too');
});
t('hourly cap', () => {
  const { ctx, rows } = setup();
  for (let i = 0; i < 45; i++) ctx.sponsorPayPlan({ choice: 'later', business: 'Shop ' + i });
  ok(rows.length === 40, 'capped at 40, got ' + rows.length);
});
t('board read returns each pick', () => {
  const { ctx } = setup();
  ctx.sponsorPayPlan({ choice: 'check', business: 'Example Bakery', email: 'Pat@Example.test', level: 'All-Star' });
  const p = ctx.sponsorPayPlans().plans;
  ok(p.length === 1 && p[0].plan === 'Check or money order' && p[0].email === 'pat@example.test' && p[0].company === 'Example Bakery');
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
