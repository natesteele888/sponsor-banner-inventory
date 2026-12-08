// Run: node tests/sponsorpdf.test.js   (no install needed)
// Checks the board sheet's "Create sponsor PDF": which list each row lands
// on, the totals, the towns and the page. Every name and address here is
// made up. Nothing is sent and nothing talks to Google.
const fs = require('fs'), vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };
const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected true'); };

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(read('apps-script-board-sheet/SponsorPdf.gs'), ctx);

const H = ['Company', 'Contact', 'Email', 'Phone', 'Address', 'Status', 'LYBS Owner', 'Contacted?', 'Walk-in only',
  'Tier Selected 2031', 'Amount', 'Paid?', 'Receipt sent', 'Notes', 'Found online: address', 'Paid how'];
const row = o => H.map(h => o[h] || '');
const rows = [
  row({ Company: 'Maple Bakery', Status: 'Paid', 'Tier Selected 2031': 'MVP', Amount: '$500', 'Paid?': 'Yes', Address: '1 Elm St, Testville, MA 01000' }),
  row({ Company: 'Comet Bikes', Status: 'Paid', 'Tier Selected 2031': 'Championship', Amount: '$750', 'Paid?': 'Yes', 'Paid how': 'In kind' }),
  row({ Company: 'Zebra Paint', Status: 'Paid', 'Tier Selected 2031': 'All-Star', Amount: '$300', 'Paid?': 'Yes' }),
  row({ Company: 'Owl Optics', Status: 'Signed up, not paid', 'Tier Selected 2031': 'MVP', Amount: '$500' }),
  row({ Company: 'Pine Pizza', Status: 'Contacted', Address: '9 Main St, Lunenburg, MA 01462' }),
  row({ Company: 'Fern Florist', Status: 'Contacted', 'Found online: address': '4 Oak Rd, Fitchburg, MA 01420' }),
  row({ Company: 'Glow Gym', Status: 'Contacted', Address: '12 Pond Rd, Groton, MA 01450' }),
  row({ Company: 'Lunenburg Lanes', Status: 'Contacted' }),
  row({ Company: 'Nowhere Nails', Status: 'Contacted' }),
  row({ Company: 'Quiet Quilts', Status: 'Not contacted' }),
  row({ Company: 'Walk Way Shoes', Status: 'Walk-in, not visited', 'Walk-in only': 'Yes' }),
  row({ Company: 'Gone Grill', Status: 'Not sponsoring' }),
  row({ Company: '', Status: 'Paid', Amount: '$999' })
];
const s = ctx.spdfSummary_(H, rows, ['maplebakery']);

t('season comes from the tier header', () => eq(s.season, '2031'));
t('paid, owed, pledged totals', () => eq([s.paid.length, s.paidTotal, s.owed.length, s.owedTotal], [3, 1550, 1, 500]));
t('in-kind is counted and named', () => eq(s.inKind.map(x => x.name), ['Comet Bikes']));
t('packet back splits paid', () => eq([s.paidBack.map(x => x.name), s.paidOut.map(x => x.name)], [['Maple Bakery'], ['Comet Bikes', 'Zebra Paint']]));
t('paid sorted by level, then name', () => eq(s.paid.map(x => x.level), ['Championship', 'MVP', 'All-Star']));
t('waiting, not reached and walk-ins', () => eq([s.waiting.length, s.notReached.map(x => x.name), s.walkins.map(x => x.name)], [5, ['Quiet Quilts'], ['Walk Way Shoes']]));
t('not sponsoring and blank names are left off', () => ok(!JSON.stringify(s).includes('Gone Grill') && !JSON.stringify(s).includes('999')));
t('towns: home towns first, then nearby, then not on file', () =>
  eq(s.waitingTowns.map(g => g.town + ' ' + g.rows.length), ['Lunenburg 2', 'Fitchburg 1', 'Nearby towns 1', 'Town not on file 1']));
t('a home town in the business name counts', () => eq(ctx.spdfTown_('', '', 'Lunenburg Lanes'), 'Lunenburg'));
t('town from a street address with no comma before it', () => eq(ctx.spdfTown_('22 Shore Ave Testport, MA 01999'), 'Testport'));
t('town with zip and USA', () => eq(ctx.spdfTown_('5 Hill Rd, West Testford, MA 01888, USA'), 'West Testford'));
t('no address: no town', () => eq(ctx.spdfTown_('', ''), ''));
t('packets sheet missing: paid shown as one list', () => {
  const n = ctx.spdfSummary_(H, rows, null);
  const html = ctx.spdfHtml_(n, 'January 1, 2031');
  ok(/Paid \(3\)/.test(html) && /could not be read/.test(html));
});
const html = ctx.spdfHtml_(s, 'January 1, 2031');
t('three pages', () => eq((html.match(/class="page"/g) || []).length, 2));
t('totals on page 1', () => ok(html.includes('$1,550') && html.includes('$500') && html.includes('$2,050') && html.includes('Comet Bikes $750')));
t('no dollar amount next to a sponsor in the lists', () => {
  const lists = html.slice(html.indexOf('</table>'));
  ok(!/\$\d/.test(lists.replace(/Comet Bikes \$750/g, '')), 'found a $ amount in a list');
});
t('a box for each name on pages 2 and 3', () => eq((html.match(/class="box"/g) || []).length, 5 + 1 + 1));
t('nearby names carry their town', () => ok(html.includes('Glow Gym <span class="tn">(Groton)</span>')));
t('names are escaped', () => {
  const e = ctx.spdfSummary_(H, [row({ Company: 'A<b>&C', Status: 'Contacted' })], []);
  ok(ctx.spdfHtml_(e, 'x').includes('A&lt;b&gt;&amp;C'));
});
t('money text', () => eq([ctx.spdfMoneyText_(12100), ctx.spdfMoney_('$1,000'), ctx.spdfMoney_('')], ['$12,100', 1000, 0]));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
