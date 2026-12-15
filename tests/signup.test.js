// New sponsors signing up (Signup.gs): checks, one line per sign-up, pay pick.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const gs = f => fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8');
const pick = (src, n) => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
const code = gs('Code.gs'), season = gs('Season.gs'), page = gs('SponsorPage.gs'), plan = gs('PayPlan.gs');

function world() {
  const tabs = {}, mails = [], files = [], cache = {};
  const mkTab = name => {
    const rows = [];
    return { name, rows,
      getRange: (r, c, nr, nc) => ({
        setValues: v => { v.forEach((row, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; row.forEach((x, j) => rows[r - 1 + i][c - 1 + j] = x); }); return { setFontWeight() {} }; },
        getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        createTextFinder: t => ({ matchEntireCell: () => ({ findNext: () => {
          for (let k = r - 1; k < r - 1 + nr; k++) if (rows[k] && String(rows[k][c - 1]) === t) return { getRow: () => k + 1 };
          return null; } }) })
      }),
      appendRow: row => rows.push(row), getLastRow: () => rows.length, setFrozenRows() {} };
  };
  const ss = { getSheetByName: n => tabs[n] || null, insertSheet: n => (tabs[n] = mkTab(n)) };
  const ctx = {
    console, SEASON: '2027', INFO_DEADLINE: 'March 20', APP_URL: 'https://example.org/',
    INTAKE_MAX_FILE: 15 * 1024 * 1024, PAGE_BANNER_CHOICES: ['Reuse our banner from last season', "I'm attaching a new print-ready design", 'Please design one using our logo'],
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => '2026121514', getUuid: () => 'abcdef01-2345-6789-abcd-ef0123456789'.replace(/1/, String(Object.keys(cache).length % 10)),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64'), computeDigest: (a, s) => Buffer.from(require('crypto').createHash('sha256').update(s).digest()),
      DigestAlgorithm: { SHA_256: 1 }, base64Decode: s => Buffer.from(s, 'base64'), newBlob: (b, m, n) => ({ n, m }) },
    sponsorSpreadsheet_: () => ss, packetSpreadsheet_: () => ({}),
    packetFolderFor_: (x, biz) => ({ createFile: f => files.push(f), getUrl: () => 'https://drive.example/folder' }),
    sniffDesign_: b => b[0] === 0x89 ? { ext: 'png', mime: 'image/png' } : null,
    ownerAlert_: (to, subject, body) => mails.push({ to, subject, body }), myEmail_: () => 'owner@example.org',
    RECEIPT_ORG: 'Sample League'
  };
  vm.createContext(ctx);
  vm.runInContext(['ok', 'fail', 'clean'].map(n => pick(code, n)).join('\n') + '\n' +
    ['money_', 'firstEmail_', 'tierFromText_'].map(n => pick(season, n)).join('\n') + '\n' +
    'var DEFAULT_SPONSOR_LEVELS = ' + page.match(/var DEFAULT_SPONSOR_LEVELS = (\[[\s\S]*?\]);/)[1] + ';\n' +
    ['sponsorLevels_', 'levelNamed_', 'payOptions_'].map(n => pick(page, n)).join('\n') + '\n' +
    plan.match(/var PAY_PLAN_TAB[\s\S]*?var PAY_PLAN_MAX_PER_HOUR = \d+;/)[0] + '\n' + pick(plan, 'payPlanTab_') + '\n' +
    gs('Signup.gs'), ctx);
  ctx.ok = o => Object.assign({ ok: true }, o); ctx.fail = e => ({ ok: false, error: e });
  return { ctx, tabs, mails, files };
}

const base = (over = {}) => Object.assign({ level: 'MVP', from: 'email', fields: {
  business: 'Sample Pizza Co', contactName: 'Pat Sample', contactEmail: 'pat@example.com', contactPhone: '555-0100',
  jerseyName: 'Sample Pizza', bannerChoice: 'Please design one using our logo', writeup: 'Hot slices.', facebook: 'samplepizza' } }, over);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  PASS  ' + name); };

