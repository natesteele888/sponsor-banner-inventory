/**
 * New sponsors sign up themselves (Nate, Dec 15): pick a level, fill in
 * their info, Save, then pick how they'll pay. Two ways in, one save:
 *   email    the invite's "Become a sponsor" button opens sponsor.html?join
 *            (the dark blue level page)
 *   website  the Become a Sponsor page's own pop-up (docs/website/
 *            become-a-sponsor-signup-popup.html), right after Choose <level>
 * Both send the same fields here, so the board has who, the level and all
 * their info at sign-up and only waits on the payment.
 *
 * Lives next to Code.gs (Files → + → Script, "Signup").
 *
 * Public doors, no sign-in:
 *   sponsorSignupGet   the levels and how to pay. Nothing about any sponsor.
 *   sponsorSignup      ADDS one line to its own tab, "<season> Sponsor
 *                      sign-ups", in the sponsorship spreadsheet, and the
 *                      logo (if attached) to its own folder beside the
 *                      packets. Answers only a long random id for this
 *                      sign-up. Emails the script owner, never the sponsor.
 *   sponsorSignupPlan  with that id, records their pay pick on their line
 *                      and on its one line on "Payment plans", so the app's
 *                      cards show it.
 * Nothing here reads back, changes or deletes the board's sponsor rows.
 *
 * Limits: short, cleaned text (no formulas); one file up to 15 MB, checked
 * by its bytes; at most SIGNUP_MAX_PER_HOUR sign-ups and pay picks an hour in
 * all; the same info once every ten minutes (a second Save answers the first
 * id); a few pay pick changes per sign-up; a hidden box that only bots fill in.
 * A flood of junk never costs a real sign-up: past the day's upload limit the
 * line is saved without its logo, and past the hour's few alert emails the
 * lines keep saving and the next alert says how many came in.
 */

var SIGNUP_TAB = SEASON + ' Sponsor sign-ups';
var SIGNUP_HEAD = ['When', 'Id', 'From', 'Level', 'Amount', 'Business', 'Contact name', 'Email', 'Phone', 'Name on jersey',
  'Website', 'Social', 'Write-up', 'Logo', 'Banner', 'Sponsoring', 'Comments', 'Pay plan', 'Pay plan at', 'Paid'];
var SIGNUP_MAX_PER_HOUR = 200;
var SIGNUP_ALERTS_PER_HOUR = 5;    // emails to the owner, who has a daily Gmail limit
var SIGNUP_ALERTS_PER_DAY = 20;    // the same limit pays for receipts
var SIGNUP_UPLOADS_PER_DAY = 200 * 1024 * 1024;
var SIGNUP_PLAN_CHANGES = 6;       // pay picks saved per sign-up
// Today's uploads and alerts, and alerts still owed: { day, bytes, alerts, held }.
var SIGNUP_DAY_PROP = 'SIGNUP_DAY';
var SIGNUP_FROM = { email: 'Email invite', website: 'Website' };
var SIGNUP_DONATE_DEFAULT = 'https://www.lunenburgybs.com/donate';

function sponsorSignupGet() {
  var pay = payOptions_();
  if (!pay.online) pay.online = SIGNUP_DONATE_DEFAULT;
  if (!pay.address) pay.address = 'PO Box 314, Lunenburg, MA 01462';
  return ok({
    signup: true, season: SEASON, deadline: INFO_DEADLINE, company: '', suggest: 'MVP',
    levels: sponsorLevels_().map(function (l) {
      return { name: l.name, price: l.price, plus: !!l.plus, jersey: !!l.jersey, logo: !!l.logo, writeup: l.writeup,
               banner: !!l.banner, photo: !!l.photo, social: l.social || 0, state: 'pick' };
    }),
    pay: { online: pay.online, checkTo: pay.checkTo, address: pay.address }
  });
}

