/**
 * Check-ins: a warm note to a past sponsor who is marked Contacted on the
 * sheet but never got the first outreach email from the script owner's own
 * Gmail (another board member reached out, or nobody knows when). Lives next
 * to Code.gs in the same Apps Script project (Files → + → Script, name it
 * "Checkin"). Uses Outreach.gs for the rows, links and sign-off and
 * FollowUps.gs for the Gmail reads.
 *
 *   Sponsors tab: a past sponsor's card shows "Check-in" once it's been 14
 *   days since anyone last reached out (the owner's Gmail, and a date typed
 *   in the sheet's Contacted cell)
 *        │  tap: the preview, sent from there with Send twice
 *        │  hold 3 seconds: sent straight away (Nate, Dec 8)
 *        ▼
 *   one email, only their own address in To, from the owner's Gmail.
 *   "Last follow-up" on the sheet gets the day and "Check-in", and it is
 *   remembered here so it goes once.
 *
 * What it says (Nate, Dec 8): thank you again for sponsoring, it means a lot;
 * someone on the board may already have reached out, but in case this year's
 * request didn't reach them, here it is; pick a level on the sign-up form and
 * the payment follows after.
 *
 * Held: they wrote to the owner's Gmail lately, it was set aside for review,
 * or the check-in already went. Nothing runs on a schedule and nothing goes
 * out without his tap or hold. No sponsor, address or link is written here.
 */

var CHECKIN_PROP = 'CHECKIN_' + SEASON;
var CHECKIN_WAIT_DAYS = 14;      // since anyone last reached out (Nate, Dec 8)
var CHECKIN_REPLY_DAYS = 120;    // a note from them older than this is last season's, not an answer
var CHECKIN_DAY_MAX = 20;
var CHECKIN_SUBJECT = 'Thank you from Lunenburg Youth Baseball & Softball';

function checkinLog_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(CHECKIN_PROP) || '{}') || {}; } catch (e) { return {}; }
}
function saveCheckinLog_(log) { PropertiesService.getScriptProperties().setProperty(CHECKIN_PROP, JSON.stringify(log)); }
function checkinSentToday_(log, today) {
  var n = 0;
  Object.keys(log).forEach(function (k) { if (log[k] && log[k].at === today) n++; });
  return n;
}

function checkinDayPlus_(day, n) {
  var d = new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5);
  return d.toISOString().slice(0, 10);
}

// A date typed in the sheet's Contacted cell ("11/14", "11/14/26",
// "2026-11-14"), as yyyy-mm-dd, else ''. A day that would land after today
// is last year's.
function checkinCellDay_(v, today) {
  var c = String(v || '').trim(), m = c.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || c.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!m) return '';
  var y, mo, d;
  if (m[0].indexOf('-') > 0) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else { mo = +m[1]; d = +m[2]; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : +today.slice(0, 4); }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  var day = y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  if (day > today) day = (y - 1) + day.slice(4);
  return day;
}

// When a check-in can go, from facts alone (so it can be tested):
//   f: { review, sent (day it went), error, lastAt, lastDir ('sent' or
//        'received'), cellDay }
// Returns { hold: [...], due, next, from }.
function checkinDue_(f, today) {
  var out = { hold: [], due: false, next: '', from: '' };
  if (f.review) out.hold.push('Set aside for review.');
  if (f.sent) out.hold.push('The check-in went on ' + f.sent + '.');
  if (f.error) out.hold.push(f.error);
  var at = String(f.lastAt || '').slice(0, 10);
  if (at && f.lastDir === 'received' && checkinDayPlus_(at, CHECKIN_REPLY_DAYS) > today) out.hold.push('They wrote to you on ' + at + '. Answer them yourself.');
  var from = '';
  if (at && f.lastDir === 'sent') from = at;
  if (f.cellDay && f.cellDay > from) from = f.cellDay;
  out.from = from;
  if (from) { out.next = checkinDayPlus_(from, CHECKIN_WAIT_DAYS); out.due = out.next <= today; }
  else out.due = true;
  return out;
}

// Is this row one for a check-in at all? A past sponsor, marked Contacted,
// whose first outreach email isn't in the owner's own sent mail (that one
// gets the follow-ups instead).
function checkinFits_(r, firstMine) {
  return !!outreachPast_(r) && !firstMine;
}

// Where a row stands for a check-in. mail: followupMail_ for its address.
function checkinState_(r, log, rev, today, fresh, mail) {
  var email = firstEmail_(r.emailCell), key = companyKey_(r.company);
  var last = mail.error ? { error: mail.error } : lastContactMail_(email, fresh);
  var done = log[key] && log[key].at;
  var due = checkinDue_({ review: !!rev[key], sent: done || '', error: last.error || '', lastAt: last.at, lastDir: last.dir,
                          cellDay: checkinCellDay_(r.contacted, today) }, today);
  return { row: r.row, company: r.company, email: email, greet: outreachGreet_(r), when: outreachWhen_(r),
           sent: done || '', hold: due.hold, due: due.due, next: due.next, from: due.from };
}

