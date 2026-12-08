// Run: node tests/paynudge.test.js   (no install needed)
// The payment reminder sends sponsors straight to the payment page, not the
// Become a Sponsor page (whose level buttons open the sign-up form again).
// Every name here is made up. Nothing is sent and nothing talks to Google.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected true'); };

const ctx = { console, RECEIPT_ORG: 'Example Youth Baseball', outreachSign_: () => 'Sam Example', nudgeHtml_: t => t,
  sponsorPerks_: () => 'your perks', PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) } };
vm.createContext(ctx);
vm.runInContext(read('apps-script/PayNudge.gs'), ctx);
const s = { payUrl: 'https://pay.example.test/donate', levels: 'https://levels.example.test/sponsor', address: 'PO Box 1, Testville' };

t('signed up at $500: payment page link, pick $500, no form again', () => {
  const m = ctx.payNudgeEmail_({ contact: 'Pat Example', company: 'Example Bakery', tier: 'MVP', amount: 500 }, s).text;
  ok(m.includes(s.payUrl), 'pay link'); ok(!m.includes(s.levels), 'no levels page');
  ok(m.includes('Pick $500.')); ok(/no need to fill out the sign-up form again/.test(m)); ok(m.includes('Put Example Bakery in Comments'));
});
t('other amounts go under Other', () => {
  const m = ctx.payNudgeEmail_({ contact: 'Pat', company: 'Example Bakery', tier: 'All-Star', amount: 300 }, s).text;
  ok(m.includes('Tap Other and type $300.'));
});
t('no level yet: levels page to pick, then the payment page', () => {
  const m = ctx.payNudgeEmail_({ contact: 'Pat', company: 'Example Bakery', tier: '', amount: 0 }, s).text;
  ok(m.includes(s.levels) && m.includes(s.payUrl) && m.indexOf(s.levels) < m.indexOf(s.payUrl));
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
