/**
 * LYBS board sponsor sheet: "LYBS > Create sponsor PDF".
 *
 * A small script that lives inside the board's sponsor sheet (Extensions >
 * Apps Script), so only people who can edit that sheet can see or run it.
 * One click reads the sheet as it is right now, builds the three-page sponsor
 * summary for a board meeting, and emails the PDF to the person who clicked.
 * It sends to nobody else, and it changes nothing on the sheet.
 *
 *   Page 1  Totals (paid, owed, pledged, still waiting), then business names:
 *           paid with packet back, paid with packet not back, signed up and
 *           not paid. Levels only, never a dollar amount per sponsor.
 *   Page 2  Contacted with no answer yet, grouped by town, each name with a
 *           box for a board member to initial.
 *   Page 3  Not reached yet, then the walk-ins, with the same boxes.
 *
 * The sponsor tab is found by its header row (Company and Status), so no tab
 * id is written here. "Packet back" means the business is on the Packets tab
 * of the "LYBS Sponsor Info Packets" sheet, found by its name in Drive, or by
 * a PACKET_SHEET_ID Script Property if one is set. No sheet id, address or
 * sponsor is written in this file.
 */

var SPDF_TAB = 'Enter sponsors here';
var SPDF_PACKET_SHEET = 'LYBS Sponsor Info Packets';
var SPDF_PACKET_TAB = 'Packets';
var SPDF_ORG = 'Lunenburg Youth Baseball & Softball';
// Towns that get their own group on page 2, in this order. Every other town
// goes under "Nearby towns".
var SPDF_HOME_TOWNS = ['Lunenburg', 'Fitchburg', 'Leominster'];
var SPDF_NEARBY = 'Nearby towns';
var SPDF_NO_TOWN = 'Town not on file';
var SPDF_LEVELS = ['Championship', 'MVP', 'All-Star', 'Gameday'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('LYBS')
    .addItem('Create sponsor PDF', 'createSponsorPdf')
    .addToUi();
}

// The menu item. Builds the PDF from the sheet as it is now and emails it to
// whoever clicked, and to no one else.
function createSponsorPdf() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var me = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
  if (!me) throw new Error('Google did not say who you are, so there is nowhere to send the PDF.');
  ss.toast('Building the sponsor PDF…', 'LYBS', 10);
  var tab = spdfTab_(ss);
  if (!tab) throw new Error('No tab here has a Company and a Status column.');
  var data = tab.getDataRange().getDisplayValues();
  var h0 = spdfHeaderRow_(data);
  var packets = spdfPacketKeys_();
  var tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  var asOf = Utilities.formatDate(new Date(), tz, 'MMMM d, yyyy');
  var s = spdfSummary_(data[h0], data.slice(h0 + 1), packets);
  var html = spdfHtml_(s, asOf);
  var name = 'LYBS ' + s.season + ' sponsors ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd') + '.pdf';
  var pdf = Utilities.newBlob(html, 'text/html', 'sponsors.html').getAs('application/pdf').setName(name);
  MailApp.sendEmail({
    to: me,
    subject: 'LYBS ' + s.season + ' sponsor summary, ' + asOf,
    body: 'The sponsor summary from the board sheet as of ' + asOf + ' is attached.\n\n' +
      spdfMoneyText_(s.paidTotal) + ' paid by ' + s.paid.length + ', ' + spdfMoneyText_(s.owedTotal) + ' owed by ' +
      s.owed.length + ', ' + spdfMoneyText_(s.paidTotal + s.owedTotal) + ' pledged, waiting on ' + s.waiting.length + '.',
    name: 'LYBS sponsor sheet',
    attachments: [pdf]
  });
  ss.toast('Sent to ' + me + '.', 'LYBS sponsor PDF', 8);
}

// ---------- reading the sheet ----------

