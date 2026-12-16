/**
 * Notes and follow-ups from the season sponsors tab (Nate, Dec 16).
 *
 * The "2027 sponsors" tab builds itself from "Enter sponsors here" and stays
 * locked. Two yellow boxes at the right end of every line are open to the
 * board: "Add a note" and "Log a follow-up". Type in one on a sponsor's line
 * and press Enter. This script puts it on that sponsor's row on "Enter
 * sponsors here", logs it in the Change log, and empties the box, so the
 * locked tab (and the Sponsors app) show it right away.
 *
 *   Add a note       goes on top of the Notes cell: "Dec 16, Matt: ..."
 *   Log a follow-up  sets Last follow-up ("2026-12-16 Called (Matt)") and
 *                    adds a "Follow-up: ..." line on top of Notes, so the
 *                    history stays when the next follow-up replaces it
 *
 * Runs as an installable edit trigger in this project. Turn it on by running
 * installBoardTabBoxes() once from the editor (it also adds the two boxes);
 * removeBoardTabBoxes() turns it off and locks the boxes again. The
 * SPONSOR_EDITS Script Property set to "off" stops it too. Nothing about the
 * sheet or the board is written in this public file.
 */

var BOX_NOTE = 'Add a note';
var BOX_FOLLOW = 'Log a follow-up';
var BOX_MAX_ROWS = 50;   // one paste handles at most this many lines

// The header row of the season tab (the row whose first cell is "Company"), 1-based. 0 when not found.
function boxHeadRow_(sh) {
  var v = sh.getRange(1, 1, Math.min(12, sh.getMaxRows()), 1).getDisplayValues();
  for (var r = 0; r < v.length; r++) if (/^company$/i.test(String(v[r][0]).trim())) return r + 1;
  return 0;
}

// { hr, note, follow } as 1-based header row and columns, or null when the boxes aren't there.
function boxCols_(sh) {
  var hr = boxHeadRow_(sh);
  if (!hr) return null;
  var head = sh.getRange(hr, 1, 1, sh.getMaxColumns()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  var n = head.indexOf(BOX_NOTE), f = head.indexOf(BOX_FOLLOW);
  if (n < 0 || f < 0) return null;
  return { hr: hr, note: n + 1, follow: f + 1 };
}

function boxEditsOff_() {
  return /^off$/i.test(PropertiesService.getScriptProperties().getProperty('SPONSOR_EDITS') || '');
}

// Who typed it, by first name when Google says and SPONSOR_PEOPLE lists them.
function boxWho_(e) {
  var mail = '';
  try { mail = e && e.user && e.user.getEmail ? String(e.user.getEmail() || '') : ''; } catch (x) { mail = ''; }
  WHO = mail ? { email: mail.toLowerCase() } : { email: 'board (2027 tab box)' };
  return mail ? sponsorMe_() : '';
}

// The edit trigger. Never throws: a problem shows as a note on the box.
function boardTabEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    if (sh.getName() !== SPONSOR_TAB) return;
    var b = boxCols_(sh);
    if (!b) return;
    var c0 = e.range.getColumn(), c1 = e.range.getLastColumn();
    var r0 = Math.max(e.range.getRow(), b.hr + 1), r1 = Math.min(e.range.getLastRow(), r0 + BOX_MAX_ROWS - 1);
    var kinds = [];
    if (c0 <= b.note && b.note <= c1) kinds.push({ col: b.note, kind: 'note' });
    if (c0 <= b.follow && b.follow <= c1) kinds.push({ col: b.follow, kind: 'follow' });
    if (!kinds.length || r1 < r0) return;
    var name = boxWho_(e);
    var ss = sh.getParent();
    var names = sh.getRange(r0, 1, r1 - r0 + 1, 1).getDisplayValues();
    kinds.forEach(function (k) {
      var box = sh.getRange(r0, k.col, r1 - r0 + 1, 1), typed = box.getDisplayValues();
      for (var i = 0; i < typed.length; i++) {
        var text = String(typed[i][0] || '').replace(/\s+/g, ' ').trim();
        var cell = box.getCell(i + 1, 1);
        if (!text) { cell.clearNote(); continue; }
        var company = String(names[i][0] || '').trim();
        var problem = boxSave_(ss, company, k.kind, text, name);
        if (problem) { cell.setNote(problem); continue; }
        cell.setValue('');
        cell.clearNote();
      }
    });
  } catch (err) {
    console.log('2027 tab box: ' + err);
    try { e.range.setNote('That did not save: ' + String(err && err.message || err).slice(0, 200)); } catch (x) { }
  }
}

