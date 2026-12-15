// Callouts calendar: what each Tue/Thu/Sat shows and what tapping a day offers, with sample sponsors only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../sponsors.js'), 'utf8');
const a = src.indexOf('  // ---------- Callouts tab'), b = src.indexOf('  // Tap the flag: pick the day it went out');
assert(a > 0 && b > a, 'callouts code found');
const pickFn = n => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
const L = { 'Championship': 'champ', 'MVP': 'mvp', 'All-Star': 'allstar' };
const rows = [
  { row: 2, company: 'Sample School', tier: 'MVP', amount: 500, paid: true, fbCallout: '2026-12-15', fbPlan: '2026-12-15' },
  { row: 3, company: 'Sample Fitness', tier: 'Championship', amount: 750, paid: true, fbPlan: '2026-12-17', fbSched: true },
  { row: 4, company: 'Example Realty', tier: 'MVP', amount: 500, paid: true, fbPlan: '2026-12-19' },
  { row: 5, company: 'Wrong Day Co', tier: 'MVP', amount: 500, paid: true, fbPlan: '2026-12-31' },
  { row: 6, company: 'Demo Plumbing', tier: 'MVP', amount: 500, paid: true, paidText: '12/14/2026' },
  { row: 7, company: 'Example Pizza', tier: 'Championship', amount: 750, paid: true },
  { row: 8, company: 'Late Co', tier: 'MVP', amount: 500, paid: true, fbPlan: '2026-12-12' },
  { row: 9, company: 'Unpaid Co', tier: 'MVP', amount: 500, paid: false }
];
const box = { innerHTML: '', classList: { remove() {}, add() {} } };
const ctx = {
  S: { book: {} }, $: q => q === '#spCallouts' ? box : null, $$: () => [],
  A: () => ({ esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') }),
  sponsors: () => rows, levelKey: t => L[t] || '', isIn: s => s.amount > 0,
  todayDay: () => '2026-12-15', sheetDay: v => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v || ''); return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : ''; },
  shownName: n => n, canEdit: () => true, sponsorAt: () => null, load() {}
};
vm.createContext(ctx);
vm.runInContext(pickFn('fbWanted') + '\n' + pickFn('fmtDay') + '\n' + src.slice(a, b), ctx);
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const cell = (h, d) => { const i = h.indexOf('data-coday="' + d + '"'); return h.slice(i, h.indexOf('</', h.indexOf('<span class="d">', i) + 30) > 0 ? h.indexOf('data-coday="', i + 10) : h.length); };
ctx.renderCallouts();
let h = box.innerHTML;
ok(h.includes('data-coview="cal" aria-pressed="true"') && h.includes('December 2026'), 'calendar is the default and opens on this month');
ok(/<b>1<\/b><span>Posted/.test(h) && /<b>4<\/b><span>Coming up/.test(h) && /<b>2<\/b><span>Need a day/.test(h), 'counts');
ok(cell(h, '2026-12-15').includes('chip posted') && cell(h, '2026-12-15').includes('✓ Sample School'), 'posted shows on its day');
ok(cell(h, '2026-12-17').includes('chip sched') && cell(h, '2026-12-17').includes('Champ · 9 AM'), 'scheduled Thursday, Championship at 9');
ok(cell(h, '2026-12-19').includes('chip plan') && cell(h, '2026-12-19').includes('MVP · 8 AM'), 'planned Saturday at 8');
ok(cell(h, '2026-12-22').includes('chip open'), 'free Tuesday shows Open');
ok(cell(h, '2026-12-24').includes('Christmas Eve') && !cell(h, '2026-12-24').includes('<button'), 'Christmas Eve is no post');
ok(cell(h, '2026-12-31').includes('chip plan warn'), 'MVP on a Thursday is outlined');
ok(cell(h, '2026-12-12').includes('warn'), 'a passed day still planned is outlined');
ok(!cell(h, '2026-12-08').includes('chip open'), 'no Open on passed days');
ok(h.includes('Needs a day:</b> Demo Plumbing') && h.includes('Example Pizza') && !h.includes('Unpaid Co') && h.includes('1 more MVP or Championship sponsor said yes'), 'needs-a-day line and unpaid note');
ctx.S.coDay = '2026-12-22'; ctx.renderCallouts(); h = box.innerHTML;
ok(h.includes('co-sheet') && h.includes('Book this day: needs a day') && h.indexOf('Demo Plumbing') < h.indexOf('Example Pizza', h.indexOf('co-sheet')), 'open Tuesday offers the MVP first');
ok(h.includes('Or move one here') && h.includes('now Thu, Dec 31'), 'and lets you move one there');
ctx.S.coDay = '2026-12-17'; ctx.renderCallouts(); h = box.innerHTML.slice(box.innerHTML.indexOf('co-sheet'));
ok(h.includes('Sample Fitness') && h.includes('data-coact="sched"') && h.includes(' checked') && !h.includes('data-coact="posted"') && h.includes('Swap in'), 'future booked day: Meta box, swap, no It went out');
ctx.S.coDay = '2026-12-12'; ctx.renderCallouts(); h = box.innerHTML.slice(box.innerHTML.indexOf('co-sheet'));
ok(h.includes('data-coact="posted"') && h.includes('This day has passed') && h.includes('Went out this day?') && h.includes('data-coact="wentout"'), 'passed day: mark it went out');
ctx.S.coDay = '2026-12-15'; ctx.renderCallouts(); h = box.innerHTML.slice(box.innerHTML.indexOf('co-sheet'));
ok(h.includes('data-coact="undone"') && !h.includes('Book this day'), 'posted day: Not posted only');
ctx.S.coMon = { y: 2026, m: 11 }; ctx.S.coDay = ''; ctx.canEdit = () => false; ctx.renderCallouts();
ok(!box.innerHTML.includes('<button type="button" aria-label') && !box.innerHTML.includes('co-sheet'), 'viewers see the calendar but cannot tap days');
ctx.S.coView = 'list'; ctx.renderCallouts();
ok(box.innerHTML.includes('>Coming up</h2>') && !box.innerHTML.includes('co-cal'), 'List still there');
console.log('callouts calendar: ' + n + ' checks pass');
