/**
 * 2027 sponsor banner intake. Lives next to Code.gs in the same Apps Script
 * project (add it with Files → + → Script, name it "Season").
 *
 * THE PROBLEM IT SOLVES
 *
 * Banner-level sponsors ($500 and up: MVP and Championship) reach
 * LYBS three ways, and only one of them used to tell anyone:
 *   1. the Crossbar sponsorship form on lunenburgybs.com
 *   2. a payment on lunenburgybs.com/donate with no form at all
 *   3. an email or a check, which a board member logs on the 2027 sponsorship sheet
 *
 * scanForNewSponsors() runs every hour (installSeasonTrigger sets that up) and
 * looks in all three places. Every new banner-level sponsor it finds:
 *   - becomes a row on the "2027 Banners" tab of the private data Sheet,
 *     which the app's 2027 tab shows (assign a banner from stock, or mark one
 *     to order)
 *   - is listed in one summary email to Nate
 *   - once their payment is in, gets the "send us your banner and sponsor
 *     info" email as a Gmail DRAFT, with a personal link to intake.html (the
 *     reply form with the drop-downs and file uploads). Nate checks it's a
 *     real signup with a real payment, then presses Send himself. This code
 *     never sends a sponsor email on its own.
 *
 * Payment is the gate, Nate's rule: no payment, no banner. A sponsor counts
 * as paid when the sponsorship sheet's "Paid?" column says yes, when a
 * website payment notice matches them, or when Nate ticks "Paid" in the app
 * (a check in the mail). Until then the row shows "Waiting on payment".
 *
 * When a sponsor sends that form, their files land in a Drive folder, their
 * answers land on their row, and Nate gets an email saying so.
 *
 * Nothing here reads or writes Nate's mail beyond: searching the league's own
 * "Donation received from" notifications, labelling the ones it has read, and
 * the drafts/emails described above.
 */

var SEASON = '2027';
var SEASON_SHEET_NAME = SEASON + ' Banners';

// The 2027 sponsorship sheet the sponsorship lead keeps (read only from here).
// It's found by its name in Drive, not by an address written here: this file
// is public on GitHub, and the sheet holds sponsors' contact details. Once
// found, its address is remembered in this script's private Script Properties.
var SPONSOR_SHEET_NAME = SEASON + '_Sponsorship Sheet';
var SPONSOR_TAB = SEASON + ' sponsors';
var ONLINE_TAB = 'OnlineLogs';

// The board's own sponsor sheet has one tab people type in and a sorted view
// tab that is all formulas. The app reads and writes the typing tab when the
// sheet has one, else the season's sponsor tab (the sponsorship lead's own
// sheet). The SPONSOR_TAB_USE Script Property can name another tab.
var ENTRY_TAB = 'Enter sponsors here';
function sponsorTabName_(ss) {
  var want = PropertiesService.getScriptProperties().getProperty('SPONSOR_TAB_USE');
  if (want && ss.getSheetByName(want)) return want;
  if (ss.getSheetByName(ENTRY_TAB)) return ENTRY_TAB;
  return SPONSOR_TAB;
}

// Same rule as that sheet's own "Owed a Banner" column (=Amount>=500).
var BANNER_MIN_AMOUNT = 500;
var TIER_AMOUNTS = { 'MVP': 500, 'Championship': 750 };

// What the sponsor email says and links to.
var INFO_DEADLINE = 'March 20';
var APP_URL = 'https://lybs-sponsors.web.app/';
var INTAKE_URL = APP_URL + 'intake.html';
var LEAGUE_CC = 'info@lunenburgybs.com';
var SIGNATURE_NAME = 'Nate Steele';
var SIGNATURE_TITLE = 'Director & IT/Social Media Coordinator';


// Gmail label put on donation notices once they have been read.
var SEEN_LABEL = 'LYBS banner intake seen';
var SEEN_LABEL_SEARCH = 'lybs-banner-intake-seen';
// Website payments from before the 2027 drive started don't count.
var DONATIONS_SINCE = '2026/10/01';

var SEASON_COLUMNS = ['key', 'company', 'tier', 'amount', 'source', 'paid', 'paidVia',
  'contactName', 'contactEmail', 'contactPhone',
  'requestStatus', 'requestAt', 'token', 'submittedAt',
  'website', 'jerseyName', 'writeup', 'bannerChoice', 'bannerText', 'fileLink', 'fileFolderId',
  'bannerStatus', 'assignedBannerId', 'notes', 'addedAt', 'updatedAt', 'design', 'packetNote', 'extraOf', 'spot'];

var BANNER_STATUSES = ['Not decided', 'Use banner from stock', 'Reprint needed', 'Order new', 'Ordered', 'Ready to hang'];


// ---------- one-time setup (run from the editor) ----------

// Runs the scan every hour. Run once; running it again just replaces the trigger.
function installSeasonTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'scanForNewSponsors') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scanForNewSponsors').timeBased().everyHours(1).create();
  console.log('Hourly sponsor scan is on. Sponsor emails are made as Gmail drafts for you to send.');
}

function removeSeasonTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'scanForNewSponsors') ScriptApp.deleteTrigger(t);
  });
  console.log('Hourly sponsor scan is off.');
}


// ---------- the season sheet ----------

function seasonSheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(SEASON_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SEASON_SHEET_NAME);
    sh.getRange(1, 1, 1, SEASON_COLUMNS.length).setValues([SEASON_COLUMNS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    // A column added in a later version goes on the end of an existing tab.
    var have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    SEASON_COLUMNS.forEach(function (c) {
      if (have.indexOf(c) < 0) { have.push(c); sh.getRange(1, have.length).setValue(c); }
    });
  }
  return sh;
}

function readSeason_() {
  var sh = seasonSheet_();
  var values = sh.getDataRange().getValues();
  var header = values[0];
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var o = { _row: r + 1 };
    header.forEach(function (h, i) { o[h] = values[r][i]; });
    if (o.company || o.key) rows.push(o);
  }
  return { sheet: sh, header: header, rows: rows };
}

function writeFields_(sheet, header, rowNum, fields) {
  Object.keys(fields).forEach(function (col) {
    var c = header.indexOf(col);
    if (c >= 0) sheet.getRange(rowNum, c + 1).setValue(fields[col]);
  });
  var u = header.indexOf('updatedAt');
  if (u >= 0) sheet.getRange(rowNum, u + 1).setValue(todayStamp());
}

// "Black Bear Coating & Concrete, Inc." and "black bear coating and concrete"
// are the same sponsor.
function companyKey_(s) {
  return String(s || '').toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(inc|llc|co|corp|company|pc|p\.c|the|ltd)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

function nameKey_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
}

function isPaid_(r) { return String(r.paid).toUpperCase() === 'TRUE'; }

function parseAmount_(v) {
  if (typeof v === 'number') return v;
  var m = String(v || '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

// Write-up length by level, on the website and in spotlight posts (Nathan,
// Nov 21 2026): All-Star very short, MVP a couple hundred more, Championship
// about 700. An upgrade gets the longer write-up. The packet page's levels
// (SponsorPage.gs) use the same numbers.
var WRITEUP_LIMITS = { 'All-Star': 100, MVP: 300, Championship: 700 };

function tierFromText_(t) {
  var s = String(t || '').toLowerCase().replace(/\s+/g, '');
  // Championship is $750 and up; an old "Championship+" reads as Championship.
  if (s.indexOf('championship') >= 0) return 'Championship';
  if (s.indexOf('mvp') >= 0) return 'MVP';
  if (s.indexOf('all-star') >= 0 || s.indexOf('allstar') >= 0) return 'All-Star';
  if (s.indexOf('gameday') >= 0) return 'Gameday';
  return '';
}

function tierFromAmount_(a) {
  if (a >= 750) return 'Championship';
  if (a >= 500) return 'MVP';
  return '';
}

function money_(a) {
  return a ? '$' + Number(a).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '';
}

function firstEmail_(s) {
  var m = String(s || '').match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/);
  return m ? m[0] : '';
}

/**
 * Adds a sponsor, or fills in blanks on the row it already has. Never
 * overwrites what's already there: Nate's edits in the app win.
 * Returns { rec, isNew }.
 */
function upsertSponsor_(season, cand) {
  var key = companyKey_(cand.company);
  if (!key) return null;
  var hit = null;
  season.rows.forEach(function (r) { if (r.key === key) hit = r; });
  if (hit) {
    var fill = {};
    ['tier', 'amount', 'contactName', 'contactEmail', 'contactPhone'].forEach(function (k) {
      if (!hit[k] && cand[k]) { fill[k] = clean(cand[k], 300); hit[k] = fill[k]; }
    });
    // Paid only ever goes from no to yes here; Nate can untick it in the app.
    if (cand.paid && !isPaid_(hit)) {
      fill.paid = 'TRUE'; hit.paid = 'TRUE';
      fill.paidVia = clean(cand.paidVia, 200); hit.paidVia = fill.paidVia;
    }
    if (cand.source && String(hit.source).indexOf(cand.source) < 0) {
      fill.source = hit.source ? hit.source + ' + ' + cand.source : cand.source;
      hit.source = fill.source;
    }
    if (Object.keys(fill).length) writeFields_(season.sheet, season.header, hit._row, fill);
    return { rec: hit, isNew: false, newlyPaid: !!fill.paid };
  }
  var rec = {};
  SEASON_COLUMNS.forEach(function (c) { rec[c] = ''; });
  rec.key = key;
  rec.company = clean(cand.company, 300);
  rec.tier = clean(cand.tier, 50);
  rec.amount = clean(cand.amount, 50);
  rec.source = clean(cand.source, 100);
  rec.paid = cand.paid ? 'TRUE' : 'FALSE';
  rec.paidVia = cand.paid ? clean(cand.paidVia, 200) : '';
  rec.contactName = clean(cand.contactName, 300);
  rec.contactEmail = clean(cand.contactEmail, 300);
  rec.contactPhone = clean(cand.contactPhone, 100);
  rec.notes = clean(cand.notes, 2000);
  rec.bannerStatus = 'Not decided';
  rec.token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  rec.addedAt = todayStamp();
  rec.updatedAt = todayStamp();
  var row = season.header.map(function (h) { return rec[h] !== undefined ? rec[h] : ''; });
  season.sheet.appendRow(row);
  rec._row = season.sheet.getLastRow();
  season.rows.push(rec);
  return { rec: rec, isNew: true };
}


// ---------- finding sponsors ----------

// The header is the first row with at least three filled cells, so a title or
// blank row added above it (as on the 2027 sheet) doesn't break the readers.
function headerRow_(v) {
  for (var r = 0; r < Math.min(v.length, 10); r++) {
    var n = v[r].filter(function (c) { return String(c).trim(); }).length;
    if (n >= 3) return r;
  }
  return 0;
}

function readTab_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return [];
  var v = sh.getDataRange().getValues();
  if (!v.length) return [];
  var h0 = headerRow_(v);
  var header = v[h0].map(function (h) { return String(h).trim(); });
  return v.slice(h0 + 1).map(function (row) {
    var o = {};
    header.forEach(function (h, i) { o[h] = row[i]; });
    return o;
  });
}

