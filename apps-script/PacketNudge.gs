/**
 * Packet reminders: paid sponsors whose info packet went out and hasn't come
 * back. Lives next to Code.gs (Files → + → Script, "PacketNudge").
 *
 * The Sponsors tab shows a Preview reminder button on the sponsor's card once
 * the packet has been out PACKET_NUDGE_FIRST_DAYS with nothing back, then
 * again PACKET_NUDGE_DAYS after the last reminder. A board member previews it
 * and taps Send. Nothing is ever sent on a schedule. (Nate, Dec 3)
 *
 * When the packet went out: the day the thank-you with the packet link went,
 * or the day the receipt went (the receipt carries the packet link).
 * Back: they sent it from their link, or the Packets sheet has their business.
 * The day each reminder goes is kept in a Script Property, and on the board
 * copy's "Last follow-up" cell for the record.
 *
 * Uses the same switches as the payment reminders: NUDGES_LIVE "on" sends to
 * sponsors; anything else sends tests to RECEIPTS_TEST_TO only.
 */

var PACKET_NUDGE_FIRST_DAYS = 10;
var PACKET_NUDGE_DAYS = 7;
var PACKET_NUDGES_PROP = 'PACKET_NUDGES_' + SEASON;

// { sponsor key: day } (LogStore.gs).
function packetNudgeLog_() { return logLoad_(PACKET_NUDGES_PROP); }

// A business name as a match key: brackets, "&" and punctuation don't count.
function packetNameKey_(n) {
  return String(n || '').replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
}

// Keys of every business whose packet came back, from their link or the sheet.
// null when the packets can't be read just now: then nobody is called late.
function packetBackKeys_() {
  var keys = [];
  try {
    var p = sponsorPackets();
    (p.received || []).forEach(function (x) { keys.push(packetNameKey_(x.company)); });
    var bc = -1;
    (p.headers || []).forEach(function (h, i) { if (bc < 0 && /^business/i.test(String(h))) bc = i; });
    if (bc >= 0) (p.rows || []).forEach(function (r) { keys.push(packetNameKey_(r.cells[bc])); });
  } catch (e) { console.log('packet back keys: ' + e); return null; }
  return keys.filter(String);
}
function packetIsBack_(company, keys) {
  var k = packetNameKey_(company);
  return !!k && keys.some(function (b) {
    return b === k || (b.length >= 6 && k.length >= 6 && (b.indexOf(k) === 0 || k.indexOf(b) === 0));
  });
}

// Paid sponsors whose packet is out and not back, with whether a reminder is due.
function packetNudgeRows_(today) {
  today = today || dayOf_(new Date());
  var back = packetBackKeys_(), log = packetNudgeLog_(), out = [];
  if (!back) return out;
  receiptRows_().forEach(function (r) {
    var sent = r.thanked || (r.status === 'sent' ? String(r.at || '').slice(0, 10) : '');
    sent = sheetDay_(sent);
    if (!sent || packetIsBack_(r.company, back)) return;
    var key = companyKey_(r.company) + '|' + r.email.toLowerCase();
    var last = sheetDay_(log[key] || '');
    var due = last ? daysApart_(last, today) >= PACKET_NUDGE_DAYS : daysApart_(sent, today) >= PACKET_NUDGE_FIRST_DAYS;
    out.push({ key: key, row: r.row, company: r.company, contact: r.contact, email: r.email, tier: r.tier, inKind: r.inKind,
               sent: sent, last: last, due: due, r: r });
  });
  return out;
}

