// Run: node tests/spots.test.js   (no install needed)
// Checks the numbered banner spots (spots.js) and the backend's "one sponsor
// per spot" rule (seasonSpot in Season.gs). Made-up names only.
const fs = require('fs');
global.window = {};
require('../spots.js');
const Sp = window.Spots;
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const FIELDS = ['mcnally', 'marshall-baseball', 'marshall-softball'].filter(Sp.has);

FIELDS.forEach(f => {
  const list = Sp.list(f);
  t(f + ': every spot has its own number, and no panel is missing', () => {
    eq(new Set(list.map(p => p.id)).size, list.length);
    const by = {};
    list.forEach(p => { const m = /^(?:(.+)-)?(\d+)$/.exec(p.id); (by[m[1] || 'OF'] = by[m[1] || 'OF'] || []).push(Number(m[2])); });
    Object.keys(by).forEach(k => eq(by[k].slice().sort((a, b) => a - b), by[k].map((_, i) => i + 1), k));
  });
  t(f + ': panels are the size of real fence panels', () => list.forEach(p => {
    const w = Math.hypot(p.a[0] - p.b[0], p.a[1] - p.b[1]);
    if (w < 5 || w > 13) throw new Error(p.id + ' is ' + w.toFixed(1) + ' ft');
  }));
  t(f + ': every view draws, and every spot can be tapped from up close', () => {
    const who = id => id === list[0].id ? { name: '<b>Sample & Co</b>', level: 'mvp' } : null;
    const go = (v, sel) => Sp.draw(f, { W: 366, H: 271, cam: Sp.camFor(f, v, sel, 366, 271), sel, who, esc });
    Sp.fence(f).views.forEach(v => { const o = go(v.id); if (/NaN|undefined|Infinity/.test(o.svg)) throw new Error('bad number in ' + v.id); });
    list.forEach(p => {
      const o = go('spot', p.id), h = o.hits.find(x => x.id === p.id);
      if (!h || h.x < 100 || h.x > 266 || h.y < 40 || h.y > 230 || h.w < 40) throw new Error(p.id + ' ' + JSON.stringify(h));
      if (/<b>|NaN/.test(o.svg)) throw new Error('unsafe or bad drawing at ' + p.id);
    });
  });
});
t('a saved spot reads back; anything else is ignored', () => {
  eq(Sp.parse('mcnally:12'), { field: 'mcnally', id: '12' });
  eq(Sp.parse(Sp.format('mcnally', '1B-4')), { field: 'mcnally', id: '1B-4' });
  ['', 'mcnally:29', 'mcnally:0', 'nowhere:1', 'spot:mcnally@30,30', null].forEach(x => eq(Sp.parse(x), null, x));
  eq(Sp.format('mcnally', '99'), '');
});

// the backend rule
const src = fs.readFileSync(__dirname + '/../apps-script/Season.gs', 'utf8');
const body = src.match(/function findSeasonRow_[\s\S]*?\n\}\n/)[0] + src.match(/function seasonSpot[\s\S]*?\n\}\n/)[0];
function backend(rows, locked, notEditor) {
  const log = [];
  const fn = new Function('underRateLimit', 'fail', 'ok', 'clean', 'lockOn_', 'lockOff_', 'canEditSponsors_', 'EDITORS_ONLY', 'SAVE_BUSY', 'readSeason_', 'writeFields_', body + '\nreturn seasonSpot;')(
    () => true, e => ({ ok: false, error: e }), o => Object.assign({ ok: true }, o), (v, n) => String(v == null ? '' : v).trim().slice(0, n),
    () => { log.push('lock'); return !locked; }, () => log.push('unlock'), () => !notEditor, 'editors only', 'busy',
    () => ({ rows, header: [], sheet: {} }), (s, h, n, f) => { rows.find(r => r._row === n).spot = f.spot; log.push('write'); });
  return { fn, log };
}
const rows = () => [{ _row: 2, key: 'a', company: 'Sample A', spot: 'mcnally:12' }, { _row: 3, key: 'b', company: 'Sample B', spot: '' }];
t('backend: a taken spot is refused, by name, and nothing is written', () => {
  const r = rows(), b = backend(r); eq(b.fn({ key: 'b', spot: 'mcnally:12' }), { ok: false, error: 'Sample A already has that spot.' }); eq(b.log, ['lock', 'unlock']); eq(r[1].spot, '');
});
t('backend: saves, moves, saves again and takes off', () => {
  const r = rows(), b = backend(r);
  eq(b.fn({ key: 'a', spot: 'mcnally:12' }).ok, true); eq(b.fn({ key: 'a', spot: 'mcnally:1B-4' }).ok, true); eq(b.fn({ key: 'b', spot: 'mcnally:12' }).ok, true);
  eq(b.fn({ key: 'a', spot: '' }).ok, true); eq(r.map(x => x.spot), ['', 'mcnally:12']);
});
t('backend: junk, an unknown sponsor and a busy lock are refused', () => {
  eq(backend(rows()).fn({ key: 'a', spot: '=IMPORTXML(1)' }).ok, false); eq(backend(rows()).fn({ key: 'zz', spot: 'mcnally:1' }).ok, false);
  const r = rows(); eq(backend(r, true).fn({ key: 'b', spot: 'mcnally:1' }).ok, false); eq(r[1].spot, '');
});
t('backend: only a sponsorship editor can place a banner', () => {
  const r = rows(), b = backend(r, false, true); eq(b.fn({ key: 'b', spot: 'mcnally:1' }), { ok: false, error: 'editors only' }); eq(b.log, []); eq(r[1].spot, '');
});
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
