// What sponsorSheet() tells the jersey order: each sponsor's level, paid, team
// and jersey name, and what they asked for on the sign-up form or their packet.
// Run: node tests/jerseyasks.test.js   (no install). Everything here is made up.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const gs = f => fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8');
const pick = (src, n) => { const i = src.indexOf('function ' + n + '('); let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); } };

function run(tabs, packets, props) {
  const sheet = name => tabs[name] && { getDataRange: () => ({ getDisplayValues: () => tabs[name] }) };
  const ss = { getSheetByName: n => sheet(n) || null, getName: () => 'Sample book', getUrl: () => 'https://sheets.example/x' };
  const ctx = { console: { log() {} }, SEASON: '2027', ENTRY_TAB: 'Enter sponsors here', SPONSOR_TAB: '2027 sponsors', ONLINE_TAB: 'OnlineLogs', SIGNUP_TAB: '2027 Sponsor sign-ups',
    SPONSOR_TEAM_PREFIX: 'SPONSOR_TEAM_2027_', sponsorSpreadsheet_: () => ss,
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '', getProperties: () => props || {} }) },
    sponsorPackets: () => { if (!packets) throw new Error('packets sheet gone'); return packets; }, snapRead_: (n, f, build) => build() };
  vm.createContext(ctx);
  vm.runInContext(['companyKey_', 'headerRow_', 'sponsorTabName_', 'sponsorTeams_', 'sheetRows_', 'sponsorAsks_', 'sponsorSheet'].map(n => pick(gs('Season.gs'), n)).join('\n'), ctx);
  return JSON.parse(JSON.stringify(vm.runInContext('sponsorSheet()', ctx)));
}
const MAIN = [['Company', 'Contact', 'Email', 'Phone', 'Tier Selected 2027', 'Amount', 'Paid?', 'Associated Team', 'Name on jersey', 'Notes'],
  ['Oak Cafe', 'Pat Sample', 'pat@example.com', '555-0100', 'MVP', '$500', 'Yes', '', 'The Oak', 'private note'],
  ['Elm Law P.C.', 'Sam Sample', 'sam@example.com', '555-0101', 'All-Star', '$300', '', 'T-Ball Scoops', '', '']];
const SIGN = [['When', 'Id', 'From', 'Level', 'Amount', 'Business', 'Contact name', 'Email', 'Phone', 'Name on jersey', 'Website', 'Social', 'Write-up', 'Logo', 'Banner', 'Sponsoring', 'Comments'],
  ['12/20/2026', 'secret-id', 'Website', 'MVP', '500', 'Oak Cafe', 'Pat Sample', 'pat@example.com', '555-0100', 'The Oak', '', '', '', '', '', 'Minor’s baseball ', 'call me']];
const PACK = { headers: ['Submitted', 'Status', 'Level', 'Business name (website)', 'Name on jersey', 'Contact name', 'Email', 'Sponsoring a player/team/division'],
  rows: [{ row: 2, cells: ['', 'New', 'All-Star', 'Elm Law P.C.', 'Same as last year', 'Sam Sample', 'sam@example.com', 'the team Ada Finch plays on'] }] };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

t('asks from the sign-up tab and the packets come along', () => {
  const r = run({ 'Enter sponsors here': MAIN, '2027 Sponsor sign-ups': SIGN }, PACK);
  assert.deepStrictEqual(r.asks, [{ company: 'Oak Cafe', ask: 'Minor’s baseball', jerseyName: 'The Oak', signup: true },
    { company: 'Elm Law P.C.', ask: 'the team Ada Finch plays on', jerseyName: 'Same as last year', signup: false }]);
});
t('no contact, comment, note or link id leaves', () => assert.doesNotMatch(JSON.stringify(run({ 'Enter sponsors here': MAIN, '2027 Sponsor sign-ups': SIGN }, PACK)), /example\.com"|Sample"|555-|call me|private note|secret-id/));
t('no sign-up tab and no packets sheet: the sheet still answers', () => {
  const r = run({ 'Enter sponsors here': MAIN }, null); assert.deepStrictEqual(r.asks, []); assert.strictEqual(r.sponsors.length, 2); assert.strictEqual(r.sponsors[0].jerseyName, 'The Oak');
});
t('a team picked in the app beats the sheet’s own cell', () => {
  const r = run({ 'Enter sponsors here': MAIN }, PACK, { SPONSOR_TEAM_2027_elmlaw: JSON.stringify({ key: 'elmlaw', division: 'Baseball Minors', team: 'Blue' }) });
  assert.strictEqual(r.sponsors[1].team, 'Baseball Minors Blue'); assert.strictEqual(r.sponsors[0].team, '');
});
t('a company renamed on the sheet: the team picked under its old name is reported, not lost', () => {
  const r = run({ 'Enter sponsors here': MAIN }, PACK, { SPONSOR_TEAM_2027_oldoak: JSON.stringify({ key: 'oldoak', company: 'Old Oak', division: 'T-Ball', team: 'Pups' }), SPONSOR_TEAM_2027_x: JSON.stringify({ key: 'x', company: 'X', imageFileId: 'f' }) });
  assert.deepStrictEqual(r.lostPicks, [{ company: 'Old Oak', team: 'T-Ball Pups' }]);
});
console.log(n + ' passed');
