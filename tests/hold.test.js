// Run: node tests/hold.test.js   (no install needed)
// Checks the press-and-hold helper in sponsors.js with a fake button and a
// fake clock. Nothing here talks to the backend or holds any sheet data.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../sponsors.js', 'utf8');
const m = src.match(/var HOLD_MS = \d+;\n  function holdable\([\s\S]*?\n  \}\n/);
if (!m) throw new Error('holdable() not found in sponsors.js');

let now = 0, queue = [];
const clock = { now: () => now };
const raff = f => { queue.push(f); return queue.length; };
function advance(ms) { const end = now + ms; while (now < end) { now = Math.min(end, now + 16); const q = queue; queue = []; q.forEach(f => f()); } }

function fakeButton(text) {
  const on = {}, cls = new Set();
  return {
    textContent: text, disabled: false, dataset: {}, isConnected: true, style: { setProperty() {} },
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
    addEventListener: (ev, f) => (on[ev] = on[ev] || []).push(f),
    fire: (ev, e) => (on[ev] || []).forEach(f => f(Object.assign({ button: 0, preventDefault() {} }, e))),
  };
}
const holdable = new Function('window', 'Date', 'setTimeout', 'clearTimeout',
  m[0] + '\nreturn holdable;')({ requestAnimationFrame: raff, cancelAnimationFrame: () => { queue = []; } }, clock, () => 0, () => {});

let pass = 0, fail = 0;
const t = (name, fn) => { try { now = 1e12; queue = []; fn(); pass++; console.log('  PASS  ' + name); } catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };

function setup() {
  const b = fakeButton('Follow-up 1'), log = [];
  holdable(b, null, () => log.push('send'), { ms: 3000, holding: 'Keep holding to send…', tap: () => log.push('preview') });
  return { b, log };
}
t('a plain tap opens the preview and sends nothing', () => {
  const { b, log } = setup();
  b.fire('pointerdown'); advance(200); b.fire('pointerup'); b.fire('click');
  eq(log, ['preview']);
});
t('holding the full 3 seconds sends once, with no preview', () => {
  const { b, log } = setup();
  b.fire('pointerdown'); advance(3100); b.fire('pointerup'); b.fire('click');
  eq(log, ['send']);
  eq(b.textContent, 'Follow-up 1');
});
t('letting go at 2.5 seconds cancels: nothing sent', () => {
  const { b, log } = setup();
  b.fire('pointerdown'); advance(2500); b.fire('pointerup'); advance(1000);
  eq(log, []);
});
t('sliding off the button cancels too', () => {
  const { b, log } = setup();
  b.fire('pointerdown'); advance(1500); b.fire('pointercancel'); advance(2000);
  eq(log, []);
});
t('the button says to keep holding while held, and goes back after', () => {
  const { b } = setup();
  b.fire('pointerdown'); advance(100);
  eq(b.textContent, 'Keep holding to send…');
  b.fire('pointerup');
  eq(b.textContent, 'Follow-up 1');
});
t('a disabled button (already sending) ignores a hold', () => {
  const { b, log } = setup();
  b.disabled = true; b.fire('pointerdown'); advance(3500);
  eq(log, []);
});
t('other hold buttons keep the short hold and the tap-twice way', () => {
  const b = fakeButton('Save changes'), log = [];
  holdable(b, () => 'save', () => log.push('save'));
  b.fire('click'); eq([log, b.textContent], [[], 'Tap again or hold: save']);
  b.fire('click'); eq(log, ['save']);
  b.fire('pointerdown'); advance(1000); b.fire('pointerup'); b.fire('click');
  eq(log, ['save', 'save']);
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