t('levels door gives the four levels and how to pay, nothing else', () => {
  const { ctx } = world(); const r = ctx.sponsorSignupGet();
  assert.strictEqual(r.levels.map(l => l.name).join(','), 'Gameday,All-Star,MVP,Championship');
  assert.strictEqual(r.suggest, 'MVP'); assert(/^https:/.test(r.pay.online));
});
t('MVP sign-up adds one line with every field, Paid No, and tells the owner', () => {
  const { ctx, tabs, mails } = world(); const r = ctx.sponsorSignup(base());
  assert(r.ok && /^[0-9a-f]{32}$/.test(r.id), JSON.stringify(r));
  const tab = tabs['2027 Sponsor sign-ups'], head = tab.rows[0], row = tab.rows[1], get = h => row[head.indexOf(h)];
  assert.strictEqual(tab.rows.length, 2);
  assert.strictEqual(get('From'), 'Email invite'); assert.strictEqual(get('Level'), 'MVP'); assert.strictEqual(get('Amount'), 500);
  assert.strictEqual(get('Phone'), '555-0100'); assert.strictEqual(get('Name on jersey'), 'Sample Pizza');
  assert.strictEqual(get('Logo'), 'Send later'); assert.strictEqual(get('Paid'), 'No'); assert.strictEqual(get('Social'), 'samplepizza');
  assert.strictEqual(mails.length, 1); assert.strictEqual(mails[0].to, 'owner@example.org');
});
t('missing jersey, banner or bad email is refused', () => {
  const { ctx } = world();
  assert(!ctx.sponsorSignup(base({ fields: Object.assign(base().fields, { jerseyName: '' }) })).ok);
  assert(!ctx.sponsorSignup(base({ fields: Object.assign(base().fields, { bannerChoice: 'Something else' }) })).ok);
  assert(!ctx.sponsorSignup(base({ fields: Object.assign(base().fields, { contactEmail: 'nope' }) })).ok);
  assert(!ctx.sponsorSignup(base({ level: 'Platinum' })).ok);
});
t('Championship under $750 refused, Gameday takes any amount', () => {
  const { ctx, tabs } = world();
  assert(!ctx.sponsorSignup(base({ level: 'Championship', amount: 500 })).ok);
  assert(ctx.sponsorSignup(base({ level: 'Championship', amount: 1000 })).ok);
  assert(ctx.sponsorSignup(base({ level: 'Game Day', amount: '$40', from: 'website', fields: { business: 'B', contactName: 'C', contactEmail: 'c@example.com' } })).ok);
  const rows = tabs['2027 Sponsor sign-ups'].rows; assert.strictEqual(rows[2][4], 40); assert.strictEqual(rows[2][2], 'Website');
});
t('formulas are made plain text', () => {
  const { ctx, tabs } = world();
  ctx.sponsorSignup(base({ fields: Object.assign(base().fields, { business: '=HYPERLINK("x")' }) }));
  assert.strictEqual(tabs['2027 Sponsor sign-ups'].rows[1][5][0], "'");
});
t('logo is checked by its bytes and saved to its folder', () => {
  const { ctx, tabs, files } = world();
  const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  assert(!ctx.sponsorSignup(base({ files: [{ kind: 'logo', data: 'data:image/png;base64,' + Buffer.from('<svg>').toString('base64') }] })).ok);
  assert(ctx.sponsorSignup(base({ files: [{ kind: 'logo', data: png }] })).ok);
  assert.strictEqual(files.length, 1); assert(/drive\.example/.test(tabs['2027 Sponsor sign-ups'].rows[1][13]));
});
t('same Save twice answers the first id, no second line', () => {
  const { ctx, tabs } = world(); const a = ctx.sponsorSignup(base()), b = ctx.sponsorSignup(base());
  assert.strictEqual(a.id, b.id); assert.strictEqual(tabs['2027 Sponsor sign-ups'].rows.length, 2);
});
t('bot box filled: quiet ok, nothing saved', () => {
  const { ctx, tabs } = world(); const r = ctx.sponsorSignup(base({ hp: 'http://spam' }));
  assert(r.ok && !r.id); assert(!tabs['2027 Sponsor sign-ups']);
});
t('pay pick lands on their line and on Payment plans', () => {
  const { ctx, tabs } = world(); const { id } = ctx.sponsorSignup(base());
  assert(!ctx.sponsorSignupPlan({ id: 'nope', choice: 'check' }).ok);
  assert(!ctx.sponsorSignupPlan({ id, choice: 'bitcoin' }).ok);
  assert(ctx.sponsorSignupPlan({ id, choice: 'check' }).ok);
  const tab = tabs['2027 Sponsor sign-ups']; assert.strictEqual(tab.rows[1][tab.rows[0].indexOf('Pay plan')], 'Check or money order');
  const pp = tabs['Payment plans'].rows; assert.strictEqual(pp[1][4], 'Check or money order'); assert.strictEqual(pp[1][1], 'Sample Pizza Co');
});
console.log('\n' + n + ' passed, 0 failed');