// Banner-level rows on the sponsorship sheet: anyone a board member has logged,
// however they came in (form, website payment, email or check).
function fromSponsorSheet_(ss) {
  return readTab_(ss, sponsorTabName_(ss)).map(function (r) {
    var amount = parseAmount_(r['Amount']);
    var tier = tierFromText_(r['Tier Selected 2027']) || tierFromAmount_(amount);
    if (amount < BANNER_MIN_AMOUNT && !TIER_AMOUNTS[tier]) return null;
    if (!String(r['Company'] || '').trim()) return null;
    return {
      company: String(r['Company']).trim(),
      tier: tier,
      amount: money_(amount || TIER_AMOUNTS[tier]),
      contactName: String(r['Contact'] || '').trim(),
      contactEmail: firstEmail_(r['Email']),
      contactPhone: String(r['Phone'] || '').trim(),
      source: 'Sponsorship sheet',
      paid: /^\s*(y|true|x|paid)/i.test(String(r['Paid?'] || '')),
      paidVia: 'Marked paid on the sponsorship sheet',
      extraBanner: secondBannerWording_(r['Banner needed?'])
    };
  }).filter(Boolean);
}

// A second banner written on the sheet's "Banner needed?" cell, like
// 2 banners: the standard one, plus a second banner reading "Some Words".
// Returns the quoted wording, or '' when there's no second banner.
function secondBannerWording_(cell) {
  var t = String(cell || '');
  if (!/\b(2|two) banners\b|\bsecond banner\b/i.test(t)) return '';
  var q = t.match(/["“”]([^"“”]{2,120})["“”]/g);
  return q ? q[q.length - 1].replace(/["“”]/g, '').trim() : '';
}

// The second banner gets its own row on the 2027 banners list, so it has its
// own wording, design and order status. It shares the sponsor's level and
// payment (no banner before payment) and adds no money and no sponsor.
function upsertExtraBanner_(season, parent, wording) {
  if (!parent || !wording || parent.extraOf) return null;
  var company = parent.company + ' (second banner)', key = companyKey_(company);
  var hit = findSeasonRow_(season, key);
  if (hit) {
    var fill = {};
    if (isPaid_(parent) && !isPaid_(hit)) { fill.paid = 'TRUE'; fill.paidVia = 'With ' + parent.company + '’s sponsorship'; }
    if (!hit.bannerText) fill.bannerText = clean(wording, 300);
    if (Object.keys(fill).length) { writeFields_(season.sheet, season.header, hit._row, fill); Object.keys(fill).forEach(function (k) { hit[k] = fill[k]; }); }
    return { rec: hit, isNew: false };
  }
  var rec = {};
  SEASON_COLUMNS.forEach(function (c) { rec[c] = ''; });
  rec.key = key; rec.company = clean(company, 300); rec.tier = parent.tier; rec.amount = '';
  rec.source = 'Sponsorship sheet (second banner)';
  rec.paid = isPaid_(parent) ? 'TRUE' : 'FALSE';
  rec.paidVia = isPaid_(parent) ? 'With ' + parent.company + '’s sponsorship' : '';
  rec.contactName = parent.contactName; rec.contactEmail = parent.contactEmail;
  rec.requestStatus = 'Second banner'; rec.bannerText = clean(wording, 300);
  rec.bannerStatus = 'Order new'; rec.design = 'Design needed'; rec.extraOf = parent.key;
  rec.notes = 'Second banner for ' + parent.company + '.';
  rec.addedAt = todayStamp(); rec.updatedAt = todayStamp();
  season.sheet.appendRow(season.header.map(function (h) { return rec[h] !== undefined ? rec[h] : ''; }));
  rec._row = season.sheet.getLastRow();
  season.rows.push(rec);
  return { rec: rec, isNew: true };
}

// The website sponsorship form's submissions, as logged on the OnlineLogs tab.
function fromOnlineLogs_(ss) {
  return readTab_(ss, ONLINE_TAB).map(function (r) {
    var company = String(r['Business Name/Sponsor Name'] || '').trim();
    var levelText = String(r['Sponsorship Level'] || r['Submitted'] || '');
    var tier = tierFromText_(levelText) || tierFromAmount_(parseAmount_(levelText));
    if (!company || !TIER_AMOUNTS[tier]) return null;
    var name = String(r['Contact Name'] || '').trim() ||
      [r['First'], r['Last']].filter(Boolean).join(' ').trim();
    return {
      company: company,
      tier: tier,
      amount: money_(TIER_AMOUNTS[tier]),
      contactName: name,
      contactEmail: firstEmail_(r['Email Address']) || firstEmail_(r['Email']),
      source: 'Website form'
    };
  }).filter(Boolean);
}

/**
 * Website payments with no form: Crossbar emails "Your club has received a
 * $750.00 donation from Pat Sample." That's a person, not a company, so it
 * is matched against contact names on the sponsorship sheet. No match means
 * the row is marked "Needs a match" and gets no sponsor email until Nate
 * fills in who it is (a $500 gift could be a family's donation, not a sponsor).
 */
// The league's donation notices, read with Gmail's read-only access (this
// script can't change, label or delete mail). Notices already read are kept
// by message id in DONATIONS_SEEN; older ones labelled by earlier versions
// are left out by their label.
var DONATIONS_QUERY = 'from:notifications@lunenburgybs.com subject:"Donation received from"';
var DONATIONS_SEEN_PROP = 'DONATIONS_SEEN';
function donationNotices_(q, max) {
  var list = Gmail.Users.Messages.list('me', { q: q, maxResults: max || 50 }).messages || [];
  return list.map(function (x) {
    var m = Gmail.Users.Messages.get('me', x.id, { format: 'full' });
    return { id: x.id, body: plainOf_(m.payload), date: new Date(Number(m.internalDate)) };
  });
}
function plainOf_(part) {
  if (!part) return '';
  if (/^text\/plain/i.test(part.mimeType || '') && part.body && part.body.data) {
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(part.body.data)).getDataAsString('UTF-8');
  }
  var out = '';
  (part.parts || []).forEach(function (p) { if (!out) out = plainOf_(p); });
  return out;
}

function fromDonationEmails_(ss, season) {
  var props = PropertiesService.getScriptProperties();
  var seen = JSON.parse(props.getProperty(DONATIONS_SEEN_PROP) || '[]');
  var notices = donationNotices_(DONATIONS_QUERY + ' after:' + DONATIONS_SINCE + ' -label:' + SEEN_LABEL_SEARCH, 50)
    .filter(function (n) { return seen.indexOf(n.id) < 0; });
  var people = readTab_(ss, sponsorTabName_(ss));
  var out = [];
  notices.forEach(function (n) {
    [n].forEach(function (m) {
      var text = m.body || '';
      var hit = text.match(/received a \$([\d,]+(?:\.\d+)?) donation from ([^\.\n]+)/i);
      if (!hit) return;
      var amount = parseAmount_(hit[1]);
      var donor = hit[2].trim();
      if (amount < BANNER_MIN_AMOUNT) return;
      var match = null;
      // A website-form signup that's now paying: match its contact name first.
      season.rows.forEach(function (r) {
        if (!match && r.contactName && nameKey_(r.contactName) === nameKey_(donor) && String(r.company).indexOf('Needs a match') !== 0) {
          match = { 'Company': r.company, 'Email': r.contactEmail, 'Phone': r.contactPhone };
        }
      });
      people.forEach(function (p) {
        var c = nameKey_(p['Contact']);
        if (!match && c && (c === nameKey_(donor) || (c.length > 4 && nameKey_(donor).indexOf(c) >= 0))) match = p;
      });
      // Same last name and the same amount as a logged sponsor: one family, one
      // sponsorship (a spouse often pays for the business).
      if (!match) {
        var last = nameKey_(donor).split(' ').pop();
        people.forEach(function (p) {
          var pl = nameKey_(p['Contact']).split(' ').pop();
          if (!match && last && pl === last && parseAmount_(p['Amount']) === amount) match = p;
        });
      }
      var when = Utilities.formatDate(m.date, Session.getScriptTimeZone(), 'MMM d');
      if (match && String(match['Company'] || '').trim()) {
        out.push({
          company: String(match['Company']).trim(),
          tier: tierFromAmount_(amount),
          amount: money_(amount),
          contactName: donor,
          contactEmail: firstEmail_(match['Email']),
          contactPhone: String(match['Phone'] || '').trim(),
          source: 'Website payment',
          paid: true,
          paidVia: 'Website payment ' + when + ' (approve it in the Crossbar dashboard)'
        });
      } else {
        out.push({
          company: 'Needs a match: ' + donor,
          tier: tierFromAmount_(amount),
          amount: money_(amount),
          contactName: donor,
          source: 'Website payment',
          paid: true,
          paidVia: 'Website payment ' + when + ' (approve it in the Crossbar dashboard)',
          notes: 'Paid ' + money_(amount) + ' on the website on ' + when +
            ' with no sponsorship form. Not matched to a company on the sponsorship sheet. ' +
            'Fill in the company and email, then make the sponsor email.'
        });
      }
    });
    seen.push(n.id);
  });
  props.setProperty(DONATIONS_SEEN_PROP, JSON.stringify(seen.slice(-400)));
  return out;
}

/**
 * "Has the website been looked at?" for the Sponsors tab. A fresh, read-only
 * look at the league's Crossbar "Donation received from" notices since the
 * drive began, each matched to the sponsor sheet the same way the hourly scan
 * does it. Labels nothing and changes nothing, so it's safe on every open.
 * Only gifts at a sponsor level ($300 and up) count; a smaller gift is a
 * plain donation and isn't listed. Cached for 10 minutes.
 */
var WEBSITE_MIN_AMOUNT = 300;
function websiteCheck(fresh) {
  var cache = CacheService.getScriptCache(), key = 'websiteCheck_v1';
  if (!fresh) { var hit = cache.get(key); if (hit) return JSON.parse(hit); }
  var ss = sponsorSpreadsheet_(), people = readTab_(ss, sponsorTabName_(ss));
  var found = [];
  donationNotices_(DONATIONS_QUERY + ' after:' + DONATIONS_SINCE, 100).forEach(function (m) {
    var hitM = String(m.body || '').match(/received a \$([\d,]+(?:\.\d+)?) donation from ([^\.\n]+)/i);
    if (!hitM) return;
    var amount = parseAmount_(hitM[1]);
    if (amount < WEBSITE_MIN_AMOUNT) return;
    found.push({ donor: hitM[2].trim(), amount: amount, when: m.date });
  });
  var out = found.sort(function (a, b) { return b.when - a.when; }).map(function (d) {
    var dn = nameKey_(d.donor), dc = companyKey_(d.donor), last = dn.split(' ').pop(), match = null;
    people.forEach(function (p) {
      if (match || !String(p['Company'] || '').trim()) return;
      var c = nameKey_(p['Contact']), pc = companyKey_(p['Company']);
      if ((c && (c === dn || (c.length > 4 && dn.indexOf(c) >= 0) || (dn.length > 4 && c.indexOf(dn) >= 0))) ||
          (pc && pc.length > 3 && (pc === dc || pc.indexOf(dc) >= 0 && dc.length > 4)) ||
          (String(p['Notes'] || '') && dn.length > 4 && nameKey_(p['Notes']).indexOf(dn) >= 0)) match = p;
    });
    if (!match && last) people.forEach(function (p) {
      if (!match && String(p['Company'] || '').trim() && nameKey_(p['Contact']).split(' ').pop() === last && parseAmount_(p['Amount']) === d.amount) match = p;
    });
    return { donor: d.donor, amount: money_(d.amount), date: Utilities.formatDate(d.when, 'America/New_York', 'MMM d'),
             company: match ? String(match['Company']).trim() : '', paid: match ? isYes_(match['Paid?']) : false };
  });
  var res = { checkedAt: new Date().toISOString(), since: DONATIONS_SINCE, payments: out };
  try { cache.put(key, JSON.stringify(res), 600); } catch (e) { /* too big to cache: fine */ }
  return res;
}

/**
 * The hourly job. Safe to run by hand too ("Check for new sponsors" in the app).
 * Returns how many new sponsors it added.
 */
function scanForNewSponsors() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 0;
  try {
    var ss = sponsorSpreadsheet_();
    var season = readSeason_();
    var cands = [];
    try { cands = cands.concat(fromSponsorSheet_(ss)); } catch (e) { console.log('sponsor tab: ' + e); }
    try { cands = cands.concat(fromOnlineLogs_(ss)); } catch (e) { console.log('online logs: ' + e); }
    try { cands = cands.concat(fromDonationEmails_(ss, season)); } catch (e) { console.log('donations: ' + e); }

    var added = [], paidNow = [];
    cands.forEach(function (c) {
      var res = upsertSponsor_(season, c);
      if (res && res.isNew) added.push(res.rec);
      else if (res && res.newlyPaid && added.indexOf(res.rec) < 0) paidNow.push(res.rec);
      if (res && c.extraBanner) {
        try { upsertExtraBanner_(season, res.rec, c.extraBanner); } catch (e) { console.log('second banner: ' + e); }
      }
    });

    // Paid, with an email, and not asked yet: make the info email as a draft.
    // No payment, no email (and no banner).
    var drafted = [];
    season.rows.forEach(function (r) {
      if (!r.extraOf && !r.requestStatus && isPaid_(r) && r.contactEmail && String(r.company).indexOf('Needs a match') !== 0) {
        try { prepareRequest_(season, r); drafted.push(r); }
        catch (e) { console.log('request email for row ' + r._row + ': ' + e); }
      }
    });

    if (added.length || paidNow.length) notifyNewSponsors_(added, paidNow, drafted);
    return added.length;
  } finally {
    lock.releaseLock();
  }
}


// ---------- emails ----------

function intakeLink_(rec) {
  return INTAKE_URL + '?t=' + encodeURIComponent(rec.token);
}

function firstName_(full) {
  var s = String(full || '').replace(/^(manager|owner)\s*:\s*/i, '').trim();
  return s.split(/[\s\/]+/)[0] || '';
}

/**
 * The sponsor email. Variables: first name, company, tier, amount, the
 * personal form link and the deadline. Wording follows the 2026 "Sponsorship
 * Info Request" email Nate sent by hand.
 */
// How long a level's write-up may be, from the sponsor levels (SponsorPage.gs).
function writeupLimit_(tier) {
  var t = tierFromText_(tier) || String(tier || ''), hit = 0;
  try { sponsorLevels_().forEach(function (l) { if (l.name === t) hit = l.writeup; }); } catch (e) { /* defaults below */ }
  return hit || WRITEUP_LIMITS[t] || WRITEUP_LIMITS.MVP;
}

function buildRequestEmail_(rec) {
  var first = firstName_(rec.contactName);
  var hi = first ? 'Hi ' + first + ',' : 'Hi there,';
  var tier = rec.tier || 'banner';
  var link = intakeLink_(rec);
  var subject = 'LYBS ' + SEASON + ' sponsorship: your banner and sponsor info';
  var text = [
    hi,
    '',
    'Thank you so much for sponsoring Lunenburg Youth Baseball & Softball at the ' + tier + ' level' +
      (rec.amount ? ' (' + rec.amount + ')' : '') + ' for ' + SEASON + '. We are excited to have ' + rec.company + "'s support!",
    '',
    'To make sure you are properly recognized, please fill out this short form by ' + INFO_DEADLINE + ':',
    link,
    '',
    'It asks for:',
    '- The website or social link for your sponsor listing',
    '- Your business name as it should appear on the team jersey',
    '- A short write-up about your business (up to ' + writeupLimit_(rec.tier) + ' characters) for our website',
    '- A high resolution logo (PNG, SVG, AI, EPS, PDF or JPG)',
    '- Your 3x5 vinyl banner for the fence at Marshall Park: reuse last season\'s, send a print-ready design, or we can design one with your logo',
    '',
    'If the form gives you any trouble, just reply to this email with the same info and attach your files.',
    '',
    'Thank you again!',
    '',
    SIGNATURE_NAME,
    SIGNATURE_TITLE,
    'Lunenburg Youth Baseball & Softball'
  ].join('\n');

  var e = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var li = function (s) { return '<li style="margin-bottom:4px">' + s + '</li>'; };
  var html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">' +
    '<p>' + e(hi) + '</p>' +
    '<p>Thank you so much for sponsoring Lunenburg Youth Baseball &amp; Softball at the <b>' + e(tier) + '</b> level' +
      (rec.amount ? ' (' + e(rec.amount) + ')' : '') + ' for ' + SEASON + '. We are excited to have ' + e(rec.company) + '&#39;s support!</p>' +
    '<p>To make sure you are properly recognized, please fill out this short form by <b>' + e(INFO_DEADLINE) + '</b>:</p>' +
    '<p style="margin:22px 0"><a href="' + e(link) + '" style="background:#0a1628;color:#ffffff;text-decoration:none;' +
      'padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Send us your banner &amp; sponsor info</a></p>' +
    '<p style="margin-bottom:6px">It asks for:</p><ul style="margin-top:0;padding-left:20px">' +
      li('The website or social link for your sponsor listing') +
      li('Your business name as it should appear on the team jersey') +
      li('A short write-up about your business (up to 200 characters) for our website') +
      li('A high resolution logo (PNG, SVG, AI, EPS, PDF or JPG)') +
      li('Your 3x5 vinyl banner for the fence at Marshall Park: reuse last season&#39;s, send a print-ready design, or we can design one with your logo') +
    '</ul>' +
    '<p>If the button gives you any trouble, just reply to this email with the same info and attach your files.</p>' +
    '<p>Thank you again!</p>' +
    '<p>' + e(SIGNATURE_NAME) + '<br>' + e(SIGNATURE_TITLE) + '<br>Lunenburg Youth Baseball &amp; Softball</p>' +
    '</div>';
  return { subject: subject, text: text, html: html };
}

// Always a draft in Nate's Gmail. He checks the signup and the payment, then
// presses Send. There is deliberately no way here to send it automatically.
function prepareRequest_(season, rec) {
  var to = firstEmail_(rec.contactEmail);
  if (!to) throw new Error('No email address on this sponsor yet.');
  if (!rec.token) {
    rec.token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    writeFields_(season.sheet, season.header, rec._row, { token: rec.token });
  }
  var mail = buildRequestEmail_(rec);
  var d = draftGuarded_('inforequest', { company: rec.company, to: to, cc: LEAGUE_CC, subject: mail.subject, text: mail.text, html: mail.html, name: SIGNATURE_NAME });
  if (!d.ok) throw new Error(d.error);
  rec.requestStatus = 'Draft in Gmail';
  rec.requestAt = todayStamp();
  writeFields_(season.sheet, season.header, rec._row, { requestStatus: rec.requestStatus, requestAt: rec.requestAt });
}

function myEmail_() {
  return Session.getEffectiveUser().getEmail();
}

function notifyNewSponsors_(added, paidNow, drafted) {
  var line = function (r) {
    var what;
    if (String(r.company).indexOf('Needs a match') === 0) what = 'paid on the website, not matched to a company yet';
    else if (!isPaid_(r)) what = 'signed up, waiting on payment (no email or banner yet)';
    else if (drafted.indexOf(r) >= 0) what = 'paid, info email is in your Drafts for you to check and send';
    else if (!r.contactEmail) what = 'paid, no email on file yet';
    else what = 'paid';
    return '- ' + r.company + ': ' + (r.tier || '?') + ' ' + (r.amount || '') + ' via ' + r.source + ': ' + what;
  };
  var parts = [];
  if (added.length) parts.push('New ' + SEASON + ' banner sponsors:\n' + added.map(line).join('\n'));
  if (paidNow.length) parts.push('Payment now in:\n' + paidNow.map(line).join('\n'));
  var body = parts.join('\n\n') +
    '\n\nNothing has been sent to any sponsor. Open the ' + SEASON + ' tab of Sponsor Banners to check them, ' +
    'assign a banner from stock or mark one to order:\n' + APP_URL;
  var n = added.length + paidNow.length;
  ownerAlert_(myEmail_(), SEASON + ' banner sponsors: ' + n + ' update' + (n > 1 ? 's' : ''), body, 'LYBS Sponsor Banners');
}


// ---------- signed-in actions (the app's 2027 tab) ----------

function seasonList() {
  var season = readSeason_();
  var rows = season.rows.map(function (r) {
    var o = {};
    SEASON_COLUMNS.forEach(function (c) { o[c] = r[c] === undefined ? '' : String(r[c]); });
    o.row = r._row;
    o.intakeLink = r.token ? intakeLink_(r) : '';
    delete o.token;
    return o;
  });
  return { season: SEASON, rows: rows, statuses: BANNER_STATUSES, order: bannerOrderPrice_() };
}

// What a new banner costs to order, from this script's private Script
// Properties (never written here): BANNER_ORDER_EACH is the all-in price of
// one banner (printing after the usual deal, plus its share of shipping and
// tax), BANNER_ORDER_VENDOR the printer, BANNER_ORDER_NOTE where the price
// came from. Pricing only: nothing here orders anything.
function bannerOrderPrice_() {
  var p = PropertiesService.getScriptProperties();
  var each = Number(String(p.getProperty('BANNER_ORDER_EACH') || '').replace(/[$,]/g, ''));
  return { each: isFinite(each) && each > 0 ? each : 0, vendor: String(p.getProperty('BANNER_ORDER_VENDOR') || ''),
           note: String(p.getProperty('BANNER_ORDER_NOTE') || '') };
}

// Rows are found by their company key, not their row number, so a row
// deleted by hand in Sheets can't make an edit land on the wrong sponsor.
function findSeasonRow_(season, key) {
  var hit = null;
  season.rows.forEach(function (r) { if (key && String(r.key) === String(key)) hit = r; });
  return hit;
}

function seasonUpdate(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  if (!lockOn_(15000)) return fail(SAVE_BUSY);
  try { return seasonUpdateRow_(data); } finally { lockOff_(); }
}

function seasonUpdateRow_(data) {
  var season = readSeason_();
  var rec = findSeasonRow_(season, data.key);
  if (!rec) return fail('That sponsor is no longer on the list.');
  var editable = ['company', 'tier', 'amount', 'contactName', 'contactEmail', 'contactPhone',
                  'bannerStatus', 'assignedBannerId', 'notes', 'requestStatus'];
  var fields = {};
  editable.forEach(function (k) {
    if (k in data) fields[k] = clean(data[k], k === 'notes' ? 2000 : 300);
  });
  if ('paid' in data) {
    fields.paid = data.paid ? 'TRUE' : 'FALSE';
    if (data.paid && !isPaid_(rec)) fields.paidVia = 'Marked paid in the app ' + todayStamp();
    if (!data.paid) fields.paidVia = '';
  }
  if (fields.company) {
    fields.key = companyKey_(fields.company);
    var clash = findSeasonRow_(season, fields.key);
    if (clash && clash !== rec) return fail(clash.company + ' is already on the list. Edit that one instead.');
  }
  writeFields_(season.sheet, season.header, rec._row, fields);
  return ok({ message: 'Saved.' });
}

// Where a sponsor's banner hangs: "<field>:<spot>", like "mcnally:12" (spots.js
// has the fences), or nothing to take it off. One sponsor per spot, checked
// under the save lock so two people can't both get the same one.
function seasonSpot(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var spot = clean(data.spot, 60);
  if (spot && !/^[a-z0-9-]{1,40}:[A-Z0-9]{1,3}(-\d{1,2})?$/.test(spot)) return fail('That is not a spot on the fence.');
  if (!lockOn_(15000)) return fail(SAVE_BUSY);
  try {
    var season = readSeason_();
    var rec = findSeasonRow_(season, data.key);
    if (!rec) return fail('That sponsor is no longer on the list.');
    var there = spot && season.rows.filter(function (r) { return r !== rec && String(r.spot) === spot; })[0];
    if (there) return fail(there.company + ' already has that spot.');
    writeFields_(season.sheet, season.header, rec._row, { spot: spot });
    return ok({ message: 'Saved.' });
  } finally { lockOff_(); }
}

// For a sponsor who emailed or mailed a check and isn't on the sheet yet.
function seasonAdd(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var company = clean(data.company, 300);
  if (!company) return fail('Company name is required.');
  var tier = tierFromText_(data.tier) || tierFromAmount_(parseAmount_(data.amount));
  if (!lockOn_(15000)) return fail(SAVE_BUSY);
  try { return seasonAddRow_(data, company, tier); } finally { lockOff_(); }
}

function seasonAddRow_(data, company, tier) {
  var season = readSeason_();
  var res = upsertSponsor_(season, {
    company: company, tier: tier, amount: data.amount ? money_(parseAmount_(data.amount)) : money_(TIER_AMOUNTS[tier]),
    contactName: data.contactName, contactEmail: firstEmail_(data.contactEmail), contactPhone: data.contactPhone,
    source: clean(data.source, 50) || 'Email', notes: data.notes,
    paid: !!data.paid, paidVia: 'Marked paid in the app ' + todayStamp()
  });
  if (!res) return fail('Company name is required.');
  if (!res.isNew) return fail(res.rec.company + ' is already on the ' + SEASON + ' list.');
  return ok({ message: 'Added.' });
}

// The app's "Make email draft" button. Always a draft.
function seasonRequest(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  if (!lockOn_(15000)) return fail(SAVE_BUSY);
  try { return seasonRequestRow_(data); } finally { lockOff_(); }
}

function seasonRequestRow_(data) {
  var season = readSeason_();
  var rec = findSeasonRow_(season, data.key);
  if (!rec) return fail('That sponsor is no longer on the list.');
  if (!firstEmail_(rec.contactEmail)) return fail('Add an email address for this sponsor first, and save.');
  if (!isPaid_(rec)) return fail('Their payment is not in yet. Tick Paid and save once it is.');
  prepareRequest_(season, rec);
  return ok({ message: 'Draft is in your Gmail. Check it, then press Send.', requestStatus: rec.requestStatus });
}


// ---------- public: the sponsor reply form (intake.html) ----------

var INTAKE_MAX_FILE = 15 * 1024 * 1024;
var INTAKE_MAX_TOTAL = 30 * 1024 * 1024;
var INTAKE_MAX_FILES = 4;
var INTAKE_FOLDER_NAME = SEASON + ' Sponsor Submissions';

function rowByToken_(token) {
  token = String(token || '');
  if (!/^[a-f0-9]{40}$/.test(token)) return null;
  var season = readSeason_();
  var hit = null;
  season.rows.forEach(function (r) { if (String(r.token) === token) hit = r; });
  return hit ? { season: season, rec: hit } : null;
}

// Only what the form needs to greet them. Nothing else on the row leaves.
function intakeGet(data) {
  var found = rowByToken_(data.t);
  if (!found) return fail('This link is not valid. Please reply to the email you got from us instead.');
  var r = found.rec;
  return ok({
    season: SEASON, company: String(r.company), tier: String(r.tier || ''),
    contactName: String(r.contactName || ''), deadline: INFO_DEADLINE,
    alreadySent: !!r.submittedAt
  });
}

function underPublicLimit_(token) {
  var props = PropertiesService.getScriptProperties();
  var now = Date.now(), hour = 60 * 60 * 1000;
  var all = JSON.parse(props.getProperty('intakeTimes') || '[]').filter(function (t) { return now - t.at < hour; });
  var mine = all.filter(function (t) { return t.k === token.slice(0, 8); });
  if (all.length >= 40 || mine.length >= 5) return false;
  all.push({ at: now, k: token.slice(0, 8) });
  props.setProperty('intakeTimes', JSON.stringify(all));
  return true;
}

/**
 * Recognize a file by its first bytes, not by its name. Logos and banner
 * designs come as pictures, PDFs, Illustrator (PDF-based or PostScript), EPS,
 * SVG or Photoshop files. They are only stored in Drive, never served back.
 */
function sniffDesign_(b) {
  if (!b || b.length < 8) return null;
  function u(i) { return b[i] & 0xFF; }
  function str(n) { var s = ''; for (var i = 0; i < Math.min(n, b.length); i++) s += String.fromCharCode(u(i)); return s; }
  var img = sniffImage(b);
  if (img) return { mime: img, ext: img.split('/')[1].replace('jpeg', 'jpg') };
  var head = str(512);
  if (head.indexOf('%PDF') === 0) return { mime: 'application/pdf', ext: 'pdf' };
  if (head.indexOf('%!PS') === 0) return { mime: 'application/postscript', ext: 'eps' };
  if (u(0) === 0xC5 && u(1) === 0xD0 && u(2) === 0xD3 && u(3) === 0xC6) return { mime: 'application/postscript', ext: 'eps' };
  if (head.indexOf('8BPS') === 0) return { mime: 'image/vnd.adobe.photoshop', ext: 'psd' };
  if ((u(0) === 0x49 && u(1) === 0x49 && u(2) === 0x2A) || (u(0) === 0x4D && u(1) === 0x4D && u(3) === 0x2A)) return { mime: 'image/tiff', ext: 'tif' };
  // SVG is text. Stored as plain text so Drive never renders it as a page.
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return { mime: 'text/plain', ext: 'svg' };
  return null;
}

function intakeFolder_(company) {
  var parent = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  var it = parent.getFoldersByName(INTAKE_FOLDER_NAME);
  var top = it.hasNext() ? it.next() : parent.createFolder(INTAKE_FOLDER_NAME);
  var name = String(company).replace(/[^A-Za-z0-9 &'.\-]+/g, ' ').trim().slice(0, 80) || 'Sponsor';
  var sub = top.getFoldersByName(name);
  return sub.hasNext() ? sub.next() : top.createFolder(name);
}

function intakeSubmit(data) {
  var token = String(data.t || '');
  var found = rowByToken_(token);
  if (!found) return fail('This link is not valid. Please reply to the email you got from us instead.');
  if (!underPublicLimit_(token)) return fail('Too many tries in the last hour. Please wait a bit, or reply to the email instead.');
  var rec = found.rec;

  var f = data.fields || {};
  var contactName = clean(f.contactName, 200);
  var contactEmail = firstEmail_(f.contactEmail);
  var jerseyName = clean(f.jerseyName, 120);
  var bannerChoice = clean(f.bannerChoice, 80);
  if (!contactName || !contactEmail || !jerseyName || !bannerChoice) {
    return fail('Please fill in your name, email, jersey name and banner choice.');
  }

  var files = (data.files || []).slice(0, INTAKE_MAX_FILES);
  var total = 0, saved = [];
  var folder = null;
  for (var i = 0; i < files.length; i++) {
    var parts = String(files[i].data || '').split(',');
    var bytes = Utilities.base64Decode(parts[parts.length - 1]);
    total += bytes.length;
    if (bytes.length > INTAKE_MAX_FILE) return fail('One file is larger than 15 MB. Paste a share link for it instead.');
    if (total > INTAKE_MAX_TOTAL) return fail('Your files add up to more than 30 MB. Paste a share link for the big ones instead.');
    var kind = files[i].kind === 'design' ? 'banner-design' : 'logo';
    var t = sniffDesign_(bytes);
    if (!t) return fail('We could not read one of your files. PNG, JPG, PDF, SVG, AI, EPS, PSD and TIFF all work.');
    folder = folder || intakeFolder_(rec.company);
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmm');
    var safe = String(rec.company).replace(/[^A-Za-z0-9]+/g, '') + '_' + kind + '_' + stamp + '_' + (i + 1) + '.' + t.ext;
    folder.createFile(Utilities.newBlob(bytes, t.mime, safe));
    saved.push(kind);
  }
  if (saved.indexOf('logo') < 0 && !clean(f.fileLink, 500) && !rec.submittedAt) {
    return fail('Please attach your logo, or paste a link to it.');
  }

  var fields = {
    contactName: contactName,
    contactEmail: contactEmail,
    contactPhone: clean(f.contactPhone, 60),
    website: clean(f.website, 300),
    jerseyName: jerseyName,
    writeup: clean(f.writeup, 200),
    bannerChoice: bannerChoice,
    bannerText: clean(f.bannerText, 600),
    fileLink: clean(f.fileLink, 500),
    requestStatus: 'Info received',
    submittedAt: todayStamp()
  };
  if (folder) fields.fileFolderId = folder.getId();
  // Saving the files can take a minute, and a row may have moved meanwhile:
  // find theirs again by its token right before writing. Their answers are
  // saved even if the lock never comes free.
  var locked = lockOn_(30000);
  try {
    found = rowByToken_(token);
    if (!found) throw new Error('the row left the banners tab while they were sending');
    writeFields_(found.season.sheet, found.season.header, found.rec._row, fields);
  } finally { if (locked) lockOff_(); }

  var body = rec.company + ' sent their ' + SEASON + ' sponsor info.\n\n' +
    'Contact: ' + contactName + ', ' + contactEmail + (fields.contactPhone ? ', ' + fields.contactPhone : '') + '\n' +
    'Jersey name: ' + jerseyName + '\n' +
    'Website: ' + (fields.website || '(none)') + '\n' +
    'Banner: ' + bannerChoice + (fields.bannerText ? '\nBanner notes: ' + fields.bannerText : '') + '\n' +
    'Write-up: ' + (fields.writeup || '(none)') + '\n' +
    'Files: ' + (saved.length ? saved.join(', ') + '\n' + folder.getUrl() : '(none attached)') +
    (fields.fileLink ? '\nLink they pasted (check it before opening): ' + fields.fileLink : '') +
    '\n\nOpen the ' + SEASON + ' tab in Sponsor Banners to assign or order their banner:\n' + APP_URL;
  ownerAlert_(myEmail_(), SEASON + ' sponsor info received: ' + rec.company, body, 'LYBS Sponsor Banners');

  return ok({ message: 'Thank you! We have your info.' });
}


// ---------- the sponsorship sheet, read live (the app's Sponsors tab) ----------
//
// Everything on the sponsorship lead's sheet, shown in the app behind the
// Dashboard sign-in: who owns each sponsor, who has contacted them, contacts,
// last year's and this year's level, amount, paid, banner and plaque flags.
// Read only: this code never changes a cell on that sheet. Nothing is copied
// anywhere either: each open of the tab reads the sheet as it is right then.
//
// The one thing the app writes is which team a sponsor is lined up with. That
// goes in this script's private Script Properties (one entry per sponsor,
// "SPONSOR_TEAM_<season>_<key>"), never onto the sponsorship sheet, and it
// rides along in sponsorSheet() so the Dashboard's Uniforms and Jersey Order
// pages see it too. (A new tab on the data Sheet was the first plan, but
// adding a tab from the web app was refused by Google, so it lives here.)

var SPONSOR_TEAM_PREFIX = 'SPONSOR_TEAM_' + SEASON + '_';
// The sheet tabs the Sponsors tab shows, in this order. A tab that isn't there is skipped.
var SPONSOR_BOOK_TABS = [SPONSOR_TAB, ONLINE_TAB, 'Jerseys', 'Plaques'];
var SPONSOR_PROP = 'SPONSOR_SHEET_ID_' + SEASON;

// A sheet this script already knows, opened by its id, whoever owns it. A
// failed open gets one more try, then says so. It is never a reason to go
// looking by name: anyone can share a sheet with the same name.
function openKnown_(id, what) {
  try { return SpreadsheetApp.openById(id); } catch (e) { console.log(what + ', first try: ' + e); }
  Utilities.sleep(700);
  try { return SpreadsheetApp.openById(id); }
  catch (e) { throw new Error(what + ' did not open just now. Try again in a minute.'); }
}

// Found by name, a file or folder only counts when it belongs to this
// script's own account or the league's. No owner shown (a shared drive, or no
// answer) doesn't count: set its id in Script Properties instead.
function ownedHere_(file) {
  try {
    var o = file.getOwner(), mail = o ? String(o.getEmail() || '').toLowerCase() : '';
    return !!mail && [String(myEmail_() || '').toLowerCase(), LEAGUE_CC.toLowerCase()].indexOf(mail) >= 0;
  } catch (e) { return false; }
}

// The sponsorship sheet, found by name the first time and remembered after.
function sponsorSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var own = props.getProperty('SPONSOR_SHEET_USE');
  if (own) {
    try { return SpreadsheetApp.openById(own); }
    catch (e) { throw new Error('The board copy of the sponsorship sheet (SPONSOR_SHEET_USE) did not open.'); }
  }
  var id = props.getProperty(SPONSOR_PROP);
  if (id) return openKnown_(id, 'The sponsorship sheet');
  var it = DriveApp.getFilesByName(SPONSOR_SHEET_NAME);
  var best = null, bestAt = 0;
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed() || f.getMimeType() !== MimeType.GOOGLE_SHEETS) continue;
    if (!ownedHere_(f)) { console.log('Skipped a "' + SPONSOR_SHEET_NAME + '" that belongs to someone else.'); continue; }
    var at = f.getLastUpdated().getTime();
    if (at <= bestAt) continue;
    // Only a sheet that has the season's sponsor tab counts.
    var ss;
    try { ss = SpreadsheetApp.openById(f.getId()); } catch (e) { continue; }
    if (!ss.getSheetByName(SPONSOR_TAB) && !ss.getSheetByName(ENTRY_TAB)) continue;
    best = ss; bestAt = at;
  }
  if (!best) throw new Error('Could not find this account’s "' + SPONSOR_SHEET_NAME + '" sheet in Drive. If someone else owns it, put its id in the SPONSOR_SHEET_USE Script Property.');
  props.setProperty(SPONSOR_PROP, best.getId());
  return best;
}