// Puts one note or follow-up on the sponsor's row. Returns '' when saved, else what went wrong.
function boxSave_(ss, company, kind, text, name) {
  if (!company || /^(sponsors|prospects|\(none showing\))$/i.test(company)) return 'Type this on a sponsor’s line, not on a heading.';
  if (boxEditsOff_()) return 'Editing is turned off right now, so this was not saved.';
  var tab = ss.getSheetByName(sponsorTabName_(ss));
  if (!tab || tab.getName() === SPONSOR_TAB) return 'Could not find the “' + ENTRY_TAB + '” tab, so this was not saved.';
  text = text.slice(0, NOTE_MAX);
  if (kind === 'follow' && /^(y|yes|x|✓|done|ok|followed up)$/i.test(text)) text = 'Followed up';
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return 'Someone else is saving right now. Type it again in a moment.';
  try {
    var t = sponsorHead_(tab);
    var low = t.head.map(function (h) { return h.toLowerCase(); });
    var col = function (re) { for (var i = 0; i < low.length; i++) if (re.test(low[i])) return i; return -1; };
    var cCo = col(/^(company|business)/), cNote = col(/^notes?$/), cFol = col(/^last follow.?up/);
    if (cCo < 0 || cNote < 0) return 'The “' + tab.getName() + '” tab has no Company or Notes column.';
    if (kind === 'follow' && cFol < 0) return 'The “' + tab.getName() + '” tab has no Last follow-up column.';
    var key = companyKey_(company), hits = [];
    for (var r = t.h0 + 1; r < t.v.length; r++) if (key && companyKey_(t.v[r][cCo]) === key) hits.push(r);
    if (!hits.length) return 'Could not find ' + company + ' on “' + tab.getName() + '”, so this was not saved.';
    if (hits.length > 1) return company + ' is on “' + tab.getName() + '” more than once (rows ' + hits.map(function (x) { return x + 1; }).join(', ') + '). Add it on the right row there.';
    var r0 = hits[0], row = r0 + 1;
    if (tab.getRange(row, cNote + 1).getFormula()) return 'Notes on that row is a formula, so it can’t take a note.';
    var day = Utilities.formatDate(new Date(), 'America/New_York', 'MMM d');
    var was = String(t.v[r0][cNote] == null ? '' : t.v[r0][cNote]);
    var line = day + (name ? ', ' + name : '') + ': ' + (kind === 'follow' ? 'Follow-up: ' : '') + text;
    var put = (line + (was.trim() ? '\n' + was : '')).slice(0, NOTES_CELL_MAX);
    put = /^[=+\-@]/.test(put) ? "'" + put : put;
    var log = [{ company: t.v[r0][cCo], what: t.head[cNote], from: was, to: put }];
    tab.getRange(row, cNote + 1).setValue(put);
    if (kind === 'follow') {
      var fwas = t.v[r0][cFol], fput = dayOf_(new Date()) + ' ' + text + (name ? ' (' + name + ')' : '');
      fput = /^[=+\-@]/.test(fput) ? "'" + fput : fput;
      tab.getRange(row, cFol + 1).setValue(fput);
      log.push({ company: t.v[r0][cCo], what: t.head[cFol], from: fwas, to: fput });
    }
    SpreadsheetApp.flush();
    logChanges_(tab, log);
    forgetBoardRows_();
    return '';
  } finally {
    lock.releaseLock();
  }
}