// Checks and cleans what they sent. Returns { error } or { v, level }.
function signupFields_(data, levels) {
  var f = data.fields || {};
  var level = levelNamed_(levels, data.level);
  if (!level) return { error: 'Please pick a sponsorship level.' };
  var amount = level.price;
  if (!level.price || level.plus) {
    amount = Math.round(Number(String(data.amount || '').replace(/[$,\s]/g, '')) * 100) / 100;
    var least = Math.max(1, level.price);
    if (!(amount >= least) || amount > 100000) {
      return { error: level.price ? level.name + ' starts at ' + money_(level.price) + '.' : 'Please add the amount you would like to give.' };
    }
  }
  var email = firstEmail_(f.contactEmail);
  var v = {
    business: clean(String(f.business || '').trim(), 200), contactName: clean(String(f.contactName || '').trim(), 200),
    email: email, phone: clean(f.contactPhone, 60),
    jersey: level.jersey ? clean(String(f.jerseyName || '').trim(), 120) : '',
    website: clean(f.website, 300),
    social: clean([f.facebook, f.instagram, f.otherSocial, f.social].filter(function (x) { return String(x || '').trim(); }).join(' | '), 600),
    writeup: level.writeup ? clean(f.writeup, level.writeup) : '',
    banner: level.banner ? clean(f.bannerChoice, 80) : '', bannerText: level.banner ? clean(f.bannerText, 600) : '',
    sponsoring: clean(f.sponsoring, 200), fileLink: clean(f.fileLink, 500), more: clean(f.more, 1000)
  };
  if (!v.business) return { error: 'Please add your business name.' };
  if (!v.contactName) return { error: 'Please add your name.' };
  if (!v.email) return { error: 'Please check your email address.' };
  if (level.jersey && !v.jersey) return { error: 'Please add the name for the jersey.' };
  if (level.banner && PAGE_BANNER_CHOICES.indexOf(v.banner) < 0) return { error: 'Please pick what we should do for your banner.' };
  if (level.writeup && String(f.writeup || '').length > level.writeup) return { error: 'Your write-up is longer than ' + level.writeup + ' characters.' };
  return { v: v, level: level, amount: amount };
}

function signupKey_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s).toLowerCase())).slice(0, 40);
}

// ---------- the limits (change them only while holding the lock) ----------

function signupHourKey_(what) { return 'signup_' + what + '_' + Utilities.formatDate(new Date(), 'Etc/UTC', 'yyyyMMddHH'); }

// Counts one more in this hour, unless it is full.
function signupUnderHour_() {
  var cache = CacheService.getScriptCache(), key = signupHourKey_('n'), n = Number(cache.get(key) || 0);
  if (n >= SIGNUP_MAX_PER_HOUR) return false;
  cache.put(key, String(n + 1), 3600);
  return true;
}

function signupDay_() {
  var d = {}, today = Utilities.formatDate(new Date(), 'Etc/UTC', 'yyyyMMdd');
  try { d = JSON.parse(PropertiesService.getScriptProperties().getProperty(SIGNUP_DAY_PROP) || '{}') || {}; } catch (e) { d = {}; }
  return d.day === today ? d : { day: today, bytes: 0, alerts: 0, held: Number(d.held) || 0 };
}
function saveSignupDay_(d) { PropertiesService.getScriptProperties().setProperty(SIGNUP_DAY_PROP, JSON.stringify(d)); }

// Room for this logo today? Counts it when there is.
function signupUploadRoom_(bytes) {
  var d = signupDay_();
  if (d.bytes + bytes > SIGNUP_UPLOADS_PER_DAY) return false;
  d.bytes += bytes;
  saveSignupDay_(d);
  return true;
}

// Email the owner about this one? Past the limits it is held, and the next
// alert that goes says how many were.
function signupAlertRoom_() {
  var cache = CacheService.getScriptCache(), key = signupHourKey_('a'), n = Number(cache.get(key) || 0), d = signupDay_(), held = d.held;
  var send = n < SIGNUP_ALERTS_PER_HOUR && d.alerts < SIGNUP_ALERTS_PER_DAY;
  if (send) { cache.put(key, String(n + 1), 3600); d.alerts++; d.held = 0; } else d.held++;
  saveSignupDay_(d);
  return { send: send, held: held };
}

function signupHeldLine_(n) {
  return n + ' more sign-up' + (n === 1 ? '' : 's') + ' came in without an email, because of the limit on these alerts. ' + (n === 1 ? 'It’s' : 'They’re all') + ' on the "' + SIGNUP_TAB + '" tab.';
}

// From the hourly heads-up (receiptPing): if no later sign-up came to carry
// the count, it goes on its own.
function signupHeldPing_(to) {
  if (!signupDay_().held || !lockOn_(5000)) return;
  var room = null;
  try {
    var n = Number(CacheService.getScriptCache().get(signupHourKey_('a')) || 0), d = signupDay_();
    if (d.held && n < SIGNUP_ALERTS_PER_HOUR && d.alerts < SIGNUP_ALERTS_PER_DAY) room = signupAlertRoom_();
  } finally { lockOff_(); }
  if (room) signupAlert_(to, SEASON + ' sponsor sign-ups: ' + room.held + ' more', signupHeldLine_(room.held) + '\n\n' + APP_URL + '#sponsors', room.held);
}

