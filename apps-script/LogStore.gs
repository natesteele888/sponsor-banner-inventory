/**
 * What went out, and one save at a time. Lives next to Code.gs in the same
 * Apps Script project (Files → + → Script, name it "LogStore"). The other
 * files use it, so it has to be there before the new version is deployed.
 *
 * The send logs (outreach, follow-ups, receipts, welcome, reminders) used to
 * be one Script Property each, and Google caps one property at 9 KB. Once a
 * log was full the email went out but the record of it didn't save, so the
 * next tap sent it again. Now each entry is a property of its own:
 *
 *   RECEIPTS_2027            the old single property: still read, never
 *                            written or deleted, so nothing in it is lost
 *   RECEIPTS_2027__<key>     one entry, ["<key>", {...}], which wins over the
 *                            old property. ["<key>", null] means taken off
 *   SENDING__<kind>|<key>    an email on its way out (sendOnce_ below)
 *
 * Nothing about a sponsor is written in this public file.
 */

// ---------- the logs ----------

// Long names are cut and given a fingerprint, so two never share a property.
function logName_(prop, key) {
  key = String(key);
  return prop + '__' + (key.length > 120 ? key.slice(0, 80) + '~' + signupKey_(key) : key);
}

// The whole log as { key: entry }. If Script Properties can't be read this
// throws: an empty answer would look like nobody was ever emailed.
function logLoad_(prop) {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  try { out = JSON.parse(all[prop] || '{}') || {}; } catch (e) { console.log(prop + ' is not readable: ' + e); }
  Object.keys(all).forEach(function (name) {
    if (name.indexOf(prop + '__') !== 0) return;
    try {
      var e = JSON.parse(all[name]);
      if (e[1] === null) delete out[e[0]]; else out[e[0]] = e[1];
    } catch (err) { console.log(name + ' is not readable: ' + err); }
  });
  return out;
}

// Save one entry; null takes it off. No other entry is touched.
function logPut_(prop, key, entry) {
  PropertiesService.getScriptProperties().setProperty(logName_(prop, key), JSON.stringify([String(key), entry == null ? null : entry]));
}

// ---------- one email, once ----------
// Every live email to a sponsor goes: mark it "sending", send it, record it,
// clear the mark. If the mark can't be saved, nothing is sent. If the script
// stops partway the mark stays behind, and the next Send says so:
//   under SENDING_MINUTES   it may still be on its way: wait
//   after that              it may have gone, check the Sent mail. Asked once;
//                           the next Send after that goes ahead, so a crash
//                           never blocks a sponsor for good
//   sent, not recorded      never sent again; the record is saved now instead
//
// key names this one email (a sponsor, or a sponsor and which reminder).
// send() returns { ok } or { ok: false, error }; record(day) saves the log.
// Call it holding the script lock. Returns { ok: true } or { ok: false, error }.
var SENDING_PROP = 'SENDING';
var SENDING_MINUTES = 10;
// Gmail's plain refusals: nothing went. Any other error could have come after it left.
var SENDING_REFUSED = /too many times|quota|limit|invalid|recipient|permission|authoriz|too large/i;

function sendOnce_(kind, key, send, record) {
  var p = PropertiesService.getScriptProperties(), name = logName_(SENDING_PROP, kind + '|' + key), today = dayOf_(new Date());
  var mark = function (state) { p.setProperty(name, state + '|' + Date.now() + '|' + today); };
  var clear = function () { try { p.deleteProperty(name); } catch (e) { console.log('sending mark left: ' + e); } };
  var was = String(p.getProperty(name) || '').split('|');
  if (was[0] === 'sent') {
    try { record(was[2]); clear(); } catch (e) { console.log('send record: ' + e); }
    return { ok: false, error: 'This one already went on ' + was[2] + '.' };
  }
  if (was[0] === 'sending') {
    if (Date.now() - Number(was[1]) < SENDING_MINUTES * 60000) {
      return { ok: false, error: 'This one was being sent a few minutes ago and didn’t finish. Check your Sent mail, and give it ' + SENDING_MINUTES + ' minutes before you try again.' };
    }
    mark('asked');
    return { ok: false, error: 'This one may have been sent on ' + was[2] + ': the last try stopped partway. Check your Sent mail first. If it isn’t there, send it again.' };
  }
  try { mark('sending'); }
  catch (e) { console.log('sending mark: ' + e); return { ok: false, error: 'The app couldn’t save its record of this email, so nothing was sent. Try again in a minute.' }; }
  var r;
  try { r = send(); }
  catch (e) {
    var why = String(e && e.message || e).slice(0, 120);
    if (SENDING_REFUSED.test(why)) { clear(); return { ok: false, error: 'Gmail refused it: ' + why }; }
    try { mark('asked'); } catch (e2) { /* the "sending" mark stays, which says the same */ }
    return { ok: false, error: 'Gmail didn’t confirm this one (' + why + '), so it may have gone. Check your Sent mail before you send it again.' };
  }
  if (!r || !r.ok) { clear(); return r || { ok: false, error: 'That didn’t send.' }; }
  try { record(today); }
  catch (e) {
    console.log('send record: ' + e);
    try { mark('sent'); } catch (e2) { console.log('sent mark: ' + e2); }
    return r;
  }
  clear();
  return r;
}

// ---------- one save at a time ----------
// The script lock, safe to take twice in one run: Google's own lets go of the
// lock at the first release, even when an outer step still needs it.
var LOCK_DEPTH_ = 0, LOCK_OBJ_ = null;
function lockOn_(ms) {
  if (LOCK_DEPTH_) { LOCK_DEPTH_++; return true; }
  var l = LockService.getScriptLock();
  if (!l.tryLock(ms)) return false;
  LOCK_OBJ_ = l; LOCK_DEPTH_ = 1;
  return true;
}
function lockOff_() {
  if (!LOCK_DEPTH_ || --LOCK_DEPTH_) return;
  // Sheet writes wait in a queue; they have to land before the next one reads.
  try { SpreadsheetApp.flush(); } catch (e) { console.log('flush: ' + e); }
  LOCK_OBJ_.releaseLock();
}
