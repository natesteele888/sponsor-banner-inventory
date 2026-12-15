// Callouts tab: who lands in Coming up, Needs a day, Posted and the group thank-you, with sample sponsors only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../sponsors.js'), 'utf8');
const a = src.indexOf('  // ---------- Callouts tab'), b = src.indexOf('  // Tap the flag: pick the day it went out');
assert(a > 0 && b > a, 'callouts code found');
const pickFn = n => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };
const ymd = x => x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
// next Thursday and the Tuesday after it
const nextDow = (w, from) => { const d = new Date(); d.setDate(d.getDate() + (from || 1)); while (d.getDay() !== w) d.setDate(d.getDate() + 1); return ymd(d); };
const thu = nextDow(4), tue = nextDow(2, 8);
const L = { 'Championship': 'champ', 'MVP': 'mvp', 'All-Star': 'allstar', 'Gameday': 'gameday' };
const rows = [
  { row: 2, company: 'Sample Fitness', tier: 'Championship', amount: 750, paid: true, fbPlan: thu, fbSched: true },
  { row: 3, company: 'Example Realty', tier: 'MVP', amount: 500, paid: true, fbPlan: tue },
  { row: 4, company: 'Demo Plumbing', tier: 'MVP', amount: 500, paid: true, paidText: '12/14/2026' },
  { row: 5, company: 'Sample School', tier: 'MVP', amount: 500, paid: true, fbCallout: plus(-1), fbPlan: plus(-1) },
  { row: 6, company: 'Unpaid Co', tier: 'MVP', amount: 500, paid: false },
  { row: 7, company: 'Sample Orthodontics', tier: 'All-Star', amount: 300, paid: true },
  { row: 8, company: 'Wrong Day Co', tier: 'MVP', amount: 500, paid: true, fbPlan: nextDow(4, 15) }
];
const box = { innerHTML: '', classList: { remove() { box.shown = true; }, add() { box.shown = false; } } };
const ctx = {
  S: { book: {}, coView: 'list' }, $: q => q === '#spCallouts' ? box : null, $$: () => [],
  A: () => ({ esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') }),
  sponsors: () => rows, levelKey: t => L[t] || '', isIn: s => s.amount > 0,
  todayDay: () => ymd(new Date()), sheetDay: v => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v || ''); return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : ''; },
  shownName: n => n, canEdit: () => true, sponsorAt: () => null, load() {}
};
vm.createContext(ctx);
vm.runInContext(pickFn('fbWanted') + '\n' + pickFn('fmtDay') + '\n' + src.slice(a, b), ctx);
ctx.renderCallouts();
const h = box.innerHTML;
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const section = (title, next) => { const i = h.indexOf('>' + title); const j = next ? h.indexOf('>' + next, i) : h.length; return h.slice(i, j); };
const up = section('Coming up</h2>', 'Needs a day'), need = section('Needs a day', 'Posted'), posted = section('Posted', 'Group thank-you'), group = section('Group thank-you');
ok(box.shown, 'box shows once the book is in');
ok(up.includes('Sample Fitness') && up.includes('✓ Scheduled in Meta'), 'scheduled one in Coming up');
ok(up.includes('Example Realty') && up.includes('Planned'), 'planned one in Coming up');
ok(up.indexOf('Sample Fitness') < up.indexOf('Example Realty'), 'in date order');
ok(up.includes('Open slot'), 'open slots shown between planned posts');
ok(up.includes('Thursday is usually for Championship'), 'MVP on a Thursday is flagged');
ok(need.includes('Demo Plumbing') && need.includes('Dec 14') && need.includes('Next open:'), 'paid with no day in Needs a day, with paid day and next open slot');
ok(!h.includes('Unpaid Co') && need.includes('1 more MVP or Championship sponsor said yes'), 'unpaid yes left out, counted');
ok(posted.includes('Sample School') && !up.includes('Sample School'), 'posted one only under Posted');
ok(/✓ Posted [A-Z][a-z]{2} [A-Z][a-z]{2} \d+/.test(posted), 'posted rows show the day it went out');
ok(group.includes('Sample Orthodontics') && !up.includes('Sample Orthodontics'), 'All-Star in the group thank-you only');
ok(/<b>1<\/b><span>Posted/.test(h) && /<b>3<\/b><span>Coming up/.test(h) && /<b>1<\/b><span>Need a day/.test(h), 'counts');
ok(ctx.coNeedCount() === 1, 'tab badge count');
ctx.S.coOpen = 3; ctx.renderCallouts();
ok(box.innerHTML.includes('data-co="save"') && box.innerHTML.includes('Take off schedule'), 'tapping a row opens its editor');
ctx.canEdit = () => false; ctx.S.coOpen = 3; ctx.renderCallouts();
ok(!box.innerHTML.includes('data-co='), 'no editing for viewers');
console.log('callouts tab: ' + n + ' checks pass');