function spdfTab_(ss) {
  var named = ss.getSheetByName(SPDF_TAB);
  if (named) return named;
  var tabs = ss.getSheets();
  for (var i = 0; i < tabs.length; i++) {
    var top = tabs[i].getRange(1, 1, Math.min(5, tabs[i].getMaxRows()), tabs[i].getMaxColumns()).getDisplayValues();
    if (spdfHeaderRow_(top) >= 0 && spdfCol_(top[spdfHeaderRow_(top)], /^status$/i) >= 0) return tabs[i];
  }
  return null;
}

// The first of the top rows with both a Company and a Status column.
function spdfHeaderRow_(rows) {
  for (var r = 0; r < Math.min(5, rows.length); r++) {
    if (spdfCol_(rows[r], /^company$/i) >= 0 && spdfCol_(rows[r], /^status$/i) >= 0) return r;
  }
  return 0;
}

function spdfCol_(headers, re) {
  for (var i = 0; i < headers.length; i++) if (re.test(String(headers[i] || '').replace(/\s+/g, ' ').trim())) return i;
  return -1;
}

// Business names on the Packets tab, as match keys. Empty when the packets
// sheet can't be found, and then page 1 says so.
function spdfPacketKeys_() {
  var ss = null;
  try {
    var id = PropertiesService.getScriptProperties().getProperty('PACKET_SHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
    if (!ss) {
      var it = DriveApp.getFilesByName(SPDF_PACKET_SHEET), bestAt = 0;
      while (it.hasNext()) {
        var f = it.next();
        if (f.isTrashed() || f.getMimeType() !== MimeType.GOOGLE_SHEETS || f.getLastUpdated().getTime() <= bestAt) continue;
        var o = SpreadsheetApp.openById(f.getId());
        if (!o.getSheetByName(SPDF_PACKET_TAB)) continue;
        ss = o; bestAt = f.getLastUpdated().getTime();
      }
    }
  } catch (e) { console.log('packets sheet: ' + e); }
  if (!ss) return null;
  var sh = ss.getSheetByName(SPDF_PACKET_TAB);
  if (!sh) return null;
  var v = sh.getDataRange().getDisplayValues();
  if (!v.length) return [];
  var bc = spdfCol_(v[0], /^business/i);
  if (bc < 0) bc = spdfCol_(v[0], /company/i);
  if (bc < 0) return [];
  return v.slice(1).map(function (r) { return spdfKey_(r[bc]); }).filter(String);
}

// ---------- working it out (no Google services below here) ----------

function spdfKey_(n) {
  return String(n || '').replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
}

function spdfPacketBack_(company, keys) {
  var k = spdfKey_(company);
  return !!k && (keys || []).some(function (b) {
    return b === k || (b.length >= 6 && k.length >= 6 && (b.indexOf(k) === 0 || k.indexOf(b) === 0));
  });
}

function spdfMoney_(v) {
  var n = parseFloat(String(v || '').replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : 0;
}

function spdfMoneyText_(n) {
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function spdfTitle_(s) {
  return s.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
}

// The town out of an address: the part before the state, after the last
// comma. Falls back to a home town named anywhere in the address.
function spdfTown_() {
  for (var i = 0; i < arguments.length; i++) {
    var a = String(arguments[i] || '').replace(/\s+/g, ' ').trim();
    if (!a) continue;
    var m = a.match(/^(.*?)[,\s]+(?:MA|Mass\.?|Massachusetts|NH|New Hampshire)\.?(?:\s+\d{5}(?:-\d{4})?)?\s*(?:,?\s*(?:USA|US))?$/i);
    if (m) {
      var parts = m[1].split(',');
      var t = parts[parts.length - 1].trim();
      if (/\d|\b(st|street|rd|road|ave|avenue|dr|drive|ln|lane|way|blvd|hwy|highway|pl|place|ct|court|cir|circle)\b\.?/i.test(t)) {
        t = t.replace(/^.*\b(?:st|street|rd|road|ave|avenue|dr|drive|ln|lane|way|blvd|hwy|highway|pl|place|ct|court|cir|circle)\b\.?\s*/i, '').replace(/^[\d\s#\-]+/, '').trim();
      }
      if (t && /^[a-z .'\-]+$/i.test(t) && t.split(' ').length <= 3) return spdfTitle_(t);
    }
    for (var h = 0; h < SPDF_HOME_TOWNS.length; h++) {
      if (new RegExp('\\b' + SPDF_HOME_TOWNS[h] + '\\b', 'i').test(a)) return SPDF_HOME_TOWNS[h];
    }
  }
  return '';
}

function spdfLevel_(v) {
  var t = String(v || '').trim();
  for (var i = 0; i < SPDF_LEVELS.length; i++) if (t.toLowerCase().indexOf(SPDF_LEVELS[i].toLowerCase()) === 0) return SPDF_LEVELS[i];
  return /^(none|no)$/i.test(t) ? '' : t;
}

// Which list a row belongs on, from its Status cell (and Paid? as a backstop).
function spdfStage_(status, paidCell) {
  var s = String(status || '').trim().toLowerCase();
  if (/^paid\b/.test(s) || /^\s*(y|yes|true|x|paid)/i.test(String(paidCell || ''))) return 'paid';
  if (/signed up/.test(s)) return 'owed';
  if (/^walk-?\s?in/.test(s)) return 'walkin';
  if (/^not contacted/.test(s)) return 'notReached';
  if (/^contacted/.test(s)) return 'waiting';
  return '';
}

// Everything the PDF shows, from the header row and the rows under it.
function spdfSummary_(headers, rows, packetKeys) {
  var col = function (re) { return spdfCol_(headers, re); };
  var c = {
    company: col(/^company$/i), status: col(/^status$/i), paid: col(/^paid\?$/i), how: col(/^paid how$/i),
    tier: col(/^tier selected \d{4}$/i), amount: col(/^amount$/i), address: col(/^address$/i),
    found: col(/^found online: address$/i), walkin: col(/^walk-in only$/i)
  };
  var season = (String(headers[c.tier] || '').match(/\d{4}/) || [String(new Date().getFullYear() + 1)])[0];
  var cell = function (r, i) { return i >= 0 ? String(r[i] == null ? '' : r[i]).trim() : ''; };
  var s = { season: season, packetsFound: packetKeys !== null, paid: [], owed: [], waiting: [], notReached: [], walkins: [],
            paidTotal: 0, owedTotal: 0, inKind: [] };
  var seen = {};
  rows.forEach(function (r) {
    var name = cell(r, c.company);
    if (!name) return;
    var stage = spdfStage_(cell(r, c.status), cell(r, c.paid));
    if (!stage && /^\s*(y|yes|true|x)/i.test(cell(r, c.walkin)) && !cell(r, c.status)) stage = 'walkin';
    if (!stage) return;
    var key = stage + '|' + spdfKey_(name);
    if (seen[key]) return;
    seen[key] = 1;
    var x = { name: name, level: spdfLevel_(cell(r, c.tier)), amount: spdfMoney_(cell(r, c.amount)),
              town: spdfTown_(cell(r, c.address), cell(r, c.found), name) };
    if (stage === 'paid') {
      x.inKind = /in[\s-]?kind/i.test(cell(r, c.how));
      x.back = spdfPacketBack_(name, packetKeys);
      s.paidTotal += x.amount;
      if (x.inKind) s.inKind.push(x);
      s.paid.push(x);
    } else if (stage === 'owed') {
      s.owedTotal += x.amount;
      s.owed.push(x);
    } else {
      s[stage === 'walkin' ? 'walkins' : stage].push(x);
    }
  });
  var byName = function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; };
  var byLevel = function (a, b) {
    var la = SPDF_LEVELS.indexOf(a.level), lb = SPDF_LEVELS.indexOf(b.level);
    la = la < 0 ? 99 : la; lb = lb < 0 ? 99 : lb;
    return la - lb || byName(a, b);
  };
  s.paid.sort(byLevel); s.owed.sort(byLevel);
  ['waiting', 'notReached', 'walkins'].forEach(function (k) { s[k].sort(byName); });
  s.paidBack = s.paid.filter(function (x) { return x.back; });
  s.paidOut = s.paid.filter(function (x) { return !x.back; });
  s.waitingTowns = spdfTowns_(s.waiting);
  return s;
}

// Names grouped by town: the home towns first, in their order, then every
// other town together as "Nearby towns" (each name shows its town), then the
// ones with no town on file.
function spdfTowns_(list) {
  var home = {}, near = [], none = [];
  list.forEach(function (x) {
    if (!x.town) none.push(x);
    else if (SPDF_HOME_TOWNS.indexOf(x.town) >= 0) (home[x.town] = home[x.town] || []).push(x);
    else near.push(x);
  });
  near.sort(function (a, b) { return a.town < b.town ? -1 : a.town > b.town ? 1 : (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1); });
  var out = SPDF_HOME_TOWNS.filter(function (t) { return home[t]; }).map(function (t) { return { town: t, rows: home[t] }; });
  if (near.length) out.push({ town: SPDF_NEARBY, rows: near, withTown: true });
  if (none.length) out.push({ town: SPDF_NO_TOWN, rows: none });
  return out;
}

// ---------- the page ----------

function spdfEsc_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Names in columns, each with a box to initial. withTown adds the town.
function spdfBoxTable_(list, cols, withTown) {
  cols = cols || 3;
  if (!list.length) return '<p class="none">None.</p>';
  var per = Math.ceil(list.length / cols), w = Math.floor(100 / cols) - 3, out = ['<table class="boxes">'];
  for (var r = 0; r < per; r++) {
    out.push('<tr>');
    for (var k = 0; k < cols; k++) {
      var x = list[k * per + r];
      out.push(x ? '<td class="box">&nbsp;</td><td class="nm" style="width:' + w + '%">' + spdfEsc_(x.name) +
                   (withTown && x.town && x.name.toLowerCase().indexOf(x.town.toLowerCase()) < 0 ? ' <span class="tn">(' + spdfEsc_(x.town) + ')</span>' : '') + '</td>'
                 : '<td class="nobox"></td><td class="nm" style="width:' + w + '%"></td>');
    }
    out.push('</tr>');
  }
  out.push('</table>');
  return out.join('');
}

// Business names with their level, in two columns.
function spdfLevelTable_(list) {
  if (!list.length) return '<p class="none">None.</p>';
  var per = Math.ceil(list.length / 2), out = ['<table class="names">'];
  for (var r = 0; r < per; r++) {
    out.push('<tr>');
    for (var k = 0; k < 2; k++) {
      var x = list[k * per + r];
      out.push(x ? '<td class="nm">' + spdfEsc_(x.name) + (x.inKind ? ' (in kind)' : '') + '</td><td class="lv">' + spdfEsc_(x.level) + '</td>'
                 : '<td class="nm"></td><td class="lv"></td>');
    }
    out.push('</tr>');
  }
  out.push('</table>');
  return out.join('');
}

function spdfHtml_(s, asOf) {
  var m = spdfMoneyText_;
  var kind = s.inKind.map(function (x) { return spdfEsc_(x.name) + ' ' + m(x.amount); }).join(', ');
  var css = [
    '@page { size: letter; margin: 0.35in 0.4in; }',
    'body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 10pt; }',
    'h1 { font-size: 17pt; margin: 0 0 2pt 0; }',
    'h2 { font-size: 12.5pt; margin: 14pt 0 4pt 0; border-bottom: 1.5pt solid #000; padding-bottom: 2pt; }',
    'h3 { font-size: 9.5pt; margin: 4pt 0 1pt 0; }',
    '.sub { font-size: 9.5pt; margin: 0 0 8pt 0; }',
    '.page { page-break-before: always; }',
    'table.totals { width: 100%; border-collapse: collapse; margin: 6pt 0 4pt 0; }',
    'table.totals td { border: 1pt solid #000; padding: 5pt 6pt; width: 25%; vertical-align: top; }',
    '.big { font-size: 16pt; font-weight: bold; }',
    '.lbl { font-size: 9pt; }',
    'table.names, table.boxes { width: 100%; border-collapse: collapse; }',
    'table.names td { padding: 1.5pt 4pt 1.5pt 0; font-size: 9.5pt; }',
    'table.names td.nm { width: 34%; }',
    'table.names td.lv { width: 16%; font-size: 8.5pt; }',
    'table.boxes td.nm { padding: 0 4pt 0 3pt; font-size: 7pt; line-height: 1.0; }',
    'table.boxes td.box { border: 0.8pt solid #000; width: 8pt; height: 7pt; }',
    'table.boxes td.nobox { width: 8pt; }',
    'table.boxes td { padding: 0; vertical-align: middle; }',
    '.tn { font-size: 6pt; }',
    'table.boxes { border-spacing: 0 0.6pt; border-collapse: separate; }',
    '.none { font-style: italic; }',
    '.note { font-size: 8.5pt; margin-top: 3pt; }'
  ].join('\n');
  var p = [];
  p.push('<html><head><meta charset="utf-8"><style>' + css + '</style></head><body>');

  // Page 1
  p.push('<h1>LYBS ' + spdfEsc_(s.season) + ' Sponsors</h1>');
  p.push('<p class="sub">' + spdfEsc_(SPDF_ORG) + ' &middot; from the board sponsor sheet, ' + spdfEsc_(asOf) + '</p>');
  p.push('<table class="totals"><tr>' +
    '<td><div class="big">' + m(s.paidTotal) + '</div><div class="lbl">paid by ' + s.paid.length + (kind ? ' (includes ' + kind + ' in kind)' : '') + '</div></td>' +
    '<td><div class="big">' + m(s.owedTotal) + '</div><div class="lbl">owed by ' + s.owed.length + ' signed up, not paid</div></td>' +
    '<td><div class="big">' + m(s.paidTotal + s.owedTotal) + '</div><div class="lbl">pledged in all</div></td>' +
    '<td><div class="big">' + s.waiting.length + '</div><div class="lbl">contacted, waiting to hear back</div></td>' +
    '</tr></table>');
  if (s.packetsFound) {
    p.push('<h2>Paid, info packet back (' + s.paidBack.length + ')</h2>' + spdfLevelTable_(s.paidBack));
    p.push('<h2>Paid, info packet not back yet (' + s.paidOut.length + ')</h2>' + spdfLevelTable_(s.paidOut));
  } else {
    p.push('<h2>Paid (' + s.paid.length + ')</h2>' + spdfLevelTable_(s.paid));
    p.push('<p class="note">The info packet sheet could not be read, so packets are not split out.</p>');
  }
  p.push('<h2>Signed up, not paid yet (' + s.owed.length + ')</h2>' + spdfLevelTable_(s.owed));

  // Page 2
  p.push('<div class="page"></div>');
  p.push('<h1>Contacted, no answer yet (' + s.waiting.length + ') <span class="lbl">&nbsp; by town. Initial the box next to anyone you will follow up with.</span></h1>');
  s.waitingTowns.forEach(function (g) {
    p.push('<h3>' + spdfEsc_(g.town) + ' (' + g.rows.length + ')</h3>' + spdfBoxTable_(g.rows, 4, g.withTown));
  });

  // Page 3
  p.push('<div class="page"></div>');
  p.push('<h1>Not reached yet (' + s.notReached.length + ')</h1>');
  p.push('<p class="sub">Initial the box next to anyone you will reach out to.</p>');
  p.push(spdfBoxTable_(s.notReached, 3, true));
  p.push('<h2>Walk-ins, not visited yet (' + s.walkins.length + ')</h2>');
  p.push(spdfBoxTable_(s.walkins, 3, true));

  p.push('</body></html>');
  return p.join('\n');
}