// One sponsor's packet reminder (Nate, Dec 8): a soft nudge. Thanks again,
// the packet went along a while back and hasn't come back, we want the right
// info for the site, please send it back. No sent date.
function packetNudgeEmail_(x, link) {
  var first = String(x.contact || '').trim().split(/\s+/)[0] || '';
  var biz = x.company || 'your business';
  var sign = '';
  try { sign = outreachSign_(); } catch (e) { console.log('packet nudge sign: ' + e); }
  var lines = ['Hi ' + (first || biz + ' team') + ','];
  lines.push('Thanks again for sponsoring LYBS this season!');
  lines.push('We sent your sponsor packet along a little while back and haven’t gotten it back yet. ' +
    'We want to make sure we have all the correct info to add you to our site and get everything set up for you.');
  lines.push('Whenever you get a chance, could you fill it out and send it back?\n' + link);
  lines.push('Thanks!\n' + (sign || RECEIPT_ORG));
  var text = lines.join('\n\n');
  return { subject: 'Your LYBS sponsor packet', text: text, html: nudgeHtml_(text, true) };
}

function packetNudgeLink_(x) {
  var link = sponsorPageLink_(x.r);
  if (!link) { var s = receiptSettings_(); link = s.packetUrl || ''; }
  return link;
}

function findPacketNudgeRow_(data) {
  return packetNudgeRows_().filter(function (x) {
    return data.key ? x.key === String(data.key) : Number(x.row) === Number(data.row);
  })[0] || null;
}

// ---------- the app's actions ----------

// Who has a packet out, for the cards: when it went, the last reminder, due or not.
function packetNudgeList() {
  return { days: PACKET_NUDGE_DAYS, firstDays: PACKET_NUDGE_FIRST_DAYS,
    items: packetNudgeRows_().map(function (x) { return { key: x.key, row: x.row, company: x.company, sent: x.sent, last: x.last, due: x.due }; }) };
}

function packetNudgePreview(data) {
  var x = findPacketNudgeRow_(data || {});
  if (!x) return fail('Their packet is back, or it hasn’t gone out yet. Refresh.');
  var link = packetNudgeLink_(x);
  if (!link) return fail('There is no packet link for them, so there is nothing to send.');
  var s = payNudgeSettings_(), m = packetNudgeEmail_(x, link);
  return ok({ key: x.key, subject: m.subject, text: m.text, html: m.html, to: s.live ? x.email : s.testTo, live: s.live, due: x.due, via: senderSettings_().via });
}

// One tap from a sponsorship editor sends one reminder. Never called on a schedule.
function packetNudgeSend(data) {
  if (!canEditSponsors_()) return fail('Only the sponsorship editors can send a reminder.');
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var s = payNudgeSettings_();
  if (!s.live && !s.testTo) return fail('Reminders are in test mode with no test address set.');
  if (!lockOn_(10000)) return fail('Someone else is sending one right now. Try again in a moment.');
  try {
    var x = findPacketNudgeRow_({ key: data && data.key });
    if (!x) return fail('Their packet is back, or it hasn’t gone out yet. Refresh.');
    if (!x.due) return fail('A packet reminder isn\'t due for them yet.');
    var link = packetNudgeLink_(x);
    if (!link) return fail('There is no packet link for them, so there is nothing to send.');
    var m = packetNudgeEmail_(x, link);
    var ed = editedNudge_(data);
    if (ed && ed.error) return fail(ed.error);
    if (ed) m = { subject: ed.subject, text: ed.text, html: nudgeHtml_(ed.text, true) };
    var send = function () { return leagueSend_({ kind: 'followup', company: x.company, to: s.live ? x.email : s.testTo, subject: m.subject, text: m.text, html: m.html, live: s.live }); };
    var how = s.live ? sendOnce_('packet', x.key + '|' + (x.last || 'first'), send, function (day) { logPut_(PACKET_NUDGES_PROP, x.key, day); }) : send();
    if (!how.ok) return fail(how.error);
    var at = dayOf_(new Date());
    if (s.live) noteOnBoardCopy_(x.company, 'Last follow-up', at + ' Packet reminder');
    return ok({ message: s.live ? 'Reminder sent to ' + x.email + '.' : 'Test reminder sent to the test address.', sent: !!s.live, at: at });
  } finally {
    lockOff_();
  }
}