// Run once from the editor if the sheet is ever renamed or replaced: it forgets
// the remembered sheet so the next read finds it by name again.
function forgetSponsorSheet() {
  PropertiesService.getScriptProperties().deleteProperty(SPONSOR_PROP);
  console.log('Forgot the sponsorship sheet. The next read looks for "' + SPONSOR_SHEET_NAME + '" again.');
}

// A tab as its header row plus every row, as the text a person sees in each
// cell. Blank rows are dropped; nothing is reordered.
function bookTab_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return null;
  var v = sh.getDataRange().getDisplayValues();
  if (!v.length) return { name: name, headers: [], rows: [] };
  var h0 = headerRow_(v);
  var width = 0;
  v[h0].forEach(function (h, i) { if (String(h).trim()) width = i + 1; });
  var headers = v[h0].slice(0, width).map(function (h) { return String(h).replace(/\s+/g, ' ').trim(); });
  var rows = [];
  for (var r = h0 + 1; r < v.length; r++) {
    var cells = [];
    for (var i = 0; i < width; i++) cells.push(String(v[r][i] == null ? '' : v[r][i]).trim().slice(0, BOOK_CELL_MAX));   // Edits.gs
    if (cells.some(function (c) { return c; })) rows.push({ row: r + 1, cells: cells });
  }
  return { name: name, headers: headers, rows: rows };
}