// From the app's My sponsors tab (Nate, Dec 16): a board member wrote a
// follow-up in their own email and taps "I sent it". This only records it:
// a "Follow-up:" line on top of Notes and the day in Last follow-up, the same
// as typing in the follow-up box on the 2027 sponsors tab. Nothing is sent.
function sponsorFollowupLog(data) {
  if (!canEditSponsors_()) return fail('Only the sponsorship editors can log a follow-up.');
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var company = String(data && data.company || '').trim();
  var text = String(data && data.text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Follow-up email';
  if (!company) return fail('Pick a sponsor first.');
  var err = boxSave_(sponsorSpreadsheet_(), company, 'follow', text, sponsorMe_() || '');
  return err ? fail(err) : ok({ message: 'Logged on ' + company + '.', day: dayOf_(new Date()) });
}

// ---------- one-time setup (run from the editor) ----------

// Adds the two boxes to the season tab if they aren't there, opens just those
// two columns on the locked tab, updates the tab's how-to line, and turns the
// edit trigger on. Safe to run again.
function installBoardTabBoxes() {
  var ss = sponsorSpreadsheet_(), sh = ss.getSheetByName(SPONSOR_TAB);
  if (!sh) throw new Error('The sponsorship sheet has no "' + SPONSOR_TAB + '" tab.');
  if (sponsorTabName_(ss) === SPONSOR_TAB) throw new Error('The sponsorship sheet has no "' + ENTRY_TAB + '" tab to write to.');
  var hr = boxHeadRow_(sh);
  if (!hr) throw new Error('Could not find the Company header row on "' + SPONSOR_TAB + '".');
  var b = boxCols_(sh);
  if (!b) {
    var head = sh.getRange(hr, 1, 1, sh.getMaxColumns()).getDisplayValues()[0], last = 0;
    head.forEach(function (h, i) { if (String(h).trim()) last = i + 1; });
    if (sh.getMaxColumns() < last + 2) sh.insertColumnsAfter(sh.getMaxColumns(), last + 2 - sh.getMaxColumns());
    sh.getRange(hr, last + 1, 1, 2).setValues([[BOX_NOTE, BOX_FOLLOW]]);
    b = { hr: hr, note: last + 1, follow: last + 2 };
  }
  var rows = sh.getMaxRows() - b.hr;
  if (b.hr > 1) sh.getRange(b.hr - 1, b.note).setValue('TYPE HERE').setFontWeight('bold');
  sh.getRange(b.hr, b.note, 1, 2).setFontWeight('bold').setBackground('#f6b26b').setFontColor('#000000').setWrap(true);
  sh.getRange(b.hr + 1, b.note, rows, 2).setBackground('#fff2cc').setFontColor('#000000').setWrap(true).setVerticalAlignment('top');
  sh.setColumnWidth(b.note, 220);
  sh.setColumnWidth(b.follow, 200);
  // Open only the two box columns on the locked tab.
  var open = sh.getRange(b.hr + 1, b.note, rows, 2);
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) {
    var keep = p.getUnprotectedRanges().filter(function (r) { return r.getLastColumn() < b.note || r.getColumn() > b.follow; });
    p.setUnprotectedRanges(keep.concat([open]));
  });
  // The tab's own how-to line.
  var how = sh.getRange(1, 2, Math.min(6, sh.getMaxRows()), 1), hv = how.getDisplayValues();
  for (var i = 0; i < hv.length; i++) {
    if (/don.t type on this tab/i.test(hv[i][0]) && hv[i][0].indexOf(BOX_NOTE) < 0) {
      how.getCell(i + 1, 1).setValue('3. Don’t type on this tab, except the yellow boxes at the right end of each line: “' + BOX_NOTE + '” and “' + BOX_FOLLOW + '”. Type, press Enter, and it goes on that sponsor’s row on “' + ENTRY_TAB + '”. Tick names in the SHOW OWNERS row to see only theirs. New season steps are on the Read me tab.');
    }
  }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'boardTabEdit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('boardTabEdit').forSpreadsheet(ss).onEdit().create();
  console.log('The two boxes on "' + SPONSOR_TAB + '" are on (columns ' + b.note + ' and ' + b.follow + ').');
}

// Turns the boxes off: no trigger, and the two columns are locked again. The
// boxes and anything typed in them stay where they are.
function removeBoardTabBoxes() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'boardTabEdit') ScriptApp.deleteTrigger(t);
  });
  try {
    var sh = sponsorSpreadsheet_().getSheetByName(SPONSOR_TAB), b = sh && boxCols_(sh);
    if (b) sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) {
      p.setUnprotectedRanges(p.getUnprotectedRanges().filter(function (r) { return r.getLastColumn() < b.note || r.getColumn() > b.follow; }));
    });
  } catch (e) { console.log('relock boxes: ' + e); }
  console.log('The boxes on "' + SPONSOR_TAB + '" are off.');
}