function checkinText_(r, greet, s) {
  var biz = outreachBizName_(r) || r.company, when = outreachWhen_(r);
  return [
    'Hi ' + (greet || outreachGreet_(r)) + ',',
    'Thank you again for sponsoring Lunenburg Youth Baseball & Softball ' + (when === 'last' ? 'last season' : 'in the past') +
      '. Having ' + biz + ' behind our kids means a lot to us, and to every family who sees your name at the field.',
    'Someone from our board may have already reached out about ' + SEASON + ', so I don’t want to crowd your inbox. I just wanted to make sure this year’s information got to you, and that you don’t have any questions.',
    'If you’d like to sponsor again, our ' + SEASON + ' levels are here:\n' + s.levels,
    'To sign up, pick your level on this form and send it in. Your payment can follow after, and the form’s confirmation email explains how:\n' + s.signup,
    'Any questions at all, just reply here. Thanks again for everything you do for our kids!',
    s.sign || RECEIPT_ORG
  ].join('\n\n');
}

// ---------- the app's calls ----------

// Rows that can get a check-in, with their state. Only the script owner, like
// follow-ups: it reads his Gmail and sends from it.
function checkinFind_(data) {
  var row = Number(data && data.row);
  var r = followupRows_().filter(function (x) { return x.row === row; })[0];
  return r && companyKey_(r.company) === companyKey_(data.company) ? r : null;
}

function checkinPreview(data) {
  var no = followupOk_();
  if (no) return fail(no);
  var r = checkinFind_(data);
  if (!r) return fail('That row changed on the sheet. Refresh the list.');
  var mail = followupMail_(firstEmail_(r.emailCell), false);
  if (!checkinFits_(r, mail.first)) return fail('This one gets the regular follow-ups instead.');
  var s = outreachFor_('send'), today = dayOf_(new Date());
  var st = checkinState_(r, checkinLog_(), s.review, today, false, mail);
  var text = checkinText_(r, st.greet, s);
  return ok({ subject: CHECKIN_SUBJECT, text: text, html: outreachHtml_(text), to: st.email, greet: st.greet,
              company: st.company, hold: st.hold, due: st.due, next: st.next });
}

// data: { row, company, email }. Checked again against the sheet and the
// owner's Gmail right before it goes.
function checkinSend(data) {
  var no = followupOk_();
  if (no) return fail(no);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail('Someone else is sending right now. Try again in a moment.');
  try {
    var r = checkinFind_(data);
    if (!r) return fail('The row changed on the sheet. Not sent.');
    var email = firstEmail_(r.emailCell);
    if (String(data.email || '').toLowerCase() !== email.toLowerCase()) return fail('The address on the sheet changed. Not sent.');
    var mail = followupMail_(email, true);
    if (!checkinFits_(r, mail.first)) return fail('This one gets the regular follow-ups instead. Not sent.');
    var s = outreachFor_('send'), log = checkinLog_(), today = dayOf_(new Date());
    if (!s.linksOk) return fail('The sponsor page and sign-up links aren’t set. Not sent.');
    var st = checkinState_(r, log, s.review, today, true, mail);
    if (st.hold.length) return fail(st.hold[0] + ' Not sent.');
    if (!st.due) return fail('Not due until ' + st.next + '. Not sent.');
    if (checkinSentToday_(log, today) >= CHECKIN_DAY_MAX) return fail('Today’s limit of ' + CHECKIN_DAY_MAX + ' check-ins is reached. Not sent.');
    var text = checkinText_(r, st.greet, s);
    var sent = sendGuarded_('outreach', { company: r.company, to: email, subject: CHECKIN_SUBJECT, text: text, html: outreachHtml_(text),
                                          name: String(String(s.sign || '').split('\n')[0] || RECEIPT_ORG) });
    if (!sent.ok) return fail(sent.error);
    log[companyKey_(r.company)] = { at: today, to: email.toLowerCase(), by: String(WHO.email || '') };
    saveCheckinLog_(log);
    noteOnBoardCopy_(r.company, 'Last follow-up', today + ' Check-in');
    return ok({ sent: true, to: email, message: 'Check-in sent to ' + email + '.' });
  } catch (e) {
    return fail('Gmail refused it: ' + String(e.message || e).slice(0, 120));
  } finally {
    lock.releaseLock();
  }
}