function sponsorBook() {
  var ss = sponsorSpreadsheet_();
  var tabs = [sponsorTabName_(ss)].concat(SPONSOR_BOOK_TABS.slice(1)).map(function (n) { return bookTab_(ss, n); }).filter(Boolean);
  // Keeps the sponsor pages' quick copy of the sheet fresh (SponsorPage.gs).
  if (tabs[0] && tabs[0].name === sponsorTabName_(ss) && typeof cacheBoardRows_ === 'function') cacheBoardRows_(tabs[0]);
  return {
    season: SEASON,
    sheetName: ss.getName(),
    sheetUrl: ss.getUrl(),
    readAt: new Date().toISOString(),
    tabs: tabs,
    teams: sponsorTeams_().rows.map(function (t) {
      return { key: String(t.key), company: String(t.company), division: String(t.division || ''),
               team: String(t.team || ''), note: String(t.note || ''), updatedAt: String(t.updatedAt || '') };
    })
  };
}


// ---------- sponsor to team ----------

function sponsorTeams_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var rows = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(SPONSOR_TEAM_PREFIX) !== 0) return;
    try {
      var o = JSON.parse(all[k]);
      if (o && o.key) rows.push(o);
    } catch (e) { /* a damaged entry is skipped */ }
  });
  rows.sort(function (a, b) { return String(a.company).localeCompare(String(b.company)); });
  return { rows: rows };
}