// Sends the alert; one that doesn't go is owed again.
function signupAlert_(to, subject, body, owed) {
  if (ownerAlert_(to, subject, body)) return;
  try { var d = signupDay_(); d.held += owed; saveSignupDay_(d); } catch (e) { console.log('held alerts: ' + e); }
}

function sponsorSignup(data) {
  // The hidden box people never see: a bot that fills it gets a quiet "ok".
  if (String(data.hp || '').trim()) return ok({ id: '' });
  var chk = signupFields_(data, sponsorLevels_());
  if (chk.error) return fail(chk.error);
  var v = chk.v, level = chk.level;
  var from = SIGNUP_FROM[String(data.from || '')] || SIGNUP_FROM.website;

  // A second tap on Save with nothing changed answers the first id; a change
  // (from "Change something") is saved as a new line, the newest one counts.
  var cache = CacheService.getScriptCache();
  var same = 'signup_' + signupKey_(v.email + '|' + level.name + '|' + chk.amount + '|' + JSON.stringify(v));
  var had = cache.get(same);
  if (had) return ok({ id: had, again: true });

  var file = (data.files || [])[0], b64 = file && file.data ? String(file.data).split(',').pop() : '';
  var size = Math.floor(b64.length * 3 / 4);
  var tooBig = 'Your logo is larger than 15 MB. Paste a share link for it instead.';
  if (size > INTAKE_MAX_FILE + 2) return fail(tooBig);

  // Counted, one at a time, before any work is done on a file.
  var lock = LockService.getScriptLock(), room = false;
  lock.waitLock(30000);
  try {
    if (!signupUnderHour_()) return fail('We are getting a lot of sign-ups right now. Please try again in a bit, or email info@lunenburgybs.com.');
    room = !!b64 && signupUploadRoom_(size);
  } finally { lock.releaseLock(); }

  // The logo, if attached: checked by its bytes, kept in its own folder. If
  // it can't be kept, the sign-up still is.
  var logo = v.fileLink ? 'Link: ' + v.fileLink : (level.logo ? 'Send later' : ''), lost = '';
  if (b64 && !room) lost = 'Attached, but not saved: the day’s upload limit was reached. Ask them for it';
  else if (b64) {
    var bytes = null, t = null;
    try { bytes = Utilities.base64Decode(b64); t = sniffDesign_(bytes); } catch (e) { console.log('sign-up logo: ' + e); }
    if (bytes && bytes.length > INTAKE_MAX_FILE) return fail(tooBig);
    if (!t) return fail('We could not read your logo file. PNG, JPG, PDF, AI, EPS, PSD and TIFF all work.');
    try {
      var packetSs = packetSpreadsheet_();
      if (packetSs) {
        var folder = packetFolderFor_(packetSs, v.business);
        folder.createFile(Utilities.newBlob(bytes, t.mime, String(v.business).replace(/[^A-Za-z0-9]+/g, '') + '_logo.' + t.ext));
        logo = folder.getUrl() + (v.fileLink ? ' (and link: ' + v.fileLink + ')' : '');
      } else lost = 'Attached, but the packet folder was not found';
    } catch (e) { console.log('sign-up logo: ' + e); lost = 'Attached, but it didn’t save. Ask them for it'; }
  }
  if (lost) logo = lost + (v.fileLink ? '; link: ' + v.fileLink : '');

  var id = Utilities.getUuid().replace(/-/g, '');
  var banner = v.banner + (v.bannerText ? ' (' + v.bannerText + ')' : '');
  var row = [new Date(), id, from, level.name, chk.amount, v.business, v.contactName, v.email, v.phone, v.jersey,
    v.website, v.social, v.writeup, logo, banner, v.sponsoring, v.more, '', '', 'No'];
  var alert = { send: true, held: 0 };
  lock.waitLock(30000);
  try {
    had = cache.get(same);   // two taps at once: the first one's line is enough
    if (had) return ok({ id: had, again: true });
    signupTab_(true).appendRow(row);
    cache.put(same, id, 600);
    try { alert = signupAlertRoom_(); } catch (e) { console.log('sign-up alert count: ' + e); }
  } finally { lock.releaseLock(); }

  // Always to the script owner, never to the sponsor.
  if (alert.send) signupAlert_(myEmail_(), SEASON + ' new sponsor sign-up: ' + v.business + ' (' + level.name + ')',
    v.business + ' signed up as ' + level.name + ' (' + money_(chk.amount) + ') from the ' + from.toLowerCase() + '.\n' +
    'Contact: ' + v.contactName + ', ' + v.email + (v.phone ? ', ' + v.phone : '') + '\n' +
    'Logo: ' + (logo || 'not needed at this level') + '\n\n' + signupWho_(v) +
    'Their full info is on the "' + SIGNUP_TAB + '" tab. Their pay pick lands there too once they choose.\n\n' +
    (alert.held ? signupHeldLine_(alert.held) + '\n\n' : '') + APP_URL + '#sponsors', 1 + alert.held);
  return ok(b64 && lost ? { id: id, message: 'We have your info, but not your logo. Please email it to info@lunenburgybs.com.' } : { id: id });
}

