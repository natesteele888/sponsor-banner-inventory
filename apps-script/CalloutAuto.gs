// Callouts mark themselves posted (Nate, Dec 18): a sponsor's Facebook
// callout that's ticked "Scheduled in Meta" on the Callouts tab goes out by
// itself on its planned day, at the usual time (Tue and Thu 9 AM, Sat 8 AM,
// Eastern). Once that time has passed (plus a short grace), this marks it
// posted on its planned day, the same as tapping "Mark posted" in the app.
//
// Only rows ticked "Scheduled in Meta" flip. A planned day that was never
// scheduled stays as it is, and the app keeps asking to mark it posted or
// pick a new day. Writes the "FB callout" day only, logged in the Change log
// like every edit. Posts nothing, sends nothing, reads nothing from Facebook.
//
// Off until someone runs installCalloutAutoPosted() from the editor (hourly).
// removeCalloutAutoPosted() turns it off.

var CALLOUT_AUTO_GRACE_MIN = 30;
var CALLOUT_AUTO_WHO = 'auto: scheduled in Meta';

// When a callout planned for day (yyyy-mm-dd) goes out, as a Date.
function calloutPostTime_(day) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || '').trim());
  if (!m) return null;
  var dow = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  var hour = dow === 6 ? '08' : '09';
  return Utilities.parseDate(m[0] + ' ' + hour + ':00', 'America/New_York', 'yyyy-MM-dd HH:mm');
}

// The rows whose scheduled callout time has passed and that aren't marked
// posted yet: [{ row (1-based sheet row), company, day }]. No writes.
function calloutsDue_(t, now) {
  var find = function (re) { var c = -1; t.head.forEach(function (h, i) { if (c < 0 && re.test(h)) c = i; }); return c; };
  var cCo = find(/^(company|business)/i), cDone = find(/^(fb|facebook) ?call ?out/i),
    cDay = find(/^(fb|facebook) ?plan/i), cSch = find(/^(fb|facebook) ?sched/i);
  if (cCo < 0 || cDay < 0 || cSch < 0) return [];
  var due = [], grace = CALLOUT_AUTO_GRACE_MIN * 60000;
  for (var r = t.h0 + 1; r < t.v.length; r++) {
    var row = t.v[r], day = String(row[cDay] || '').trim();
    if (!day || !/^\s*(y|yes|true|x|✓)/i.test(String(row[cSch] || ''))) continue;
    if (cDone >= 0 && String(row[cDone] || '').trim()) continue;
    var at = calloutPostTime_(day);
    if (!at || at.getTime() + grace > now.getTime()) continue;
    due.push({ row: r + 1, company: row[cCo], day: day });
  }
  return due;
}

// The hourly job.
function markScheduledCalloutsPosted() {
  var sh = writableSponsorSheet_();
  if (!sh) return; // editing is turned off
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // try again next hour
  try {
    var t = sponsorHead_(sh), due = calloutsDue_(t, new Date());
    if (!due.length) return;
    var c = -1;
    t.head.forEach(function (h, i) { if (c < 0 && /^(fb|facebook) ?call ?out/i.test(h)) c = i; });
    if (c < 0) {
      var width = 0;
      t.head.forEach(function (h, i) { if (h) width = i + 1; });
      c = width;
      if (c + 1 > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
      sh.getRange(t.h0 + 1, c + 1).setValue(FBCALLOUT_HEAD);
    }
    due.forEach(function (d) {
      // Kept as plain text so it reads the same everywhere (no time zone shift).
      sh.getRange(d.row, c + 1).setNumberFormat('@').setValue(d.day);
    });
    var was = WHO;
    WHO = { email: CALLOUT_AUTO_WHO };
    try {
      logChanges_(sh, due.map(function (d) { return { company: d.company, what: FBCALLOUT_HEAD, from: '', to: d.day }; }));
    } finally { WHO = was; }
    forgetBoardRows_();
    console.log('Marked posted: ' + due.length);
  } finally {
    lock.releaseLock();
  }
}

// Run once from the editor to turn it on; running it again keeps just one.
function installCalloutAutoPosted() {
  removeCalloutAutoPosted();
  ScriptApp.newTrigger('markScheduledCalloutsPosted').timeBased().everyHours(1).create();
  console.log('Scheduled callouts now mark themselves posted, checked every hour.');
}

function removeCalloutAutoPosted() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'markScheduledCalloutsPosted') ScriptApp.deleteTrigger(t);
  });
  console.log('Scheduled callouts are no longer marked posted by themselves.');
}