// One sponsor's team. An empty division, team and note clears it.
function sponsorTeamSave(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var company = clean(data.company, 120);
  var key = companyKey_(company);
  if (!key) return fail('No sponsor given.');
  var fields = { key: key, company: company, division: clean(data.division, 60), team: clean(data.team, 80),
                 note: clean(data.note, 300), updatedAt: todayStamp() };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return fail('Someone else is saving right now. Try again in a moment.');
  try {
    var props = PropertiesService.getScriptProperties();
    var name = SPONSOR_TEAM_PREFIX + key.slice(0, 80);
    var before = JSON.parse(props.getProperty(name) || 'null');
    if (before && before.imageFileId) fields.imageFileId = before.imageFileId;
    if (!fields.division && !fields.team && !fields.note && !fields.imageFileId) {
      props.deleteProperty(name);
      return ok({ message: 'Team cleared.' });
    }
    props.setProperty(name, JSON.stringify(fields));
    return ok({ message: 'Saved.' });
  } finally {
    lock.releaseLock();
  }
}


// ---------- for the LYBS Dashboard (Uniforms and Jersey Order pages) ----------
//
// The same sheet without the contact columns: the Dashboard pages only need
// who's sponsoring at what level, paid, and which team. A team set in this
// app wins over the sheet's own "Associated Team" cell.