// For the alert: a sign-up naming a sponsor already on the sheet, from an
// email that isn't on their row, may not be from them. Its jersey name and ask
// stay out of the jersey order until that's settled (sponsorAsks_, Season.gs).
function signupWho_(v) {
  try {
    if (signupKnown_(sponsorSpreadsheet_())(v.business, v.email) !== 'other') return '';
    return 'Check this one: ' + v.business + ' is already on your sheet with a different email. The jersey name and team they typed stay out of the jersey order ' +
      'until you add this email to their row, or put Yes under Paid on the sign-ups tab.\n\n';
  } catch (e) { console.log('sign-up check: ' + e); return ''; }
}

function sponsorSignupPlan(data) {
  var id = String(data.id || '');
  var choice = String(data.choice || '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(id)) return fail('That sign-up was not found.');
  if (!PAY_PLAN_CHOICES[choice]) return fail('Unknown choice.');
  var cache = CacheService.getScriptCache(), seen = 'signupplan_' + id;
  if (cache.get(seen) === choice) return ok({});
  var tab = signupTab_(false);
  if (!tab) return fail('That sign-up was not found.');
  var find = function () { return tab.getRange(2, 2, Math.max(1, tab.getLastRow() - 1), 1).createTextFinder(id).matchEntireCell(true).findNext(); };
  if (!find()) return fail('That sign-up was not found.');   // a made-up id never holds up anyone else's save
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var biz, email, level;
  try {
    var hit = find();
    if (!hit) return fail('That sign-up was not found.');
    var tries = 'signupplan_n_' + id, used = Number(cache.get(tries) || 0);
    if (used >= SIGNUP_PLAN_CHANGES) return fail('That was changed a few times already. Please email info@lunenburgybs.com to change it again.');
    if (!signupUnderHour_()) return fail('Busy, try again later.');
    cache.put(tries, String(used + 1), 21600);
    var r = hit.getRow(), vals = tab.getRange(r, 1, 1, SIGNUP_HEAD.length).getValues()[0];
    level = String(vals[3]); biz = String(vals[5]); email = String(vals[7]);
    tab.getRange(r, SIGNUP_HEAD.indexOf('Pay plan') + 1, 1, 2).setValues([[PAY_PLAN_CHOICES[choice], new Date()]]);
    // The app's sponsor cards read their pay pick from "Payment plans".
    signupPlanLine_([new Date(), clean(biz, 120), clean(email, 120), clean(level, 20), PAY_PLAN_CHOICES[choice], 'Sign-up ' + vals[2] + ' #' + id.slice(0, 8)]);
  } finally { lock.releaseLock(); }
  cache.put(seen, choice, 600);
  return ok({});
}

// One line per sign-up on "Payment plans": a changed pick updates it. The app
// reads the last line for a sponsor, so when a newer one of theirs came in
// from somewhere else, the change goes under it instead.
function signupPlanLine_(row) {
  var tab = payPlanTab_(true), n = tab.getLastRow() - 1;
  var rows = n > 0 ? tab.getRange(2, 1, n, PAY_PLAN_HEAD.length).getValues() : [];
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][5]) === row[5]) { tab.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
    if (String(rows[i][2]).toLowerCase() === String(row[2]).toLowerCase()) break;
  }
  tab.appendRow(row);
}

function signupTab_(make) {
  var ss = sponsorSpreadsheet_();
  var tab = ss.getSheetByName(SIGNUP_TAB);
  if (!tab && make) {
    tab = ss.insertSheet(SIGNUP_TAB);
    tab.getRange(1, 1, 1, SIGNUP_HEAD.length).setValues([SIGNUP_HEAD]).setFontWeight('bold');
    tab.setFrozenRows(1);
  }
  return tab;
}