function sponsorSheet() {
  var ss = sponsorSpreadsheet_();
  var season = Number(SEASON);
  var main = sheetRows_(ss, sponsorTabName_(ss), {
    owner: /^lybs owner/,
    contacted: /^contacted/,
    company: /^(company|business)/,
    pastSponsor: /sponsored in past/,
    tierPrev: new RegExp('^tier selected ' + (season - 1)),
    tier: new RegExp('^tier selected ' + season),
    amount: /^amount/,
    paid: /^paid/,
    owedBanner: /^owed a banner/,
    bannerNeed: /^banner/,
    team: /^(associated team|team)/,
    owedPlaque: /^owed a plaque/,
    // What goes on the team jersey, when the board has filled it in. An old
    // sheet without the column just sends it blank.
    jerseyName: /^name on jersey/
  });
  var jerseys = sheetRows_(ss, 'Jerseys', {
    company: /^(business|company|sponsor)/,
    team: /team/
  });
  var online = sheetRows_(ss, ONLINE_TAB, {
    company: /^business name/,
    level: /^sponsorship level/,
    returning: /^been a sponsor/,
    requests: /^sponsor requests/,
    submitted: /^submitted/
  });
  var picked = {};
  sponsorTeams_().rows.forEach(function (t) {
    picked[String(t.key)] = [t.division, t.team].filter(function (x) { return String(x || '').trim(); }).join(' ');
  });
  var sponsors = main.rows.filter(function (r) { return r.company; }).map(function (r) {
    var p = picked[companyKey_(r.company)];
    if (p) r.team = p.slice(0, 160);
    return r;
  });
  return {
    season: SEASON,
    sheetName: ss.getName(),
    sheetUrl: ss.getUrl(),
    readAt: new Date().toISOString(),
    sponsors: sponsors,
    jerseys: jerseys.rows.filter(function (r) { return r.company; }),
    online: online.rows.filter(function (r) { return r.company; }),
    asks: sponsorAsks_(ss),
    // Team picks left behind when a company was renamed or taken off the sheet.
    lostPicks: sponsorTeams_().rows.filter(function (t) {
      return (t.division || t.team) && !sponsors.some(function (r) { return companyKey_(r.company) === String(t.key); });
    }).map(function (t) { return { company: String(t.company).slice(0, 120), team: picked[String(t.key)].slice(0, 160) }; }),
    missing: main.missing.filter(function (m) { return !/: jerseyName$/.test(m); }).concat(jerseys.missing, online.missing)
  };
}

// What sponsors asked for when they signed up ("the team Pat Q. plays on",
// "Minors baseball") and the jersey name they typed, from the website sign-up
// tab and the info packets. Nobody copies these onto the main list by hand, so
// without this the jersey order never heard about them. Name, ask and jersey
// name only: no contact, comment or file columns leave here. A tab that can't
// be read just adds nothing; the sheet itself still answers.
//
// Anyone can fill in the public sign-up and type a real sponsor's name, so a
// sign-up's ask and jersey name count only when it's plainly theirs: the email
// on it is on that sponsor's row, or someone put Yes in its Paid cell. Until
// then only the name goes, which the jersey order shows as "signed up".
function sponsorAsks_(ss) {
  var out = [];
  var add = function (r, signup) {
    var t = function (v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); };
    var ask = t(r.ask, 200), jn = t(r.jerseyName, 80);
    if (t(r.company, 120) && (ask || jn || signup)) out.push({ company: t(r.company, 120), ask: ask, jerseyName: jn, signup: signup });
  };
  try {
    var known = signupKnown_(ss);
    sheetRows_(ss, SIGNUP_TAB, { company: /^business/, email: /^email/, ask: /^sponsoring/, jerseyName: /^name on jersey/, paid: /^paid$/ }, ['ask']).rows
      .forEach(function (r) { add(known(r.company, r.email) === 'theirs' || isYes_(r.paid) ? r : { company: r.company }, true); });
  } catch (e) { console.log('sign-up asks: ' + e); }
  try {
    var pk = snapRead_('packets', false, sponsorPackets);
    var low = (pk.headers || []).map(function (h) { return String(h).toLowerCase().trim(); });
    var at = function (re) { for (var i = 0; i < low.length; i++) if (re.test(low[i])) return i; return -1; };
    var cBiz = at(/^business/), cAsk = at(/^sponsoring/), cJer = at(/^name on jersey/);
    (pk.rows || []).forEach(function (r) {
      add({ company: cBiz < 0 ? '' : r.cells[cBiz], ask: cAsk < 0 ? '' : r.cells[cAsk], jerseyName: cJer < 0 ? '' : r.cells[cJer] }, false);
    });
  } catch (e) { console.log('packet asks: ' + e); }
  return out;
}

// Is a public sign-up really from the sponsor it names? Returns a check that
// answers 'theirs' (its email is on that sponsor's row), 'other' (the sponsor
// is on the sheet, with a different email) or '' (not on the sheet). The same
// business typed two ways counts, as it does on the jersey order.
var SAME_SPONSOR_MIN = 6;
function signupKnown_(ss) {
  var rows = sheetRows_(ss, sponsorTabName_(ss), { company: /^(company|business)/, email: /^email/ }, ['email']).rows
    .map(function (r) { return { key: companyKey_(r.company), mails: emailsIn_(r.email) }; })
    .filter(function (r) { return r.key; });
  return function (company, email) {
    var k = companyKey_(company), mail = emailsIn_(email)[0];
    var same = rows.filter(function (r) {
      var short = r.key.length <= k.length ? r.key : k, long = short === k ? r.key : k;
      return r.key === k || (short.length >= SAME_SPONSOR_MIN && long.indexOf(short) === 0);
    });
    if (!k || !same.length) return '';
    return mail && same.some(function (r) { return r.mails.indexOf(mail) >= 0; }) ? 'theirs' : 'other';
  };
}

// One tab as a list of plain objects with only the wanted fields, every value
// as display text, found by header text so a moved or added column doesn't
// break it. A header it can't find comes back empty and is listed in missing.
// Cells are cut to 160 characters, or 1000 for the fields named in long.
function sheetRows_(ss, tabName, wanted, long) {
  var sh = ss.getSheetByName(tabName);
  var keys = Object.keys(wanted);
  if (!sh) return { rows: [], missing: [tabName + ' (tab)'] };
  var v = sh.getDataRange().getDisplayValues();
  if (!v.length) return { rows: [], missing: [] };
  var h0 = headerRow_(v);
  var header = v[h0].map(function (h) {
    return String(h).toLowerCase().replace(/[^a-z0-9+ ]/g, ' ').replace(/\s+/g, ' ').trim();
  });
  var col = {}, missing = [];
  keys.forEach(function (k) {
    col[k] = -1;
    for (var i = 0; i < header.length; i++) {
      if (header[i] && wanted[k].test(header[i])) { col[k] = i; break; }
    }
    if (col[k] < 0) missing.push(tabName + ': ' + k);
  });
  var rows = v.slice(h0 + 1).map(function (row) {
    var o = {};
    keys.forEach(function (k) { o[k] = col[k] < 0 ? '' : String(row[col[k]] || '').trim().slice(0, long && long.indexOf(k) >= 0 ? 1000 : 160); });
    return o;
  });
  return { rows: rows, missing: missing };
}


// ---------- for Ballclub team pages ("Sponsored by") ----------
//
// Sponsors are board-only. The one place one shows outside the board is the
// team's own page in Ballclub: "Sponsored by", with that season's sponsor (or
// sponsors) lined up with the team in the Sponsors tab, and their logo. So
// this answers one team at a time with names and logos only: no contact,
// level, amount, paid, owner or notes, and nothing about any other team.
//
// Who can ask: anyone Ballclub itself lets see that team's page (its database
// rules, teams/<team> .read): the team's own code accounts, a Google account
// holding a grant for that team, or a Ballclub board member. Ballclub's
// signed-out public view gets nothing.
//
// The logo is the one the board sets in the Sponsors tab's team box (saved in
// the Drive folder below), or else a PNG/JPG/GIF/WebP logo the sponsor sent
// through their reply form, or else the one in the league's Sponsor Logos
// folder whose name matches. Either way it is read from Drive each time; no
// image lives in any repo.

// Ballclub's Firebase project. All three are public identifiers already shipped in
// Ballclub's own index.html; neither can read anything by itself.
var BALLCLUB_PROJECT = 'lybs-ballclub';
var BALLCLUB_WEB_API_KEY = 'AIzaSyCK2-ZDnWxSs-5ghhueRIR4OaSZ-1NgHGY';
var BALLCLUB_DB_URL = 'https://lybs-ballclub-default-rtdb.firebaseio.com';
var TEAM_LOGO_FOLDER_NAME = 'Team Page Logos';
var TEAM_LOGO_MAX_BYTES = 5 * 1024 * 1024;
var TEAM_PAGE_MAX_SPONSORS = 3;

function teamPageSponsorRequest_(data) {
  var teamId = String(data.teamId || '').toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+){0,4}$/.test(teamId) || teamId.length > 40) return fail('Unknown team.');
  var who = authorizeTeamViewer_(String(data.idToken || ''), teamId);
  if (!who.ok) return fail(who.error);
  return ok(teamPageSponsor_(teamId));
}

function authorizeTeamViewer_(idToken, teamId) {
  var denied = { ok: false, error: 'Not signed in to this team.' };
  var expired = { ok: false, error: 'Your sign-in expired. Please sign in again.' };
  if (!idToken) return { ok: false, error: 'Please sign in.' };
  if (!tokenLooksRight_(idToken, BALLCLUB_PROJECT)) return expired;   // Code.gs
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken + '|' + teamId);
  var cacheKey = 'teamview_' + Utilities.base64EncodeWebSafe(digest);
  var cache = CacheService.getScriptCache();
  var hit = cache.get(cacheKey);
  if (hit === 'yes') return { ok: true };
  if (hit === 'expired') return expired;
  if (hit === 'no') return denied;
  // A no is remembered for five minutes too, but never when Google was busy.
  var refuse = function (word, answer) { cache.put(cacheKey, word, 300); return answer; };
  var answered = function (res) {
    if (googleBusy_(res.getResponseCode())) throw new Error('team sign-in check: ' + res.getResponseCode());
    return res.getResponseCode() === 200;
  };

  var lookup = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + BALLCLUB_WEB_API_KEY,
    { method: 'post', contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true });
  if (!answered(lookup)) return lookup.getResponseCode() === 400 ? refuse('expired', expired) : expired;
  var user = (JSON.parse(lookup.getContentText()).users || [])[0];
  if (!user || !user.localId || !user.email) return refuse('no', denied);

  var email = String(user.email).toLowerCase();
  var allowed = email === 'coach-' + teamId + '-gate@lybsballclub.internal' ||
                email === 'player-' + teamId + '-gate@lybsballclub.internal';
  if (!allowed && user.emailVerified) {
    var auth = '.json?auth=' + encodeURIComponent(idToken);
    var uid = encodeURIComponent(user.localId);
    var grant = UrlFetchApp.fetch(BALLCLUB_DB_URL + '/access/' + encodeURIComponent(teamId) + '/' + uid + auth,
      { muteHttpExceptions: true });
    allowed = answered(grant) && JSON.parse(grant.getContentText() || 'null') !== null;
    if (!allowed) {
      var board = UrlFetchApp.fetch(BALLCLUB_DB_URL + '/boardMembers/' + uid + auth, { muteHttpExceptions: true });
      allowed = answered(board) && JSON.parse(board.getContentText() || 'null') === true;
    }
  }
  if (!allowed) return refuse('no', denied);
  cache.put(cacheKey, 'yes', 300);
  return { ok: true };
}

// The sponsors lined up with this team: a team set in the Sponsors tab wins,
// else the sheet's own "Associated Team" cell. A team matches when every word
// of its Ballclub id is in the label ("majors-blue" matches "Majors · Blue").
function teamPageSponsor_(teamId) {
  var ss = sponsorSpreadsheet_();
  var words = teamId.split('-');
  function matches(label) {
    var have = String(label || '').toLowerCase().split(/[^a-z0-9]+/);
    return words.every(function (w) { return have.indexOf(w) >= 0; });
  }
  var picks = {};
  sponsorTeams_().rows.forEach(function (t) { picks[String(t.key)] = t; });
  var seen = {}, list = [];
  sheetRows_(ss, sponsorTabName_(ss), { company: /^(company|business)/, team: /^(associated team|team)/ }).rows
    .forEach(function (r) {
      var key = companyKey_(r.company);
      if (!r.company || !key || seen[key]) return;
      var p = picks[key];
      var label = p && (p.division || p.team) ? [p.division, p.team].join(' ') : r.team;
      if (!matches(label)) return;
      seen[key] = 1;
      list.push({ key: key, name: String(r.company).trim().slice(0, 120), imageFileId: p && p.imageFileId });
    });
  list.sort(function (a, b) { return a.name.localeCompare(b.name); });
  list = list.slice(0, TEAM_PAGE_MAX_SPONSORS);
  var folders = null;
  return {
    season: SEASON,
    teamId: teamId,
    sponsors: list.map(function (s) {
      var img = null;
      try {
        img = s.imageFileId ? teamLogoById_(s.imageFileId) : null;
        if (!img) {
          folders = folders || intakeFolders_();
          img = folders[s.key] ? intakeLogo_(folders[s.key]) : null;
        }
        if (!img) img = libraryLogo_(s.key);
      } catch (e) {
        console.log('team page logo for ' + s.key + ': ' + e);
      }
      return { name: s.name, image: img };
    })
  };
}

// Only a file inside the Team Page Logos folder is ever served, so a damaged
// or edited entry can't be used to read some other Drive file.
function teamLogoById_(fileId) {
  var file = DriveApp.getFileById(String(fileId));
  var parents = file.getParents();
  var inFolder = false;
  while (parents.hasNext()) { if (parents.next().getName() === TEAM_LOGO_FOLDER_NAME) inFolder = true; }
  if (!inFolder || file.isTrashed()) return null;
  return logoBlob_(file);
}

// company key -> the Drive folder the sponsor's reply form saved files in.
function intakeFolders_() {
  var out = {};
  try {
    readSeason_().rows.forEach(function (r) {
      if (r.key && r.fileFolderId) out[String(r.key)] = String(r.fileFolderId);
    });
  } catch (e) {
    console.log('intake folders: ' + e);
  }
  return out;
}

// The newest logo they sent that a browser can show (not AI, EPS, PDF...).
function intakeLogo_(folderId) {
  var best = intakeLogoFile_(folderId);
  return best ? logoBlob_(best) : null;
}
function intakeLogoFile_(folderId) {
  var it = DriveApp.getFolderById(folderId).getFiles();
  var best = null;
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed() || f.getName().indexOf('_logo_') < 0) continue;
    if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].indexOf(f.getMimeType()) < 0) continue;
    if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f;
  }
  return best;
}

function logoBlob_(file) {
  var blob = file.getSize() > 400 * 1024 ? (file.getThumbnail() || null) : file.getBlob();
  if (!blob) return null;
  var mime = blob.getContentType();
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].indexOf(mime) < 0) return null;
  return { mime: mime, base64: Utilities.base64Encode(blob.getBytes()) };
}

// ---------- the league's sponsor logo folder ----------
//
// The league keeps one logo per sponsor in a Drive folder named "Sponsor
// Logos" (in the league's own Drive, shared with this script's owner), each
// file named for its sponsor ("Example Hardware Co.png"). A sponsor on the
// sheet whose name matches a file there gets that logo with no one setting it:
// on its card in the Sponsors tab, in its team page logo box, and on its
// Ballclub team page. A logo set in the team box, or one the sponsor sent
// with their reply form, still wins.
//
// The folder is found by its name, or by the SPONSOR_LOGO_FOLDER_ID Script
// Property, never by an address written here, and only files directly in it
// are ever served. Names are matched as the app reads them, so no sponsor
// name is written in this file.
var LOGO_LIBRARY_NAME = 'Sponsor Logos';
var LOGO_LIBRARY_PROP = 'SPONSOR_LOGO_FOLDER_ID';
var LOGO_LIBRARY_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// Two names that don't match exactly can still match when they start the
// same way for at least this many letters and neither has a closer match
// ("Alpha Plumbing HVAC" and "Alpha Plumbing and HVAC").
var LOGO_MATCH_MIN = 9;
var LOGO_PREFIX_MIN = 5;

function logoLibraryFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(LOGO_LIBRARY_PROP);
  if (id) {
    try {
      var kept = DriveApp.getFolderById(id);
      if (!kept.isTrashed()) return kept;
    } catch (e) {
      // A hiccup: no folder logos just now. It stays remembered.
      console.log('logo folder did not open: ' + e);
      return null;
    }
  }
  var it = DriveApp.getFoldersByName(LOGO_LIBRARY_NAME);
  var best = null;
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed() || !ownedHere_(f)) continue;
    if (best) console.log('More than one "' + LOGO_LIBRARY_NAME + '" folder; using the newest. Set ' + LOGO_LIBRARY_PROP + ' to choose.');
    if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f;
  }
  if (best) props.setProperty(LOGO_LIBRARY_PROP, best.getId());
  return best;
}

// Run once from the editor if the folder is ever moved or replaced.
function forgetSponsorLogoFolder() {
  PropertiesService.getScriptProperties().deleteProperty(LOGO_LIBRARY_PROP);
  console.log('Forgot the logo folder. The next read looks for "' + LOGO_LIBRARY_NAME + '" again.');
}

// Every image file directly in the folder: [{ key, id, at }].
function logoLibraryFiles_() {
  var folder = logoLibraryFolder_();
  if (!folder) return [];
  var out = [], it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed() || LOGO_LIBRARY_MIMES.indexOf(f.getMimeType()) < 0) continue;
    var key = logoFileKey_(f.getName());
    if (key) out.push({ key: key, id: f.getId(), at: f.getLastUpdated().getTime() });
  }
  return out;
}

// A file's name as a sponsor key: "Example_Co_Sponsor_Logo.png" reads as
// "Example Co", the same as a sheet name of "Example Company".
function logoFileKey_(name) {
  var base = String(name || '').replace(/\.[A-Za-z0-9]{2,5}$/, '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+(sponsor\s+)?logo\s*$/i, '');
  return companyKey_(base);
}

// "Example Gymnastics Center" -> "egc", for a logo file named by the
// sponsor's initials.
function initialsOf_(name) {
  return String(name || '').toLowerCase().replace(/&/g, ' and ')
    .replace(/\b(inc|llc|co|corp|company|pc|p\.c|the|ltd|and|of)\b\.?/g, ' ')
    .split(/[^a-z0-9]+/).filter(String).map(function (w) { return w.charAt(0); }).join('');
}

function commonStart_(a, b) {
  var n = 0;
  while (n < a.length && n < b.length && a.charAt(n) === b.charAt(n)) n++;
  return n;
}

// Sponsor key -> logo file id. An exact name match first; then a close one,
// only when the sponsor and the logo are each other's one closest match, so
// "Lunenburg Diner" never borrows another Lunenburg business's logo. A close
// match is a long shared start, or the file's whole name starting exactly one
// sponsor's name ("Sample Co" for "Sample Towing"). Last, a short file name
// that is exactly one sponsor's initials ("EGC").
function matchLogos_(companyKeys, files, initials) {
  var out = {}, logos = {};
  files.forEach(function (f) { if (!logos[f.key] || f.at > logos[f.key].at) logos[f.key] = f; });
  var keys = [], seen = {};
  companyKeys.forEach(function (k) { if (k && !seen[k]) { seen[k] = 1; keys.push(k); } });
  var used = {};
  keys.forEach(function (k) { if (logos[k]) { out[k] = logos[k].id; used[k] = 1; } });
  var restC = keys.filter(function (k) { return !out[k]; });
  var restL = Object.keys(logos).filter(function (lk) { return !used[lk]; });
  function bestOf(x, pool) {
    var top = 0, who = [];
    pool.forEach(function (y) {
      var n = commonStart_(x, y);
      if (n > top) { top = n; who = [y]; } else if (n === top && n > 0) who.push(y);
    });
    return { n: top, who: who };
  }
  restL.forEach(function (lk) {
    var b = bestOf(lk, restC);
    var whole = b.n === lk.length && lk.length >= LOGO_PREFIX_MIN;
    if ((b.n < LOGO_MATCH_MIN && !whole) || b.who.length !== 1) return;
    var back = bestOf(b.who[0], restL);
    if (back.who.length !== 1 || back.who[0] !== lk) return;
    out[b.who[0]] = logos[lk].id;
    used[lk] = 1;
  });
  if (initials) {
    var open = keys.filter(function (k) { return !out[k] && initials[k] && initials[k].length >= 2; });
    Object.keys(logos).forEach(function (lk) {
      if (used[lk] || lk.length < 2 || lk.length > 5) return;
      var who = open.filter(function (k) { return initials[k] === lk; });
      if (who.length === 1 && !out[who[0]]) out[who[0]] = logos[lk].id;
    });
  }
  return out;
}

// The match for every sponsor on the sheet, remembered for ten minutes.
function logoLibraryMap_(fresh) {
  var cache = CacheService.getScriptCache();
  var hit = fresh ? null : cache.get('logoLibraryMap_v2');
  if (hit) { try { return JSON.parse(hit).map; } catch (e) { /* rebuild */ } }
  return logoLibraryBuild_().map;
}
// The match plus each matched file's id and time, so the board list needs no
// second trip to Drive per logo.
function logoLibraryBuild_() {
  var map = {}, at = {};
  try {
    var files = logoLibraryFiles_();
    if (files.length) {
      var ss = sponsorSpreadsheet_();
      var names = [], initials = {};
      sheetRows_(ss, sponsorTabName_(ss), { company: /^(company|business)/ }).rows.forEach(function (r) {
        var k = companyKey_(r.company);
        if (!k) return;
        names.push(k);
        if (!initials[k]) initials[k] = initialsOf_(r.company);
      });
      map = matchLogos_(names, files, initials);
      files.forEach(function (f) { at[f.id] = f.at; });
    }
  } catch (e) {
    console.log('logo folder: ' + e);
  }
  var built = { map: map, at: at };
  try { CacheService.getScriptCache().put('logoLibraryMap_v2', JSON.stringify(built), 600); } catch (e) { /* too big to keep: fine */ }
  return built;
}

// One file, only when it is still directly in the logo folder.
function libraryFile_(fileId) {
  var folder = logoLibraryFolder_();
  if (!folder || !fileId) return null;
  var file = DriveApp.getFileById(String(fileId));
  if (file.isTrashed()) return null;
  var parents = file.getParents(), inFolder = false;
  while (parents.hasNext()) { if (parents.next().getId() === folder.getId()) inFolder = true; }
  return inFolder ? file : null;
}

function libraryLogo_(key) {
  var id = logoLibraryMap_()[key];
  var file = id ? libraryFile_(id) : null;
  return file ? logoBlob_(file) : null;
}

// Board side: a small copy of each sponsor's logo for the sponsor cards,
// keyed by the sponsor's key. Same order as the team box and the team page:
// the logo set in the app (Upload logo) wins, then one the sponsor sent with
// their reply form, then the Sponsor Logos folder match.
//
// The small copies are kept in one private file in the app's Drive folder
// ("Sponsor logo thumbnails (app).json"), keyed by file and its last change,
// so a cold read makes only the copies that are new since last time. It all
// runs in this script, signed in; nothing outside it is asked.
var LOGO_THUMBS_NAME = 'Sponsor logo thumbnails (app).json';
var LOGO_THUMBS_PROP = 'LOGO_THUMBS_FILE_ID';

// key -> { id, at, file? }: the library file, then a form upload, then one
// set in the app, each later one winning.
function logoPicks_(fresh) {
  var pick = {};   // key -> { id, at, file? }
  var lib = fresh ? logoLibraryBuild_() : null;
  if (!lib) {
    try { lib = JSON.parse(CacheService.getScriptCache().get('logoLibraryMap_v2') || 'null'); } catch (e) { lib = null; }
    lib = lib || logoLibraryBuild_();
  }
  Object.keys(lib.map).forEach(function (k) { pick[k] = { id: lib.map[k], at: lib.at[lib.map[k]] || 0 }; });

  try {
    var folders = intakeFolders_();
    Object.keys(folders).forEach(function (k) {
      try {
        var f = intakeLogoFile_(folders[k]);
        if (f) pick[k] = { id: f.getId(), at: f.getLastUpdated().getTime(), file: f };
      } catch (e) { console.log('form logo for ' + k + ': ' + e); }
    });
  } catch (e) { console.log('form logos: ' + e); }

  try {
    var setFiles = teamLogoFiles_();
    sponsorTeams_().rows.forEach(function (t) {
      var f = t.imageFileId && setFiles[t.imageFileId];
      if (f) pick[String(t.key)] = f;
    });
  } catch (e) { console.log('set logos: ' + e); }
  return pick;
}

function sponsorLogoList(fresh) {
  // Which file each card uses is worked out from the sheets and three Drive
  // folders, which takes seconds; the answer is small, so it is kept for ten
  // minutes and cleared by any change made through the app (an upload too).
  var cache = null, pickKey = 'logoPick_v1_' + (typeof snapGen_ === 'function' ? snapGen_() : '0'), pick = null;
  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }
  if (!fresh && cache) {
    try { pick = JSON.parse(cache.get(pickKey) || 'null'); } catch (e) { pick = null; }
  }
  if (!pick) {
    pick = logoPicks_(fresh);
    if (cache) {
      var slim = {};
      Object.keys(pick).forEach(function (k) { slim[k] = { id: pick[k].id, at: pick[k].at }; });
      try { cache.put(pickKey, JSON.stringify(slim), SNAP_TTL); } catch (e) { /* read again next time */ }
    }
  }

  var store = readThumbStore_(), kept = {}, changed = false, out = {};
  Object.keys(pick).forEach(function (key) {
    var p = pick[key], ck = LOGO_THUMB_PX + ':' + p.id + '_' + p.at;
    var img = store.data[ck];
    if (!img) {
      try {
        img = smallLogo_(p.file || DriveApp.getFileById(p.id));
        if (img) changed = true;
      } catch (e) { console.log('logo thumb for ' + key + ': ' + e); }
    }
    if (!img) return;
    kept[ck] = img;
    out[key] = img;
  });
  if (changed || Object.keys(kept).length !== Object.keys(store.data).length) writeThumbStore_(store, kept);
  return { logos: out };
}

// Files in the Team Page Logos folder: id -> { id, at, file }. Only these are
// used for a logo set in the app.
function teamLogoFiles_() {
  var out = {};
  var it = DriveApp.getFolderById(DRIVE_FOLDER_ID).getFoldersByName(TEAM_LOGO_FOLDER_NAME);
  while (it.hasNext()) {
    var files = it.next().getFiles();
    while (files.hasNext()) {
      var f = files.next();
      if (f.isTrashed() || LOGO_LIBRARY_MIMES.indexOf(f.getMimeType()) < 0) continue;
      out[f.getId()] = { id: f.getId(), at: f.getLastUpdated().getTime(), file: f };
    }
  }
  return out;
}

// A card shows a logo about 72 x 40, so a copy 200 px on its long side is
// plenty, even on a sharp phone screen. Drive makes one on request: the file's
// thumbnail link, asked for at 200 px, fetched with this script's own sign-in.
// getThumbnail() alone can hand back a copy of 300 KB or more, and 33 of those
// made every read of the box several MB.
var LOGO_THUMB_PX = 200;
var LOGO_THUMB_MAX = 120 * 1024;   // bytes; anything bigger is left off its card

function smallLogo_(file) {
  var blob = null;
  try { blob = driveThumb_(file.getId(), LOGO_THUMB_PX); } catch (e) { console.log('logo thumb link: ' + e); }
  if (!fitsLogo_(blob)) {
    try { blob = file.getThumbnail(); } catch (e) { blob = null; }
  }
  if (!fitsLogo_(blob) && file.getSize() <= LOGO_THUMB_MAX) blob = file.getBlob();
  if (!fitsLogo_(blob)) return null;
  return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

function fitsLogo_(blob) {
  if (!blob) return false;
  if (LOGO_LIBRARY_MIMES.indexOf(blob.getContentType()) < 0) return false;
  return blob.getBytes().length <= LOGO_THUMB_MAX;
}

// The file's own Drive thumbnail at the size asked for, or null. The link is
// only ever one of Google's own image hosts, read with this script's token.
function driveThumb_(fileId, px) {
  var auth = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  var meta = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
    '?fields=thumbnailLink&supportsAllDrives=true', auth);
  if (meta.getResponseCode() !== 200) return null;
  var link = (JSON.parse(meta.getContentText() || '{}') || {}).thumbnailLink;
  if (!link || !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(link)) return null;
  link = /=s\d+$/.test(link) ? link.replace(/=s\d+$/, '=s' + px) : link;
  var res = UrlFetchApp.fetch(link, auth);
  if (res.getResponseCode() !== 200) return null;
  return res.getBlob();
}

function thumbStoreFile_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(LOGO_THUMBS_PROP);
  if (id) {
    try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) { /* gone: make a new one */ }
    props.deleteProperty(LOGO_THUMBS_PROP);
  }
  var it = DriveApp.getFolderById(DRIVE_FOLDER_ID).getFilesByName(LOGO_THUMBS_NAME);
  while (it.hasNext()) {
    var g = it.next();
    if (!g.isTrashed()) { props.setProperty(LOGO_THUMBS_PROP, g.getId()); return g; }
  }
  return null;
}

function readThumbStore_() {
  var store = { file: null, data: {} };
  try {
    store.file = thumbStoreFile_();
    if (store.file) store.data = JSON.parse(store.file.getBlob().getDataAsString() || '{}') || {};
  } catch (e) { console.log('logo thumbs read: ' + e); store.data = {}; }
  return store;
}

function writeThumbStore_(store, data) {
  try {
    var s = JSON.stringify(data);
    if (store.file) { store.file.setContent(s); return; }
    var f = DriveApp.getFolderById(DRIVE_FOLDER_ID).createFile(LOGO_THUMBS_NAME, s, 'application/json');
    PropertiesService.getScriptProperties().setProperty(LOGO_THUMBS_PROP, f.getId());
  } catch (e) { console.log('logo thumbs write: ' + e); }
}

// Board side: the Sponsors tab's team box sets or clears a sponsor's team page
// logo. The file goes in the Team Page Logos folder (inside the Sponsor
// Banners folder) and its id is kept on the sponsor's team entry.
function sponsorTeamLogo(data) {
  if (!canEditSponsors_()) return fail(EDITORS_ONLY);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var company = clean(data.company, 120);
  var key = companyKey_(company);
  if (!key) return fail('No sponsor given.');
  var name = SPONSOR_TEAM_PREFIX + key.slice(0, 80);
  var props = PropertiesService.getScriptProperties();
  if (data.get) {
    var cur = JSON.parse(props.getProperty(name) || 'null');
    var img = null;
    try {
      img = cur && cur.imageFileId ? teamLogoById_(cur.imageFileId) : null;
      var source = img ? 'set' : '';
      if (!img) {
        var folders = intakeFolders_();
        img = folders[key] ? intakeLogo_(folders[key]) : null;
        source = img ? 'form' : '';
      }
      if (!img) {
        img = libraryLogo_(key);
        source = img ? 'library' : '';
      }
    } catch (e) { console.log('logo get: ' + e); }
    return ok({ image: img, source: img ? source : '' });
  }
  var fileId = '';
  if (data.photo) {
    var parts = String(data.photo).split(',');
    var bytes = Utilities.base64Decode(parts[parts.length - 1]);
    if (bytes.length > TEAM_LOGO_MAX_BYTES) return fail('That logo is larger than 5 MB. Try a smaller PNG or JPG.');
    var type = sniffImage(bytes);
    if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].indexOf(type) < 0) {
      return fail('Use a PNG, JPG, GIF or WebP logo.');
    }
    var parent = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    var fit = parent.getFoldersByName(TEAM_LOGO_FOLDER_NAME);
    var folder = fit.hasNext() ? fit.next() : parent.createFolder(TEAM_LOGO_FOLDER_NAME);
    var safe = String(company).replace(/[^A-Za-z0-9]+/g, '') + '_team-page-logo_' + todayStamp() + '.' + type.split('/')[1];
    fileId = folder.createFile(Utilities.newBlob(bytes, type, safe)).getId();
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return fail('Someone else is saving right now. Try again in a moment.');
  try {
    var entry = JSON.parse(props.getProperty(name) || 'null') ||
      { key: key, company: company, division: '', team: '', note: '' };
    if (fileId) entry.imageFileId = fileId; else delete entry.imageFileId;
    entry.updatedAt = todayStamp();
    if (!entry.division && !entry.team && !entry.note && !entry.imageFileId) props.deleteProperty(name);
    else props.setProperty(name, JSON.stringify(entry));
  } finally {
    lock.releaseLock();
  }
  return ok({ message: fileId ? 'Logo saved.' : 'Logo removed.' });
}
