/**
 * The Sponsors tab: everything on the season's sponsorship sheet, read live
 * through the signed-in backend (Season.gs sponsorBook), plus which team each
 * sponsor is lined up with.
 *
 *   sponsorship sheet (kept by the sponsorship lead, read only from here)
 *        │  sponsorBook, behind the Dashboard sign-in
 *        ▼
 *   this tab: who owns each sponsor, who contacted them, contacts, level,
 *             amount, paid, banner/plaque flags, every other column as it is
 *        │  sponsorTeamSave (the one write, to the backend's private Script Properties)
 *        ▼
 *   SPONSOR_TEAM_<season>_* entries  →  also read by the Dashboard's Uniforms and
 *                                       Jersey Order pages (sponsorSheet)
 *
 * Nothing from the sheet is stored on this phone or in this repo: the tab asks
 * again each time it opens or Refresh is pressed. Team names for the pickers
 * come from the Dashboard's own team list (lybs_bins/lybs-team-assignments),
 * read with the same sign-in; only division and team names are kept from it.
 */
(function () {
  'use strict';
  // Back from the sender page after a one-time-Allow send: "#sent=…" says it
  // went. Read it once, put the address back to #sponsors, and mark the row
  // once the sheet is in.
  var SENT_BACK = (function () {
    var m = /^#sent=([a-f0-9]{32}\.[A-Za-z0-9_\-]{20,80})$/.exec(String(location.hash || ''));
    if (!m) return '';
    try { history.replaceState(null, '', location.pathname + location.search + '#sponsors'); } catch (e) { location.hash = 'sponsors'; }
    return m[1];
  })();

  var A = function () { return window.BannerApp; };
  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  var S = {
    book: null, loading: null, filter: 'signed', area: '', me: '', // opens on this season's sponsors owner: '', search: '',
    current: null, entry: false, skipPop: false,
    teams: null, teamsYear: null // [{ sport, division, team }] from the Dashboard
  };

  // ---------- reading the sheet by its header text ----------

  function norm(h) { return String(h || '').toLowerCase().replace(/[^a-z0-9+ ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function colOf(tab, re) {
    for (var i = 0; i < tab.headers.length; i++) if (re.test(norm(tab.headers[i]))) return i;
    return -1;
  }
  function nameKey(s) {
    return String(s || '').toLowerCase().replace(/&/g, ' and ')
      .replace(/\b(inc|llc|co|corp|company|pc|p\.c|the|ltd)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '');
  }
  function money(v) { return Number(String(v || '').replace(/[^0-9.]/g, '')) || 0; }
  function ticked(v) { return /^(true|yes|y|x|✓)$/i.test(String(v || '').trim()); }
  function yes(v) { return /^\s*(y|yes|true|x|paid)/i.test(String(v || '')); }
  function fmtMoney(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  // "Alex " and "alex" are the same board member.
  // The town in an address, for splitting the list by area:
  // "12 Example St, Lunenburg, MA 01462" and "5 Sample Rd Fitchburg, MA" give
  // Lunenburg and Fitchburg.
  function townOf(addr) {
    var a = String(addr || '').replace(/,?\s*(united states|usa)\b.*$/i, '');
    var m = a.match(/^(.*?)[,\s]+(MA|RI|NH|CT|VT|ME|NY|Massachusetts)\b/i);
    if (!m) return '';
    var segs = m[1].split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var last = segs.length ? segs[segs.length - 1] : '';
    if (/\d/.test(last) || /\b(st|street|ave|avenue|rd|road|dr|drive|ln|lane|way|blvd|suite)\b\.?$/i.test(last)) {
      var w = last.split(/\s+/); last = /\d/.test(w[w.length - 1]) ? '' : w[w.length - 1];
    }
    if (/^(po box|box|suite)/i.test(last)) last = '';
    return last ? last.toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) : '';
  }

  // Is this sponsor one of mine? The LYBS Owner cell can name more than one
  // person ("Alex/Sam").
  function isMine(s) {
    var me = String(S.me || '').trim().toLowerCase();
    if (!me) return false;
    return String(s.owner || '').toLowerCase().split(/[\/,&+]|\band\b/).some(function (n) { return n.trim() === me; });
  }

  // A past sponsor not back yet whose owner is blank, not a person ("yes"),
  // or someone no longer on the board (the SPONSOR_FORMER_OWNERS setting), so
  // nobody is reaching out to them now. Who reached out before stays on the card.
  function needsOwner(s) {
    if (isIn(s) || contactState(s) === 'not') return false;
    if (!(s.past || s.tierPrev || String(s.prevContact || '').trim())) return false;
    var former = (S.former || []).map(function (n) { return String(n).toLowerCase(); });
    var names = String(s.owner || '').toLowerCase().split(/[\/,&+]|\band\b/).map(function (n) { return n.trim(); })
      .filter(function (n) { return n && !/^(yes|no|y|n|x|true|false)$/.test(n); });
    if (!names.length) return true;
    return names.every(function (n) { return former.indexOf(n) >= 0; });
  }

  function person(v) { var s = String(v || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : ''; }

  function mainTab() { return S.book && S.book.tabs[0]; }

  // The sponsor rows with the columns this tab works with picked out by header.
  // Every column, these included, is still shown on the detail sheet as-is.
  function sponsors() {
    var t = mainTab();
    if (!t) return [];
    var season = Number(S.book.season);
    var c = {
      owner: colOf(t, /^lybs owner/),
      contacted: colOf(t, /^contacted/),
      prevContact: colOf(t, new RegExp('^' + (season - 1) + ' contact')),
      company: colOf(t, /^(company|business)/),
      status: colOf(t, /^status$/),
      contact: colOf(t, /^contact$/),
      phone: colOf(t, /^phone/),
      email: colOf(t, /^email/),
      past: colOf(t, /sponsored in past/),
      tierPrev: colOf(t, new RegExp('^tier selected ' + (season - 1))),
      tier: colOf(t, new RegExp('^tier selected ' + season)),
      amount: colOf(t, /^amount/),
      paid: colOf(t, /^paid/),
      owedBanner: colOf(t, /^owed a banner/),
      team: colOf(t, /^(associated team|team)/),
      owedPlaque: colOf(t, /^owed a plaque/),
      notes: colOf(t, /^notes?$/),
      address: colOf(t, /^address/),
      walkIn: colOf(t, /^walk.?in/),
      how: colOf(t, /^(paid how|payment method|paid by)/),
      signed: colOf(t, /^signed up/),
      lastFollow: colOf(t, /^last follow/),
      fbCallout: colOf(t, /^(fb|facebook) ?call ?out/),
      fbPlan: colOf(t, /^(fb|facebook) ?plan/),
      fbSched: colOf(t, /^(fb|facebook) ?sched/)
    };
    var picks = {};
    (S.book.teams || []).forEach(function (p) { picks[p.key] = p; });
    return t.rows.map(function (r) {
      var get = function (k) { return c[k] < 0 ? '' : (r.cells[c[k]] || ''); };
      var company = get('company');
      if (!company) return null;
      var amount = money(get('amount'));
      var pick = picks[nameKey(company)] || null;
      return {
        row: r.row, cells: r.cells, key: nameKey(company), company: company,
        status: get('status'), owner: person(get('owner')), contacted: get('contacted'), prevContact: get('prevContact'),
        contact: get('contact'), phone: get('phone'), email: get('email'),
        past: yes(get('past')), tierPrev: get('tierPrev'), tier: get('tier'),
        amount: amount, amountText: get('amount'), paid: yes(get('paid')), paidText: get('paid'),
        owedBanner: yes(get('owedBanner')), owedPlaque: yes(get('owedPlaque')),
        sheetTeam: get('team'), pick: pick, notes: get('notes'),
        address: get('address'), area: townOf(get('address')), walkIn: yes(get('walkIn')),
        how: get('how'), signed: sheetDay(get('signed')), lastFollow: sheetDay(get('lastFollow')), fbCallout: sheetDay(get('fbCallout')), fbPlan: sheetDay(get('fbPlan')), fbSched: yes(get('fbSched')), inKind: IN_KIND.test(get('how')) || PAID_IN_KIND.test(get('notes')),
        team: hasTeam(pick) ? [pick.division, pick.team].filter(Boolean).join(' · ') : get('team')
      };
    }).filter(Boolean);
  }

  // Signed up for this season: an amount on the sheet ("NONE"/$0 doesn't count).
  // A Hit-a-thon prize donor is never cash, even with a value typed in.
  function isIn(s) { return s.amount > 0 && !isPrize(s); }
  // Giving a prize or gift certificate for the Hit-a-thon instead of a
  // sponsorship (Nate, Nov 29: "that has to be something that can be
  // assigned"). Kept on the list in its own section, out of the money.
  var PRIZE_STATUS = 'Hit-a-thon prize';
  function isPrize(s) { return !!s && /hit.?a.?thon prize/i.test(String(s.status || '')); }
  // A day as the sheet shows it ("2026-11-23", "11/23/2026", or "2026-11-23
  // Payment reminder") as yyyy-mm-dd, or ''.
  function sheetDay(v) {
    v = String(v || '').trim();
    var p2 = function (n) { return ('0' + Number(n)).slice(-2); };
    var m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
    m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
    return m ? (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + p2(m[1]) + '-' + p2(m[2]) : '';
  }
  function todayDay() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  // Said yes and not paid: the first reminder a few days after they signed
  // up (right away with no day logged), then weekly from the last one. Its
  // own section, not Needs attention. (Nate, Nov 23; cadence Nov 30)
  // A note on the row that says "No payment reminders" keeps a sponsor out
  // (Nate, Nov 30: a sponsor that pays through its own process).
  var PAY_NUDGE_FIRST_DAYS = 10, PAY_NUDGE_DAYS = 7, NO_PAY_NUDGE = /\bno payment reminders?\b/i;
  function payNudgeFrom(s) { return s.lastFollow > s.signed ? s.lastFollow : s.signed; }
  function saidYes(s) {
    if (!s || isPrize(s)) return false;
    if (/^signed up/i.test(String(s.status || ''))) return true;
    return isIn(s) && !/not sponsoring|declin/i.test(String(s.status || ''));
  }
  function daysSince(day) { return Math.round((Date.parse(todayDay() + 'T12:00:00Z') - Date.parse(day + 'T12:00:00Z')) / 864e5); }
  function payNudgeDue(s) {
    if (!saidYes(s) || s.paid || s.inKind || NO_PAY_NUDGE.test(String(s.notes || '')) || !/@/.test(String(s.email || ''))) return false;
    if (s.lastFollow && s.lastFollow >= s.signed) return daysSince(s.lastFollow) >= PAY_NUDGE_DAYS;
    if (!s.signed) return true;
    return daysSince(s.signed) >= PAY_NUDGE_FIRST_DAYS;
  }
  function dayPlus(day, n) { var d = new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5); return d.toISOString().slice(0, 10); }
  // Where a said-yes, not-paid sponsor's reminder stands (Nate, Nov 30: "I
  // just don't know by looking at it"): ready now, the day it's due, or why
  // none goes. Matches payNudgeDue exactly.
  function payNudgeStatus(s) {
    if (!saidYes(s) || s.paid || s.inKind) return null;
    if (NO_PAY_NUDGE.test(String(s.notes || ''))) return { state: 'off', text: 'No payment reminders (says so in the notes)' };
    if (!/@/.test(String(s.email || ''))) return { state: 'off', text: 'No reminder: no email on the sheet' };
    if (payNudgeDue(s)) return { state: 'ready', text: 'Payment reminder ready to send' };
    var next = s.lastFollow && s.lastFollow >= s.signed ? dayPlus(s.lastFollow, PAY_NUDGE_DAYS) : dayPlus(s.signed, PAY_NUDGE_FIRST_DAYS);
    return { state: 'later', day: next, text: 'Next payment reminder ' + fmtDay(next) };
  }
  function cardPayWhen(s) {
    var st = payNudgeStatus(s);
    if (!st) return '';
    var esc = A().esc, rm = remState(s);
    if (rm && rm.k === 'sent') st = { state: 'later', text: 'Next payment reminder ' + fmtDay(dayPlus(rm.day, PAY_NUDGE_DAYS)) };
    var said = s.signed ? 'Said yes ' + fmtDay(s.signed) : 'No sign-up day: typed into the sheet by hand';
    var last = s.lastFollow && s.lastFollow >= s.signed ? ' · last reminder ' + fmtDay(s.lastFollow) : '';
    return '<div class="sub sp-pay-when">' + esc(said + last) + '</div>' +
      '<div class="sp-pay-next ' + st.state + '">' + esc(st.text) + '</div>';
  }
  // Paid in goods or services (Paid how says "In kind", or with no Paid how
  // column, the notes say "paid in kind"): counted on its own, never as cash.
  var IN_KIND = /\bin.?kind\b/i, PAID_IN_KIND = /\bpaid in.?kind\b/i;

  // The sponsor packet's levels: All-Star, MVP and Championship put the
  // business on a team jersey; Gameday doesn't (SponsorPage.gs LEVELS).
  var JERSEY_LEVEL = /all.?star|mvp|championship/i;
  function onJersey(s) { return isIn(s) && JERSEY_LEVEL.test(String(s.tier || '')); }

  var FILTER_MORE = {};   // value: label, for views off the short Show list
  var FILTERS = {
    all: function () { return true; },
    signed: isIn,
    paid: function (s) { return isIn(s) && s.paid; },
    unpaid: function (s) { return isIn(s) && !s.paid && !s.inKind; },
    // Signed up, and one of Paid, Receipt sent, Packet sent is still No.
    todo: function (s) { if (!isIn(s)) return false; var st = stepsOf(s); return !st.paid.done || !st.receipt.done || !st.packet.done; },
    notContacted: function (s) { return !String(s.contacted).trim(); },
    lapsed: function (s) { return s.past && !isIn(s); },
    pastNotContacted: function (s) { return s.past && !isIn(s) && contactState(s) === 'none'; },
    walkIn: function (s) { return s.walkIn; },
    mine: function (s) { return isMine(s); },
    needsOwner: function (s) { return needsOwner(s); },
    noTeam: function (s) { return isIn(s) && !s.team; },
    // Teams: the levels whose name goes on a team jersey, and those with a team so far.
    jersey: function (s) { return onJersey(s); },
    jerseyTeam: function (s) { return onJersey(s) && !!s.team; },
    jerseyNoTeam: function (s) { return onJersey(s) && !s.team; },
    needsReceipt: function (s) { var r = receiptState(s); return r === 'ready' || r === 'noEmail'; },
    // Behind the money counts: dollars only, and in kind on its own.
    committed: function (s) { return isIn(s) && !s.inKind; },
    paidCash: function (s) { return isIn(s) && s.paid && !s.inKind; },
    inKind: function (s) { return isIn(s) && s.inKind; },
    packetWaiting: function (s) { return isIn(s) && s.paid && !!S.packets && !packetFor(s); },
    needsWelcome: function (s) { var w = welcomeFor(s); return !!(w && !w.had); }
  };

  // Where a paid sponsor's receipt stands, from the receipts list: 'sent',
  // 'ready' (paid, receipt not sent yet), 'skip' (marked not needed),
  // 'noEmail' (paid, but no email on the sheet to send one to), or '' when
  // it doesn't apply or the list hasn't loaded.
  function receiptState(s) {
    if (!s || !isIn(s) || !s.paid || !S.receipts || !S.receipts.items) return '';
    var it = S.receipts.items.filter(function (i) { return Number(i.row) === Number(s.row); })[0];
    if (it) return it.status === 'sent' || it.status === 'skip' ? it.status : 'ready';
    return /@/.test(String(s.email || '')) ? '' : 'noEmail';
  }

  // ---------- the three steps of getting a sponsor in ----------
  // Paid (Yes, In kind or No), Receipt sent, Packet sent: one place works
  // them out, for the card, the list and the Receipts & packets tab. The
  // receipt from this app carries the packet link, so it counts for both.
  // (Nate, Nov 22)
  function rcItemFor(s) {
    return s ? ((S.receipts && S.receipts.items) || []).filter(function (i) { return Number(i.row) === Number(s.row); })[0] || null : null;
  }
  function sponsorAt(row) { return S.book ? sponsors().filter(function (x) { return Number(x.row) === Number(row); })[0] || null : null; }
  function stepsOf(s, it) {
    if (it === undefined) it = rcItemFor(s);
    var signed = s ? isIn(s) : !!it, paid = !!it || (signed && (s.paid || s.inKind));
    var kind = (s && s.inKind) || (it && it.inKind);
    var day = function (d) { return d ? fmtDay(String(d).slice(0, 10)) : ''; };
    var out = { it: it };
    out.paid = { done: paid, label: !signed ? 'Not signed up' : kind ? 'In kind' : paid ? 'Yes' : 'No' };
    var rc = { done: false, label: 'No', can: '' };
    if (!paid) rc.label = 'No, not paid yet';
    else if (!it) rc.label = 'No, add their email first';
    else if (it.status === 'sent') { rc.done = true; rc.label = 'Yes, ' + day(it.at); }
    else if (it.status === 'skip') { rc.done = true; rc.label = it.elsewhere ? 'Yes, ' + day(it.at) + ' (outside the app)' : 'Yes, marked done'; }
    else rc.can = 'send';
    var pk = { done: false, label: 'No', can: '' };
    if (it && it.thanked) { pk.done = true; pk.label = 'Yes, ' + day(it.thanked) + (it.thankedElsewhere ? ' (outside the app)' : ''); }
    else if (it && it.status === 'sent') { pk.done = true; pk.label = 'Yes, with the receipt'; }
    else if (s && packetFor(s)) { pk.done = true; pk.label = 'Yes, they sent theirs back'; }
    if (pk.done && s && packetFor(s)) { pk.back = true; pk.label = 'Back, they sent theirs in'; }
    else if (pk.done) pk.label = 'Sent' + pk.label.replace(/^Yes/, '') + ', waiting on it';
    else if (!paid) pk.label = 'No, not paid yet';
    else if (!it) pk.label = 'No, add their email first';
    else if (it.status === 'ready') pk.label = 'No, it goes with the receipt';
    else pk.can = 'send';
    out.receipt = rc; out.packet = pk;
    return out;
  }
  // Where a sponsor stands, end point first (Nate, Nov 23): packet received,
  // packet sent, paid and needs their packet, needs a payment nudge, said yes
  // but not paid, contacted and waiting on a reply. '' for anyone not reached
  // out to yet (they live in Outreach) or who said no. Each section folds
  // shut; Contacted starts shut, since it's the long one.
  var STAGES = [
    { k: 'received', t: 'Packet received', s: 'Received', h: 'All done.' },
    { k: 'sent', t: 'Packet sent', s: 'Sent', h: 'Waiting for them to fill in their packet.' },
    { k: 'paid', t: 'Paid, needs packet', s: 'Paid', h: 'Send the receipt, which carries their packet link.' },
    // Payment reminders live in Outreach, Follow-ups (Nate, Nov 30): this tab is
    // the numbers, reports and the packet flow. Each card here still says when
    // they said yes and when their reminder is due.
    { k: 'yes', t: 'Said yes, not paid', s: 'Said yes', h: 'Signed up at a level. Mark paid when the money comes in. A bell means a payment reminder is ready.' },
    { k: 'prize', t: 'Hit-a-thon prize', s: 'Prize', h: 'Giving a prize or gift certificate for the Hit-a-thon instead of money. Not counted in the money.', noTile: true },
    { k: 'contacted', t: 'Contacted, waiting on reply', s: 'Contacted', h: 'Reached out to, no answer yet.' }
  ];
  // The sections are tabs across the top, one shown at a time (Nate, Dec 16:
  // "a tabbed module ... where you can choose from the top"). The last tab
  // picked is kept on this phone.
  var SEC_TAB_KEY = 'lybsSpSecTab';
  function secTab(items) {
    var k = S.secTab;
    if (!k) { try { k = localStorage.getItem(SEC_TAB_KEY) || ''; } catch (e) { k = ''; } }
    if (STAGES.some(function (g) { return g.k === k; })) return k;
    var first = STAGES.filter(function (g) { return (items || []).some(function (s) { return stageOf(s) === g.k; }); })[0];
    return (first || STAGES[0]).k;
  }
  // Show one section's tab in place, without redrawing the list.
  function showSec(k) {
    S.secTab = k;
    try { localStorage.setItem(SEC_TAB_KEY, k); } catch (e) { }
    $$('#spList .sp-stage-tab').forEach(function (b) {
      var on = b.dataset.tab === k;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    $$('#spList .sp-sec, #spList .season-card[data-stage], #spList .sp-subsec').forEach(function (c) { c.hidden = c.dataset.stage !== k; });
  }
  function stageOf(s) {
    if (!s) return '';
    if (isIn(s)) {
      var st = stepsOf(s);
      if (!st.paid.done) return 'yes';
      if (packetFor(s)) return 'received';
      return st.packet.done ? 'sent' : 'paid';
    }
    if (isPrize(s)) return 'prize';
    if (payNudgeDue(s)) return 'yes';
    return contactState(s) === 'yes' ? 'contacted' : '';
  }

  // How a sponsor came in (Nate, Dec 1): a browser window for the website
  // form, an @ for email, a stamped letter for anything mailed to the PO box,
  // and a person for a walk-in. Worked out on its own, and "Came in by" on the
  // sheet holds his pick when he changes it. Only for sponsors who said yes.
  var CAME = {
    web: { t: 'Website form', v: 'Website', svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.5 8.5h19" stroke="currentColor" stroke-width="1.8"/><circle cx="5.5" cy="6.3" r=".9" fill="currentColor"/><circle cx="8.2" cy="6.3" r=".9" fill="currentColor"/><circle cx="10.9" cy="6.3" r=".9" fill="currentColor"/></svg>' },
    email: { t: 'Email', v: 'Email', svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M15.6 9v4.4a2.4 2.4 0 0 0 4.8 0V12a8.4 8.4 0 1 0-3.3 6.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>' },
    mail: { t: 'Mail to the PO box', v: 'Mail', svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.8 6l8 6.2 3.2-2.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><rect x="15.6" y="7.2" width="4.4" height="5" fill="currentColor"/><path d="M4 16.5h6M4 14.4h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>' },
    person: { t: 'In person', v: 'In person', svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' }
  };
  var CAME_ORDER = ['web', 'email', 'mail', 'person'];
  function cameIn(s) {
    if (!s || !(isIn(s) || saidYes(s))) return null;
    var c = colOf(mainTab(), /^came in/), v = c < 0 ? '' : String(s.cells[c] || '').trim();
    var picked = CAME_ORDER.filter(function (k) { return CAME[k].v.toLowerCase() === v.toLowerCase(); })[0];
    if (picked) return { k: picked, auto: false };
    var w = welcomeFor(s), how = String(s.how || '');
    if ((w && w.had && w.had.how === 'website') || /crossbar|online|website|credit|card|ach/i.test(how)) return { k: 'web', auto: true };
    if (/check|cheque|money order|mail/i.test(how)) return { k: 'mail', auto: true };
    if (s.walkIn || /cash|in person|venmo/i.test(how)) return { k: 'person', auto: true };
    return { k: 'email', auto: true };
  }
  function cameIcon(s, tag) {
    var c = cameIn(s);
    if (!c) return '';
    var it = CAME[c.k], esc = A().esc, label = 'Came in by ' + it.t.toLowerCase() + (c.auto ? '' : ' (you set this)');
    return canEdit() && tag !== 'span'
      ? '<button type="button" class="sp-came" data-came="' + s.row + '" title="' + esc(label) + '. Tap to change." aria-label="' + esc(label) + '. Change">' + it.svg + '</button>'
      : '<span class="sp-came" title="' + esc(label) + '" role="img" aria-label="' + esc(label) + '">' + it.svg + '</span>';
  }
  // The four to pick from, under the name, and Work it out to go back.
  function camePicker(s) {
    var c = cameIn(s), esc = A().esc;
    return '<div class="sp-came-pick" role="group" aria-label="How they came in">' + CAME_ORDER.map(function (k) {
      return '<button type="button" class="btn small' + (c && c.k === k ? ' on' : '') + '" data-came-set="' + k + '">' + CAME[k].svg + ' ' + esc(CAME[k].t) + '</button>';
    }).join('') + (c && !c.auto ? '<button type="button" class="btn small" data-came-set="">Work it out</button>' : '') +
      '<div class="rc-msg" role="status"></div></div>';
  }
  function wireCame(root) {
    $$(root + ' .sp-came[data-came]').forEach(function (b) {
      ['keydown'].forEach(function (ev) { b.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var host = b.closest('.season-card, .or-item'), s = sponsorAt(b.dataset.came);
        if (!host || !s) return;
        var had = host.querySelector('.sp-came-pick');
        if (had) { had.remove(); return; }
        var spot = host.querySelector('.info, .or-main');
        spot.insertAdjacentHTML('beforeend', camePicker(s));
        var pick = spot.querySelector('.sp-came-pick');
        ['click', 'keydown'].forEach(function (ev) { pick.addEventListener(ev, function (e2) { e2.stopPropagation(); }); });
        [].slice.call(pick.querySelectorAll('[data-came-set]')).forEach(function (x) {
          x.addEventListener('click', function () {
            var k = x.dataset.cameSet, msg = pick.querySelector('.rc-msg');
            [].slice.call(pick.querySelectorAll('button')).forEach(function (y) { y.disabled = true; });
            msg.textContent = 'Saving…';
            A().apiPost({ action: 'sponsorCameIn', row: s.row, company: s.company, value: k ? CAME[k].v : '' }).then(function (res) {
              if (!res || !res.ok) { msg.textContent = (res && res.error) || 'That did not save.'; [].slice.call(pick.querySelectorAll('button')).forEach(function (y) { y.disabled = false; }); return; }
              load();
            }).catch(function () { msg.textContent = 'Could not reach the backend. Nothing was saved.'; [].slice.call(pick.querySelectorAll('button')).forEach(function (y) { y.disabled = false; }); });
          });
        });
      });
    });
  }

  // ---------- last contact ----------
  // The newest email with each signed-up sponsor, either way, from the
  // owner's Gmail (Nate, Dec 1: "did I already reach out to them about it?").
  function loadLastContact(fresh) {
    if (!canEdit() || (S.lcAsked && !fresh)) return;
    S.lcAsked = true;
    A().apiPost({ action: 'sponsorLastContact', fresh: !!fresh }).then(function (res) {
      if (res && res.ok) { S.lc = res; render(); }
      // Someone else signed in, or a backend without this yet: no line, no asking again.
      else if (res && res.ok === false) { S.lc = { items: [], notOwner: true }; render(); }
      else S.lcAsked = false;
    }).catch(function () { S.lcAsked = false; });
  }
  // Packets out and not back, with whether a reminder is due (Nate, Dec 3).
  function loadPacketNudges(fresh) {
    if (!canEdit() || (S.pknAsked && !fresh)) return;
    S.pknAsked = true;
    A().apiPost({ action: 'packetNudgeList' }).then(function (res) {
      if (res && res.ok) { S.pkn = res; render(); }
      else if (res && res.ok === false) S.pkn = { items: [] };
      else S.pknAsked = false;
    }).catch(function () { S.pknAsked = false; });
  }
  function packetNudgeOf(s) {
    if (!S.pkn || !S.pkn.items) return null;
    return S.pkn.items.filter(function (i) { return Number(i.row) === Number(s.row) && nameKey(i.company) === s.key; })[0] || null;
  }
  function lastContactOf(s) {
    if (!S.lc || !S.lc.items) return null;
    return S.lc.items.filter(function (i) { return Number(i.row) === Number(s.row) && nameKey(i.company) === s.key; })[0] || null;
  }
  var GMAIL_THREAD = /^https:\/\/mail\.google\.com\/mail\/\?authuser=[^#\s"'<>]+#all\/[0-9a-f]+$/i;
  function gmailOpen(link, label) {
    return GMAIL_THREAD.test(String(link || '')) ? ' <a class="sp-lc-open" target="_blank" rel="noopener" href="' + A().esc(link) + '">' + (label || 'Open in Gmail') + '</a>' : '';
  }
  // "Last contact Nov 28, you sent: Payment reminder: …" or "They wrote Nov 29: …"
  function lastContactLine(s, cls) {
    if (!canEdit() || !(isIn(s) || saidYes(s))) return '';
    var esc = A().esc, lc = lastContactOf(s);
    if (!S.lc) return S.lcAsked ? '<div class="sp-lc ' + (cls || '') + ' dim">Checking your Gmail for the last email…</div>' : '';
    if (S.lc.notOwner) return '';
    if (!lc) return /@/.test(String(s.email || '')) ? '' : '<div class="sp-lc ' + (cls || '') + ' dim">No email on the sheet, so no emails to check.</div>';
    if (lc.error) return '<div class="sp-lc ' + (cls || '') + ' dim">' + esc(lc.error) + '</div>';
    if (!lc.at) return '<div class="sp-lc ' + (cls || '') + ' none">No emails with them in your Gmail yet.</div>';
    var since = s.signed && lc.at < s.signed ? ' (before they said yes)' : '';
    var who = lc.dir === 'sent' ? 'You sent ' : 'They wrote ';
    return '<div class="sp-lc ' + (cls || '') + ' ' + lc.dir + '"><b>Last email: ' + esc(who + fmtDay(lc.at) + since) + '</b>' +
      (lc.gist ? '<span class="sp-lc-gist">' + esc(lc.gist) + '</span>' : '') + gmailOpen(lc.link) + '</div>';
  }

  // The list card's three little lines.
  function stepChips(s) {
    var st = stepsOf(s), esc = A().esc;
    var chip = function (q, x) { return '<span class="st-chip ' + (x.done ? 'ok' : 'no') + '"><span aria-hidden="true">' + (x.done ? '✓' : '✗') + '</span> ' + q + (x.done ? '' : ': No') + '</span>'; };
    // Sent and waiting on it: yellow with a dash. Back: green with a check (Nate, Dec 1).
    var pkChip = st.packet.back ? '<span class="st-chip ok"><span aria-hidden="true">✓</span> Packet back</span>'
      : st.packet.done ? '<span class="st-chip wait"><span aria-hidden="true">–</span> Packet sent</span>' : chip('Packet', st.packet);
    var paidChip = '<span class="st-chip ' + (st.paid.done ? 'ok' : 'no') + '"><span aria-hidden="true">' + (st.paid.done ? '✓' : '✗') + '</span> ' + (st.paid.label === 'In kind' ? 'Paid in kind' : st.paid.done ? 'Paid' : 'Paid: No') + '</span>';
    return '<div class="st-chips">' + paidChip + chip('Receipt', st.receipt) + pkChip + fbChip(s) + '</div>';
  }
  // Facebook callout (Nate, Dec 15): MVP and Championship sponsors each get
  // their own post. A flag with the others, and a green check at the bottom
  // right of the card once it's out. Editors tap the flag to set the day.
  function fbWanted(s) { return !!s && isIn(s) && /^(champ|mvp)$/.test(levelKey(s.tier)); }
  function fbChip(s) {
    if (!fbWanted(s)) return '';
    var esc = A().esc, done = !!s.fbCallout;
    var inner = '<span aria-hidden="true">' + (done ? '✓' : '✗') + '</span> FB callout' + (done ? ' ' + esc(fmtDay(s.fbCallout)) : ': No');
    var tip = done ? 'Facebook callout went out ' + fmtDay(s.fbCallout) : 'Facebook callout not done yet';
    return canEdit()
      ? '<button type="button" class="st-chip sp-fb ' + (done ? 'ok' : 'no') + '" data-fb="' + s.row + '" title="' + esc(tip) + '. Tap to change.">' + inner + '</button>'
      : '<span class="st-chip ' + (done ? 'ok' : 'no') + '" title="' + esc(tip) + '">' + inner + '</span>';
  }
  function fbCheck(s) {
    if (!fbWanted(s) || !s.fbCallout) return '';
    var t = 'Facebook callout done ' + fmtDay(s.fbCallout);
    return '<span class="sp-fb-done" role="img" aria-label="' + A().esc(t) + '" title="' + A().esc(t) + '">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>FB</span>';
  }
  // ---------- Callouts tab (Nate, Dec 15) ----------
  // Every paid MVP and Championship sponsor's Facebook callout in one place:
  // what's coming up and on which day, who still needs a day, and what went
  // out. The plan lives in the board sheet's "FB plan" and "FB scheduled"
  // columns; "FB callout" holds the day it went out. Thursday is for
  // Championship, Tuesday and Saturday for MVP (Nate, Dec 8): Tue and Thu at
  // 9 AM, Sat at 8 AM. Nothing on Christmas Eve or Christmas Day.
  var CO_SKIP = { '12-24': 'Christmas Eve, no post', '12-25': 'Christmas Day, no post' };
  var CO_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function coDate(d) { var p = d.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function coYmd(x) { return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); }
  function coShort(d) { return CO_DOW[coDate(d).getDay()] + ' ' + fmtDay(d); }
  function coTime(d) { var w = coDate(d).getDay(); return w === 6 ? '8 AM' : w === 2 || w === 4 ? '9 AM' : ''; }
  function coSkip(d) { return CO_SKIP[d.slice(5)] || ''; }
  // Every Tue, Thu and Sat after `from`, up to and including `to`.
  function coSlots(from, to) {
    var out = [], x = coDate(from);
    for (x.setDate(x.getDate() + 1); coYmd(x) <= to; x.setDate(x.getDate() + 1)) {
      var w = x.getDay(); if (w === 2 || w === 4 || w === 6) out.push(coYmd(x));
    }
    return out;
  }
  function coWarn(s) {
    var w = coDate(s.fbPlan).getDay();
    if (coSkip(s.fbPlan)) return coSkip(s.fbPlan);
    if (w !== 2 && w !== 4 && w !== 6) return 'Not a callout day (Tue, Thu or Sat)';
    if (levelKey(s.tier) === 'champ' && w !== 4) return 'Championship usually goes on Thursday';
    if (levelKey(s.tier) === 'mvp' && w === 4) return 'Thursday is usually for Championship';
    if (s.fbPlan < todayDay()) return 'This day has passed. Mark it posted or pick a new day.';
    return '';
  }
  function coPaid(s) { return s.paid || s.inKind; }
  function coAll() { return S.book ? sponsors().filter(function (s) { return fbWanted(s) && coPaid(s); }) : []; }
  function coNextOpen(list) {
    var taken = {}, today = todayDay();
    list.forEach(function (s) { if (s.fbPlan && !s.fbCallout) taken[s.fbPlan] = 1; });
    var y = coDate(today); y.setDate(y.getDate() + 200);
    var all = coSlots(today, coYmd(y));
    for (var i = 0; i < all.length; i++) if (!taken[all[i]] && !coSkip(all[i])) return all[i];
    return '';
  }
  function coNeedCount() { return coAll().filter(function (s) { return !s.fbCallout && !s.fbPlan; }).length; }
  // Calendar view (Nate, Dec 15): a month of Tue, Thu and Sat. Tap a day to
  // book a sponsor, move one there, tick Scheduled in Meta, or mark it went out.
  var CO_MONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function coWant(d) { return coDate(d).getDay() === 4 ? 'champ' : 'mvp'; }
  function coIsSlot(d) { var w = coDate(d).getDay(); return (w === 2 || w === 4 || w === 6) && !coSkip(d); }
  function coLong(d) { return CO_DOW[coDate(d).getDay()] + ', ' + fmtDay(d); }
  function coLv(s) { return levelKey(s.tier) === 'champ' ? 'Championship' : 'MVP'; }
  function coOn(list, d) { return list.filter(function (s) { return s.fbCallout ? s.fbCallout === d : s.fbPlan === d; }); }
  function coMonth() {
    if (!S.coMon) { var t = coDate(todayDay()); S.coMon = { y: t.getFullYear(), m: t.getMonth() }; }
    return S.coMon;
  }
  function coCalendar(list, need, waitP, ed) {
    var esc = A().esc, today = todayDay(), mo = coMonth(), first = new Date(mo.y, mo.m, 1), h = '';
    CO_DOW.forEach(function (w, i) { h += '<div class="dow' + (i === 2 || i === 4 || i === 6 ? ' slot' : '') + '" aria-hidden="true">' + w + '</div>'; });
    for (var i = 0; i < first.getDay(); i++) h += '<div class="cell out" aria-hidden="true"></div>';
    for (var x = new Date(first); x.getMonth() === mo.m; x.setDate(x.getDate() + 1)) {
      var k = coYmd(x), skip = coSkip(k), slot = coIsSlot(k), on = coOn(list, k), past = k < today, body = '';
      if (skip && !on.length && /^(2|4|6)$/.test(String(x.getDay()))) body = '<span class="chip skip">' + esc(skip) + '</span>';
      on.forEach(function (s) {
        var cls = s.fbCallout ? 'posted' : s.fbSched ? 'sched' : 'plan';
        var warn = !s.fbCallout && (!slot || past || levelKey(s.tier) !== coWant(k));
        body += '<span class="chip ' + cls + (warn ? ' warn' : '') + '">' + (s.fbCallout ? '✓ ' : '') + esc(shownName(s.company)) + '</span>';
      });
      if (slot && !on.length && !past) body += '<span class="chip open">Open</span>';
      if (slot) body = '<span class="lvl">' + (coWant(k) === 'champ' ? 'Champ' : 'MVP') + ' · ' + coTime(k) + '</span>' + body;
      var tap = ed && (slot || on.length);
      var label = coLong(k) + (on.length ? ': ' + on.map(function (s) { return shownName(s.company); }).join(', ') : slot && !past ? ': open' : '');
      var tag = tap ? 'button' : 'div';
      h += '<' + tag + (tap ? ' type="button" aria-label="' + esc(label) + '"' : '') + ' class="cell' + (slot ? ' slot' : on.length ? '' : ' off') + (k === today ? ' today' : '') + (past ? ' past' : '') + '" data-coday="' + k + '"><span class="d">' + x.getDate() + '</span>' + body + '</' + tag + '>';
    }
    var needNames = need.map(function (s) { return esc(shownName(s.company)) + ' <small>' + coLv(s) + '</small>'; }).join(' · ');
    return '<div class="cal-head"><button type="button" class="btn small" data-comon="-1" aria-label="Previous month">‹</button>' +
        '<h2 class="co-h">' + CO_MONS[mo.m] + ' ' + mo.y + '</h2>' +
        '<button type="button" class="btn small" data-comon="1" aria-label="Next month">›</button></div>' +
      '<p class="co-rules">Thursday is for Championship, Tuesday and Saturday for MVP. Tue and Thu at 9 AM, Sat at 8 AM.' + (ed ? ' Tap a day to book, move or mark one.' : '') + '</p>' +
      '<div class="cal-key"><span><i class="k-posted"></i>Posted</span><span><i class="k-sched"></i>Scheduled in Meta</span><span><i class="k-plan"></i>Planned</span><span><i class="k-open"></i>Open</span></div>' +
      '<div class="co-cal">' + h + '</div>' +
      (need.length ? '<p class="co-needline"><b>Needs a day:</b> ' + needNames + '</p>' : '') +
      waitP +
      (ed && S.coDay ? coSheet(list, S.coDay) : '');
  }
  function coSheet(list, k) {
    var esc = A().esc, today = todayDay(), on = coOn(list, k), w = coWant(k), past = k < today, slot = coIsSlot(k);
    var h = '<div class="co-shade" data-coact="close"></div><div class="co-sheet" role="dialog" aria-modal="true" aria-label="' + esc(coLong(k)) + '">';
    h += '<h3>' + esc(coLong(k)) + (slot ? ' · ' + coTime(k) : '') + '</h3><p class="sub">' +
      (coSkip(k) ? esc(coSkip(k)) + '.' : !slot ? 'Not a callout day (Tue, Thu or Sat).' : w === 'champ' ? 'Thursday is for Championship.' : 'Tuesday and Saturday are for MVP.') + '</p>';
    on.forEach(function (s) {
      var lvw = !s.fbCallout && slot && levelKey(s.tier) !== w;
      h += '<div class="booked"><div class="nm">' + esc(shownName(s.company)) + '</div><div class="sub">' + coLv(s) + ' · ' +
        (s.fbCallout ? 'Posted ' + esc(coLong(s.fbCallout)) : s.fbSched ? 'Scheduled in Meta' : 'Planned') + '</div>' +
        (lvw ? '<div class="warnline">' + (w === 'champ' ? 'Thursday is usually for Championship.' : 'Championship usually goes on Thursday.') + '</div>' : '') +
        (!s.fbCallout && past ? '<div class="warnline">This day has passed. Mark it as gone out, or take it off and pick a new day.</div>' : '') +
        '<div class="acts">' + (s.fbCallout
          ? '<button type="button" class="btn small" data-coact="undone" data-corow="' + s.row + '">Not posted</button>'
          : '<label><input type="checkbox" data-coact="sched" data-corow="' + s.row + '"' + (s.fbSched ? ' checked' : '') + '> Scheduled in Meta</label>' +
            (k <= today ? '<button type="button" class="btn small primary" data-coact="posted" data-corow="' + s.row + '">It went out</button>' : '') +
            '<button type="button" class="btn small" data-coact="unbook" data-corow="' + s.row + '">Take off this day</button>') +
        '</div></div>';
    });
    if (!on.some(function (s) { return s.fbCallout; })) {
      var free = list.filter(function (s) { return !s.fbCallout && on.indexOf(s) < 0; });
      var fit = function (a, b) { return (levelKey(a.tier) === w ? 0 : 1) - (levelKey(b.tier) === w ? 0 : 1) || ((a.fbPlan || '') < (b.fbPlan || '') ? -1 : 1); };
      var need = free.filter(function (s) { return !s.fbPlan; }).sort(fit), moving = free.filter(function (s) { return s.fbPlan; }).sort(fit);
      var act = past ? 'wentout' : 'book';
      var pick = function (s) {
        var paidOn = sheetDay(s.paidText);
        return '<button type="button" class="pick" data-coact="' + act + '" data-corow="' + s.row + '"><span>' + esc(shownName(s.company)) + '</span><small>' + coLv(s) + ' · ' +
          (s.fbPlan ? 'now ' + esc(coLong(s.fbPlan)) : s.inKind ? 'in kind' : 'paid' + (paidOn ? ' ' + esc(fmtDay(paidOn)) : '')) +
          (slot && levelKey(s.tier) !== w ? " · not this day's level" : '') + '</small></button>';
      };
      if (past) h += '<div class="pickh">Went out this day?</div>' + (need.concat(moving).map(pick).join('') || '<p class="sub">Nobody left to mark.</p>');
      else if (slot) {
        h += '<div class="pickh">' + (on.length ? 'Swap in' : 'Book this day') + ': needs a day</div>' + (need.map(pick).join('') || '<p class="sub">Everyone paid has a day.</p>');
        if (moving.length) h += '<div class="pickh">Or move one here</div>' + moving.map(pick).join('');
      }
    }
    h += '<div class="rc-msg" role="status"></div><div class="acts"><button type="button" class="btn small" data-coact="close">Close</button></div></div>';
    return h;
  }
  function wireCoCal(box, list, ed) {
    $$('#spCallouts [data-comon]').forEach(function (b) {
      b.addEventListener('click', function () {
        var mo = coMonth(); mo.m += Number(b.dataset.comon);
        if (mo.m < 0) { mo.m = 11; mo.y--; } else if (mo.m > 11) { mo.m = 0; mo.y++; }
        S.coDay = ''; renderCallouts();
        var again = $('#spCallouts [data-comon="' + b.dataset.comon + '"]'); if (again) again.focus();
      });
    });
    if (!ed) return;
    $$('#spCallouts .co-cal button[data-coday]').forEach(function (c) {
      c.addEventListener('click', function () {
        S.coDay = c.dataset.coday; renderCallouts();
        var f = $('#spCallouts .co-sheet input, #spCallouts .co-sheet button'); if (f) f.focus();
      });
    });
    var sheet = $('#spCallouts .co-sheet');
    if (!sheet) return;
    var k = S.coDay, msg = sheet.querySelector('.rc-msg');
    var close = function () {
      S.coDay = ''; renderCallouts();
      var c = $('#spCallouts .co-cal [data-coday="' + k + '"]'); if (c) c.focus();
    };
    sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    var all = function (on) { [].slice.call(sheet.querySelectorAll('button,input')).forEach(function (y) { y.disabled = !on; }); };
    var post = function (s, body) {
      return A().apiPost(Object.assign({ row: s.row, company: s.company }, body)).then(function (res) {
        if (!res || !res.ok) { var e = new Error((res && res.error) || 'That did not save.'); e.fromSheet = true; throw e; }
        return res;
      });
    };
    var run = function (steps, keepOpen) {
      all(false); msg.textContent = 'Saving…';
      steps.reduce(function (p, f) { return p.then(f); }, Promise.resolve()).then(function () {
        if (!keepOpen) S.coDay = '';
        load();
      }).catch(function (err) {
        msg.textContent = err && err.fromSheet ? err.message : 'Could not reach the backend. Tap Refresh to see what saved.';
        all(true);
      });
    };
    [].slice.call(box.querySelectorAll('[data-coact]')).forEach(function (b) {
      b.addEventListener(b.type === 'checkbox' ? 'change' : 'click', function () {
        var a = b.dataset.coact, s = b.dataset.corow ? sponsorAt(b.dataset.corow) : null;
        if (a === 'close') return close();
        if (!s) return;
        var others = coOn(list, k).filter(function (o) { return !o.fbCallout && Number(o.row) !== Number(s.row); });
        var plan = function (o, day, sched) { return function () { return post(o, { action: 'sponsorFbPlan', day: day, scheduled: !!sched }); }; };
        if (a === 'book') run(others.map(function (o) { return plan(o, ''); }).concat(plan(s, k)));
        else if (a === 'sched') run([plan(s, s.fbPlan || k, b.checked)], true);
        else if (a === 'posted' || a === 'wentout') run([function () { return post(s, { action: 'sponsorFbCallout', day: k }); }]);
        else if (a === 'unbook') run([plan(s, '')], true);
        else if (a === 'undone') run([function () { return post(s, { action: 'sponsorFbCallout', day: '' }); }].concat(s.fbPlan === k ? [] : [plan(s, k)]), true);
      });
    });
  }
  function renderCallouts() {
    var box = $('#spCallouts');
    if (!box) return;
    if (!S.book) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var esc = A().esc, today = todayDay(), list = coAll(), ed = canEdit();
    var up = list.filter(function (s) { return s.fbPlan && !s.fbCallout; }).sort(function (a, b) { return a.fbPlan < b.fbPlan ? -1 : a.fbPlan > b.fbPlan ? 1 : 0; });
    var need = list.filter(function (s) { return !s.fbPlan && !s.fbCallout; });
    var done = list.filter(function (s) { return s.fbCallout; }).sort(function (a, b) { return a.fbCallout < b.fbCallout ? 1 : -1; });
    var waiting = sponsors().filter(function (s) { return fbWanted(s) && !coPaid(s); }).length;
    var group = sponsors().filter(function (s) { return isIn(s) && coPaid(s) && !fbWanted(s); }).map(function (s) { return esc(shownName(s.company)); });
    var lv = function (s) { var k = levelKey(s.tier); return '<span class="pill lv lv-' + k + '">' + (k === 'champ' ? 'Championship' : 'MVP') + '</span>'; };
    var open = S.coOpen || 0;
    var row = function (s, kind) {
      var day, st, w = '', o = '';
      if (kind === 'up') {
        day = esc(coShort(s.fbPlan)) + '<span>' + coTime(s.fbPlan) + '</span>';
        st = s.fbSched ? '<span class="co-st sched">✓ Scheduled in Meta</span>' : '<span class="co-st plan">Planned</span>';
        w = coWarn(s);
      } else if (kind === 'need') {
        var paidOn = sheetDay(s.paidText);
        o = coNextOpen(list);
        day = s.inKind ? 'In kind' : 'Paid' + (paidOn ? '<span>' + esc(fmtDay(paidOn)) + '</span>' : '');
        st = o ? '<span class="co-st need">Next open: ' + esc(coShort(o)) + '</span>' : '<span class="co-st need">Needs a day</span>';
      } else {
        day = esc(coShort(s.fbCallout));
        st = '<span class="co-st done">✓ Posted ' + esc(coShort(s.fbCallout)) + '</span>';
      }
      var edit = '';
      if (ed && open === s.row) {
        var v = kind === 'done' ? s.fbCallout : (s.fbPlan || coNextOpen(list) || today);
        edit = '<div class="co-edit" role="group" aria-label="Callout for ' + esc(s.company) + '">' +
          (kind === 'done'
            ? '<label>Posted on <input type="date" max="' + today + '" value="' + esc(v) + '"></label>' +
              '<button type="button" class="btn small primary" data-co="savedone">Save</button>' +
              '<button type="button" class="btn small" data-co="undone">Not posted</button>'
            : '<label>Day <input type="date" value="' + esc(v) + '"></label>' +
              '<label><input type="checkbox"' + (s.fbSched ? ' checked' : '') + '> Scheduled in Meta</label>' +
              '<button type="button" class="btn small primary" data-co="save">Save</button>' +
              '<button type="button" class="btn small" data-co="posted">It went out</button>' +
              (s.fbPlan ? '<button type="button" class="btn small" data-co="clear">Take off schedule</button>' : '')) +
          '<div class="rc-msg" role="status"></div></div>';
      }
      return '<li class="co-row' + (kind === 'done' ? ' donerow' : '') + (ed ? ' co-tap' : '') + '" data-corow="' + s.row + '" data-cokind="' + kind + '"' + (ed ? ' tabindex="0" role="button" aria-expanded="' + (open === s.row) + '"' : '') + '>' +
        '<div class="co-day">' + day + '</div>' +
        '<div class="co-who"><div class="nm">' + esc(shownName(s.company)) + '</div>' + lv(s) + (w ? '<span class="co-warn">' + esc(w) + '</span>' : '') + '</div>' +
        st + edit + '</li>';
    };
    // Coming up, with the empty and holiday Tue/Thu/Sat between today and the last planned post.
    var byDay = {}, h = '';
    up.forEach(function (s) { (byDay[s.fbPlan] = byDay[s.fbPlan] || []).push(s); });
    var last = up.length ? up[up.length - 1].fbPlan : today;
    var days = coSlots(today, last);
    Object.keys(byDay).forEach(function (d) { if (days.indexOf(d) < 0) days.push(d); });
    days.sort().forEach(function (d) {
      if (byDay[d]) byDay[d].forEach(function (s) { h += row(s, 'up'); });
      else if (coSkip(d)) h += '<li class="co-row skip"><div class="co-day">' + esc(coShort(d)) + '</div><div class="co-who">' + esc(coSkip(d)) + '</div></li>';
      else if (d !== today) h += '<li class="co-row open"><div class="co-day">' + esc(coShort(d)) + '<span>' + coTime(d) + '</span></div><div class="co-who">Open slot</div><span class="co-st need">Nobody yet</span></li>';
    });
    var cal = S.coView !== 'list', waitP = (waiting ? '<p class="co-rules">' + waiting + ' more MVP or Championship ' + (waiting === 1 ? 'sponsor said' : 'sponsors said') + ' yes and ' + (waiting === 1 ? "hasn't" : "haven't") + ' paid yet. They show up here once they pay.</p>' : '');
    box.innerHTML =
      '<div class="co-sum">' +
        '<div class="done"><b>' + done.length + '</b><span>Posted</span></div>' +
        '<div class="up"><b>' + up.length + '</b><span>Coming up</span></div>' +
        '<div class="need"><b>' + need.length + '</b><span>Need a day</span></div>' +
      '</div>' +
      '<div class="co-view" role="group" aria-label="Show as">' +
        '<button type="button" data-coview="cal" aria-pressed="' + cal + '"' + (cal ? ' class="on"' : '') + '>Calendar</button>' +
        '<button type="button" data-coview="list" aria-pressed="' + !cal + '"' + (cal ? '' : ' class="on"') + '>List</button></div>' +
      (cal ? coCalendar(list, need, waitP, ed) :
      '<h2 class="co-h">Coming up</h2>' +
      '<p class="co-rules">Thursday is for Championship, Tuesday and Saturday for MVP. Tue and Thu at 9 AM, Sat at 8 AM.</p>' +
      '<ul class="co-list">' + (h || '<li class="co-row open"><div class="co-who">Nothing planned yet.</div></li>') + '</ul>' +
      '<h2 class="co-h">Needs a day <small>paid MVP and Championship with nothing set</small></h2>' +
      '<ul class="co-list">' + (need.map(function (s) { return row(s, 'need'); }).join('') || '<li class="co-row open"><div class="co-who">Everyone paid has a day.</div></li>') + '</ul>' +
      waitP +
      '<h2 class="co-h">Posted <small>newest first</small></h2>' +
      '<ul class="co-list">' + (done.map(function (s) { return row(s, 'done'); }).join('') || '<li class="co-row open"><div class="co-who">None yet.</div></li>') + '</ul>' +
      '<h2 class="co-h">Group thank-you <small>All-Star and Gameday</small></h2>' +
      '<div class="co-group"><p>No callout of their own. They go in next year\'s Thanksgiving post, and their logo is on the website now.</p>' + (group.join(' · ') || 'None paid yet.') + '</div>');
    $$('#spCallouts [data-coview]').forEach(function (b) {
      b.addEventListener('click', function () { S.coView = b.dataset.coview; S.coDay = ''; S.coOpen = 0; renderCallouts(); });
    });
    if (cal) wireCoCal(box, list, ed);
    else if (ed) wireCallouts(box, list);
  }
  function wireCallouts(box, list) {
    $$('#spCallouts .co-row[data-corow]').forEach(function (li) {
      var toggle = function (e) {
        if (e.target.closest('.co-edit')) return;
        var r = Number(li.dataset.corow);
        S.coOpen = S.coOpen === r ? 0 : r;
        renderCallouts();
        var again = $('#spCallouts .co-row[data-corow="' + r + '"] .co-edit input');
        if (again) again.focus();
      };
      li.addEventListener('click', toggle);
      li.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === li) { e.preventDefault(); toggle(e); } });
      var edit = li.querySelector('.co-edit');
      if (!edit) return;
      var s = sponsorAt(li.dataset.corow), kind = li.dataset.cokind;
      var inp = edit.querySelector('input[type=date]'), cb = edit.querySelector('input[type=checkbox]'), msg = edit.querySelector('.rc-msg');
      var all = function (on) { [].slice.call(edit.querySelectorAll('button,input')).forEach(function (y) { y.disabled = !on; }); };
      var send = function (body, after) {
        all(false); msg.textContent = 'Saving…';
        A().apiPost(Object.assign({ row: s.row, company: s.company }, body)).then(function (res) {
          if (!res || !res.ok) { msg.textContent = (res && res.error) || 'That did not save.'; all(true); return; }
          if (after) return after();
          S.coOpen = 0; load();
        }).catch(function () { msg.textContent = 'Could not reach the backend. Nothing was saved.'; all(true); });
      };
      [].slice.call(edit.querySelectorAll('button[data-co]')).forEach(function (b) {
        b.addEventListener('click', function () {
          var a = b.dataset.co, v = inp ? inp.value : '';
          if ((a === 'save' || a === 'savedone') && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { msg.textContent = 'Pick a day.'; return; }
          if (a === 'save') send({ action: 'sponsorFbPlan', day: v, scheduled: !!(cb && cb.checked) });
          else if (a === 'clear') send({ action: 'sponsorFbPlan', day: '', scheduled: false });
          else if (a === 'posted') send({ action: 'sponsorFbCallout', day: v && v <= todayDay() ? v : todayDay() });
          else if (a === 'savedone') send({ action: 'sponsorFbCallout', day: v });
          else if (a === 'undone') send({ action: 'sponsorFbCallout', day: '' });
        });
      });
      ['click', 'keydown'].forEach(function (ev) { edit.addEventListener(ev, function (e2) { e2.stopPropagation(); }); });
    });
  }
  // Tap the flag: pick the day it went out (today to start), Save; Not done takes it off.
  function wireFb(root) {
    $$(root + ' .sp-fb[data-fb]').forEach(function (b) {
      b.addEventListener('keydown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var host = b.closest('.season-card'), s = sponsorAt(b.dataset.fb);
        if (!host || !s) return;
        var had = host.querySelector('.sp-fb-pick');
        if (had) { had.parentNode.removeChild(had); return; }
        var esc = A().esc;
        host.querySelector('.info').insertAdjacentHTML('beforeend',
          '<div class="sp-fb-pick" role="group" aria-label="Facebook callout">' +
            '<label>Callout went out <input type="date" max="' + todayDay() + '" value="' + esc(s.fbCallout || todayDay()) + '"></label>' +
            '<button type="button" class="btn small primary" data-fb-save>Save</button>' +
            (s.fbCallout ? '<button type="button" class="btn small" data-fb-clear>Not done</button>' : '') +
            '<div class="rc-msg" role="status"></div></div>');
        var pick = host.querySelector('.sp-fb-pick'), msg = pick.querySelector('.rc-msg');
        var all = function (on) { [].slice.call(pick.querySelectorAll('button,input')).forEach(function (y) { y.disabled = !on; }); };
        ['click', 'keydown'].forEach(function (ev) { pick.addEventListener(ev, function (e2) { e2.stopPropagation(); }); });
        var go = function (day) {
          all(false); msg.textContent = 'Saving…';
          A().apiPost({ action: 'sponsorFbCallout', row: s.row, company: s.company, day: day }).then(function (res) {
            if (!res || !res.ok) { msg.textContent = (res && res.error) || 'That did not save.'; all(true); return; }
            load();
          }).catch(function () { msg.textContent = 'Could not reach the backend. Nothing was saved.'; all(true); });
        };
        pick.querySelector('[data-fb-save]').addEventListener('click', function () {
          var v = pick.querySelector('input').value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { msg.textContent = 'Pick the day it went out.'; return; }
          go(v);
        });
        var cl = pick.querySelector('[data-fb-clear]');
        if (cl) cl.addEventListener('click', function () { go(''); });
      });
    });
  }

  // A first tap asks, a second does it. Never sends anything to a sponsor.
  function armed(btn, ask) {
    if (btn.dataset.armed) return true;
    btn.dataset.armed = '1'; btn.dataset.was = btn.textContent; btn.textContent = ask || 'Tap again to confirm';
    clearTimeout(btn._t); btn._t = setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = btn.dataset.was; } }, 6000);
    return false;
  }
  // Read the receipts list fresh, then redraw everything that shows it.
  function refreshReceipts() {
    return A().apiPost({ action: 'receiptList' }).then(function (res) {
      if (!res || !res.ok) return;
      A().keep('receiptList', res);
      S.receipts = res; renderReceipts(); render();
      if (S.current) renderSteps(S.current);
    });
  }

  function matches(s) {
    if (!FILTERS[S.filter]) S.filter = 'signed';
    // The main list is the five sections; the Show list is for Teams only.
    // A search looks at everyone on the sheet.
    if (S.mode === 'teams') { if (!FILTERS[S.filter](s)) return false; }
    else if (!S.search && !stageOf(s)) return false;
    if (S.owner && s.owner !== S.owner) return false;
    if (S.area && s.area !== S.area) return false;
    if (S.search) {
      var q = S.search.toLowerCase();
      if ([s.company, s.contact, s.owner, s.contacted, s.team, s.notes].join(' ').toLowerCase().indexOf(q) < 0) return false;
    }
    return true;
  }

  // ---------- load ----------

  // Speed: the sheet takes a few seconds to read, so the tab first draws
  // last time's copy kept on this device (A().kept), then the fresh read
  // replaces it. The side boxes (receipts, follow-ups, packets, logos...) are
  // read at the same time as the sheet, not after it, and each draws once
  // the sponsor list is there.
  function useBook(res) {
    S.book = res;
    S.me = res.me || '';
    S.former = res.former || [];
    $('#spStatus').textContent = '';
    render();
    renderAddBox();
  }
  function side(body, fn) {
    var early = S.early && A().kept(body.action);
    if (early && S.book) { try { fn(early); } catch (e) { } }
    return Promise.all([A().apiPost(body), S.bookReady]).then(function (out) {
      var res = out[0];
      A().keep(body.action, res);
      if (S.book) return fn(res);
    });
  }

  // fresh: Refresh was pressed, so read the sheet itself, not the quick copy.
  function load(fresh) {
    if (S.loading) return S.loading;
    var done, early = !S.book && A().kept('sponsorBook');
    S.bookReady = new Promise(function (r) { done = r; });
    if (early) { S.early = true; useBook(early); }
    else $('#spStatus').textContent = 'Reading the sponsorship sheet…';
    S.loading = A().apiPost(fresh ? { action: 'sponsorBook', fresh: true } : { action: 'sponsorBook' }).then(function (res) {
      if (!res.ok) {
        var msg = String(res.error || '');
        // The backend hasn't got this version yet (Apps Script still on the old code).
        if (/unknown action/i.test(msg)) msg = 'One setup step left: the Apps Script needs the new Code.gs and Season.gs and a new version deployed (steps in docs/sponsors-tab.md).';
        throw A().backendError(msg || 'Could not read the sponsorship sheet.');
      }
      A().keep('sponsorBook', res);
      S.early = false;
      useBook(res);
      if (SENT_BACK) markSentBack();
    }).catch(function (err) {
      A().noteProblem('Sponsorship sheet did not load', err);
      $('#spStatus').textContent = A().sendErrorText(err, "Can't reach the sponsorship sheet. Check your signal, then tap Refresh.");
    }).finally(function () { S.loading = null; done(); });
    loadHistory();
    loadReceipts();
    loadNudges();
    loadOutreach(); loadFollowups();
    loadWelcome();
    loadPackets();
    loadUpgrades();
    loadLogos(fresh);
    loadWebsite(false);
    loadTeams();
    return S.loading;
  }

  // This season's committed total next to last season's. Totals only; the
  // backend also keeps today's total so next year has real dates to compare.
  // If the backend doesn't have it yet, the strip just stays hidden.
  function loadHistory() {
    side({ action: 'sponsorHistory' }, function (res) {
      if (!res || !res.ok) return;
      S.history = res;
      renderYoY();
    }).catch(function () { /* the strip stays hidden */ });
  }

  // ---------- receipts ----------
  // Rows marked paid with an email get a donation receipt, sent only when a
  // board member taps Send. Online and check donors get the same receipt.

  function loadReceipts() {
    side({ action: 'receiptList' }, function (res) {
      if (!res || !res.ok) return;
      S.receipts = res;
      renderReceipts();
      render();
      if (S.current) renderSteps(S.current);
      if (S.packets) renderPackets();
    }).catch(function () { /* the box stays hidden */ });
  }

  // Receipts & packets: one row per paid sponsor with two lines, Receipt
  // and Packet, each Yes or No. Send shows only where it's still No, next to
  // "Mark as sent" for one done outside the app. Rows with both done fold
  // into Done, with nothing to send again up front. (Nate, Nov 22)
  function renderReceipts() {
    var box = $('#spReceipts'), esc = A().esc, R = S.receipts;
    renderQuick();
    if (!R) { box.classList.add('hidden'); return; }
    if (!R.items.length && !(R.copies || []).length) { box.classList.add('hidden'); return; }
    var set = R.settings || {};
    var notes = [];
    if (set.missing && set.missing.length) notes.push('Still needed before receipts can go out: ' + setupWords(set.missing) + '.');
    else if (!set.live) notes.push('Test mode: receipts go to the test address, not the sponsor.');
    if (!set.sender) notes.push('The league email address is not set up yet, so nothing can go to a sponsor.');
    var can = canEdit();
    var withSteps = R.items.map(function (i) { return { i: i, st: stepsOf(sponsorAt(i.row), i) }; });
    var todo = withSteps.filter(function (x) { return !x.st.receipt.done || !x.st.packet.done; });
    var done = withSteps.filter(function (x) { return x.st.receipt.done && x.st.packet.done; });
    var line = function (q, x, btns) {
      var cls = x.done ? (x.back === false || (q === 'Packet' && !x.back) ? 'wait' : 'ok') : 'no';
      return '<div class="rc-line ' + cls + '"><span class="rc-q">' + q + '</span>' +
        '<b class="rc-a"><span aria-hidden="true">' + (cls === 'ok' ? '✓ ' : cls === 'wait' ? '– ' : '✗ ') + '</span>' + esc(x.label) + '</b>' +
        (btns ? '<span class="rc-acts">' + btns + '</span>' : '') + '</div>';
    };
    var row = function (x, isDone) {
      var i = x.i, st = x.st, rb = '', pb = '', tuck = [];
      if (can && st.receipt.can === 'send') rb = '<button class="btn small primary" data-rc="preview" type="button">Send receipt</button>' +
        '<button class="btn small" data-rc="rcmark" type="button">Mark as sent</button>';
      if (can && st.packet.can === 'send') pb = '<button class="btn small primary" data-rc="thanks" type="button">Send packet</button>' +
        '<button class="btn small" data-rc="pkmark" type="button">Mark as sent</button>';
      // The rarely needed ones, small and out of the way.
      if (i.status === 'sent') tuck.push('<button class="linkish" data-rc="preview" type="button">View receipt</button>');
      if (can && st.receipt.can === 'send') tuck.push('<button class="linkish" data-rc="rcnone" type="button">No receipt needed</button>');
      if (can && i.status === 'skip') tuck.push('<button class="linkish" data-rc="undo" type="button">Undo receipt</button>');
      if (can && i.thankedElsewhere) tuck.push('<button class="linkish" data-rc="pkundo" type="button">Undo packet</button>');
      return '<li class="rc-item rc-two" data-key="' + esc(i.key) + '">' +
        '<div class="rc-who"><b>' + esc(i.company) + '</b><span>' + esc(i.amount) + ' · ' + esc(i.email) + '</span></div>' +
        '<div class="rc-lines">' + line('Receipt', st.receipt, rb) + line('Packet', st.packet, pb) + '</div>' +
        (tuck.length && (isDone || can) ? '<div class="rc-tuck">' + tuck.join('<span class="sep"> · </span>') + '</div>' : '') +
        '<div class="rc-msg" role="status"></div><div class="rc-preview hidden"></div></li>';
    };
    box.innerHTML = '<details class="rc-box"' + (S.rcOpen ? ' open' : '') + '>' +
      '<summary class="rc-h">' + (todo.length ? 'Receipts &amp; packets to send ' + countBadge(todo.length) : 'Receipts &amp; packets: all done') + '</summary>' +
      (notes.length ? '<p class="hint rc-note">' + esc(notes.join(' ')) + '</p>' : '') +
      (todo.length ? '<ul class="rc-list">' + todo.map(function (x) { return row(x, false); }).join('') + '</ul>' : '<p class="hint">Every paid sponsor has their receipt and packet.</p>') +
      (done.length ? '<details class="rc-more"><summary>Done (' + done.length + ')</summary><ul class="rc-list">' +
        done.map(function (x) { return row(x, true); }).join('') + '</ul>' + copiesHtml(R.copies || []) + '</details>'
        : copiesHtml(R.copies || [])) +
      '</details>';
    keepOpen(box, 'rcOpen');
    box.classList.remove('hidden');
    applyMode();
  }

  // Every receipt that went out, newest first: a kept copy of the email as
  // sent, with who it was for, when, how much, the level, where it went and
  // who sent it. Test sends are marked.
  function copiesHtml(list) {
    if (!list.length) return '';
    var esc = A().esc;
    var when = function (at) { var d = fmtDay(String(at).slice(0, 10)); var t = String(at).slice(11, 16); return t ? d + ', ' + t : d; };
    return '<details class="rc-more rc-copies"><summary>Copies of receipts sent (' + list.length + ')</summary><ul class="rc-list">' +
      list.map(function (c) {
        return '<li class="rc-item" data-copy="' + esc(c.id) + '">' +
          '<div class="rc-who"><b>' + esc(c.company) + '</b>' +
          '<span>' + [when(c.at), c.amount, c.level].filter(Boolean).map(esc).join(' · ') + '</span>' +
          '<span>' + esc('To ' + (c.test ? 'the test address' : c.to)) + (c.by ? esc(' · sent by ' + c.by) : '') + '</span>' +
          (c.test ? '<span class="rc-path">Test send</span>' : '') + '</div>' +
          '<div class="rc-acts"><button class="btn small" data-rc="copy" type="button">Open copy</button></div>' +
          '<div class="rc-msg" role="status"></div><div class="rc-preview hidden"></div></li>';
      }).join('') + '</ul></details>';
  }

  // A kept copy in the same pane as the preview, to read or print. No Send.
  function showCopy(pv, id, msg) {
    msg.textContent = 'Opening the copy…';
    return A().apiPost({ action: 'receiptCopyGet', id: id }).then(function (res) {
      msg.textContent = res.ok ? '' : (res.error || 'Could not open that copy.');
      if (res.ok) framePane(pv, res.subject, res.html, '');
    }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
  }

  // The pane: subject, Print / Save as PDF, Close, then the email in a frame
  // that runs no scripts. extra: buttons that go before Print.
  function framePane(pv, subject, html, extra, note) {
    var esc = A().esc;
    pv.innerHTML = '<div class="rc-pv-top"><b>' + esc(subject) + '</b>' +
      '<span class="rc-pv-acts">' + (extra || '') +
      '<button class="btn small" type="button" data-pv="print">Print / Save as PDF</button>' +
      '<button class="btn small" type="button" data-pv="close">Close</button></span></div>' +
      (note || '') + '<div class="rc-pv-msg status" role="status"></div>';
    // No scripts run inside the receipt; same origin only so this page can
    // print it. A link in it (the sponsor packet) opens in its own tab, where
    // the page can run: opened inside this frame it would sit on "Loading".
    var f = document.createElement('iframe');
    f.className = 'rc-frame'; f.title = 'Receipt';
    f.setAttribute('sandbox', 'allow-same-origin allow-modals allow-popups allow-popups-to-escape-sandbox');
    var doc = String(html), base = '<base target="_blank">';
    f.srcdoc = /<head[^>]*>/i.test(doc) ? doc.replace(/<head[^>]*>/i, function (h) { return h + base; }) : base + doc;
    pv.appendChild(f); pv.classList.remove('hidden');
    var said = pv.querySelector('.rc-pv-msg');
    pv.querySelector('[data-pv="print"]').addEventListener('click', function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { said.textContent = 'This browser would not print it. Try Send, then print the PDF in the email.'; } });
    pv.querySelector('[data-pv="close"]').addEventListener('click', function () { pv.classList.add('hidden'); pv.innerHTML = ''; });
    if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
    return said;
  }

  // One receipt, as the sponsor will get it, in a preview pane. With send on,
  // the pane has its own Send button: a first tap asks, the second sends.
  // Nothing goes out unless that button is tapped.
  function showReceipt(pv, key, msg, opts) {
    var esc = A().esc;
    msg.textContent = 'Building the preview…';
    return A().apiPost({ action: 'receiptPreview', key: key }).then(function (res) {
      msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
      if (!res.ok) return false;
      var set = (S.receipts && S.receipts.settings) || {};
      var item = ((S.receipts && S.receipts.items) || []).filter(function (i) { return i.key === key; })[0] || {};
      var canSend = !!(opts && opts.send) && !res.sent && item.status === 'ready';
      var to = res.live ? (item.email || res.to) : 'the test address (test mode)';
      var said = framePane(pv, res.subject, res.html,
        canSend ? '<button class="btn small primary" type="button" data-pv="send">Send</button>' : '',
        canSend ? '<p class="hint rc-pv-to">Goes to ' + esc(to) + (set.via === 'mine' ? ' under the league name (replies go to the league address)' : ' from the league address') + ', only when you tap Send.</p>' +
          (res.live ? (res.ccFixed
            ? '<p class="hint rc-pv-cc">CC: ' + esc(res.cc || 'nobody') + ' (from the sheet’s CC column)</p>'
            : '<label class="rc-pv-cc">CC <input type="email" multiple autocomplete="off" placeholder="Optional, e.g. the owner" value="' + esc(res.cc || '') + '"></label>')
            : '<p class="hint rc-pv-cc">CC is left off test receipts.</p>') : '');
      var sendBtn = pv.querySelector('[data-pv="send"]');
      if (sendBtn) sendBtn.addEventListener('click', function () {
        if (!sendBtn.dataset.armed) {
          sendBtn.dataset.armed = '1';
          var ccNow = pv.querySelector('.rc-pv-cc input'), ccv = ccNow ? ccNow.value.trim() : (res.ccFixed ? res.cc : '');
          sendBtn.textContent = set.live ? 'Tap again to send to ' + item.email + (ccv ? ' + CC' : '') : 'Tap again to send a test';
          setTimeout(function () { if (sendBtn.isConnected && !sendBtn.disabled) { delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; } }, 6000);
          return;
        }
        sendBtn.disabled = true; said.textContent = 'Sending…';
        var ccBox = pv.querySelector('.rc-pv-cc input'), post = { action: 'receiptSend', key: key };
        if (ccBox) post.cc = ccBox.value.trim();
        A().apiPost(post).then(function (r) {
          if (!r.ok) { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; said.textContent = r.error || 'That did not go through.'; return; }
          said.innerHTML = '<span class="sp-done">✓ ' + esc(r.message || 'Sent.') + '</span>';
          if (r.status === 'sent') sendBtn.remove();
          else { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; }
          loadReceipts();
        }).catch(function () { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; said.textContent = 'Could not reach the backend. Nothing was sent. Try again.'; });
      });
      if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
      return true;
    }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; return false; });
  }

  // The thank-you with the packet link and no receipt, for a receipt that went
  // out another way. Preview, then Send twice; only their own address in To.
  function showThanks(pv, key, msg) {
    var esc = A().esc;
    msg.textContent = 'Building the preview…';
    return A().apiPost({ action: 'receiptThanksPreview', key: key }).then(function (res) {
      msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
      if (!res.ok) return false;
      var item = ((S.receipts && S.receipts.items) || []).filter(function (i) { return i.key === key; })[0] || {};
      var can = canEdit() && !res.thanked && res.sendOn;
      var to = res.live ? (item.email || res.to) : 'the test address (test mode)';
      var said = framePane(pv, res.subject, res.html,
        can ? '<button class="btn small primary" type="button" data-pv="send">Send</button>' : '',
        can ? '<p class="hint rc-pv-to">Goes to ' + esc(to) + ' only, no CC, when you tap Send. No receipt in it.</p>'
            : (!res.sendOn && !res.thanked ? '<p class="hint rc-pv-to">Preview only. Sending turns on once the new sponsor link is live.</p>' : ''));
      var sendBtn = pv.querySelector('[data-pv="send"]');
      if (sendBtn) sendBtn.addEventListener('click', function () {
        if (!sendBtn.dataset.armed) {
          sendBtn.dataset.armed = '1';
          sendBtn.textContent = res.live ? 'Tap again to send to ' + item.email : 'Tap again to send a test';
          setTimeout(function () { if (sendBtn.isConnected && !sendBtn.disabled) { delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; } }, 6000);
          return;
        }
        sendBtn.disabled = true; said.textContent = 'Sending…';
        A().apiPost({ action: 'receiptThanksSend', key: key }).then(function (r) {
          if (!r.ok) { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; said.textContent = r.error || 'That did not go through.'; return; }
          said.innerHTML = '<span class="sp-done">✓ ' + esc(r.message || 'Sent.') + '</span>';
          if (r.live) sendBtn.remove(); else { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; }
          loadReceipts();
        }).catch(function () { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; said.textContent = 'Could not reach the backend. It may not have gone. Refresh before trying again.'; });
      });
      if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
      return true;
    }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; return false; });
  }

  // Right after Mark paid: that sponsor's receipt opens in the sponsor sheet,
  // ready to check and Send. Nothing is sent from here on its own.
  function receiptAfterPaid(row) {
    var pv = $('#spReceipt');
    doneNote('Paid. Opening the receipt…');
    return A().apiPost({ action: 'receiptList' }).then(function (res) {
      if (!res || !res.ok) { doneNote('Paid. The receipt is under Receipts to send.'); return; }
      S.receipts = res; renderReceipts(); render();
      if (!S.current || S.current.row !== row) return;
      var mine = res.items.filter(function (i) { return i.row === row; });
      var ready = mine.filter(function (i) { return i.status === 'ready'; })[0];
      if (!ready) {
        doneNote(mine.length ? 'Paid. Its receipt was already sent or marked done.'
          : 'Paid. No receipt yet: the row needs an email and an amount over $0.');
        return;
      }
      return showReceipt(pv, ready.key, $('#spEditStatus'), { send: true }).then(function (shown) {
        if (shown) doneNote('Paid. Check the receipt below, then tap Send.');
      });
    }).catch(function () { doneNote('Paid. The receipt is under Receipts to send.'); });
  }

  function receiptAct(btn) {
    var li = btn.closest('.rc-item'), key = li.dataset.key, how = btn.dataset.rc, msg = li.querySelector('.rc-msg');
    var item = S.receipts.items.filter(function (i) { return i.key === key; })[0];
    // Send lives in the preview, so every email is seen before it goes.
    if (how === 'copy') return showCopy(rowPreview(li), li.dataset.copy, msg);
    if (how === 'preview') return showReceipt(rowPreview(li), key, msg, { send: canEdit() && item && item.status === 'ready' });
    if (how === 'thanks') return showThanks(rowPreview(li), key, msg);
    var ask = { rcmark: 'Tap again: receipt already sent', rcnone: 'Tap again: no receipt needed', pkmark: 'Tap again: packet already sent',
      undo: 'Tap again to undo', pkundo: 'Tap again to undo' }[how];
    if (!ask) return;
    if (!armed(btn, ask)) return;
    markStep(how, key, msg);
  }
  // Mark as sent (or not needed, or undo) for a receipt or a packet. Changes
  // what the app shows only; nothing goes to the sponsor.
  function markStep(how, key, msg) {
    var body = how === 'pkmark' ? { action: 'receiptThanksMark', key: key }
      : how === 'pkundo' ? { action: 'receiptThanksMark', key: key, undo: true }
      : { action: 'receiptMark', key: key, how: how === 'undo' ? 'undo' : 'skip' };
    if (how === 'rcmark') body.elsewhere = true;
    msg.textContent = 'Saving…';
    return A().apiPost(body).then(function (res) {
      if (!res.ok) { msg.textContent = res.error || 'That did not go through.'; return; }
      msg.innerHTML = '<span class="sp-done">✓ ' + A().esc(res.message || 'Saved.') + '</span>';
      return refreshReceipts();
    }).catch(function () { msg.textContent = 'Could not reach the backend. Nothing changed. Try again.'; });
  }

  // ---------- follow-ups ----------
  // Contacted, unpaid sponsors who haven't said no get a short follow-up at a
  // few set dates. Each one waits here for Preview and a tap on Send.

  function fmtDay(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    return m ? ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2]) - 1] + ' ' + Number(m[3]) : d;
  }

  function loadNudges() {
    side({ action: 'nudgeList' }, function (res) {
      if (!res || !res.ok) return;
      S.nudges = res;
      renderNudges();
    }).catch(function () { /* the box stays hidden */ });
  }

  // Plain words for the settings a card says are missing.
  var SETUP_WORDS = { RECEIPT_ORG_ADDRESS: 'the league’s mailing address',
    'mailing address': 'the league’s mailing address', EIN: 'the league’s tax ID', 'who issues it': 'who signs the receipts' };
  function setupWords(list) { return list.map(function (k) { return SETUP_WORDS[k] || k; }).join(', '); }

  function countBadge(n) { return '<span class="rc-badge" aria-label="' + n + ' ready">' + n + '</span>'; }
  // A box stays open or closed across refreshes, the way the person left it.
  function keepOpen(box, key) {
    var dt = box.querySelector('details.rc-box');
    if (dt) dt.addEventListener('toggle', function () { S[key] = dt.open; });
  }
  // A preview opens right under its own sponsor's row; any other one closes.
  function rowPreview(li) {
    var pv = li.querySelector('.rc-preview');
    document.querySelectorAll('.rc-item .rc-preview, .sp-card-rc .rc-preview').forEach(function (p) {
      if (p !== pv) { p.classList.add('hidden'); p.innerHTML = ''; }
    });
    pv.innerHTML = '';
    return pv;
  }

  function renderNudges() {
    var box = $('#spNudges'), esc = A().esc, N = S.nudges;
    // The follow-up rounds sit under Outreach > Follow-ups (Nate, Dec 16: no More tab).
    if (!N || !N.rounds || !N.rounds.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      applyMode();
      return;
    }
    var ready = N.items.filter(function (i) { return i.status === 'ready'; });
    var done = N.items.filter(function (i) { return i.status !== 'ready'; });
    var set = N.settings || {}, notes = [];
    if (set.missing && set.missing.length) notes.push('Still needed before these can go out: ' + setupWords(set.missing) + '.');
    else if (!set.live) notes.push('Test mode: follow-ups go to the test address, not the sponsor.');
    if (!set.sender) notes.push('The league email address is not connected yet, so nothing can go to a sponsor.');
    var on = !!(N.current && N.started), can = canEdit();
    var head = !N.current ? 'Follow-ups: off. First round ' + esc(fmtDay(N.next && N.next.date))
      : !on ? 'Follow-ups: off · ' + esc(N.current.label)
      : (ready.length ? 'Follow-ups to send ' + countBadge(ready.length) : 'Follow-ups: all caught up') + ' · ' + esc(N.current.label);
    var count = N.items.length + ' contacted sponsor' + (N.items.length === 1 ? ' is' : 's are') + ' on the list right now.';
    var body = function () { return !N.current
      ? '<p class="hint">' + count + ' Follow-ups stay off until someone starts a round here. Even then, each one waits for Preview and Send.</p>'
      : !on
        ? '<p class="hint">' + count + ' Nothing goes out unless someone starts this round. Even then, each one waits for Preview and Send.</p>' +
          (can ? '<div class="rc-acts"><button class="btn small" data-nd="start" type="button">Start this round</button></div>' : '') +
          '<div class="rc-msg nd-msg" role="status"></div>'
        : '<ul class="rc-list">' + ready.map(row).join('') + '</ul>' +
          (can ? '<div class="rc-acts nd-off"><button class="btn small" data-nd="stop" type="button">Turn this round off</button></div>' : '') +
          '<div class="rc-msg nd-msg" role="status"></div>'; };
    var row = function (i) {
      var acts = i.status === 'ready'
        ? '<button class="btn small primary" data-nd="preview" type="button">Preview and send</button>' +
          '<button class="btn small" data-nd="skip" type="button">Skip</button>'
        : '<span class="rc-state">' + (i.status === 'sent' ? 'Sent' : 'Skipped') + (i.at ? ' ' + esc(i.at) : '') + '</span>' +
          (i.status === 'sent' ? '' : '<button class="btn small" data-nd="undo" type="button">Undo</button>');
      return '<li class="rc-item" data-key="' + esc(i.key) + '"><div class="rc-who"><b>' + esc(i.company) + '</b><span>' + esc(i.email) + '</span></div>' +
        '<div class="rc-acts">' + acts + '</div><div class="rc-msg" role="status"></div><div class="rc-preview hidden"></div></li>';
    };
    box.innerHTML = '<details class="rc-box"' + (S.ndOpen ? ' open' : '') + '><summary class="rc-h">' + head + '</summary>' +
      (notes.length ? '<p class="hint rc-note">' + esc(notes.join(' ')) + '</p>' : '') + body() +
      (done.length ? '<details class="rc-more"><summary>Sent or skipped this round (' + done.length + ')</summary><ul class="rc-list">' + done.map(row).join('') + '</ul></details>' : '') +
      '<details class="rc-more"><summary>Schedule</summary><ul class="rc-list">' + N.rounds.map(function (r) {
        return '<li class="rc-item" data-round="' + esc(r.date) + '"><div class="rc-who"><b>' + esc(fmtDay(r.date)) + '</b><span>' + esc(r.label) + '</span></div>' +
          '<div class="rc-acts"><button class="btn small" data-nd="sample" type="button">Preview</button></div><div class="rc-msg" role="status"></div><div class="rc-preview hidden"></div></li>';
      }).join('') + '</ul></details></details>';
    keepOpen(box, 'ndOpen');
    box.classList.remove('hidden');
    applyMode();
  }

  // Who is signed in here, for the personal version and their own email.
  function signedIn() {
    try { var u = firebase.auth().currentUser; return u ? { email: u.email || '', name: u.displayName || '' } : {}; } catch (e) { return {}; }
  }
  function gmailLink(from, to, subject, text) {
    var e = encodeURIComponent;
    return 'https://mail.google.com/mail/?' + (from ? 'authuser=' + e(from) + '&' : '') + 'view=cm&fs=1&to=' + e(to || '') + '&su=' + e(subject) + '&body=' + e(text);
  }
  function mailtoLink(to, subject, text) {
    var e = encodeURIComponent;
    return 'mailto:' + e(to || '').replace(/%40/g, '@') + '?subject=' + e(subject) + '&body=' + e(text);
  }

  // The follow-up as two editable versions: the league's, sent from the
  // league address on Send, or a personal one the board member sends from
  // their own email. Nothing goes out from here without a tap.
  function showNudgePreview(res, li, q) {
    var esc = A().esc, pv = rowPreview(li), me = signedIn();
    var item = li.dataset.key ? S.nudges.items.filter(function (i) { return i.key === li.dataset.key; })[0] : null;
    var canSend = !!(item && item.status === 'ready' && S.nudges.started);
    var kept = {}, voice = res.voice || 'league';
    kept[voice] = { subject: res.subject, text: res.text, to: res.to, live: res.live };
    pv.innerHTML = '<div class="rc-pv-top"><b>' + esc(res.round || 'Follow-up') + '</b><button class="btn small" type="button" data-pv="close">Close</button></div>' +
      '<div class="nd-voice" role="group" aria-label="Which version">' +
        '<button class="btn small" type="button" data-voice="league">League version<span>from info@</span></button>' +
        '<button class="btn small" type="button" data-voice="personal">Personal<span>from your email</span></button></div>' +
      '<label class="nd-field">Subject<input type="text" class="nd-subject" maxlength="200"></label>' +
      '<label class="nd-field">Message<textarea class="nd-text" rows="12" maxlength="6000"></textarea></label>' +
      '<p class="hint rc-pv-to nd-to"></p><div class="rc-pv-acts nd-acts"></div><div class="rc-pv-msg status" role="status"></div>';
    var sub = pv.querySelector('.nd-subject'), txt = pv.querySelector('.nd-text'), to = pv.querySelector('.nd-to'),
      acts = pv.querySelector('.nd-acts'), said = pv.querySelector('.rc-pv-msg');
    var save = function () { if (kept[voice]) { kept[voice].subject = sub.value; kept[voice].text = txt.value; } };
    var draw = function () {
      var k = kept[voice], live = !!k.live;
      pv.querySelectorAll('[data-voice]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.voice === voice)); b.classList.toggle('primary', b.dataset.voice === voice); });
      sub.value = k.subject; txt.value = k.text; said.textContent = '';
      var where = !item ? '' : live ? esc(item.email) : 'the test address (test mode)';
      if (voice === 'league') {
        to.innerHTML = item ? 'Goes to ' + where + ' from the league address, with the league logo on top, only when you tap Send.' : 'A sample. The league version goes from the league address.';
        acts.innerHTML = canSend ? '<button class="btn small primary" type="button" data-pv="send">Send from info@</button>' : '';
      } else {
        to.innerHTML = item ? 'Opens in your own email, addressed to ' + where + ', so it comes from you. Send it there, then tap I sent it.' : 'A sample. The personal version is sent from the board member’s own email.';
        acts.innerHTML = canSend ? '<a class="btn small primary" target="_blank" rel="noopener" data-pv="gmail" href="#">Open in Gmail</a>' +
          '<a class="btn small" data-pv="mailto" href="#">Other mail app</a>' +
          '<button class="btn small" type="button" data-pv="mine">I sent it</button>' : '';
      }
    };
    var pick = function (v) {
      save();
      if (v === voice) return;
      if (kept[v]) { voice = v; return draw(); }
      said.textContent = 'Loading that version…';
      A().apiPost(Object.assign({}, q, { voice: v, signName: me.name })).then(function (r) {
        if (!r.ok) { said.textContent = r.error || 'Could not load that version.'; return; }
        kept[v] = { subject: r.subject, text: r.text, to: r.to, live: r.live }; voice = v; draw();
      }).catch(function () { said.textContent = 'Could not reach the backend. Try again.'; });
    };
    pv.querySelectorAll('[data-voice]').forEach(function (b) { b.addEventListener('click', function () { pick(b.dataset.voice); }); });
    pv.querySelector('[data-pv="close"]').addEventListener('click', function () { pv.classList.add('hidden'); pv.innerHTML = ''; });
    acts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pv]'); if (!b) return;
      save();
      var k = kept[voice];
      if (!k.subject.trim() || !k.text.trim()) { e.preventDefault(); said.textContent = 'The email needs a subject and a message.'; return; }
      if (b.dataset.pv === 'gmail') { b.href = gmailLink(me.email, k.to, k.subject, k.text); return; }
      if (b.dataset.pv === 'mailto') { b.href = mailtoLink(k.to, k.subject, k.text); return; }
      if (!b.dataset.armed) {
        b.dataset.armed = '1';
        var was = b.textContent;
        b.textContent = b.dataset.pv === 'send' ? (k.live ? 'Tap again to send to ' + item.email : 'Tap again to send a test') : 'Tap again if you sent it';
        setTimeout(function () { if (b.isConnected && !b.disabled) { delete b.dataset.armed; b.textContent = was; } }, 6000);
        return;
      }
      b.disabled = true; said.textContent = b.dataset.pv === 'send' ? 'Sending…' : 'Saving…';
      var req = b.dataset.pv === 'send' ? { action: 'nudgeSend', key: item.key, subject: k.subject, text: k.text } : { action: 'nudgeMark', key: item.key, how: 'personal' };
      A().apiPost(req).then(function (r) {
        if (!r.ok) { b.disabled = false; delete b.dataset.armed; draw(); said.textContent = r.error || 'That did not go through.'; return; }
        said.innerHTML = '<span class="sp-done">✓ ' + esc(r.message || 'Done.') + '</span>';
        if (r.status === 'sent') { $('#spStatus').textContent = r.message || 'Saved.'; setTimeout(loadNudges, 1200); }
        else { b.disabled = false; delete b.dataset.armed; draw(); said.innerHTML = '<span class="sp-done">✓ ' + esc(r.message || 'Done.') + '</span>'; }
      }).catch(function () { b.disabled = false; delete b.dataset.armed; draw(); said.textContent = 'Could not reach the backend. Nothing was sent. Try again.'; });
    });
    draw();
    pv.classList.remove('hidden');
    if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
  }

  // Start or turn off this round. Starting asks once more on the button.
  function nudgeRound(btn, how) {
    var msg = $('#spNudges .nd-msg');
    if (how === 'start' && !btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.textContent = 'Tap again to start ' + S.nudges.current.label;
      setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Start this round'; } }, 6000);
      return;
    }
    btn.disabled = true;
    if (msg) msg.textContent = 'Saving…';
    A().apiPost({ action: 'nudgeRound', how: how, round: S.nudges.current.date }).then(function (res) {
      if (!res.ok) { btn.disabled = false; if (msg) msg.textContent = res.error || 'That did not go through.'; return; }
      $('#spStatus').textContent = res.message || 'Saved.';
      S.ndOpen = true;
      loadNudges();
    }).catch(function () { btn.disabled = false; if (msg) msg.textContent = 'Could not reach the backend. Try again.'; });
  }

  function nudgeAct(btn) {
    var how = btn.dataset.nd;
    if (how === 'start' || how === 'stop') return nudgeRound(btn, how);
    var li = btn.closest('.rc-item'), msg = li.querySelector('.rc-msg');
    if (how === 'preview' || how === 'sample') {
      msg.textContent = 'Building the preview…';
      var q = how === 'sample' ? { action: 'nudgePreview', round: li.dataset.round } : { action: 'nudgePreview', key: li.dataset.key };
      return A().apiPost(Object.assign({ voice: 'league', signName: signedIn().name }, q)).then(function (res) {
        msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
        if (res.ok) showNudgePreview(res, li, q);
      }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
    }
    if (how !== 'skip' && how !== 'undo') return;
    btn.disabled = true;
    msg.textContent = 'Saving…';
    A().apiPost({ action: 'nudgeMark', key: li.dataset.key, how: how }).then(function (res) {
      if (!res.ok) { btn.disabled = false; msg.textContent = res.error || 'That did not go through.'; return; }
      $('#spStatus').textContent = res.message || 'Saved.';
      loadNudges();
    }).catch(function () { btn.disabled = false; msg.textContent = 'Could not reach the backend. Try again.'; });
  }

  // ---------- the website ----------
  // A fresh look at the league's website payment notices (Crossbar's
  // "Donation received from" emails), each matched to the sheet. It says when
  // it looked, and names any sponsor-level payment that isn't on the sheet yet
  // or isn't marked paid there. Read only: it changes nothing.
  function loadWebsite(fresh) {
    var box = $('#spWeb');
    if (fresh) box.querySelector('.sp-web-msg') && (box.querySelector('.sp-web-msg').textContent = 'Checking the website…');
    side({ action: 'websiteCheck', fresh: !!fresh }, function (res) {
      if (!res || !res.ok) { if (fresh) webLine('Couldn’t check the website just now. Try again in a minute.'); return; }
      S.web = res; renderWebsite();
    }).catch(function () { if (fresh) webLine('Couldn’t reach the backend to check the website. Try again.'); });
  }
  function webLine(t) { var m = $('#spWeb .sp-web-msg'); if (m) m.textContent = t; }
  function renderWebsite() {
    var box = $('#spWeb'), esc = A().esc, R = S.web;
    if (!R) { box.classList.add('hidden'); return; }
    var at = R.checkedAt ? new Date(R.checkedAt) : null;
    var when = at ? at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    var since = R.since ? new Date(String(R.since).replace(/\//g, '-') + 'T12:00:00') : null;
    var sinceTxt = since && !isNaN(since) ? ' since ' + since.toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
    var pays = R.payments || [];
    var off = pays.filter(function (p) { return !p.company; });
    var unpaid = pays.filter(function (p) { return p.company && !p.paid; });
    var head = 'Website checked ' + when + ': ' + (pays.length
      ? pays.length + ' sponsor payment' + (pays.length > 1 ? 's' : '') + sinceTxt + (off.length || unpaid.length ? '.' : ', all on the sheet and marked paid.')
      : 'no sponsor payments' + sinceTxt + '.');
    var list = off.map(function (p) { return '<li><b>' + esc(p.donor) + '</b> paid ' + esc(p.amount) + ' on ' + esc(p.date) + ', not on the sheet yet</li>'; })
      .concat(unpaid.map(function (p) { return '<li><b>' + esc(p.company) + '</b> paid ' + esc(p.amount) + ' on ' + esc(p.date) + ', not marked paid on the sheet</li>'; }));
    box.innerHTML = '<p class="hint sp-web-msg' + (list.length ? ' warn' : '') + '">' + esc(head) + '</p>' +
      (list.length ? '<ul class="sp-web-list">' + list.join('') + '</ul>' : '') +
      '<button class="btn small" id="spWebCheck" type="button">Check now</button>';
    $('#spWebCheck').addEventListener('click', function () { this.disabled = true; loadWebsite(true); });
    box.classList.remove('hidden');
  }

  // ---------- info packets ----------
  // What sponsors sent on the info packet page, read live from its sheet.

  // Upgrades sponsors asked for on their own page. Each waits for the
  // difference to be paid (Record a payment), and only then counts.
  function loadUpgrades() {
    side({ action: 'sponsorUpgrades' }, function (res) {
      if (!res || !res.ok) return;
      S.upgrades = {};
      (res.upgrades || []).forEach(function (u) { S.upgrades[nameKey(u.company)] = u; });
      render();
    }).catch(function () { /* nothing waiting shows */ });
  }
  // Each sponsor's logo for its card, worked out by the backend: the one set
  // here with Upload logo, else the one they sent with their reply form, else
  // the league's Sponsor Logos folder match by name. Refresh reads Drive again.
  function loadLogos(fresh) {
    side(fresh ? { action: 'sponsorLogoList', fresh: true } : { action: 'sponsorLogoList' }, function (res) {
      if (!res || !res.ok || !res.logos) return;
      S.logos = res.logos;
      render();
    }).catch(function () { /* the cards show without logos */ });
  }
  function logoFor(s) {
    var img = s && S.logos ? S.logos[s.key] : null;
    return img && /^image\/(png|jpeg|gif|webp)$/.test(img.mime) && /^[A-Za-z0-9+\/=]+$/.test(img.base64) ? img : null;
  }

  // A paid sponsor's receipt, right on its card: Preview opens it there, and
  // Send (editors, ready ones only) still needs its own tap in the preview.
  function receiptItem(key) {
    return ((S.receipts && S.receipts.items) || []).filter(function (i) { return i.key === key; })[0] || null;
  }
  function cardReceipt(s) {
    if (!s || !s.paid || !S.receipts) return '';
    var it = (S.receipts.items || []).filter(function (i) { return i.row === s.row && i.status !== 'skip'; })[0];
    if (!it) return '';
    var esc = A().esc;
    var label = it.status === 'sent' ? 'Open receipt' : 'Preview receipt and packet';
    return '<div class="sp-card-rc">' +
      '<button class="btn small" type="button" data-card-rc="' + esc(it.key) + '">' + label + '</button>' +
      '<div class="rc-msg" role="status"></div></div>';
  }

  // A sponsor who needs a payment nudge: the reminder, right on its card.
  // Preview opens it there; Send still needs its own two taps. Never automatic.
  function cardPayNudge(s, kind) {
    var esc = A().esc;
    return '<div class="sp-card-rc sp-card-nudge">' +
      '<button class="btn small primary" type="button" data-card-nudge="' + esc(String(s.row)) + '" data-kind="' + (kind || 'pay') + '">' +
        (kind === 'packet' ? 'Packet reminder' : 'Payment reminder') + '</button>' +
      '<div class="rc-msg" role="status"></div></div>';
  }
  // The preview of a reminder, payment or packet; Send takes two taps.
  function showPayNudge(pv, row, msg, kind) {
    var esc = A().esc, pk = kind === 'packet';
    msg.textContent = 'Building the preview…';
    return A().apiPost({ action: pk ? 'packetNudgePreview' : 'payNudgePreview', row: row }).then(function (res) {
      msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
      if (!res.ok) return false;
      var to = res.live ? res.to : 'the test address (test mode)';
      var can = canEdit();
      var said = framePane(pv, res.subject, res.html,
        can ? '<button class="btn small primary" type="button" data-pv="send">Send</button>' : '',
        can ? '<p class="hint rc-pv-to">' + (res.due ? '' : 'Not due yet, so send it only if you want to reach out now. ') + 'Goes to ' + esc(to) + (res.via === 'mine' ? ' under the league name (replies go to the league address)' : ' from the league address') + ', only when you tap Send.</p>' : '');
      var sendBtn = pv.querySelector('[data-pv="send"]');
      var reset = function () { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; };
      if (sendBtn) sendBtn.addEventListener('click', function () {
        if (!sendBtn.dataset.armed) {
          sendBtn.dataset.armed = '1';
          sendBtn.textContent = res.live ? 'Tap again to send to ' + res.to : 'Tap again to send a test';
          setTimeout(function () { if (sendBtn.isConnected && !sendBtn.disabled) reset(); }, 6000);
          return;
        }
        sendBtn.disabled = true; said.textContent = 'Sending…';
        A().apiPost(pk ? { action: 'packetNudgeSend', key: res.key } : { action: 'payNudgeSend', key: res.key, early: !res.due }).then(function (r) {
          if (!r.ok) { reset(); said.textContent = r.error || 'That did not go through.'; return; }
          said.innerHTML = '<span class="sp-done">✓ ' + esc(r.message || 'Sent.') + '</span>';
          if (r.sent) { sendBtn.hidden = true; if (pk) S.pknAsked = false; } else reset();
        }).catch(function () { reset(); said.textContent = 'Could not reach the backend. It may not have gone. Refresh before trying again.'; });
      });
      if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
      return true;
    }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; return false; });
  }

  function upgradeFor(s) { return s && S.upgrades ? S.upgrades[s.key] || null : null; }
  // What's still owed for an upgrade: the level's price less what the sheet shows paid.
  // Once the sheet shows them paid, the sheet decides: a difference already
  // paid in full (say through Edit) leaves nothing owed, not the old figure.
  function upgradeLeft(s, u) {
    if (s.paid && s.amount > 0 && u.price > 0) return Math.max(0, u.price - s.amount);
    return u.owed || Math.max(0, (u.price || 0) - (s.paid ? s.amount || 0 : 0));
  }

  function loadPackets() {
    side({ action: 'sponsorPackets' }, function (res) {
      if (!res || !res.ok || !res.found) return;
      S.packets = res;
      var t = { headers: res.headers }, bc = colOf(t, /^business/);
      S.packetKeys = {};
      res.rows.forEach(function (r) { if (bc >= 0 && r.cells[bc]) S.packetKeys[nameKey(r.cells[bc])] = true; });
      // Sent from their own receipt link: matched to the sponsor, whatever name they typed.
      S.packetRecv = {};
      (res.received || []).forEach(function (p) { S.packetRecv[nameKey(p.company)] = p; });
      renderPackets();
      render();
    }).catch(function () { /* the box stays hidden */ });
  }

  // A sponsor's info packet: the record of the one they sent from their
  // receipt link (when, and what kind), and its row on the Packets sheet.
  function packetFor(s) {
    if (!s || !S.packets) return null;
    var P = S.packets, t = { headers: P.headers };
    var c = { when: colOf(t, /^submitted/), biz: colOf(t, /^business/) };
    var rec = S.packetRecv ? S.packetRecv[s.key] || null : null;
    var row = null;
    if (rec && rec.packetAt && c.when >= 0) row = P.rows.filter(function (r) { return String(r.cells[c.when]) === rec.packetAt; }).pop() || null;
    if (!row && c.biz >= 0) {
      row = P.rows.filter(function (r) {
        var k = nameKey(r.cells[c.biz]);
        return k && (k === s.key || (k.length >= 6 && s.key.length >= 6 && (k.indexOf(s.key) === 0 || s.key.indexOf(k) === 0)));
      }).pop() || null;
    }
    if (!rec && !row) return null;
    return { rec: rec, row: row, when: rec ? rec.at : (row && c.when >= 0 ? String(row.cells[c.when]).slice(0, 10) : ''), note: rec ? rec.note : '' };
  }
  // What their packet said, for the card under the "Packet in" pill.
  function packetNote(s) { var p = packetFor(s); return p && p.note ? 'Packet: ' + p.note : ''; }
  function packetFact(s) {
    var p = packetFor(s);
    if (p) return 'Info packet in' + (p.when ? ' ' + fmtDay(p.when) : '') + (p.note ? ': ' + p.note : '');
    return isIn(s) && s.paid && S.packets ? 'Waiting on info packet' : '';
  }
  // Paid, but no packet back yet. The receipt carries their packet link, so
  // one whose receipt hasn't gone out hasn't got the link yet.
  // Paid sponsors still waiting on their info packet: under Receipts & packets
  // (Nate, Dec 16: no More tab). Redrawn only when the list changes.
  function renderPkWait() {
    var box = $('#spPkWait'); if (!box) return;
    var pk = packetWaiting();
    S.pkLast = pk;
    box.innerHTML = pk ? '<div class="pk-box">' + pk + '</div>' : '';
    box.classList.toggle('hidden', !pk);
    applyMode();
  }
  function packetWaiting() {
    if (!S.book || !S.packets) return '';
    var esc = A().esc;
    var list = sponsors().filter(function (s) { return isIn(s) && s.paid && !packetFor(s); })
      .sort(function (a, b) { return a.company.localeCompare(b.company); });
    if (!list.length) return '';
    return '<h2 class="rc-h">Paid, waiting on their info packet (' + list.length + ')</h2><ul class="rc-list pk-wait">' +
      list.map(function (s) {
        // Matched by sheet row, the way the card's badge is; the key alone can miss.
        var rc = (S.receipts && S.receipts.items || []).filter(function (i) { return Number(i.row) === Number(s.row); })[0] || receiptItem(s.key);
        var how = rc && rc.status === 'sent' ? 'Receipt with their packet link sent' + (rc.at ? ' ' + fmtDay(String(rc.at).slice(0, 10)) : '')
          : 'Receipt not sent yet, so they don’t have the packet link';
        return '<li class="pk-item"><b>' + esc(s.company) + '</b> <span class="hint">' + esc((s.tier ? s.tier + '. ' : '') + how + '.') + '</span></li>';
      }).join('') + '</ul>';
  }

  // An in-kind sponsor never gets a receipt, so their packet link comes from
  // here: the same page, showing their level paid by an in-kind donation, with
  // no upgrades. Editors only; nothing is sent from here.
  function inKindLinkBox(s) {
    if (!canEdit() || !s.inKind || !s.tier) return '';
    return '<div class="sp-packet sp-pklink"><h3 class="ss-h">In-kind packet link</h3>' +
      '<p class="hint">Their page shows ' + A().esc(s.tier) + ', with their in-kind donation where the payment would be, no upgrades, and the usual form for their info.</p>' +
      '<div class="sheet-acts"><button class="btn small" type="button" data-pklink>Get their packet link</button></div>' +
      '<div class="pk-link" aria-live="polite"></div></div>';
  }
  function getPacketLink(s, btn) {
    var out = $('#spFields .pk-link'), esc = A().esc;
    btn.disabled = true; out.textContent = 'Making their link…';
    A().apiPost({ action: 'sponsorPacketLink', row: s.row, company: s.company }).then(function (res) {
      btn.disabled = false;
      if (!res.ok || !/^https:\/\/[^\s"'<>]+$/.test(res.link || '')) { out.textContent = res.error || 'The link couldn’t be made.'; return; }
      out.innerHTML = '<input class="pk-url" type="text" readonly value="' + esc(res.link) + '" aria-label="Their packet link">' +
        '<button class="btn small" type="button" data-pkcopy>Copy link</button>';
      var inp = out.querySelector('.pk-url');
      out.querySelector('[data-pkcopy]').addEventListener('click', function (e) {
        var b = e.currentTarget;
        var done = function () { b.textContent = 'Copied'; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(res.link).then(done, function () { inp.select(); });
        else { inp.select(); try { document.execCommand('copy'); done(); } catch (x) { } }
      });
    }).catch(function () { btn.disabled = false; out.textContent = 'Could not reach the backend. Try again.'; });
  }

  // The packet on the sponsor's own detail: what they sent, and their logo.
  function renderPacketDetail(s) {
    var p = packetFor(s), esc = A().esc;
    if (!p) {
      return isIn(s) && s.paid && S.packets ? '<div class="sp-packet"><h3 class="ss-h">Info packet</h3><p class="hint">Not in yet.</p></div>' : '';
    }
    var html = '<div class="sp-packet"><h3 class="ss-h">Info packet in' + (p.when ? ' ' + esc(fmtDay(p.when)) : '') + '</h3>' +
      (p.note ? '<p><b>' + esc(p.note) + '</b></p>' : '');
    if (p.row) {
      var P = S.packets, t = { headers: P.headers };
      var want = [/^level/, /^business/, /^name on jersey/, /^contact name/, /^email/, /^phone/, /^website/, /^facebook/, /^instagram/,
        /^other social/, /^banner$/, /^banner notes/, /^sponsoring/, /^write up/, /^anything else/];
      html += '<div class="pk-logo" data-row="' + p.row.row + '" aria-live="polite"></div>' + want.map(function (re) {
        var i = colOf(t, re), v = i < 0 ? '' : String(p.row.cells[i] || '');
        return v ? '<p class="ss-row"><span>' + esc(P.headers[i]) + '</span>' + linkify(P.headers[i], v) + '</p>' : '';
      }).join('');
      var fi = colOf(t, /^files folder/), f = fi < 0 ? '' : String(p.row.cells[fi] || '');
      if (/^https:\/\/drive\.google\.com\//.test(f)) html += '<p><a class="btn small" target="_blank" rel="noopener" href="' + esc(f) + '">Open their files in Drive</a></p>';
    }
    return html + '</div>';
  }
  function loadPacketLogo() {
    var spot = $('#spFields .sp-packet .pk-logo');
    if (!spot || spot.dataset.done) return;
    spot.dataset.done = '1';
    spot.textContent = 'Loading logo…';
    A().apiPost({ action: 'packetLogo', row: Number(spot.dataset.row) }).then(function (res) {
      spot.textContent = '';
      if (!res.ok || !res.logo) { spot.textContent = res.ok ? 'No logo image in their files.' : (res.error || 'Could not load the logo.'); return; }
      var img = document.createElement('img');
      img.className = 'sp-logo'; img.alt = 'Logo they sent';
      img.src = 'data:' + res.logo.mime + ';base64,' + res.logo.base64;
      spot.appendChild(img);
    }).catch(function () { spot.textContent = 'Could not load the logo.'; spot.dataset.done = ''; });
  }

  function renderPackets() {
    var box = $('#spPackets'), esc = A().esc, P = S.packets;
    if (!P) { box.classList.add('hidden'); return; }
    // The paid sponsors still waiting on theirs are listed under Receipts & packets.
    renderPkWait();
    if (!P.rows.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }
    var t = { headers: P.headers };
    var c = { when: colOf(t, /^submitted/), status: colOf(t, /^status/), level: colOf(t, /^level/), biz: colOf(t, /^business/) };
    var skip = [colOf(t, /^files folder/), colOf(t, /^files$/)];
    var get = function (r, k) { return c[k] < 0 ? '' : (r.cells[c[k]] || ''); };
    var fresh = function (r) { return !get(r, 'status') || /^new/i.test(get(r, 'status')); };
    var rows = P.rows.slice().reverse();   // newest first
    var nNew = rows.filter(fresh).length;
    // Which packets' businesses are already on the sponsor list.
    var mt = mainTab(), mc = mt ? colOf(mt, /^(company|business)/) : -1, listed = {};
    if (mt && mc >= 0) mt.rows.forEach(function (r) { if (r.cells[mc]) listed[nameKey(r.cells[mc])] = true; });
    var canAdd = !!(S.book && S.book.writable && S.book.canAdd);
    var onList = function (r) { return !!listed[nameKey(get(r, 'biz'))]; };
    box.innerHTML = '<h2 class="rc-h">Sponsor info packets (' + rows.length + ')' + (nNew ? ' · ' + nNew + ' new' : '') + '</h2>' +
      '<ul class="rc-list">' + rows.map(function (r) {
        var body = P.headers.map(function (h, i) {
          if (skip.indexOf(i) >= 0 || !r.cells[i] || i === c.biz) return '';
          return '<p class="ss-row"><span>' + esc(h) + '</span>' + esc(r.cells[i]) + '</p>';
        }).join('');
        return '<li class="pk-item"><details data-row="' + r.row + '"><summary><b>' + esc(get(r, 'biz') || 'No business name') + '</b>' +
          '<span>' + esc([get(r, 'level'), get(r, 'when')].filter(Boolean).join(' · ')) + '</span>' +
          A().badge(fresh(r) ? 'New' : get(r, 'status'), fresh(r) ? 'warn' : 'muted') + '</summary>' +
          '<div class="pk-logo" aria-live="polite"></div>' +
          (onList(r) ? '<p class="hint pk-on">On the sponsor list.</p>' :
            canAdd && get(r, 'biz') ? '<p class="pk-add"><button type="button" class="btn pk-add-btn" data-row="' + r.row + '">Add to sponsor list</button> <span class="hint" aria-live="polite"></span></p>' : '') +
          body + '</details></li>';
      }).join('') + '</ul>';
    box.classList.remove('hidden');
    $$('#spPackets .pk-add-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var note = btn.parentNode.querySelector('.hint');
        btn.disabled = true; note.textContent = 'Adding…';
        A().apiPost({ action: 'packetAdd', row: Number(btn.dataset.row) }).then(function (res) {
          if (!res.ok) { btn.disabled = false; note.textContent = res.error || 'That did not save.'; return; }
          note.textContent = res.message || 'Added.';
          load();
        }).catch(function () { btn.disabled = false; note.textContent = 'Could not reach the backend. Nothing was saved. Try again.'; });
      });
    });
    $$('#spPackets details').forEach(function (d) {
      d.addEventListener('toggle', function () {
        var spot = d.querySelector('.pk-logo');
        if (!d.open || spot.dataset.done) return;
        spot.dataset.done = '1';
        spot.textContent = 'Loading logo…';
        A().apiPost({ action: 'packetLogo', row: Number(d.dataset.row) }).then(function (res) {
          spot.textContent = '';
          if (!res.ok) { spot.textContent = res.error || 'Could not load the logo.'; return; }
          if (!res.logo) { spot.textContent = 'No logo image in the files yet.'; return; }
          var img = document.createElement('img');
          img.className = 'sp-logo'; img.alt = 'Logo they sent';
          img.src = 'data:' + res.logo.mime + ';base64,' + res.logo.base64;
          spot.appendChild(img);
        }).catch(function () { spot.textContent = 'Could not load the logo. Try again.'; spot.dataset.done = ''; });
      });
    });
  }

  // ---------- board edits ----------
  // Add a contact (any board member) and edit a row or mark it paid (editors),
  // only once the backend says the board copy of the sheet is switched on.

  function renderAddBox() {
    var box = $('#spAddBox');
    box.classList.toggle('hidden', !(S.book && S.book.writable && S.book.canAdd));
    $('#spPayBox').classList.toggle('hidden', !canEdit());
    applyMode();
  }

  function addContact(e) {
    e.preventDefault();
    var f = { company: $('#spa_company').value.trim(), contact: $('#spa_contact').value.trim(), phone: $('#spa_phone').value.trim(),
      email: $('#spa_email').value.trim(), owner: $('#spa_owner').value.trim(), notes: $('#spa_notes').value.trim() };
    var lvl = $('#spa_tier') ? $('#spa_tier').value : '', amt = $('#spa_amount') ? money($('#spa_amount').value) : 0;
    var how = $('#spa_how') ? $('#spa_how').value : '';
    var msg = $('#spaStatus');
    if (!f.company) { msg.textContent = 'Add the business or person’s name.'; return; }
    if (f.email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(f.email)) { msg.textContent = 'That email doesn’t look right.'; return; }
    if (lvl && !(amt > 0)) { msg.textContent = 'Add the amount for ' + lvl + '.'; return; }
    // A level makes it a sponsor for this season: Status follows to "Signed up, not paid".
    if (lvl) { f.tier = lvl; f.amount = fmtMoney(amt); if (!f.contacted) f.contacted = f.owner || 'Yes'; }
    if (lvl && how === 'inkind') f.how = PAY_HOW.inkind;
    msg.textContent = 'Saving…';
    $('#spaSave').disabled = true;
    A().apiPost(Object.assign({ action: 'sponsorAdd' }, f)).then(function (res) {
      $('#spaSave').disabled = false;
      if (!res.ok) { msg.textContent = res.error || 'That did not save.'; return; }
      msg.textContent = res.message || 'Added.';
      $('#spAddForm').reset();
      load().then(function () {
        if (!res.row) return;
        open(res.row);
        if (canEdit()) { startEdit(); $('#spEditStatus').textContent = 'Added. Fill in anything else below, then hold Save changes.'; }
      });
    }).catch(function () { $('#spaSave').disabled = false; msg.textContent = 'Could not reach the backend. Nothing was saved. Try again.'; });
  }

  // The levels a new sponsor can pick, with their usual price: the four on
  // the league's Become a Sponsor page (Championship is $750 and up).
  var ADD_LEVELS = [['Gameday', 0], ['All-Star', 300], ['MVP', 500], ['Championship', 750]];
  function addLevelPicked() {
    var lv = ADD_LEVELS.filter(function (l) { return l[0] === $('#spa_tier').value; })[0];
    if (lv && lv[1] && !money($('#spa_amount').value)) $('#spa_amount').value = fmtMoney(lv[1]);
    $('#spa_money').classList.toggle('hidden', !$('#spa_tier').value);
  }

  // Website sponsor forms: paste what the form says (the Registration Details
  // page, or the email), and the fields fill in for a check before Add.
  // Only reads the pasted words; nothing is saved until Add sponsor.
  function readSponsorForm(text) {
    var t = String(text || '').replace(/\r/g, ''), out = {};
    var line = function (re) {
      var m = t.match(new RegExp('^\\s*\\*?\\s*(?:' + re + ')\\s*\\*?\\s*[:\\-\\t]\\s*(.+)$', 'im'));
      return m ? m[1].replace(/\*+/g, '').trim() : '';
    };
    out.company = line('business(?: name)?|company(?: name)?|organi[sz]ation(?: name)?|sponsor(?: name)?');
    out.contact = line('contact(?: name| person)?|your name|full name|name');
    if (out.contact && out.company && out.contact === out.company) out.contact = '';
    var em = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i); out.email = em ? em[0] : '';
    var ph = t.match(/\(?\b\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/); out.phone = ph ? ph[0].trim() : '';
    var lvTxt = line('sponsorship(?: level| tier| package)?|level|tier|package') || t;
    var hits = ADD_LEVELS.map(function (l) { return l[0]; }).filter(function (n) {
      // An old form that says "Championship+" reads as Championship.
      return new RegExp('(^|[^A-Za-z])' + n.replace('-', '[- ]?') + '(?![A-Za-z])', 'i').test(lvTxt);
    });
    out.tier = hits.length ? hits[hits.length - 1] : '';
    var am = (line('amount|total|price') || lvTxt).match(/\$\s?([\d,]+(?:\.\d{2})?)/);
    out.amount = am ? money(am[1]) : 0;
    if (!out.amount && out.tier) out.amount = (ADD_LEVELS.filter(function (l) { return l[0] === out.tier; })[0] || [0, 0])[1];
    return out;
  }
  function fillFromForm() {
    var f = readSponsorForm($('#spa_paste').value), said = [];
    var put = function (id, v, label) { if (v) { $(id).value = v; said.push(label); } };
    put('#spa_company', f.company, 'business'); put('#spa_contact', f.contact, 'contact'); put('#spa_email', f.email, 'email'); put('#spa_phone', f.phone, 'phone');
    if (f.tier) { $('#spa_tier').value = f.tier; said.push('level'); }
    if (f.amount) { $('#spa_amount').value = fmtMoney(f.amount); said.push('amount'); }
    addLevelPicked();
    $('#spaStatus').textContent = said.length ? 'Filled in ' + said.join(', ') + '. Check them, then tap Add sponsor.' : 'Couldn’t find anything to fill in. Type it in below.';
  }

  // ---------- record a payment ----------
  // A payment came in (online or a check). Find who it's from on the sheet,
  // the likeliest first: signed up and waiting on money, then people someone
  // reached out to, then walk-ins, then everyone else. Picking one marks them
  // paid and opens their receipt preview; nothing is sent until Send is tapped.
  // How it was paid: the words that go in the sheet's Paid how column and on the receipt.
  var PAY_HOW = { online: 'Crossbar (online)', check: 'Check', cash: 'Cash', venmo: 'Venmo', inkind: 'In kind' };
  var PAY_SAID = { online: 'online through Crossbar', check: 'by check', cash: 'in cash', venmo: 'by Venmo', inkind: 'in kind (goods or services)' };
  var PAY_GROUPS = ['Upgrade waiting on payment', 'Signed up, waiting on payment', 'Contacted, not signed up yet', 'Walk-in', 'On the sheet', 'Already marked paid'];
  var PAY_SKIP = /^(the|and|of|inc|llc|co|corp|company|ltd|pc|p c|dba|group)$/;
  function payWords(v) { return norm(v).split(' ').filter(function (w) { return w.length > 1 && !PAY_SKIP.test(w); }); }
  function payScore(s, name, email) {
    if (email && s.email && String(s.email).toLowerCase().indexOf(email.toLowerCase()) >= 0) return 100;
    var q = nameKey(name), k = s.key, ck = nameKey(s.contact);
    if (!q) return 0;
    if (q === k || (ck && q === ck)) return 90;
    if (q.length >= 4 && (k.indexOf(q) >= 0 || q.indexOf(k) >= 0 && k.length >= 4)) return 70;
    if (q.length >= 4 && ck && (ck.indexOf(q) >= 0 || q.indexOf(ck) >= 0 && ck.length >= 4)) return 60;
    var mine = payWords(s.company + ' ' + s.contact), hit = 0;
    payWords(name).forEach(function (w) { if (mine.indexOf(w) >= 0) hit++; });
    return hit * 20;
  }
  function payGroup(s) {
    if (upgradeFor(s)) return 0;
    if (s.paid) return 5;
    if (isIn(s)) return 1;
    if (contactState(s) === 'yes') return 2;
    if (s.walkIn) return 3;
    return 4;
  }
  function payMatches(name, email) {
    // A same-name (or same-email) match goes first, whatever its group, so a
    // sponsor typed exactly is never listed under one that only shares a word.
    return sponsors().map(function (s) { var sc = payScore(s, name, email), g = payGroup(s); return { s: s, score: sc, g: g, t: sc >= 90 ? -1 : g }; })
      .filter(function (m) { return m.score > 0; })
      .sort(function (a, b) { return (a.t - b.t) || (a.g - b.g) || (b.score - a.score) || a.s.company.localeCompare(b.s.company); })
      .slice(0, 8);
  }
  function payForm() {
    var how = $('#spp_how').value;
    return { name: $('#spp_name').value.trim(), amount: money($('#spp_amount').value), how: PAY_HOW[how] ? how : 'online',
      ref: $('#spp_ref').value.trim(), email: $('#spp_email').value.trim() };
  }
  function findPayer(e) {
    if (e) e.preventDefault();
    var f = payForm(), msg = $('#sppStatus'), esc = A().esc, box = $('#spPayMatches');
    box.innerHTML = '';
    if (!f.name) { msg.textContent = 'Type who paid.'; return; }
    if (!(f.amount > 0)) { msg.textContent = 'Type the amount they paid.'; return; }
    if (f.email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(f.email)) { msg.textContent = 'That email doesn’t look right.'; return; }
    var list = payMatches(f.name, f.email);
    msg.textContent = list.length ? 'Pick who it’s from.' : 'Nobody on the sheet matches that name.';
    var last = null;
    box.innerHTML = '<ul class="rc-list">' + list.map(function (m) {
      var s = m.s, head = m.t !== last ? '<li class="pay-g">' + esc(m.t < 0 ? 'Same name' : PAY_GROUPS[m.g]) + '</li>' : '';
      last = m.t;
      var u = upgradeFor(s);
      var said = [u ? 'upgrade to ' + u.to + ': ' + fmtMoney(upgradeLeft(s, u)) + ' to pay' : '', s.contact, s.amountText ? 'sheet says ' + s.amountText : '', s.owner ? s.owner + '’s' : ''].filter(Boolean).join(' · ');
      return head + '<li class="rc-item"><div class="rc-who"><b>' + esc(s.company) + '</b><span>' + esc(said) + '</span></div>' +
        '<div class="rc-acts"><button class="btn small' + (m.g === 5 ? '' : ' primary') + '" type="button" data-pay="' + s.row + '">This one</button></div></li>';
    }).join('') + '<li class="rc-item"><div class="rc-who"><b>Someone new</b><span>Adds ' + esc(f.name) + ' to the sheet as a paid sponsor</span></div>' +
      '<div class="rc-acts"><button class="btn small" type="button" data-pay="new">Add new sponsor</button></div></li></ul>';
  }
  function payNote(f) {
    var d = new Date(), when = MON[d.getMonth()] + ' ' + d.getDate();
    var ref = f.ref ? (f.how === 'check' && /^\d+$/.test(f.ref) ? 'check #' + f.ref : f.ref) : '';
    return 'Paid ' + PAY_SAID[f.how] + ' ' + when + ' (' + fmtMoney(f.amount) + (ref ? ', ' + ref : '') + ')';
  }
  // First tap asks; the second marks them paid.
  function pickPayer(btn) {
    var f = payForm(), msg = $('#sppStatus');
    if (!f.name || !(f.amount > 0)) { findPayer(); return; }
    var isNew = btn.dataset.pay === 'new', s = isNew ? null : sponsors().find(function (x) { return x.row === Number(btn.dataset.pay); });
    if (!isNew && !s) { msg.textContent = 'That row moved. Find them again.'; return; }
    if (!btn.dataset.armed) {
      $$('#spPayMatches [data-armed]').forEach(function (b) { delete b.dataset.armed; b.textContent = b.dataset.pay === 'new' ? 'Add new sponsor' : 'This one'; });
      btn.dataset.armed = '1';
      btn.textContent = 'Tap again: ' + fmtMoney(f.amount) + ' paid';
      var up = isNew ? null : upgradeFor(s), left = up ? upgradeLeft(s, up) : 0;
      msg.textContent = isNew ? 'Adds ' + f.name + ' as a new sponsor, paid ' + fmtMoney(f.amount) + ' ' + PAY_SAID[f.how] + '.'
        : up ? (f.amount >= left
            ? 'Counts ' + fmtMoney(f.amount) + ' ' + PAY_SAID[f.how] + ' toward ' + s.company + '’s upgrade to ' + up.to + ': the sheet goes to ' + fmtMoney((s.amount || 0) + f.amount) + ' and ' + up.to + '.'
            : 'Adds ' + fmtMoney(f.amount) + ' to ' + s.company + '’s total. That’s less than the ' + fmtMoney(left) + ' the upgrade needs, so it stays at ' + (s.tier || 'its level') + ' for now.')
        : s.paid && s.amount > 0
          // A second payment adds a note; it never writes over the amount already on the sheet.
          ? s.company + ' is already marked paid. Tap again to add this ' + fmtMoney(f.amount) + ' payment to its notes. The amount stays ' + s.amountText + '; change it with Edit if this adds to it.'
          : 'Marks ' + s.company + ' paid ' + fmtMoney(f.amount) + ' ' + PAY_SAID[f.how] + (s.amount && s.amount !== f.amount ? ' (the sheet said ' + fmtMoney(s.amount) + ')' : '') + '.';
      setTimeout(function () { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = isNew ? 'Add new sponsor' : 'This one'; } }, 8000);
      return;
    }
    delete btn.dataset.armed;
    var t = mainTab(), head = function (re) { var c = colOf(t, re); return c < 0 ? '' : t.headers[c]; };
    var hPaid = head(/^paid\??$/), hAmt = head(/^amount/), hNotes = head(/^notes?$/), hEmail = head(/^email/), hHow = head(/^(paid how|payment method|paid by)/);
    if (!hPaid) { msg.textContent = 'The sheet has no Paid? column.'; return; }
    $$('#spPayMatches button').forEach(function (b) { b.disabled = true; });
    msg.textContent = 'Saving…';
    var note = payNote(f);
    var step = isNew
      ? A().apiPost({ action: 'sponsorAdd', company: f.name, email: f.email, amount: String(f.amount), notes: note }).then(function (res) {
          if (!res.ok) throw new Error(res.error || 'That did not save.');
          var v = {}; v[hPaid] = 'Yes';
          if (hHow) v[hHow] = PAY_HOW[f.how];
          return A().apiPost({ action: 'sponsorEdit', row: res.row, company: f.name, values: v }).then(function (r2) {
            if (!r2.ok) throw new Error(r2.error || 'Added, but not marked paid.');
            return res.row;
          });
        })
      : (function () {
          var v = {}; v[hPaid] = 'Yes';
          if (hHow) v[hHow] = PAY_HOW[f.how];
          var up = upgradeFor(s), done = up && f.amount >= upgradeLeft(s, up);
          if (up) {
            // An upgrade's difference adds to what they already gave. The level
            // and the banner change only once the whole difference is in.
            if (hAmt) v[hAmt] = String((s.amount || 0) + f.amount);
            note += done ? ', upgrade to ' + up.to : ', toward the upgrade to ' + up.to;
            var hTier = head(new RegExp('^tier selected ' + Number(S.book.season))), hBanner = head(/^owed a banner/);
            if (done && hTier) v[hTier] = up.to;
            if (done && up.banner && hBanner && !s.owedBanner) v[hBanner] = 'TRUE';
          } else if (hAmt && !(s.paid && s.amount > 0) && f.amount !== s.amount) v[hAmt] = String(f.amount);
          if (hNotes) v[hNotes] = s.notes ? s.notes + '; ' + note : note;
          if (hEmail && f.email && !s.email) v[hEmail] = f.email;
          return A().apiPost({ action: 'sponsorEdit', row: s.row, company: s.company, values: v }).then(function (res) {
            if (!res.ok) throw new Error(res.error || 'That did not save.');
            if (!done) return s.row;
            return A().apiPost({ action: 'sponsorUpgradePaid', company: s.company }).then(function (r2) {
              if (!r2.ok) throw new Error('The payment saved, but the upgrade did not count: ' + (r2.error || 'try again.'));
              return s.row;
            });
          });
        })();
    step.then(function (row) {
      return load().then(function () {
        $('#spPayForm').reset(); $('#spPayMatches').innerHTML = '';
        msg.textContent = 'Recorded.';
        loadUpgrades();
        open(row);
        receiptAfterPaid(row);
      });
    }).catch(function (err) {
      $$('#spPayMatches button').forEach(function (b) { b.disabled = false; });
      msg.textContent = err && err.message && !/fetch|network/i.test(err.message) ? err.message : 'Could not reach the backend. Try again.';
    });
  }

  // Press and hold until the ring fills, or tap twice (the keyboard way), to
  // confirm a change. ask() names the change while it waits for the second tap.
  // opts.ms holds for longer; opts.tap makes a plain tap do something else
  // (a follow-up's preview) instead of asking for a second tap; opts.holding
  // is the button's words while it's held. Letting go early does nothing.
  var HOLD_MS = 900;
  function holdable(btn, ask, run, opts) {
    opts = opts || {};
    var ms = opts.ms || HOLD_MS;
    btn.classList.add('hold');
    var start = 0, raf = 0, fired = false, label = '';
    var raff = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    var caf = window.cancelAnimationFrame || clearTimeout;
    function stop() {
      caf(raf); start = 0; btn.classList.remove('holding'); btn.style.setProperty('--hold', '0');
      if (label) { btn.textContent = label; label = ''; }
    }
    function disarm() { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.was; } clearTimeout(btn._t); }
    function go() { disarm(); run(); }
    function paint() {
      if (!start) return;
      var pct = Math.min(1, (Date.now() - start) / ms);
      btn.style.setProperty('--hold', String(pct));
      if (pct >= 1) { stop(); fired = true; go(); } else raf = raff(paint);
    }
    btn.addEventListener('pointerdown', function (e) {
      if (btn.disabled || (e.button != null && e.button > 0)) return;
      fired = false; start = Date.now(); btn.classList.add('holding'); raf = raff(paint);
      if (opts.holding && !btn.dataset.armed) { label = btn.textContent; btn.textContent = opts.holding; }
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { btn.addEventListener(ev, function () { if (start) stop(); }); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function () {
      if (fired) { fired = false; return; }
      if (opts.tap) return opts.tap();
      if (btn.dataset.armed) return go();
      var q = ask();
      if (!q) return;
      btn.dataset.armed = '1'; btn.dataset.was = btn.textContent; btn.textContent = 'Tap again or hold: ' + q;
      clearTimeout(btn._t); btn._t = setTimeout(function () { if (btn.isConnected) disarm(); }, 6000);
    });
  }

  // A clear "done" line after a change.
  function doneNote(text) {
    var html = '<span class="sp-done">✓ ' + A().esc(text) + '</span>';
    $('#spEditStatus').innerHTML = html;
    var m = $('#spStepMsg'); if (m) m.innerHTML = html;
  }
  // A line for the card that also shows when the details are folded.
  function say(text) {
    $('#spEditStatus').textContent = text;
    var m = $('#spStepMsg'); if (m) m.textContent = text;
  }

  function canEdit() { return !!(S.book && S.book.writable && S.book.canEdit); }

  function showEditActs(s) {
    var can = canEdit();
    $('#spEditActs').classList.toggle('hidden', !can);
    $('#spPaidBtn').classList.add('hidden');   // on the card's Paid line now
    var st = contactState(s);
    $('#spContactBtn').classList.toggle('hidden', !can || st !== 'none');
    $('#spNoBtn').classList.toggle('hidden', !can || s.paid || st === 'not');
    $('#spPrizeBtn').classList.toggle('hidden', !can || isIn(s) || !colOfStatus());
    $('#spPrizeBtn').textContent = isPrize(s) ? 'Not a Hit-a-thon prize' : 'Hit-a-thon prize';
    $('#spWalkBtn').classList.toggle('hidden', !can);
    $('#spWalkBtn').textContent = s.walkIn ? 'Not walk-in only' : 'Walk-in only';
    $('#spAssign').classList.toggle('hidden', !can);
    $('#spAssignTo').value = s.owner || '';
    var owners = {};
    sponsors().forEach(function (x) { String(x.owner || '').split('/').forEach(function (n) { n = person(n); if (n && !/^(yes|no)$/i.test(n)) owners[n] = 1; }); });
    $('#spOwners').innerHTML = Object.keys(owners).sort().map(function (o) { return '<option value="' + A().esc(o) + '">'; }).join('');
    $('#spEditStatus').textContent = '';
    $('#spEditBtn').textContent = 'Edit row';
    $('#spSaveBtn').classList.add('hidden');
    $('#spEditActs').classList.remove('editing');
    S.editing = false;
  }

  function startEdit() {
    var s = S.current, t = mainTab(), esc = A().esc;
    if (!s) return;
    if (S.editing) { open(s.row); return; }
    S.editing = true;
    var fx = S.book.formulaCols || [], rules = S.book.choices || [];
    $('#spFields').innerHTML = '<div class="field-grid">' + t.headers.map(function (h, i) {
      if (!h) return '';
      var v = s.cells[i] || '', calc = fx.indexOf(i) >= 0, rule = rules[i];
      var wide = h.length > 22 || /^notes?$/i.test(h);
      if (!calc && rule && rule.check) {
        return '<label class="sp-check"><input type="checkbox" data-col="' + i + '" data-check="1"' + (ticked(v) ? ' checked' : '') + '> ' + esc(h) + '</label>';
      }
      if (!calc && rule && rule.list && rule.list.length) {
        var opts = [''].concat(rule.list);
        if (v && opts.indexOf(v) < 0) opts.push(v);
        return '<label' + (wide ? ' class="full"' : '') + '>' + esc(h) + '<select data-col="' + i + '">' +
          opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + (o ? esc(o) : '(blank)') + '</option>'; }).join('') +
          '</select></label>';
      }
      return '<label' + (wide ? ' class="full"' : '') + '>' + esc(h) +
        '<input type="text" data-col="' + i + '" value="' + esc(v) + '"' + (calc ? ' disabled title="Worked out by the sheet"' : '') + '></label>';
    }).join('') + '</div><p class="hint">Row ' + s.row + '. Dropdowns and checkboxes are the sheet’s own. Grey boxes are worked out by the sheet. Hold Save changes to confirm.</p>';
    $('#spEditBtn').textContent = 'Cancel';
    $('#spSaveBtn').classList.remove('hidden');
    // While editing, only Cancel and Save show, so the one thing to do is clear.
    $('#spEditActs').classList.add('editing');
  }

  function saveRow(values, done) {
    var s = S.current;
    say('Saving…');
    return A().apiPost({ action: 'sponsorEdit', row: s.row, company: s.company, values: values }).then(function (res) {
      if (!res.ok) { say(res.error || 'That did not save.'); return; }
      say(res.message || 'Saved.');
      S.editing = false;
      return load().then(function () { if (done) done(); });
    }).catch(function () { say('Could not reach the backend. Nothing was saved. Try again.'); });
  }

  // What the open edit form would change, column by column.
  function pendingEdits() {
    var t = mainTab(), out = [];
    $$('#spFields [data-col]').forEach(function (inp) {
      if (inp.disabled) return;
      var i = Number(inp.dataset.col), was = S.current.cells[i] || '';
      if (inp.dataset.check) {
        if (inp.checked !== ticked(was)) out.push({ h: t.headers[i], to: inp.checked ? 'TRUE' : 'FALSE', said: inp.checked ? 'ticked' : 'unticked' });
        return;
      }
      if (inp.value !== was) out.push({ h: t.headers[i], from: was, to: inp.value });
    });
    return out;
  }
  function describe(list) {
    return list.map(function (c) { return c.said ? c.h + ': ' + c.said : c.h + ': ' + (c.from || 'blank') + ' → ' + (c.to || 'blank'); }).join('; ');
  }
  function askSave() {
    var list = pendingEdits();
    if (!list.length) { $('#spEditStatus').textContent = 'Nothing changed.'; return ''; }
    $('#spEditStatus').textContent = describe(list);
    return 'save ' + list.length + (list.length === 1 ? ' change' : ' changes');
  }
  function saveEdit() {
    var list = pendingEdits(), values = {};
    if (!list.length) { S.editing = false; open(S.current.row); return; }
    list.forEach(function (c) { values[c.h] = c.to; });
    var row = S.current.row, said = describe(list);
    saveRow(values, function () { open(row); doneNote('Saved. ' + said); });
  }

  // The Contacted? column: blank (or "No") means nobody has reached out yet;
  // a name or "Yes" means someone has; "Not sponsoring" means they said no,
  // which also takes them off the follow-up emails; "Didn't respond" means
  // no answer after both follow-ups.
  function contactState(s) {
    var c = colOf(mainTab(), /^contacted/);
    var v = c < 0 ? '' : String(s.cells[c] || '').trim();
    if (/not spons|declin|^pass/i.test(v)) return 'not';
    // No answer after both follow-ups (Nate, Nov 30): done for this year,
    // and not the same as a no.
    if (/didn.?t respond|no response|no reply/i.test(v)) return 'gone';
    return !v || /^no$/i.test(v) ? 'none' : 'yes';
  }

  function setColumn(re, missing, value, said, after) {
    var t = mainTab(), c = colOf(t, re), row = S.current.row;
    if (c < 0) { say(missing); return; }
    var values = {}; values[t.headers[c]] = value;
    saveRow(values, function () { open(row); doneNote(said); if (after) after(row); });
  }

  function markContacted() { setColumn(/^contacted/, 'The sheet has no Contacted? column.', 'Yes', 'Contacted. Saved to the sheet.'); }
  function markNotSponsoring() { setColumn(/^contacted/, 'The sheet has no Contacted? column.', 'Not sponsoring', 'Not sponsoring. No follow-up emails go to them.'); }
  function colOfStatus() { return colOf(mainTab(), /^status$/) >= 0; }
  // Hit-a-thon prize donor, or back to Contacted.
  function markPrize() {
    var s = S.current, on = !isPrize(s);
    setColumn(/^status$/, 'The sheet has no Status column.', on ? PRIZE_STATUS : 'Contacted',
      on ? 'Hit-a-thon prize. Kept on the list, out of the money, and off the sponsor emails.' : 'Back to Contacted.');
  }
  function markPaid() { setColumn(/^paid/, 'The sheet has no Paid? column.', 'Yes', 'Paid.', receiptAfterPaid); }
  // Paid with goods or services: Paid? Yes and Paid how "In kind".
  function markInKind() {
    var t = mainTab(), pc = colOf(t, /^paid\??$/), hc = colOf(t, /^(paid how|payment method|paid by)/), row = S.current.row;
    if (pc < 0 || hc < 0) { say('The sheet needs its Paid? and Paid how columns for this.'); return; }
    var values = {}; values[t.headers[pc]] = 'Yes'; values[t.headers[hc]] = 'In kind';
    saveRow(values, function () { open(row); doneNote('Marked paid in kind.'); receiptAfterPaid(row); });
  }

  // The card's three lines: Paid, Receipt sent, Packet sent. Yes or No, Send
  // only where it's still No, Mark as sent for one done outside the app.
  function renderSteps(s) {
    var box = $('#spSteps'), esc = A().esc;
    if (!box || !s) return;
    if (!isIn(s)) {
      box.innerHTML = '<p class="hint">Not signed up for ' + esc(S.book.season) + ' yet. Their contact details are below.</p>' +
        (canEdit() ? becameBox(s) : '');
      wireBecame(s);
      $('#spMoreBox').open = true;
      return;
    }
    var st = stepsOf(s), can = canEdit(), it = st.it;
    var line = function (q, x, btns) {
      var cls = x.done ? (q === 'Packet sent' && !x.back ? 'wait' : 'ok') : 'no';
      return '<li class="st-line ' + cls + '"><span class="st-q">' + q + '</span>' +
        '<b class="st-a"><span aria-hidden="true">' + (cls === 'ok' ? '✓ ' : cls === 'wait' ? '– ' : '✗ ') + '</span>' + esc(x.label) + '</b>' +
        (btns ? '<span class="st-acts">' + btns + '</span>' : '') + '</li>';
    };
    var b = function (k, label, main) { return '<button class="btn small' + (main ? ' primary' : '') + '" type="button" data-st="' + k + '">' + label + '</button>'; };
    var pay = can && !st.paid.done ? b('paid', 'Mark as paid', true) + b('inkind', 'Mark as in kind') : '';
    var rc = can && st.receipt.can === 'send' ? b('rcsend', 'Send receipt', true) + b('rcmark', 'Mark as sent') : '';
    var pk = can && st.packet.can === 'send' ? b('pksend', 'Send packet', true) + b('pkmark', 'Mark as sent') : '';
    box.innerHTML = '<ul class="st-list">' + line('Paid', st.paid, pay) + line('Receipt sent', st.receipt, rc) + line('Packet sent', st.packet, pk) + '</ul>' +
      (it && it.status === 'sent' ? '<p class="st-tuck"><button class="linkish" type="button" data-st="rcview">View the receipt</button></p>' : '');
  }
  // ---------- became a sponsor ----------
  // Someone not signed up yet said yes (a check in the mail, a call): pick the
  // level, then whether they've paid and how, and save, without the edit
  // screen. (Nate, Nov 24) Status and the Signed up day follow on the sheet.
  var BC_LEVELS = [['Gameday', 0, 'Gameday', 'any amount'], ['All-Star', 300, 'All-Star', '$300'], ['MVP', 500, 'MVP', '$500'], ['Championship', 750, 'Championship', '$750+']];
  var BC_PAY = [['', 'Not yet'], ['check', 'Check'], ['cash', 'Cash'], ['venmo', 'Venmo'], ['online', 'Crossbar'], ['inkind', 'In kind']];
  function bcState(s) {
    if (!S.bc || S.bc.row !== s.row) S.bc = { row: s.row, open: false, lv: '', amt: '', pay: '', ref: '' };
    return S.bc;
  }
  function becameBox(s) {
    var esc = A().esc, b = bcState(s);
    if (!b.open) return '<p class="bc-open"><button class="btn primary" type="button" data-st="bcopen">Became a sponsor</button></p>';
    var chip = function (k, v, label, sub, on) {
      return '<button type="button" class="bc-chip" data-st="' + k + '" data-v="' + esc(v) + '" aria-pressed="' + on + '">' + esc(label) +
        (sub ? ' <span>' + esc(sub) + '</span>' : '') + '</button>';
    };
    var paid = !!b.pay;
    return '<div class="bc-form">' +
      '<p class="bc-q">Which level?</p>' +
      '<div class="bc-chips">' + BC_LEVELS.map(function (l) { return chip('bclv', l[0], l[2], l[3], b.lv === l[0]); }).join('') + '</div>' +
      (b.lv ? '<label class="bc-field">Amount<input id="spBcAmt" type="text" inputmode="decimal" autocomplete="off" placeholder="$" value="' + esc(b.amt) + '"></label>' : '') +
      '<p class="bc-q">Paid yet?</p>' +
      '<div class="bc-chips">' + BC_PAY.map(function (p) { return chip('bcpay', p[0], p[1], '', b.pay === p[0]); }).join('') + '</div>' +
      (b.pay === 'check' ? '<label class="bc-field">Check number (optional)<input id="spBcRef" type="text" inputmode="numeric" autocomplete="off" value="' + esc(b.ref) + '"></label>' : '') +
      '<p class="bc-acts"><button class="btn primary" type="button" data-st="bcsave">' + (paid ? 'Save as paid' : 'Save as signed up') + '</button>' +
      '<button class="btn" type="button" data-st="bccancel">Cancel</button></p>' +
      '<p class="hint">' + (paid ? 'Saves the level and the payment, then opens their receipt to look over. Nothing goes to them until you tap Send.'
        : 'Saves the level. They move to Said yes, not paid, and Mark as paid is here when the money comes in.') + '</p>' +
      '</div>';
  }
  function wireBecame(s) {
    var b = S.bc;
    var amt = $('#spBcAmt'); if (amt) amt.addEventListener('input', function () { b.amt = amt.value; });
    var ref = $('#spBcRef'); if (ref) ref.addEventListener('input', function () { b.ref = ref.value; });
  }
  function becameAct(btn, s) {
    var b = bcState(s), k = btn.dataset.st, msg = $('#spStepMsg');
    msg.textContent = '';
    if (k === 'bcopen') { b.open = true; renderSteps(s); return; }
    if (k === 'bccancel') { S.bc = null; renderSteps(s); return; }
    if (k === 'bclv') {
      var lv = BC_LEVELS.filter(function (l) { return l[0] === btn.dataset.v; })[0];
      var was = BC_LEVELS.filter(function (l) { return l[0] === b.lv; })[0];
      // The level's usual price fills in, unless an amount was typed by hand.
      if (!b.amt || (was && money(b.amt) === was[1])) b.amt = lv[1] ? fmtMoney(lv[1]) : '';
      b.lv = lv[0]; renderSteps(s);
      if (!b.amt) { var a = $('#spBcAmt'); if (a) a.focus(); }
      return;
    }
    if (k === 'bcpay') { b.pay = btn.dataset.v; renderSteps(s); return; }
    if (k !== 'bcsave') return;
    var amt = money(b.amt);
    if (!b.lv) { msg.textContent = 'Pick the level first.'; return; }
    if (!(amt > 0)) { msg.textContent = 'Type the amount for ' + b.lv + '.'; var a2 = $('#spBcAmt'); if (a2) a2.focus(); return; }
    if (!armed(btn, 'Tap again: ' + b.lv + ' ' + fmtMoney(amt) + (b.pay ? ', paid' : ''))) return;
    var t = mainTab(), head = function (re) { var c = colOf(t, re); return c < 0 ? '' : t.headers[c]; };
    var hTier = head(new RegExp('^tier selected ' + Number(S.book.season))), hAmt = head(/^amount/), hCon = head(/^contacted/);
    var hPaid = head(/^paid\??$/), hHow = head(/^(paid how|payment method|paid by)/), hNotes = head(/^notes?$/);
    if (!hAmt) { msg.textContent = 'The sheet has no Amount column.'; return; }
    if (b.pay && !hPaid) { msg.textContent = 'The sheet has no Paid? column.'; return; }
    var v = {};
    v[hAmt] = String(amt);
    if (hTier) v[hTier] = b.lv;
    // Signing up means they answered: Contacted stays as it is, unless it was blank or said no.
    if (hCon && contactState(s) !== 'yes') v[hCon] = 'Yes';
    if (b.pay) {
      v[hPaid] = 'Yes';
      if (hHow) v[hHow] = PAY_HOW[b.pay];
      var note = payNote({ how: b.pay, amount: amt, ref: b.pay === 'check' ? String(b.ref || '').trim() : '' });
      if (hNotes) v[hNotes] = s.notes ? s.notes + '; ' + note : note;
    }
    var row = s.row, paid = !!b.pay, said = s.company + ' signed up at ' + b.lv + ', ' + fmtMoney(amt) + (paid ? ', paid ' + PAY_SAID[b.pay] + '.' : '. Not paid yet.');
    S.bc = null;
    saveRow(v, function () { open(row); doneNote(said); if (paid) receiptAfterPaid(row); });
  }

  function stepAct(btn) {
    var s = S.current; if (!s) return;
    var k = btn.dataset.st, it = rcItemFor(s), msg = $('#spStepMsg'), pv = $('#spReceipt');
    if (/^bc/.test(k)) return becameAct(btn, s);
    if (k === 'rcsend' || k === 'rcview') { pv.innerHTML = ''; return it && showReceipt(pv, it.key, msg, { send: k === 'rcsend' && canEdit() && it.status === 'ready' }); }
    if (k === 'pksend') { pv.innerHTML = ''; return it && showThanks(pv, it.key, msg); }
    var ask = { paid: 'Tap again: ' + s.company + ' paid', inkind: 'Tap again: paid in kind', rcmark: 'Tap again: receipt already sent', pkmark: 'Tap again: packet already sent' }[k];
    if (!ask || !armed(btn, ask)) return;
    if (k === 'paid') return markPaid();
    if (k === 'inkind') return markInKind();
    if (it) markStep(k, it.key, msg);
  }

  function assignTo() {
    var who = person($('#spAssignTo').value.trim()), s = S.current;
    if (who === person(s.owner)) { $('#spEditStatus').textContent = who ? 'Already ' + who + '’s.' : 'Pick someone first.'; return; }
    setColumn(/^lybs owner/, 'The sheet has no LYBS Owner column.', who, who ? 'Assigned to ' + who + '.' : 'Nobody is assigned now.');
  }
  function askAssign() {
    var who = person($('#spAssignTo').value.trim()), s = S.current;
    if (who === person(s.owner)) { $('#spEditStatus').textContent = who ? 'Already ' + who + '’s.' : 'Type a name first.'; return ''; }
    return who ? 'give ' + s.company + ' to ' + who : 'unassign ' + s.company;
  }

  function toggleWalkIn() {
    var s = S.current, row = s.row, on = !s.walkIn;
    $('#spEditStatus').textContent = 'Saving…';
    A().apiPost({ action: 'sponsorWalkIn', row: row, company: s.company, on: on }).then(function (res) {
      if (!res.ok) { $('#spEditStatus').textContent = res.error || 'That did not save.'; return; }
      return load().then(function () { open(row); doneNote(res.message || 'Saved.'); });
    }).catch(function () { $('#spEditStatus').textContent = 'Could not reach the backend. Nothing was saved. Try again.'; });
  }

  // The printable sponsorship form for walk-ins, served to signed-in board
  // members from the league's Drive (never stored in this public site).
  function printForm() {
    var b = $('#spFormBtn'); b.disabled = true; var was = b.textContent; b.textContent = 'Opening…';
    var w = window.open('', '_blank');
    A().apiPost({ action: 'walkInForm' }).then(function (res) {
      b.disabled = false; b.textContent = was;
      if (!res.ok || !res.base64) { if (w) w.close(); $('#spEditStatus').textContent = res.error || 'The form isn’t set up yet.'; return; }
      var bin = atob(res.base64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([bytes], { type: res.mime || 'application/pdf' }));
      if (w) w.location = url; else window.location = url;
    }).catch(function () { b.disabled = false; b.textContent = was; if (w) w.close(); $('#spEditStatus').textContent = 'Could not reach the backend. Try again.'; });
  }

  // Who changed what on this sponsor, newest first, from the sheet's Change log tab.
  function renderChanges(s) {
    var esc = A().esc;
    var list = (S.book.changes || []).filter(function (c) { return nameKey(c.company) === s.key; });
    $('#spChanges').innerHTML = list.length ? '<ul class="sp-changes">' + list.slice(0, 30).map(function (c) {
      var who = String(c.who || '').split('@')[0];
      return '<li><span class="when">' + esc(c.at) + '</span> <b>' + esc(who) + '</b> ' +
        (c.what === 'Added' ? 'added this sponsor' : esc(c.what) + ': ' + esc(c.from || 'blank') + ' → ' + esc(c.to || 'blank')) + '</li>';
    }).join('') + '</ul>' : '<p class="hint">No changes made in the app yet.</p>';
  }

  // ---------- year over year ----------

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayLabel(iso) { var p = iso.split('-'); return MON[Number(p[1]) - 1] + ' ' + Number(p[2]); }
  function lastYear(iso) { return (Number(iso.slice(0, 4)) - 1) + iso.slice(4); }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

  // Last season's committed total on a date: the latest saved version on or
  // before it. Before the sheet existed it was $0; between the sheet starting
  // and its first saved version nothing is known. More than a week from the
  // nearest saved version counts as an estimate.
  function prevOn(iso) {
    var prev = S.history.prev || {}, pts = (prev.points || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (prev.sheetCreated && iso < prev.sheetCreated) return { amount: 0, note: 'before last year\'s sheet was started' };
    var hit = null;
    pts.forEach(function (p) { if (p.date <= iso) hit = p; });
    if (!hit) return null;
    return { amount: hit.committed, est: daysBetween(hit.date, iso) > 7, from: hit.date };
  }

  // Two thin lines on one dollar scale, one on top of the other: last season
  // (grey) with a tick and a date at each saved total, so you can read off
  // "last year got here by Feb 9", and this season so far (blue). Always open;
  // nothing to expand or pick.
  function yoyWaypoints(prev, fin) {
    var pts = (prev.points || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.committed - b.committed; });
    var out = [], top = 0;
    pts.forEach(function (p) {
      // A running total only goes up: a later, lower figure is left out.
      if (!(p.committed > top) || p.committed >= fin) return;
      top = p.committed;
      out.push({ amount: p.committed, date: p.date });
    });
    return out;
  }

  // The board's money bar (Nate, Nov 26-28): one bar from the first sign-up
  // to the goal, green for money in, light blue for committed and not paid
  // yet, a "We are here" marker, ticks every $5k. The goal lives in the
  // backend (Script Property SPONSOR_GOAL), never in this public repo; with
  // no goal set, last season's two lines show instead.
  function shortDay(text) {
    var m = String(text || '').match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})/);
    return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + Number(m[2]) : String(text || '');
  }
  function goalStep(goal) { return goal <= 10000 ? 2500 : goal <= 40000 ? 5000 : goal <= 100000 ? 10000 : 25000; }
  function goalLastYear(h) {
    var prev = h.prev || {}, started = S.started;
    if (!started) return '';
    var pts = (prev.points || []).filter(function (p) { return p.committed > 0; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var first = pts.length ? pts[0].date : '';
    if (prev.sheetCreated && (!first || prev.sheetCreated < first)) first = prev.sheetCreated;
    if (!first || first <= lastYear(started)) return '';
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var line = 'Last year we didn\'t start until ' + MONTHS[Number(first.slice(5, 7)) - 1] + '.';
    if (h.today && h.season && h.today < String(h.season) + '-01-01') line += ' This year we\'re at ' + fmtMoney(S.committed) + ' before the new year.';
    return line;
  }
  function renderGoal(box, h) {
    var esc = A().esc;
    var goal = h.goal, now = S.committed, paid = Math.min(S.paidAmt || 0, now), owed = Math.max(0, now - paid);
    var pct = function (v) { return Math.max(0, Math.min(100, Math.round(v / goal * 1000) / 10)); };
    var share = Math.round(now / goal * 100);
    var step = goalStep(goal), ticks = '', marks = '';
    for (var v = step; v < goal; v += step) {
      ticks += '<i class="gb-tick" style="left:' + pct(v) + '%"></i>';
      if (goal - v >= step * 0.75) marks += '<span style="left:' + pct(v) + '%">$' + (v % 1000 ? (v / 1000).toFixed(1) : v / 1000) + 'k</span>';
    }
    var here = pct(now), side = here < 18 ? ' lft' : here > 82 ? ' rgt' : '';
    var start = S.started ? 'Started<br>' + esc(dayLabel(S.started)) : 'Start';
    var goalK = goal % 1000 ? fmtMoney(goal) : '$' + goal / 1000 + 'k';
    var by = h.deadline ? '<br>by ' + esc(shortDay(h.deadline)) : '';
    var last = goalLastYear(h);
    var label = fmtMoney(now) + ' committed of a ' + fmtMoney(goal) + ' goal, ' + share + ' percent. ' +
      fmtMoney(paid) + ' paid, ' + fmtMoney(owed) + ' committed and not paid yet.';
    box.innerHTML =
      '<div class="gb-head"><strong>' + fmtMoney(now) + ' of ' + fmtMoney(goal) + '</strong>' +
        '<span>' + share + '% of the goal' + (h.today ? ' by ' + esc(dayLabel(h.today)) : '') + '</span></div>' +
      '<div class="gb-chart" role="img" aria-label="' + esc(label) + '">' +
        '<div class="gb-bar" aria-hidden="true">' +
          '<i class="gb-fill owed" style="width:' + pct(now) + '%"></i>' +
          '<i class="gb-fill paid" style="width:' + pct(paid) + '%"></i>' + ticks +
          '<span class="gb-here' + side + '" style="left:' + here + '%">We are here: ' + fmtMoney(now) + '</span>' +
        '</div>' +
        '<div class="gb-marks" aria-hidden="true"><span class="l" style="left:0">' + start + '</span>' + marks +
          '<span class="r" style="left:100%">Goal ' + goalK + by + '</span></div>' +
      '</div>' +
      '<div class="gb-key"><span><i class="paid"></i>Paid ' + fmtMoney(paid) + '</span>' +
        '<span><i class="owed"></i>Committed, not paid yet ' + fmtMoney(owed) + '</span></div>' +
      (last ? '<p class="gb-last">' + esc(last) + '</p>' : '');
    box.classList.add('goal');
    box.classList.remove('hidden');
  }

  function renderYoY() {
    var box = $('#spYoY');
    var h = S.history;
    if (!box || !h || !S.book || S.committed == null) return;
    if (h.goal > 0) { renderGoal(box, h); return; }
    box.classList.remove('goal');
    var prev = h.prev || {};
    var fin = prev.final ? prev.final.committed : null;
    var pts = prev.points || [];
    if (fin == null && pts.length) fin = pts.reduce(function (m, p) { return Math.max(m, p.committed); }, 0);
    if (fin == null) { box.classList.add('hidden'); return; }

    var then = prevOn(lastYear(h.today));
    var now = S.committed;
    var scale = Math.max(fin, now, 1);
    var pct = function (v) { return Math.min(100, Math.round(v / scale * 1000) / 10); };
    var thenText = then == null ? 'no record this early' : (then.est ? 'about ' : '') + fmtMoney(then.amount);
    var esc = A().esc;

    var way = yoyWaypoints(prev, fin);
    // When last year's drive hadn't started yet, say when last year reached today's total.
    var reached = way.filter(function (w) { return now > 0 && w.amount >= now; })[0];
    if ((!then || !then.amount) && reached) thenText += ' (last year got here by ' + dayLabel(reached.date) + ')';

    // Every saved total gets a tick; dates are written only where they have room.
    var GAP = 11, END = 13, kept = [], last = -100;
    way.forEach(function (w) {
      var x = pct(w.amount);
      if (x - last >= GAP && pct(fin) - x >= END) { kept.push(w); last = x; }
    });
    var ticks = way.map(function (w) { return '<i class="yoy-tick" style="left:' + pct(w.amount) + '%"></i>'; }).join('');
    var dates = kept.map(function (w) {
      return '<span class="yoy-date" style="left:' + pct(w.amount) + '%">' + esc(dayLabel(w.date)) + '</span>';
    }).join('') + '<span class="yoy-date end" style="left:' + pct(fin) + '%">Final</span>';
    var thenTick = then && then.amount > 0 ? '<i class="yoy-tick today" style="left:' + pct(then.amount) + '%" title="This date last year"></i>' : '';

    var label = prev.season + ' sponsor money ' + fmtMoney(fin) + ' by the end' +
      (way.length ? ', reaching ' + way.map(function (w) { return fmtMoney(w.amount) + ' by ' + dayLabel(w.date); }).join(', ') : '') +
      '. ' + h.season + ' so far ' + fmtMoney(now) + '.';

    box.innerHTML =
      '<div class="yoy-line"><b>' + fmtMoney(now) + '</b> committed · this time last year ' + thenText + ' · ' + esc(prev.season) + ' final ' + fmtMoney(fin) + '</div>' +
      '<div class="yoy-chart" role="img" aria-label="' + esc(label) + '">' +
        '<div class="yoy-dates" aria-hidden="true">' + dates + '</div>' +
        '<div class="yoy-lines" aria-hidden="true">' +
          '<i class="yoy-l prev" style="width:' + pct(fin) + '%"></i>' +
          '<i class="yoy-l now" style="width:' + pct(now) + '%"></i>' +
          ticks + thenTick +
        '</div>' +
        '<div class="yoy-key" aria-hidden="true"><span class="k prev">' + esc(prev.season) + '</span><span class="k now">' + esc(h.season) + ' so far</span></div>' +
      '</div>';
    box.classList.remove('hidden');
  }

  // Division and team names from the Dashboard (this season's draft, or the
  // last one before it). The doc also carries players' first names; only the
  // division and team names are kept.
  function loadTeams() {
    if (S.teams) return;
    var cfg = window.APP_CONFIG || {};
    var project = cfg.FIREBASE && cfg.FIREBASE.projectId;
    if (!project || typeof firebase === 'undefined' || !firebase.auth().currentUser) return;
    firebase.auth().currentUser.getIdToken().then(function (tok) {
      return fetch('https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(project) +
        '/databases/(default)/documents/lybs_bins/lybs-team-assignments', { headers: { Authorization: 'Bearer ' + tok } });
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (doc) {
      var f = doc && doc.fields;
      var rows = (f && f.rows && f.rows.arrayValue && f.rows.arrayValue.values) || [];
      var seen = {}, out = [];
      rows.forEach(function (v) {
        var m = (v.mapValue && v.mapValue.fields) || {};
        var str = function (k) { return m[k] && m[k].stringValue ? String(m[k].stringValue).trim() : ''; };
        var t = { sport: str('sport'), division: str('division'), team: str('team') };
        var k = t.sport + '|' + t.division + '|' + t.team;
        if (t.team && !seen[k]) { seen[k] = 1; out.push(t); }
      });
      S.teams = out;
      S.teamsYear = f && f.year ? (f.year.integerValue || f.year.doubleValue || f.year.stringValue || '') : '';
      fillPickers();
    }).catch(function () { /* the pickers stay free text */ });
  }

  // ---------- list ----------

  // Under the name: the level in its own color, then short status pills.
  // The money status stays the colored badge at the card's right.
  function levelKey(t) {
    t = String(t || '').toLowerCase();
    return /champ/.test(t) ? 'champ' : /mvp/.test(t) ? 'mvp' : /all.?star/.test(t) ? 'allstar' : /game.?day/.test(t) ? 'gameday' : 'other';
  }
  function pill(text, cls) { return text ? '<span class="pill' + (cls ? ' ' + cls : '') + '">' + A().esc(text) + '</span>' : ''; }
  function cardPills(s) {
    var p = packetFor(s), w = welcomeFor(s), out = [];
    if (s.tier) out.push(pill(s.tier + (s.amountText && !s.inKind ? ' ' + s.amountText : ''), 'lv lv-' + levelKey(s.tier)));
    else if (s.tierPrev) out.push(pill('Last year: ' + s.tierPrev, 'lv-prev'));
    if (isIn(s) && s.inKind) out.push(pill('In kind', 'kind'));
    // Who reached out only matters until they're in; after that the card is
    // just the three lines (Nate, Nov 22).
    if (!isIn(s)) {
      if (String(s.contacted).trim()) out.push(pill('Contacted' + (/^(y|yes|x|true)$/i.test(String(s.contacted).trim()) ? '' : ': ' + String(s.contacted).trim()), 'done'));
      else out.push(pill('Not contacted', 'dim'));
      if (String(s.prevContact || '').trim()) out.push(pill('Reached out last year: ' + String(s.prevContact).trim(), 'dim'));
    }
    if (needsOwner(s) && !isIn(s)) out.push(pill('Needs a new owner', 'todo'));
    return out.length ? '<div class="pills">' + out.join('') + '</div>' : '';
  }
  // When a contacted business was first reached: the first email in the
  // owner's Gmail, else the day it was marked contacted on the sheet. No date
  // is said as no date, never guessed.
  function contactedDay(s) {
    var fu = ppFu(s);
    if (fu && fu.first) return { day: fu.first, how: 'first email' };
    var list = ((S.book && S.book.changes) || []).filter(function (c) {
      return nameKey(c.company) === s.key && /status|contacted/i.test(String(c.what || '')) && /contacted|yes|@|[a-z]{3,}\d/i.test(String(c.to || ''));
    }).map(function (c) { return String(c.at || '').slice(0, 10); }).filter(Boolean).sort();
    if (list.length) return { day: list[0], how: 'marked on the sheet' };
    // A date typed in the sheet's Contacted cell, like 11/14 or 2026-11-14.
    var c = String(s.contacted || '').trim(), m = c.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || c.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (!m) return null;
    var y, mo, d;
    if (m[0].indexOf('-') > 0) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else { mo = +m[1]; d = +m[2]; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : new Date().getFullYear(); }
    var day = y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
    if (day > new Date().toISOString().slice(0, 10)) day = (y - 1) + day.slice(4);
    return { day: day, how: 'marked on the sheet' };
  }
  function isMine(s) {
    var me = String((S.ppFu && S.ppFu.me) || '').trim().toLowerCase();
    return !!me && String(s.owner || '').trim().toLowerCase() === me;
  }
  function cardContacted(s) {
    if (stageOf(s) !== 'contacted' || !canEdit()) return '';
    var esc = A().esc, cd = contactedDay(s), fu = ppFu(s), bits = [];
    if (!S.ppFu && !S.book) return '';
    if (cd) { var n = daysSince(cd.day); bits.push((cd.how === 'first email' ? 'First email ' : 'Marked contacted ') + fmtDay(cd.day) + ', ' + n + ' day' + (n === 1 ? '' : 's') + ' ago'); }
    else bits.push(S.ppFu ? 'No contact date found' : 'Checking when they were contacted…');
    if (fu && fu.n) bits.push('follow-up ' + fu.n + ' sent ' + fmtDay(fu.last));
    if (fu && fu.replied) bits.push('they wrote back ' + fmtDay(fu.replied));
    else if (fu && fu.n >= 2) bits.push('both follow-ups sent');
    else if (fu && fu.next && !fu.due) bits.push('next follow-up ' + fmtDay(fu.next));
    return '<div class="sub sp-pay-when' + (cd ? '' : ' sp-nodate') + '">' + esc(bits.join(' · ')) + '</div>';
  }
  // His own lead, past its follow-up day, nothing holding it: the follow-up on the card.
  function fuHere(s) {
    var fu = ppFu(s);
    return stageOf(s) === 'contacted' && canEdit() && isMine(s) && !!fu && fu.due && !(fu.hold || []).length && !fu.replied ? fu : null;
  }
  function showFollowup(pv, s, msg) {
    var esc = A().esc, fu = ppFu(s);
    if (!fu) return;
    msg.textContent = 'Building the preview…';
    A().apiPost({ action: 'followupPreview', row: fu.row, company: fu.company }).then(function (res) {
      msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
      if (!res.ok) return;
      var said = framePane(pv, res.subject, res.html, '<button class="btn small primary" type="button" data-pv="send">Send</button>',
        '<p class="hint rc-pv-to">Follow-up ' + esc(String(res.which)) + ' of 2, as a reply in your first email’s conversation. Goes to ' + esc(res.to) + ' from your Gmail, only when you tap Send.</p>');
      var sendBtn = pv.querySelector('[data-pv="send"]');
      var reset = function () { sendBtn.disabled = false; delete sendBtn.dataset.armed; sendBtn.textContent = 'Send'; };
      sendBtn.addEventListener('click', function () {
        if (!sendBtn.dataset.armed) {
          sendBtn.dataset.armed = '1'; sendBtn.textContent = 'Tap again to send to ' + res.to;
          setTimeout(function () { if (sendBtn.isConnected && !sendBtn.disabled) reset(); }, 6000);
          return;
        }
        sendBtn.disabled = true; said.textContent = 'Sending…';
        A().apiPost({ action: 'followupSend', items: [{ row: fu.row, company: fu.company, email: fu.email }] }).then(function (r) {
          var one = r && r.results && r.results[0];
          if (!r.ok || !one || !one.sent) { reset(); said.textContent = (one && one.error) || r.error || 'That did not go through.'; return; }
          said.innerHTML = '<span class="sp-done">✓ Follow-up sent to ' + esc(one.to) + '.</span>';
          sendBtn.hidden = true; S.ppFuAsked = false;
        }).catch(function () { reset(); said.textContent = 'Could not reach the backend. It may not have gone. Refresh before trying again.'; });
      });
      if (pv.scrollIntoView) pv.scrollIntoView({ block: 'nearest' });
    }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
  }

  // Holding a card's Follow-up button for FU_HOLD_MS sends that follow-up with
  // no preview. The backend still checks it's due, not held, the address is
  // the sheet's, and today's limit isn't reached, and says why if not.
  var FU_HOLD_MS = 3000;
  function holdSendFollowup(btn, s, msg) {
    var esc = A().esc, fu = ppFu(s);
    if (!fu || btn.disabled) return;
    btn.disabled = true; msg.textContent = 'Sending…';
    A().apiPost({ action: 'followupSend', items: [{ row: fu.row, company: fu.company, email: fu.email }] }).then(function (r) {
      var one = r && r.results && r.results[0];
      if (!r.ok || !one || !one.sent) { btn.disabled = false; msg.textContent = (one && one.error) || r.error || 'That did not go through.'; return; }
      msg.innerHTML = '<span class="sp-done">✓ Follow-up ' + esc(String(fu.n + 1)) + ' sent to ' + esc(one.to) + '.</span>';
      btn.hidden = true; S.ppFuAsked = false;
    }).catch(function () { msg.textContent = 'Could not reach the backend. It may not have gone. Refresh before trying again.'; });
  }

  // A card's reminder: 'due' (bell, top of its section) or 'sent' (reached
  // out to inside the waiting window, so it sits in "Reminder sent" at the
  // bottom of its section with no button). Null for anything else. (Nate, Dec 3)
  function remState(s) {
    if (S.mode === 'teams' || S.search || !canEdit()) return null;
    var stg = stageOf(s), recent = function (day, days) { return !!day && daysSince(day) < days; };
    if (stg === 'yes') {
      var ps = payNudgeStatus(s);
      if (!ps || ps.state === 'off') return null;
      var last = s.lastFollow && (!s.signed || s.lastFollow >= s.signed) ? s.lastFollow : '';
      var lc = lastContactOf(s), at = lc && lc.dir === 'sent' ? String(lc.at || '').slice(0, 10) : '';
      if (at && (!s.signed || at > s.signed) && at > last) last = at;
      if (recent(last, PAY_NUDGE_DAYS)) return { k: 'sent', day: last };
      return ps.state === 'ready' ? { k: 'due' } : null;
    }
    if (stg === 'sent') {
      var pk = packetNudgeOf(s);
      if (!pk) return null;
      if (pk.due) return { k: 'due' };
      return pk.last ? { k: 'sent', day: pk.last } : null;
    }
    if (stg === 'contacted') {
      if (fuHere(s)) return { k: 'due' };
      var fu = ppFu(s);
      return fu && fu.n && fu.last && !fu.replied && fu.n < 2 ? { k: 'sent', day: fu.last } : null;
    }
    return null;
  }
  var BELL = '<span class="sp-bell" role="img" aria-label="Needs a reminder" title="Needs a reminder">' +
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z"/></svg></span>';

  function cardWho(s) {
    var esc = A().esc, bits = [];
    if (s.owner) bits.push('<b>Owner</b> ' + esc(s.owner));
    if (s.contact) bits.push('<b>Contact</b> ' + esc(String(s.contact).replace(/^(manager|owner)\s*:\s*/i, '')));
    return bits.length ? '<div class="sp-who">' + bits.join('<span class="sep"> · </span>') + '</div>' : '';
  }

  // The one thing to know about a sponsor, in color only when money is involved.
  function cardBadge(s) {
    var badge = A().badge;
    if (isIn(s) && s.paid) {
      // Paid: say whether the receipt went out, so who needs an email shows at a glance.
      var rc = receiptState(s);
      return rc === 'sent' ? badge('Paid, receipt sent', 'ok')
        : rc === 'ready' ? badge('Paid, needs receipt', 'warn')
        : rc === 'noEmail' ? badge('Paid, no email', 'warn')
        : badge('Paid', 'ok');
    }
    if (isIn(s)) return s.inKind ? badge('In kind', 'ok') : badge('Not paid yet', 'warn');
    if (isPrize(s)) return badge('Hit-a-thon prize', 'ok');
    if (FILTERS.lapsed(s)) return badge('Past sponsor', 'muted');
    if (!String(s.contacted).trim()) return badge('Not contacted', 'muted');
    return badge('Contacted', 'muted');
  }

  // Every count is a button that shows who's behind it.
  function stat(n, label, cls, show) {
    return '<button type="button" class="stat stat-tap' + (cls ? ' ' + cls : '') + '" data-show="' + show + '" aria-label="Show ' + A().esc(n + ' ' + label) + '"><b>' + n + '</b><span>' + label + '</span></button>';
  }
  // A count was tapped: the list filtered to them, or the box where they're worked.
  function showCount(k) {
    if (/^stage:/.test(k)) {
      S.owner = ''; S.area = ''; S.search = '';
      var sb0 = $('#spSearch'); if (sb0) sb0.value = '';
      if (S.mode) goList(); else render();
      showSec(k.slice(6));
      var tabs = $('#spList .sp-stage-tabs');
      if (tabs && tabs.scrollIntoView) tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (k === 'outreach' && canEdit() && S.outreach) { goOutreachReady(); return; }
    if (k === 'outreach') k = 'notContacted';
    if (!FILTERS[k]) return;
    S.filter = k; S.owner = ''; S.area = ''; S.search = '';
    var sb = $('#spSearch'); if (sb) sb.value = '';
    if (S.mode && S.mode !== 'teams') goList(); else render();
    var list = $('#spList'); if (list && list.scrollIntoView) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function goList() {
    var b = document.querySelector('.tab-btn[data-view="sponsors"]:not([data-sp])');
    if (b) b.click(); else if (window.Sponsors) window.Sponsors.show('');
  }
  // Not contacted: straight to Outreach, showing the ones ready to send.
  function goOutreachReady() {
    S.orFilter = { status: 'Not contacted', owner: '' };
    goSub('outreach');
    renderOutreach();
  }

  function render() {
    if (!S.book) return;
    var esc = A().esc, badge = A().badge, facts = A().facts;
    var all = sponsors();
    var inn = all.filter(isIn), cash = inn.filter(function (s) { return !s.inKind; });
    var kind = inn.filter(function (s) { return s.inKind; });
    var paid = cash.filter(function (s) { return s.paid; });
    var committed = cash.reduce(function (n, s) { return n + s.amount; }, 0);
    var paidAmt = paid.reduce(function (n, s) { return n + s.amount; }, 0);
    var kindAmt = kind.reduce(function (n, s) { return n + s.amount; }, 0);
    // How many have committed first (Nate, Nov 24: "eighteen have committed"),
    // then the dollar amounts, wider so five-digit totals fit as well as three.
    $('#spSummary').classList.toggle('k3', kind.length > 0);
    $('#spSummary').innerHTML =
      stat(inn.length, inn.length === 1 ? 'sponsor committed' : 'sponsors committed', 'money count', 'signed') +
      stat(fmtMoney(committed), 'committed', 'money', 'committed') +
      stat(fmtMoney(paidAmt), 'paid (' + paid.length + ')', 'money', 'paidCash') +
      (kind.length ? stat(fmtMoney(kindAmt), 'in kind (' + kind.length + ')', 'money', 'inKind') : '');
    // Teams: how many go on jerseys and how many have a team so far (Nate, Dec 16).
    var jer = inn.filter(onJersey), jerTeam = jer.filter(function (s) { return !!s.team; });
    $('#spTeamsSum').innerHTML =
      stat(jer.length, 'going on jerseys', 'money count', 'jersey') +
      stat(jerTeam.length, 'assigned to a team', 'money count', 'jerseyTeam') +
      '<p class="hint">All-Star, MVP and Championship go on jerseys' +
      (jer.length > jerTeam.length ? ' · <button type="button" class="linkish" data-show="jerseyNoTeam">' + (jer.length - jerTeam.length) + ' still need a team</button>' : '') + '</p>';
    $$('#spTeamsSum [data-show]').forEach(function (b) { b.addEventListener('click', function () { showCount(b.dataset.show); }); });
    // The packet received / sent / said yes / contacted counts are gone from
    // here: the section tabs below show them (Nate, Dec 16).
    $$('#spSummary [data-show]').forEach(function (b) { b.addEventListener('click', function () { showCount(b.dataset.show); }); });
    S.committed = committed;
    S.paidAmt = paidAmt;
    // The first sign-up date this season starts the money bar.
    S.started = cash.map(function (s) { return s.signed; }).filter(Boolean).sort()[0] || '';
    renderYoY();
    $('#spReportsSum').innerHTML = 'Numbers and reports <span class="hint">' + inn.length + ' sponsors · ' + fmtMoney(committed) + ' committed · ' + fmtMoney(paidAmt) + ' paid</span>';
    applyMode();
    renderQuick();
    renderMine();
    // The packet-waiting list under Receipts & packets follows the sheet; redrawn only when it changes.
    if (packetWaiting() !== S.pkLast) renderPkWait();

    // The default view is this season's sponsors; name it with the season.
    var yo = $('#spFilter option[value="signed"]');
    if (yo) yo.textContent = S.book.season + ' sponsors';
    // The short list, plus the older views once "More views…" is picked
    // (or a count asks for one of them).
    var sel = $('#spFilter');
    Object.keys(FILTER_MORE).forEach(function (v) {
      var o = sel.querySelector('option[value="' + v + '"]'), want = S.moreFilters || v === S.filter;
      if (want && !o) { o = document.createElement('option'); o.value = v; o.textContent = FILTER_MORE[v]; o.dataset.more = '1'; sel.appendChild(o); }
      else if (!want && o) sel.removeChild(o);
    });
    var mv = sel.querySelector('option[value="__more"]'); if (mv) mv.hidden = !!S.moreFilters;
    sel.value = S.filter;

    // Owner picker: whoever the sheet lists, as written there.
    var owners = {};
    all.forEach(function (s) { if (s.owner) owners[s.owner] = (owners[s.owner] || 0) + 1; });
    var ownerSel = $('#spOwner');
    ownerSel.innerHTML = '<option value="">Everyone</option>' + Object.keys(owners).sort().map(function (o) {
      return '<option value="' + esc(o) + '"' + (o === S.owner ? ' selected' : '') + '>' + esc(o) + ' (' + owners[o] + ')</option>';
    }).join('');

    // Area picker: the towns in the sponsors' addresses.
    var areas = {};
    all.forEach(function (s) { if (s.area) areas[s.area] = (areas[s.area] || 0) + 1; });
    $('#spArea').innerHTML = '<option value="">Every town</option>' + Object.keys(areas).sort().map(function (a) {
      return '<option value="' + esc(a) + '"' + (a === S.area ? ' selected' : '') + '>' + esc(a) + ' (' + areas[a] + ')</option>';
    }).join('');
    var mo = $('#spFilter option[value="mine"]');
    if (mo) { mo.hidden = !S.me; mo.textContent = 'My sponsors' + (S.me ? ' (' + all.filter(isMine).length + ')' : ''); }

    var items = all.filter(matches).sort(function (a, b) {
      return (b.amount - a.amount) || a.company.localeCompare(b.company);
    });
    var curTab = S.mode === 'teams' || S.search ? '' : secTab(items), shut = {};
    if (curTab) STAGES.forEach(function (g) { shut[g.k] = g.k !== curTab; });
    var card = function (s) {
      var logo = logoFor(s);
      // The next move, right on the card (Nate, Dec 1: "do everything from
      // that sponsors tab and just go down the list"). Nothing sends without Send.
      var stg = S.mode === 'teams' || S.search ? '' : stageOf(s), st0 = isIn(s) || saidYes(s) ? stepsOf(s) : null;
      var pkn = S.mode !== 'teams' && canEdit() ? packetNudgeOf(s) : null;
      var rem = remState(s);
      var nudgeKind = S.mode !== 'teams' && canEdit() && !!payNudgeStatus(s) && payNudgeStatus(s).state === 'ready' && !(rem && rem.k === 'sent') ? 'pay' : pkn && pkn.due ? 'packet' : '';
      var fuOne = S.mode !== 'teams' ? fuHere(s) : null;
      var nudgeHere = !!nudgeKind || !!fuOne;
      var payHere = S.mode !== 'teams' && canEdit() && !!st0 && !st0.paid.done && isIn(s);
      var rcHere = S.mode !== 'teams' && canEdit() && !!st0 && st0.paid.done && !st0.packet.done;
      return '<li class="banner-card season-card' + (rem && rem.k === 'due' ? ' sp-due' : '') + (S.mode !== 'teams' && fbCheck(s) ? ' sp-fb-card' : '') + '" role="button" tabindex="0" data-row="' + s.row + '"' +
        (stg ? ' data-stage="' + stg + '"' + (shut[stg] ? ' hidden' : '') : '') + '>' +
        (rem && rem.k === 'due' ? BELL : '') +
        (logo ? '<img class="sp-card-logo" alt="" src="data:' + logo.mime + ';base64,' + logo.base64 + '">' : '') +
        '<div class="info">' +
          '<div class="name">' + cameIcon(s) + esc(s.company) + '</div>' +
          cardPills(s) +
          // Teams tab: where they go. Everywhere else: the three lines, and
          // for someone not in yet, who has them. (Nate, Nov 22)
          (S.mode === 'teams'
            ? '<div class="sub">' + esc(s.team ? 'Team: ' + s.team : 'No team yet') + '</div>'
            : isIn(s) ? stepChips(s) + (upgradeFor(s) ? facts(['Upgrade to ' + upgradeFor(s).to + ' asked, ' + fmtMoney(upgradeLeft(s, upgradeFor(s))) + ' to pay']) : '')
            : cardWho(s) + (s.walkIn ? '<div class="sub sp-walkin">Walk-in only' + (s.address ? ': ' + esc(s.address) : '') + '</div>' : '')) +
          (S.mode !== 'teams' ? cardPayWhen(s) : '') +
          (S.mode !== 'teams' ? lastContactLine(s) : '') +
          (S.mode !== 'teams' ? cardContacted(s) : '') +
          (rem && rem.k === 'sent' ? '<div class="sp-pay-next sent">Reminder sent ' + esc(fmtDay(rem.day)) + '</div>' : '') +
          (pkn ? '<div class="sub sp-pay-when">Packet sent ' + esc(fmtDay(pkn.sent)) + (pkn.last ? ' · last reminder ' + esc(fmtDay(pkn.last)) : '') + '</div>' : '') +
          (nudgeHere || payHere || rcHere ? '<div class="sp-card-acts">' + (nudgeKind ? cardPayNudge(s, nudgeKind) : '') +
            (fuOne ? '<div class="sp-card-rc sp-card-fu"><button class="btn small primary" type="button" data-card-fu="' + s.row + '" title="Tap to preview. Hold 3 seconds to send.">Follow-up ' + (fuOne.n + 1) + '</button>' +
              '<span class="hint fu-hold-hint">Tap to preview, hold to send</span><div class="rc-msg" role="status"></div></div>' : '') +
            (payHere ? '<div class="sp-card-rc sp-card-paid"><button class="btn small" type="button" data-card-paid="' + s.row + '">Mark paid</button><div class="rc-msg" role="status"></div></div>' : '') +
            (rcHere ? cardReceipt(s) : '') + '</div>' : '') +
        '</div>' +
        (isIn(s) || S.mode === 'teams' ? '' : cardBadge(s)) +
        (nudgeHere || rcHere ? '<div class="sp-card-pane"><div class="rc-preview hidden"></div></div>' : '') +
        (S.mode !== 'teams' ? fbCheck(s) : '') +
      '</li>';
    };
    var html;
    if (S.mode === 'teams' || S.search) html = items.map(card).join('');
    else {
      var byStage = {};
      STAGES.forEach(function (g) {
        byStage[g.k] = items.filter(function (s) { return stageOf(s) === g.k; });
        if (g.k === 'contacted') byStage[g.k].sort(function (a, b) { return a.company.localeCompare(b.company); });
      });
      // Section tabs across the top, each with its count; one section shows at a time.
      html = '<li class="sp-stage-tabs-li"><div class="sp-stage-tabs" role="tablist" aria-label="Sections">' + STAGES.map(function (g) {
        var on = g.k === curTab, nDue = byStage[g.k].filter(function (s) { var r = remState(s); return r && r.k === 'due'; }).length;
        return '<button type="button" class="sp-stage-tab" role="tab" id="spTab-' + g.k + '" aria-controls="spSec-' + g.k + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-tab="' + g.k + '">' +
          esc(g.s) + ' <span class="sp-sec-n">' + byStage[g.k].length + '</span>' + (nDue ? '<span class="sp-sec-due">' + BELL + nDue + '</span>' : '') + '</button>';
      }).join('') + '</div></li>' +
      STAGES.map(function (g) {
        var rows = byStage[g.k], isShut = !!shut[g.k];
        var due = [], rest = [], sent = [];
        rows.forEach(function (s) { var r = remState(s); (r && r.k === 'due' ? due : r && r.k === 'sent' ? sent : rest).push(s); });
        sent.sort(function (a, b) { return remState(a).day < remState(b).day ? 1 : remState(a).day > remState(b).day ? -1 : 0; });
        return '<li class="sp-sec" data-stage="' + g.k + '" id="spSec-' + g.k + '" role="tabpanel" aria-labelledby="spTab-' + g.k + '"' + (isShut ? ' hidden' : '') + '>' +
          '<h3>' + esc(g.t) + ' <span class="sp-sec-n">' + rows.length + '</span>' +
            (due.length ? ' <span class="sp-sec-due">' + BELL + due.length + '</span>' : '') + '</h3>' +
          '<p class="hint">' + esc(rows.length ? g.h : 'Nobody here right now.') + '</p></li>' +
          due.concat(rest).map(card).join('') +
          (sent.length ? '<li class="sp-subsec" data-stage="' + g.k + '"' + (isShut ? ' hidden' : '') + '>Reminder sent <span class="sp-sec-n">' + sent.length + '</span>' +
            '<span class="hint"> Reached out recently, so no reminder yet.</span></li>' + sent.map(card).join('') : '');
      }).join('');
    }
    $('#spList').innerHTML = html || '<p class="hint">' + (all.length ? 'No sponsors match that.' : 'The sheet has no sponsors on it yet.') + '</p>';

    $$('#spList .sp-stage-tab').forEach(function (b, i, all) {
      b.addEventListener('click', function () { showSec(b.dataset.tab); });
      // Arrow keys move between the tabs, as tabs do.
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        var nb = all[(i + d + all.length) % all.length];
        showSec(nb.dataset.tab); nb.focus();
      });
    });

    // Opening the notes stays on the card.
    $$('#spList .sp-more').forEach(function (d) {
      ['click', 'keydown'].forEach(function (ev) { d.addEventListener(ev, function (e) { e.stopPropagation(); }); });
    });
    $$('#spList .sp-card-rc').forEach(function (box) {
      // The receipt button and its preview stay on the card: no detail opens,
      // and a tap inside the preview stays in the preview.
      ['click', 'keydown'].forEach(function (ev) { box.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      var btn = box.querySelector('button[data-card-rc]');
      if (!btn) return;
      var rcPane = box.closest('.season-card').querySelector('.sp-card-pane');
      if (rcPane && !rcPane.dataset.held) {
        rcPane.dataset.held = '1';
        ['click', 'keydown'].forEach(function (ev) { rcPane.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      }
      btn.addEventListener('click', function () {
        var key = btn.dataset.cardRc, item = receiptItem(key);
        // The preview opens full width under the card's own details.
        showReceipt(rowPreview(box.closest('.season-card').querySelector('.sp-card-pane')), key, box.querySelector('.rc-msg'), { send: canEdit() && item && item.status === 'ready' });
      });
    });
    $$('#spList .sp-card-nudge').forEach(function (box) {
      // The reminder and its preview stay on the card: no detail opens.
      var pane = box.closest('.season-card').querySelector('.sp-card-pane');
      [box, pane].forEach(function (el) {
        if (el) ['click', 'keydown'].forEach(function (ev) { el.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      });
      var btn = box.querySelector('button[data-card-nudge]');
      if (btn && pane) btn.addEventListener('click', function () { showPayNudge(rowPreview(pane), Number(btn.dataset.cardNudge), box.querySelector('.rc-msg'), btn.dataset.kind); });
    });
    $$('#spList .sp-card-fu').forEach(function (box) {
      var pane = box.closest('.season-card').querySelector('.sp-card-pane');
      [box, pane].forEach(function (el) {
        if (el) ['click', 'keydown'].forEach(function (ev) { el.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      });
      var btn = box.querySelector('button[data-card-fu]'), s = sponsorAt(btn.dataset.cardFu);
      // Tap: the preview, sent from there as before. Hold 3 seconds: sent
      // straight away, the hold being his send (Nate, Dec 8).
      if (s && pane) holdable(btn, null, function () { holdSendFollowup(btn, s, box.querySelector('.rc-msg')); },
        { ms: FU_HOLD_MS, holding: 'Keep holding to send…', tap: function () { showFollowup(rowPreview(pane), s, box.querySelector('.rc-msg')); } });
    });
    if (S.mode !== 'teams') loadPipeFu();
    loadPacketNudges(false);
    $$('#spList .sp-card-paid').forEach(function (box) {
      ['click', 'keydown'].forEach(function (ev) { box.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      var btn = box.querySelector('button[data-card-paid]'), s = sponsorAt(btn.dataset.cardPaid);
      btn.addEventListener('click', function () {
        if (!s || !armed(btn, 'Tap again: ' + shownName(s.company) + ' paid')) return;
        btn.disabled = true;
        open(s.row);
        markPaid();
      });
    });
    wireCame('#spList');
    wireFb('#spList');
    renderCallouts();
    $$('#spList .sp-lc-open').forEach(function (a) { a.addEventListener('click', function (e) { e.stopPropagation(); }); });
    $$('#spList .season-card').forEach(function (card) {
      card.addEventListener('click', function () { open(Number(card.dataset.row)); });
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(Number(card.dataset.row)); }
      });
    });

    var read = S.book.readAt ? new Date(S.book.readAt) : null;
    $('#spSource').innerHTML = 'From "' + esc(S.book.sheetName) + '"' +
      (read ? ', read ' + esc(read.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : '') +
      (S.book.sheetUrl && /^https:\/\/docs\.google\.com\//.test(S.book.sheetUrl)
        ? ' · <a href="' + esc(S.book.sheetUrl) + '" target="_blank" rel="noopener">Open the sheet</a>' : '');

    renderOtherTabs();
    renderPayRem(); renderPipe(); applyOrSub();
  }

  // The sheet's other tabs (website form log, jerseys, plaques), as they are.
  function renderOtherTabs() {
    var esc = A().esc;
    var tabs = S.book.tabs.slice(1).filter(function (t) { return t.headers.length; });
    $('#spOther').innerHTML = tabs.map(function (t) {
      var body = t.rows.length ? t.rows.map(function (r) {
        return '<div class="sp-rec">' + t.headers.map(function (h, i) {
          return r.cells[i] ? '<p class="ss-row"><span>' + esc(h) + '</span>' + esc(r.cells[i]) + '</p>' : '';
        }).join('') + '</div>';
      }).join('') : '<p class="hint">Nothing on this tab yet.</p>';
      return '<details class="sp-tab"><summary>' + esc(t.name) + ' (' + t.rows.length + ')</summary>' + body + '</details>';
    }).join('');
  }

  // ---------- detail ----------

  function linkify(header, value) {
    var esc = A().esc;
    var h = norm(header);
    if (/^email/.test(h) || /@/.test(value)) {
      return esc(value).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, function (m) {
        return '<a href="mailto:' + m + '">' + m + '</a>';
      });
    }
    if (/^address/.test(h) && /\d|,/.test(value)) {
      return '<a href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(value) + '" target="_blank" rel="noopener">' + esc(value) + '</a>';
    }
    if (/^phone/.test(h)) {
      var digits = value.replace(/[^0-9+]/g, '');
      if (digits.length >= 10 && digits.length <= 12) return '<a href="tel:' + digits + '">' + esc(value) + '</a>';
    }
    return esc(value);
  }

  function open(row) {
    var s = sponsors().find(function (x) { return x.row === row; });
    if (!s) return;
    S.current = s;
    // Opened from Teams: where they go (team, banner). Anywhere else: getting
    // them in (the three lines). Never both. (Nate, Nov 22) The logo shows
    // in both, so it can be added from the main list too. (Nate, Nov 23)
    var teamsView = S.mode === 'teams';
    $('#sponsorSheet').classList.toggle('mode-teams', teamsView);
    $('#sponsorSheet').classList.toggle('mode-intake', !teamsView);
    $('#spMoreBox').open = false;
    $('#spStepMsg').textContent = '';
    renderSteps(s);
    var esc = A().esc, t = mainTab();
    $('#spTitle').textContent = s.company;
    A().setBadge($('#spBadge'), s.tier || (s.tierPrev ? 'Last year: ' + s.tierPrev : ''), 'muted');
    // The few facts the board looks for first, then every column on the
    // sheet, exactly as the sheet has it, one tap away.
    var season = Number(S.book.season), key = [], rest = [];
    var KEY = [/^contact$/, /^email/, /^phone/, /^address/, /^lybs owner/, /^contacted/, new RegExp('^tier selected ' + season),
      /^amount/, /^paid$/, /^(paid how|payment method|paid by)/, /^(associated team|team)$/, /^notes?$/];
    t.headers.forEach(function (h, i) {
      var v = s.cells[i] || '';
      if (!h || !v || /^false$/i.test(v)) return;
      var k = -1;
      KEY.forEach(function (re, n) { if (k < 0 && re.test(norm(h))) k = n; });
      (k >= 0 ? key : rest).push({ h: h, v: v, i: i, k: k });
    });
    key.sort(function (a, b) { return a.k - b.k; });
    var fact = function (f) { return '<div class="sp-fact' + (/^notes?$/i.test(f.h) || f.v.length > 60 ? ' full' : '') + '"><dt>' + esc(f.h) + '</dt><dd>' + linkify(f.h, f.v) + '</dd></div>'; };
    $('#spFields').innerHTML = inKindLinkBox(s) + renderPacketDetail(s) + (key.length ? '<dl class="sp-facts">' + key.map(fact).join('') + '</dl>' : '') +
      '<details class="sp-all"><summary>Everything on the sheet (' + (key.length + rest.length) + ')</summary>' +
      (rest.length ? '<dl class="sp-facts">' + rest.map(fact).join('') + '</dl>' : '') +
      '<p class="hint">Row ' + s.row + ' on the sheet.' + (S.book.writable ? '' : ' Changes to these go on the sheet itself.') + '</p></details>';
    loadPacketLogo();
    var lb = $('#spFields [data-pklink]'); if (lb) lb.addEventListener('click', function () { getPacketLink(s, lb); });
    renderMarks(s, []);
    renderBanner(s);
    showEditActs(s);
    $('#spReceipt').classList.add('hidden'); $('#spReceipt').innerHTML = '';
    if (!isIn(s)) $('#spMoreBox').open = true;
    var mapUrl = s.address ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.address) : '';
    $('#spWalkIn').classList.toggle('hidden', !s.walkIn);
    $('#spWalkIn').innerHTML = s.walkIn ? '<b>Walk-in only.</b> Stop by in person with the printed form; they mail it back with a check or money order.' +
      (s.address ? ' <a href="' + esc(mapUrl) + '" target="_blank" rel="noopener">' + esc(s.address) + '</a>' : ' No address on the sheet yet.') : '';
    $('#spFormBtn').classList.toggle('hidden', !s.walkIn);
    renderChanges(s);

    var p = s.pick || {};
    $('#sp_division').value = p.division || '';
    $('#sp_team').value = p.team || (hasTeam(s.pick) || p.note ? '' : s.sheetTeam);
    $('#sp_note').value = p.note || '';
    $('#spTeamHint').textContent = hasTeam(s.pick) || p.note
      ? 'Set here' + (p.updatedAt ? ' on ' + p.updatedAt : '') + '. The Dashboard’s Uniforms and Jersey Order pages see it too.'
      : (s.sheetTeam ? 'From the sheet’s team column. Save to set it here.' : 'Not lined up with a team yet.');
    fillPickers();
    $('#spSaveStatus').textContent = '';
    loadLogo(s);
    $('#detailScrim').classList.remove('hidden');
    $('#sponsorSheet').classList.remove('hidden');
    if (!S.entry) { history.pushState({ sponsorSheet: true }, ''); S.entry = true; }
  }

  // Returning sponsor, new this season, and whether a banner is on file.
  function returning(s) { return !!(s.past || String(s.tierPrev || '').trim()); }
  function renderMarks(s, banners) {
    var badge = A().badge, prev = Number(S.book && S.book.season) - 1, bits = [];
    if (returning(s)) bits.push(badge('Returning sponsor', 'ok') + '<span>' + (s.tierPrev ? A().esc('Sponsored in ' + prev + ' at ' + s.tierPrev) : 'Sponsored before') + '</span>');
    else if (isIn(s)) bits.push(badge('New sponsor', 'muted'));
    if (banners.length) bits.push(badge(banners.length > 1 ? banners.length + ' banners on file' : 'Banner on file', 'muted'));
    $('#spMarks').innerHTML = bits.map(function (b) { return '<span class="sp-mark">' + b + '</span>'; }).join('');
  }
  // A name's words, for matching a banner to a renamed sponsor.
  function nameWords(n) {
    return String(n || '').toLowerCase().replace(/&/g, ' and ')
      .replace(/\b(inc|llc|co|corp|company|pc|p\.c|the|ltd|and)\b\.?/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
  }
  // The banners for a sponsor: the same name, or, when none has it, a banner
  // whose name is the sponsor's name with words left out (same first word, at
  // least two words), so a sponsor renamed on the sheet keeps its banner. A
  // banner that is exactly another sponsor's stays theirs. (Nate, Dec 4)
  function bannersFor(s) {
    var all = A().banners() || [];
    var exact = all.filter(function (b) { return nameKey(b.sponsorName) === s.key; });
    if (exact.length) return exact;
    var sw = nameWords(s.company);
    if (sw.length < 2) return [];
    var taken = {};
    sponsors().forEach(function (o) { taken[o.key] = true; });
    return all.filter(function (b) {
      var bw = nameWords(b.sponsorName);
      return bw.length >= 2 && bw[0] === sw[0] && !taken[nameKey(b.sponsorName)] &&
        bw.every(function (w) { return sw.indexOf(w) >= 0; });
    });
  }
  // The banner photos on file for this sponsor, small, so the board can see
  // whether the banner is current. Photos load through the signed-in backend.
  function renderBanner(s) {
    var box = $('#spBanner'), esc = A().esc;
    box.innerHTML = '<p class="hint">Looking for a banner…</p>';
    A().whenBannersLoaded().then(function () {
      if (S.current !== s) return;
      var list = bannersFor(s);
      renderMarks(s, list);
      if (!list.length) {
        box.innerHTML = '<p class="hint">No banner on file' + (s.owedBanner ? '. The sheet says they’re owed one.' : '.') + '</p>';
        return;
      }
      box.innerHTML = list.slice(0, 4).map(function (b) {
        var when = /^\d{4}-\d{2}-\d{2}/.test(String(b.updatedAt || '')) ? 'Updated ' + fmtDay(String(b.updatedAt).slice(0, 10)) + ', ' + String(b.updatedAt).slice(0, 4) : '';
        return '<div class="sp-bn" data-file="' + esc(b.driveFileId || '') + '">' +
          '<button class="sp-bn-thumb" type="button" aria-label="See the banner photo larger"><span class="sp-bn-ph"></span></button>' +
          '<div class="sp-bn-info"><b>' + esc(b.tier ? b.tier + ' banner' : 'Banner') + '</b>' +
          A().facts([b.hung ? 'Hung' : 'Not hung', b.condition, when]) + '</div>' +
          '<img class="sp-bn-big hidden" alt="Banner photo"></div>';
      }).join('') + (list.length > 4 ? '<p class="hint">' + (list.length - 4) + ' more in Banner stock.</p>' : '') +
        '<p class="hint">Check the photo matches their current name and logo.</p>';
      box.querySelectorAll('.sp-bn').forEach(function (el) {
        var id = el.dataset.file;
        if (!id) return;
        A().image(id, 'thumb').then(function (uri) {
          if (!uri || S.current !== s) return;
          var img = document.createElement('img'); img.src = uri; img.alt = '';
          var ph = el.querySelector('.sp-bn-ph'); if (ph) ph.replaceWith(img);
        });
        el.querySelector('.sp-bn-thumb').addEventListener('click', function () {
          var big = el.querySelector('.sp-bn-big');
          if (!big.classList.contains('hidden')) { big.classList.add('hidden'); return; }
          big.classList.remove('hidden');
          if (big.getAttribute('src')) return;
          A().image(id, 'full').then(function (uri) { if (uri) big.src = uri; else big.classList.add('hidden'); });
        });
      });
    }).catch(function () { if (S.current === s) box.innerHTML = '<p class="hint">Could not load the banners right now.</p>'; });
  }

  function fillPickers() {
    if (!S.teams) return;
    var esc = A().esc;
    var label = function (t) { return [t.sport, t.division].filter(Boolean).join(' '); };
    var divs = {};
    S.teams.forEach(function (t) { divs[label(t)] = 1; });
    $('#spDivisions').innerHTML = Object.keys(divs).sort().map(function (d) { return '<option value="' + esc(d) + '">'; }).join('');
    var d = String(($('#sp_division') || {}).value || '').trim().toLowerCase();
    var names = {};
    S.teams.forEach(function (t) { if (!d || label(t).toLowerCase() === d) names[t.team] = 1; });
    $('#spTeams').innerHTML = Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    $('#spTeamsFrom').textContent = S.teams.length
      ? 'Suggestions are the Dashboard’s ' + (S.teamsYear || 'latest') + ' teams. Type any name for a team not drafted yet.' : '';
  }

  function hide() {
    $('#sponsorSheet').classList.add('hidden');
    if ($('#detailSheet').classList.contains('hidden') && $('#seasonSheet').classList.contains('hidden')) $('#detailScrim').classList.add('hidden');
    S.current = null;
  }

  function close() {
    hide();
    if (S.entry) { S.entry = false; S.skipPop = true; history.back(); }
  }

  function saveTeam() {
    var s = S.current;
    if (!s) return;
    var payload = { action: 'sponsorTeamSave', company: s.company,
      division: $('#sp_division').value.trim(), team: $('#sp_team').value.trim(), note: $('#sp_note').value.trim() };
    $('#spSaveStatus').textContent = 'Saving…';
    return A().apiPost(payload).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      $('#spSaveStatus').textContent = res.message || 'Saved.';
      // Show it right away; the next Refresh reads it back from the backend.
      var old = (S.book.teams || []).filter(function (p) { return p.key === s.key; })[0] || {};
      S.book.teams = (S.book.teams || []).filter(function (p) { return p.key !== s.key; });
      if (payload.division || payload.team || payload.note || old.imageFileId) {
        S.book.teams.push({ key: s.key, company: s.company, division: payload.division, team: payload.team,
                            note: payload.note, imageFileId: old.imageFileId,
                            updatedAt: new Date().toISOString().slice(0, 10) });
      }
      render();
      setTimeout(close, 300);
    }).catch(function (err) {
      A().noteProblem('Sponsor team save failed', err);
      $('#spSaveStatus').textContent = A().sendErrorText(err, "Couldn't save. Check your signal, then tap Save again.");
    });
  }

  // A pick can hold only a logo; then the sheet's own team still counts.
  function hasTeam(p) { return !!(p && (p.division || p.team)); }

  // ---------- team page logo ----------
  //
  // The logo Ballclub shows as "Sponsored by" on the team's page. One the
  // board sets here wins; otherwise a PNG/JPG logo the sponsor sent through
  // their reply form, else the one in the league's Sponsor Logos folder whose
  // name matches. All stay in Drive, read through the backend.

  function showLogo(img, from) {
    var el = $('#spLogo');
    if (img && img.base64) {
      el.src = 'data:' + img.mime + ';base64,' + img.base64;
      el.classList.remove('hidden');
    } else {
      el.removeAttribute('src');
      el.classList.add('hidden');
    }
    $('#spLogoFrom').textContent = from === 'set' ? 'Set here.'
      : from === 'form' ? 'From the logo they sent with their reply form. Choose one to use a different one.'
      : from === 'library' ? "From the league's Sponsor Logos folder in Drive. Choose one to use a different one."
      : 'No logo yet. The team page shows just the name until one is set.';
    $('#spLogoRemove').classList.toggle('hidden', from !== 'set');
  }

  function loadLogo(s) {
    showLogo(null, '');
    $('#spLogoFrom').textContent = 'Loading logo…';
    $('#spLogoStatus').textContent = '';
    A().apiPost({ action: 'sponsorTeamLogo', company: s.company, get: true }).then(function (res) {
      if (S.current !== s) return;
      if (!res.ok) throw A().backendError(res.error || 'Could not load the logo.');
      showLogo(res.image, res.source);
    }).catch(function (err) {
      if (S.current !== s) return;
      $('#spLogoFrom').textContent = 'Could not load the logo.';
      A().noteProblem('Sponsor logo load failed', err);
    });
  }

  function saveLogo(photo) {
    var s = S.current;
    if (!s) return;
    $('#spLogoStatus').textContent = photo ? 'Saving…' : 'Removing…';
    return A().apiPost({ action: 'sponsorTeamLogo', company: s.company, photo: photo || '' }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      $('#spLogoStatus').textContent = res.message || 'Saved.';
      if (S.current === s) loadLogo(s);
      loadLogos();   // the card shows the new logo too
      setTimeout(function () { $('#spLogoStatus').textContent = res.message || 'Saved.'; }, 50);
    }).catch(function (err) {
      A().noteProblem('Sponsor logo save failed', err);
      $('#spLogoStatus').textContent = A().sendErrorText(err, "Couldn't save. Check your signal, then try again.");
    });
  }

  function pickLogo(e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { $('#spLogoStatus').textContent = 'That logo is larger than 5 MB.'; return; }
    var reader = new FileReader();
    reader.onload = function () { saveLogo(String(reader.result)); };
    reader.onerror = function () { $('#spLogoStatus').textContent = 'Could not read that file.'; };
    reader.readAsDataURL(file);
  }

  // ---------- wire up ----------

  function wire() {
    // The short Show list; the older views come back when a count asks for one.
    var more = $('#spFilterMore');
    if (more && more.content) Array.prototype.forEach.call(more.content.querySelectorAll('option'), function (o) { FILTER_MORE[o.value] = o.textContent; });
    $('#spFilter').addEventListener('change', function (e) {
      if (e.target.value === '__more') { S.moreFilters = true; e.target.value = S.filter; render(); return; }
      S.filter = e.target.value; render();
    });
    $('#spSteps').addEventListener('click', function (e) { var b = e.target.closest('button[data-st]'); if (b) stepAct(b); });
    $('#spSearch').addEventListener('input', function (e) { S.search = e.target.value; render(); });
    $('#spOwner').addEventListener('change', function (e) { S.owner = e.target.value; render(); });
    $('#spRefresh').addEventListener('click', function () { load(true); });
    $('#spQuick').addEventListener('click', function (e) {
      var q = e.target.closest('[data-q]'); if (q) { quickTap(q.dataset.q); return; }
      var a = e.target.closest('[data-qa]'); if (a) quickAct(a);
    });
    keepReportsState();
    $('#spMine').addEventListener('click', mineAct);
    $('#spMine').addEventListener('change', mineChange);
    $('#spAddForm').addEventListener('submit', addContact);
    $('#spa_tier').addEventListener('change', addLevelPicked);
    $('#spaFill').addEventListener('click', fillFromForm);
    $('#spAddForm').addEventListener('reset', function () { setTimeout(addLevelPicked, 0); });
    $('#spPayForm').addEventListener('submit', findPayer);
    // Folding Add sponsor or Record a payment shut puts it away again.
    $$('#spAddBox, #spPayBox').forEach(function (d) {
      d.addEventListener('toggle', function () { if (!d.open) d.classList.remove('sp-open'); });
    });
    $('#spPayMatches').addEventListener('click', function (e) { var b = e.target.closest('button[data-pay]'); if (b) pickPayer(b); });
    $('#spEditBtn').addEventListener('click', startEdit);
    holdable($('#spSaveBtn'), askSave, saveEdit);
    holdable($('#spPaidBtn'), function () { return 'mark ' + S.current.company + ' paid'; }, markPaid);
    holdable($('#spContactBtn'), function () { return 'mark ' + S.current.company + ' contacted'; }, markContacted);
    holdable($('#spNoBtn'), function () { return S.current.company + ' is not sponsoring'; }, markNotSponsoring);
    holdable($('#spPrizeBtn'), function () { return isPrize(S.current) ? S.current.company + ' is not a Hit-a-thon prize' : S.current.company + ' gives a Hit-a-thon prize'; }, markPrize);
    holdable($('#spAssignBtn'), askAssign, assignTo);
    $('#spWalkBtn').addEventListener('click', toggleWalkIn);
    $('#spFormBtn').addEventListener('click', printForm);
    $('#spArea').addEventListener('change', function (e) { S.area = e.target.value; render(); });
    $('#spReceipts').addEventListener('click', function (e) { var b = e.target.closest('button[data-rc]'); if (b) receiptAct(b); });
    $('#spNudges').addEventListener('click', function (e) { var b = e.target.closest('button[data-nd]'); if (b) nudgeAct(b); });
    $('#spOutreach').addEventListener('click', function (e) { var b = e.target.closest('button[data-or]'); if (b) outreachAct(b); });
    $('#spOutreach').addEventListener('change', outreachChange);
    $('#spFollowups').addEventListener('click', function (e) { var b = e.target.closest('button[data-fu]'); if (b) fuAct(b); });
    $('#spOrTabs').addEventListener('click', function (e) { var b = e.target.closest('button[data-orsub]'); if (b) setOrSub(b.dataset.orsub); });
    $('#spPipe').addEventListener('click', function (e) { var b = e.target.closest('button[data-pp]'); if (b) ppAct(b); });
    $('#spPipe').addEventListener('change', function (e) { if (e.target.matches('select[data-pp="owner"]')) { S.ppOwner = e.target.value; renderPipe(); } });
    $('#spPipe').addEventListener('toggle', function (e) {
      var d = e.target; if (!d.matches || !d.matches('details.pp-sec')) return;
      var v = ppShut(); v[d.dataset.k] = !d.open;
      try { localStorage.setItem('lybsPpShut', JSON.stringify(v)); } catch (x) { }
    }, true);
    $('#spPayRem').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-pr="preview"]'); if (!b) return;
      var li = b.closest('.or-item');
      showPayNudge(rowPreview(li), Number(li.dataset.row), li.querySelector('.rc-msg'));
    });
    $('#spFollowups').addEventListener('change', fuChange);
    if ($('#spWelcome')) $('#spWelcome').addEventListener('click', function (e) { var b = e.target.closest('button[data-wl]'); if (b) welcomeAct(b); });
    if ($('#spWelcome')) $('#spWelcome').addEventListener('change', function (e) {
      var t = e.target; if (!t.matches('select[data-wl]')) return;
      S.wlLast = '';
      if (t.dataset.wl === 'sender') S.wlSender = t.value; else S.wlFilter = t.value;
      renderWelcome();
    });
    $('#spClose').addEventListener('click', close);
    $('#detailScrim').addEventListener('click', function () { if (S.current) close(); });
    $('#spSave').addEventListener('click', saveTeam);
    $('#spLogoFile').addEventListener('change', pickLogo);
    $('#spLogoRemove').addEventListener('click', function () { saveLogo(''); });
    $('#sp_division').addEventListener('input', fillPickers);
    window.addEventListener('popstate', function () {
      if (S.skipPop) { S.skipPop = false; return; }
      if (S.entry) { S.entry = false; hide(); }
    });
  }

  // ---------- outreach ----------
  // The first "would you sponsor us?" email, to businesses nobody has reached
  // yet. Pick who it's from, tick up to the batch limit, preview any of them
  // (To and the greeting side by side), and send on a second tap. Every
  // sponsor gets its own email with only their address in To. Rows the
  // server holds can't be ticked; rows that need a look start unticked.

  function loadOutreach() {
    if (S.book && !canEdit()) { var b = $('#spOutreach'); if (b) b.classList.add('hidden'); return; }
    side({ action: 'outreachList' }, function (res) {
      if (!res || !res.ok || !canEdit()) return;
      var keep = S.outreach ? S.outreach.picked : {};
      S.outreach = res; S.outreach.picked = keep || {};
      renderOutreach();
    }).catch(function () { /* the box stays hidden */ });
  }

  function markSentBack() {
    var h = SENT_BACK; SENT_BACK = '';
    A().apiPost({ action: 'allowSent', sent: h }).then(function (r) {
      var t = r.ok ? '✓ ' + (r.message || 'Marked as sent.') : (r.error || 'That send could not be marked. Tap I sent it on the row.');
      S.orLast = '<span class="' + (r.ok ? 'sp-done' : 'or-flag hold') + '">' + A().esc(t) + '</span>';
      S.wlLast = r.ok ? r.message : '';
      S.orOpen = {}; S.wlOpen = {};
      loadOutreach(); loadWelcome();
    }).catch(function () { S.orLast = 'Could not reach the backend to mark it. Tap I sent it on the row.'; loadOutreach(); });
  }

  function orKey(i) { return i.row + '|' + i.company; }
  // The name as it reads in the lists: the sheet's note in brackets, like a
  // town, is left off (Nate, Nov 30), the same as the emails already do. The
  // sheet keeps its name, since the app matches rows and its send log by it.
  function shownName(n) { var b = String(n || '').replace(/\s*\([^)]*\)/g, ' ').replace(/\s{2,}/g, ' ').trim(); return b || String(n || ''); }
  // Not contacted, has an email, nothing holding it, not sent: ready to go.
  var OR_READY = '__ready';
  function orReady(i) { return i.status === 'Not contacted' && !!i.email && !i.hold.length && !i.sent && !i.review && !i.dnc; }
  // Which group a row sits in (Nate, Nov 22): ready ones on top as the next
  // batch, then ones that need a look, then what's already gone; anything that
  // can't be sent goes to Needs attention at the end, and businesses set aside
  // go to For review at the very bottom.
  function orGroup(i) {
    if (i.dnc) return 'dnc';
    if (i.sent) return 'sent';
    if (i.review) return 'review';
    if (!i.email || i.hold.length) return 'attn';
    if (i.look.length) return 'look';
    return 'ready';
  }
  function orShown() {
    var O = S.outreach, f = S.orFilter || { status: 'Not contacted', owner: '' };
    return O.items.filter(function (i) {
      if (f.status === OR_READY) { if (!orReady(i)) return false; }
      else if (f.status && i.status !== f.status && !i.review && !i.dnc) return false;
      if (f.owner === '-') return !i.owner;
      if (f.owner && i.owner !== f.owner) return false;
      return true;
    });
  }
  function orPicked() {
    var O = S.outreach;
    return O.items.filter(function (i) { return O.picked[orKey(i)] && !i.hold.length && !i.sent && !i.review && !i.dnc && !!i.email; });
  }
  function orSender() {
    var O = S.outreach, ok = O.senders.filter(function (x) { return x.ok; });
    var cur = O.senders.filter(function (x) { return x.id === S.orSender && x.ok; })[0];
    return cur || ok[0] || null;
  }

  function orRow(i, oneByOne) {
    var O = S.outreach, esc = A().esc, k = orKey(i), g = orGroup(i);
    var can = g === 'ready' || g === 'look', on = can && !!O.picked[orKey(i)];
    var tuck = [];
    if (i.dnc) tuck.push('<button class="linkish" type="button" data-or="undnc">Back to outreach</button>');
    else {
      if (!i.sent) tuck.push(i.review ? '<button class="linkish" type="button" data-or="unreview">Back to outreach</button>'
                                      : '<button class="linkish" type="button" data-or="review">Set aside for review</button>');
      tuck.push('<button class="linkish" type="button" data-or="dnc">Do not contact</button>');
    }
    return '<li class="or-item" data-k="' + esc(k) + '"><div class="or-row">' +
      (oneByOne ? '' : can ? '<input type="checkbox" aria-label="Send to ' + esc(shownName(i.company)) + '"' + (on ? ' checked' : '') + '>' : '') +
      '<div class="or-main"><b>' + esc(shownName(i.company)) + '</b>' +
      '<div class="or-to">' + (i.email ? 'To ' + esc(i.email) : 'No email') + ' · Hi ' + esc(i.greet) + ',' + (i.past === 'last' ? ' · sponsored last season' : i.past ? ' · past sponsor' : '') + (i.owner ? ' · ' + esc(i.owner) : '') + '</div>' +
      (i.sent ? '<p class="or-flag">Emailed ' + esc(fmtDay(i.sent.at)) + '.</p>' : '') +
      (i.dnc ? '<p class="or-flag hold">Do not contact' + (i.dnc.at ? ' since ' + esc(fmtDay(i.dnc.at)) : i.dnc.sheet ? ' (Notes on the sheet)' : '') + (i.dnc.why ? ': ' + esc(i.dnc.why) : '') + '.</p>' : '') +
      (g === 'review' || g === 'dnc' ? '' : i.hold.map(function (t) { return '<p class="or-flag hold">' + esc(t) + '</p>'; }).join('')) +
      (g === 'look' || g === 'review' ? i.look.map(function (t) { return '<p class="or-flag look">Look: ' + esc(t) + '</p>'; }).join('') : '') +
      '</div>' + (can ? '<button class="btn small" type="button" data-or="preview">Preview</button>' : '') +
      '</div>' + (oneByOne && can && O.linksOk ? '<div class="rc-acts">' + (S.orOpen && S.orOpen[k]
        ? '<button class="btn small primary" type="button" data-or="done">I sent it</button>' + (S.orOpen[k].allow ? '' : gmailLinks(S.orOpen[k]))
        : oneByOne === 'allow' ? '<button class="btn small primary" type="button" data-or="allow">' + (i.look.length ? 'Looked, send from my Gmail' : 'Send from my Gmail') + '</button>'
        : '<button class="btn small primary" type="button" data-or="open">' + (i.look.length ? 'Looked, open in Gmail' : 'Open in Gmail') + '</button>') + '</div>' : '') +
      '<div class="or-tuck">' + tuck.join('') + '</div>' +
      '<div class="rc-preview hidden"></div></li>';
  }
  function orGroups(shown, oneByOne, lim) {
    var O = S.outreach, by = { ready: [], look: [], sent: [], attn: [], review: [], dnc: [] };
    shown.forEach(function (i) { by[orGroup(i)].push(i); });
    var list = function (rows) { return '<ul class="or-list">' + rows.map(function (i) { return orRow(i, oneByOne); }).join('') + '</ul>'; };
    var box = function (key, title, hint, rows, open) {
      if (!rows.length) return '';
      return '<details class="rc-box or-grp or-' + key + '"' + (open ? ' open' : '') + '><summary><b>' + title + ' (' + rows.length + ')</b></summary>' +
        (hint ? '<p class="hint">' + hint + '</p>' : '') + list(rows) + '</details>';
    };
    var n = orPicked().length;
    var out = '<section class="or-grp or-ready"><h4>Ready to send (' + by.ready.length + ')</h4>' +
      (by.ready.length
        ? (oneByOne ? '' : '<p class="hint">The next batch of ' + lim + ' is ticked. Send it, and the next batch comes up ticked.</p>' +
            '<div class="or-foot"><button class="btn primary" type="button" data-or="send"></button><span class="hint or-count"></span>' +
            (n ? '<button class="linkish" type="button" data-or="clear">Untick all</button>' : '<button class="linkish" type="button" data-or="pick">Tick the next ' + lim + '</button>') + '</div>') +
          list(by.ready)
        : '<p class="hint">Nothing is ready to send right now.</p>') + '</section>';
    out += box('look', 'Needs a look first', 'Preview each one and tick it if it looks right. It goes with the next batch.', by.look, false);
    out += box('sent', 'Already emailed', '', by.sent, false);
    out += box('attn', 'Needs attention, can’t be sent', 'These have no email address or something on the sheet stops them. Fix the sheet and they move up.', by.attn, false);
    out += box('review', 'For review', 'Set aside. Nothing goes to these until you put them back.', by.review, true);
    out += box('dnc', 'Do not contact', 'They said no. Nothing goes to these from here, this season or next, until you put them back.', by.dnc, false);
    return out;
  }

  function renderOutreach() {
    var box = $('#spOutreach'), esc = A().esc, O = S.outreach;
    if (!box) return;
    if (!O || !canEdit()) { box.classList.add('hidden'); syncSpTabs(); return; }
    box.classList.remove('hidden');
    var f = S.orFilter || (S.orFilter = { status: 'Not contacted', owner: '' });
    var notYet = O.items.filter(function (i) { return i.status === 'Not contacted' && !i.sent; });
    var noMail = notYet.filter(function (i) { return !i.email; }).length;
    var statuses = [], owners = [];
    O.items.forEach(function (i) {
      if (statuses.indexOf(i.status) < 0) statuses.push(i.status);
      if (i.owner && owners.indexOf(i.owner) < 0) owners.push(i.owner);
    });
    owners.sort();
    var opt = function (v, label, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    var sender = orSender(), compose = !!(sender && sender.how === 'compose'), allow = !!(sender && sender.how === 'allow');
    var oneByOne = allow ? 'allow' : compose ? 'compose' : '';
    var shown = orShown();
    var lim = Math.min(O.batchMax, O.dayLeft);
    // The next batch comes ticked, so sending is Send and Tap again.
    if (!oneByOne && !S.orUnpicked && !orPicked().length) {
      shown.filter(function (i) { return orGroup(i) === 'ready'; }).slice(0, lim).forEach(function (i) { O.picked[orKey(i)] = 1; });
    }
    var nReady = shown.filter(function (i) { return orGroup(i) === 'ready'; }).length;
    var html = '<h3>New asks · ' + nReady + ' ready to send' + (noMail ? ' · ' + noMail + ' with no email' : '') + '</h3>' +
      '<p class="hint"><b>The first email asking a business to sponsor</b>, for businesses nobody has reached out to yet. The ones that don’t answer get follow-ups on their own schedule, under Follow-ups.</p>' +
      (allow
        ? '<p class="hint">Each email goes from your own Gmail, signed by you. The first time, Google asks you to Allow it once (only "send email as you"). Tap Send on a row, then Back to the app on the page that opens. Your emails link to the levels on the league site.</p>'
        : compose
        ? '<p class="hint">Each email opens filled in, in your own Gmail, so it comes from you and is signed by you. Press Send there, then tap I sent it here so the sheet shows Contacted. Your emails link to the levels on the league site.</p>'
        : '<p class="hint">Each business gets its own email with only its address in To. Nothing goes out until you tap Send twice. ' +
          'Sent rows are marked Contacted on the sheet.' + (O.packet ? ' The packet PDF is attached.' : ' The packet isn’t attached; the email links to the levels on the league site.') + '</p>') +
      (O.linksOk ? '' : '<p class="or-flag hold">The sponsor page and sign-up links aren’t set, so nothing can go out.</p>') +
      '<div class="or-top">' +
        '<label>From <select data-or="sender">' + O.senders.map(function (x) {
          return '<option value="' + esc(x.id) + '"' + (sender && x.id === sender.id ? ' selected' : '') + (x.ok ? '' : ' disabled') + '>' + esc(x.label) + (x.ok ? '' : ' (not set up)') + '</option>';
        }).join('') + '</select></label>' +
        '<label>Status <select data-or="status">' + opt('', 'Any', f.status) + statuses.map(function (s) { return opt(s, s, f.status); }).join('') + '</select></label>' +
        '<label>Owner <select data-or="owner">' + opt('', 'Anyone', f.owner) + opt('-', 'No owner', f.owner) + owners.map(function (s) { return opt(s, s, f.owner); }).join('') + '</select></label>' +
      '</div>' +
      (sender ? '' : '<p class="or-flag hold">' + esc(O.senders.map(function (x) { return x.why; }).filter(Boolean).join(' ')) + '</p>') +
      orGroups(shown, oneByOne, lim) +
      '<div class="rc-msg or-msg" role="status">' + (S.orLast || '') + '</div>';
    box.innerHTML = html;
    orFoot();
    syncSpTabs();
  }
  function orFoot() {
    var O = S.outreach, n = orPicked().length, btn = $('#spOutreach [data-or="send"]');
    if (!btn) return;
    delete btn.dataset.armed;
    btn.disabled = !(n && orSender() && O.linksOk);
    btn.textContent = 'Send ' + n + ' separate email' + (n === 1 ? '' : 's');
    $('#spOutreach .or-count').textContent = n + ' ticked · up to ' + O.batchMax + ' at a time · ' + O.dayLeft + ' left today';
  }

  function outreachChange(e) {
    var t = e.target, O = S.outreach;
    if (t.matches('select[data-or]')) {
      var k = t.dataset.or;
      S.orLast = '';
      if (k === 'sender') S.orSender = t.value;
      else S.orFilter[k] = t.value;
      renderOutreach();
      return;
    }
    if (t.matches('.or-item input[type=checkbox]')) {
      var li = t.closest('.or-item'), key = li.dataset.k;
      if (t.checked && orPicked().length >= Math.min(O.batchMax, O.dayLeft)) {
        t.checked = false;
        $('#spOutreach .or-msg').textContent = 'That’s the most for one batch. Send these first.';
        return;
      }
      if (t.checked) O.picked[key] = 1; else { delete O.picked[key]; if (!orPicked().length) S.orUnpicked = true; }
      orFoot();
    }
  }

  function outreachAct(btn) {
    var O = S.outreach, esc = A().esc, msg = $('#spOutreach .or-msg'), k = btn.dataset.or;
    if (k === 'pick') {
      var room = Math.min(O.batchMax, O.dayLeft) - orPicked().length;
      S.orUnpicked = false;
      orShown().forEach(function (i) {
        if (room > 0 && orGroup(i) === 'ready' && !O.picked[orKey(i)]) { O.picked[orKey(i)] = 1; room--; }
      });
      renderOutreach();
      return;
    }
    if (k === 'clear') { O.picked = {}; S.orUnpicked = true; renderOutreach(); return; }
    if (k === 'review' || k === 'unreview' || k === 'dnc' || k === 'undnc') {
      var rl = btn.closest('.or-item'), ri = O.items.filter(function (i) { return orKey(i) === rl.dataset.k; })[0];
      if (!ri) return;
      btn.disabled = true; msg.textContent = 'Saving…';
      var body = k === 'dnc' || k === 'undnc'
        ? { action: 'outreachDoNotContact', row: ri.row, company: ri.company, undo: k === 'undnc' }
        : { action: 'outreachReview', row: ri.row, company: ri.company, undo: k === 'unreview' };
      A().apiPost(body).then(function (r) {
        if (!r.ok) { btn.disabled = false; msg.textContent = r.error || 'That did not save.'; return; }
        delete O.picked[orKey(ri)];
        S.orLast = '<span class="sp-done">✓ ' + esc(r.message) + '</span>';
        loadOutreach();
      }).catch(function () { btn.disabled = false; msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (k === 'preview') {
      var li = btn.closest('.or-item'), it = O.items.filter(function (i) { return orKey(i) === li.dataset.k; })[0];
      var pv = rowPreview(li), sender = orSender();
      msg.textContent = 'Building the preview…';
      A().apiPost({ action: 'outreachPreview', row: it.row, company: it.company, sender: sender ? sender.id : 'mine' }).then(function (res) {
        msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
        if (!res.ok) return;
        framePane(pv, res.subject, res.html, '',
          '<dl class="or-side"><dt>To</dt><dd>' + esc(res.to || 'no address') + '</dd>' +
          '<dt>Greeting</dt><dd>Hi ' + esc(res.greet) + ',</dd>' +
          '<dt>Contact</dt><dd>' + esc(res.contact || 'none on the sheet') + '</dd>' +
          '<dt>From</dt><dd>' + esc(sender ? sender.label : 'nobody set up yet') + '</dd></dl>' +
          res.hold.concat(res.look).map(function (t) { return '<p class="or-flag look">' + esc(t) + '</p>'; }).join(''));
      }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (k === 'allow') {
      var al = btn.closest('.or-item'), ai = O.items.filter(function (i) { return orKey(i) === al.dataset.k; })[0], ak = al.dataset.k;
      if (!ai) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = '1'; btn.dataset.was = btn.textContent;
        btn.textContent = 'Tap again to send to ' + ai.email;
        setTimeout(function () { if (btn.isConnected && btn.dataset.armed && !btn.disabled) { delete btn.dataset.armed; btn.textContent = btn.dataset.was; } }, 6000);
        return;
      }
      var aw = gmailWindow();
      btn.disabled = true; msg.textContent = 'Getting it ready…';
      A().apiPost({ action: 'outreachTicket', row: ai.row, company: ai.company, email: ai.email, looked: ai.look.length > 0 }).then(function (r) {
        if (!r.ok || !r.open) { if (aw) aw.close(); btn.disabled = false; delete btn.dataset.armed; btn.textContent = btn.dataset.was; msg.textContent = r.error || 'That did not go through. Nothing was sent.'; return; }
        S.orOpen = S.orOpen || {}; S.orOpen[ak] = { allow: true, open: r.open };
        var went = sendWindowGo(aw, r.open);
        S.orLast = esc(went ? 'Sending ' + shownName(ai.company) + ' from your Gmail in the new tab. Tap Back to the app there when it says Sent.'
                            : 'Your browser blocked the new tab. Allow pop-ups for this site and tap Send again.');
        if (!went) delete S.orOpen[ak];
        renderOutreach();
      }).catch(function () { if (aw) aw.close(); btn.disabled = false; msg.textContent = 'Could not reach the backend. Nothing was sent.'; });
      return;
    }
    if (k === 'open' || k === 'done') {
      var ol = btn.closest('.or-item'), oi = O.items.filter(function (i) { return orKey(i) === ol.dataset.k; })[0], ok2 = ol.dataset.k;
      if (!oi) return;
      S.orOpen = S.orOpen || {};
      if (k === 'open') {
        var win = gmailWindow();
        btn.disabled = true; msg.textContent = 'Filling in the email…';
        A().apiPost({ action: 'outreachCompose', row: oi.row, company: oi.company, email: oi.email, looked: oi.look.length > 0 }).then(function (r) {
          if (!r.ok) { if (win) win.close(); btn.disabled = false; msg.textContent = r.error || 'Could not fill in the email.'; return; }
          S.orOpen[ok2] = r;
          var went = gmailGo(win, r);
          S.orLast = esc((went ? 'Opened ' + shownName(oi.company) + ' in your Gmail.' : 'Tap Open in Gmail again for ' + shownName(oi.company) + '.') + ' Press Send there, then tap I sent it.');
          renderOutreach();
        }).catch(function () { if (win) win.close(); btn.disabled = false; msg.textContent = 'Could not reach the backend. Try again.'; });
        return;
      }
      btn.disabled = true; msg.textContent = 'Saving…';
      A().apiPost({ action: 'outreachSent', row: oi.row, company: oi.company, email: oi.email }).then(function (r) {
        if (!r.ok) { btn.disabled = false; msg.textContent = r.error || 'That did not save.'; return; }
        delete S.orOpen[ok2];
        S.orLast = '<span class="sp-done">✓ ' + esc(r.message) + '</span>';
        msg.innerHTML = S.orLast;
        load(true);
      }).catch(function () { btn.disabled = false; msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (k === 'send') {
      var list = orPicked(), sd = orSender();
      if (!list.length || !sd) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = '1';
        btn.textContent = 'Tap again to send ' + list.length + ' email' + (list.length === 1 ? '' : 's') + ', one per business';
        msg.textContent = 'From ' + sd.label + ' to: ' + list.map(function (i) { return shownName(i.company); }).join(', ') + '.';
        setTimeout(function () { if (btn.isConnected && !btn.disabled && btn.dataset.armed) { orFoot(); msg.textContent = ''; } }, 8000);
        return;
      }
      btn.disabled = true; msg.textContent = 'Sending, one at a time…';
      A().apiPost({ action: 'outreachSend', sender: sd.id, items: list.map(function (i) {
        return { row: i.row, company: i.company, email: i.email, looked: i.look.length > 0 };
      }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; delete btn.dataset.armed; msg.textContent = r.error || 'That did not go through. Nothing was sent.'; return; }
        O.picked = {};
        var bad = (r.results || []).filter(function (x) { return !x.sent; });
        S.orLast = '<span class="sp-done">✓ ' + esc(r.message) + '</span>' +
          (bad.length ? '<ul class="or-res">' + bad.map(function (x) { return '<li>' + esc(x.company) + ': ' + esc(x.error) + '</li>'; }).join('') + '</ul>' : '');
        msg.innerHTML = S.orLast;
        if (r.sent) load(true);
        else loadOutreach();
      }).catch(function () { btn.disabled = false; delete btn.dataset.armed; msg.textContent = 'Could not reach the backend. Some may have gone. Refresh before sending again.'; });
    }
  }

  // ---------- Outreach: First emails / Follow-ups ----------
  function payRemItems() {
    if (!S.book || !canEdit()) return [];
    return sponsors().filter(payNudgeDue).sort(function (a, b) { return (b.amount - a.amount) || a.company.localeCompare(b.company); });
  }
  function orCounts() {
    return {
      steps: ppYours(),
      first: S.outreach ? S.outreach.items.filter(orReady).length : 0,
      follow: payRemItems().length + (S.fu ? S.fu.items.filter(fuReady).length : 0) +
        (S.nudges && S.nudges.current && S.nudges.started ? S.nudges.items.filter(function (i) { return i.status === 'ready'; }).length : 0)
    };
  }
  function orSub() {
    if (S.orSub) return S.orSub;
    try { var v = localStorage.getItem('lybsOrSub2'); if (OR_SUB[v]) return v; } catch (e) { }
    return 'steps';
  }
  function applyOrSub() {
    var on = S.mode === 'outreach', sub = orSub();
    Object.keys(OR_SUB).forEach(function (k) {
      OR_SUB[k].forEach(function (job) { var b = $(SP_BOX[job]); if (b) b.classList.toggle('sp-subhide', on && k !== sub); });
    });
    renderOrTabs();
  }
  function setOrSub(k) {
    if (!OR_SUB[k]) return;
    S.orSub = k;
    try { localStorage.setItem('lybsOrSub2', k); } catch (e) { }
    applyMode();
  }
  function renderOrTabs() {
    var box = $('#spOrTabs'); if (!box) return;
    if (!canEdit()) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var n = orCounts(), sub = orSub();
    var btn = function (k, label, c) {
      return '<button type="button" role="tab" class="sp-subtab' + (k === sub ? ' on' : '') + '" data-orsub="' + k + '" aria-selected="' + (k === sub) + '">' +
        label + (c ? '<span class="tab-badge">' + (c > 99 ? '99+' : c) + '</span>' : '') + '</button>';
    };
    box.innerHTML = btn('steps', 'Steps', n.steps) + btn('first', 'New asks', n.first) + btn('follow', 'Follow-ups', n.follow);
  }
  function renderPayRem() {
    var box = $('#spPayRem'), esc = A().esc;
    if (!box) return;
    if (!S.book || !canEdit()) { box.classList.add('hidden'); return; }
    var items = payRemItems();
    box.classList.remove('hidden');
    box.innerHTML = '<h3>Payment reminders · ' + items.length + ' due</h3>' +
      '<p class="hint">Said yes about a week ago (or a week since the last reminder) and not paid yet. Preview the reminder, then tap Send. Nothing goes out until you do.</p>' +
      (items.length ? '<ul class="or-list">' + items.map(function (s) {
        var from = payNudgeFrom(s);
        return '<li class="or-item rc-item" data-row="' + s.row + '"><div class="or-row"><div class="or-main"><b>' + esc(s.company) + '</b>' +
          '<div class="or-to">' + esc([s.tier, s.amount ? fmtMoney(s.amount) : '', s.email ? 'To ' + s.email : ''].filter(Boolean).join(' · ')) + '</div>' +
          '<p class="hint">' + esc(s.signed ? 'Said yes ' + fmtDay(s.signed) : 'No sign-up day on the sheet') +
            esc(s.lastFollow && s.lastFollow >= s.signed ? ' · last reminder ' + fmtDay(s.lastFollow) : '') + '</p>' +
          '<div class="rc-msg" role="status"></div></div>' +
          '<button class="btn small" type="button" data-pr="preview">Preview</button></div>' +
          '<div class="rc-preview hidden"></div></li>';
      }).join('') + '</ul>' : '<p class="hint">No payment reminders are due right now.</p>');
    renderOrTabs();
  }

  // ---------- Outreach: Steps ----------
  // Every sponsor's step, in the order it happens, and the one thing to do
  // next (Nate, Nov 30): reached out; then yes, no, or no reply; signed up
  // (site form, email or the mailed sheet); paid; packet sent; packet back;
  // then listing, jersey and banner. A no gets a thank-you he sends himself.
  // No reply after both follow-ups gets marked "Didn't respond", which is not
  // a no. Hit-a-thon prize donors stay out. Each step is one line in PIPE, so
  // another one is easy to add.
  var DIDNT_RESPOND = 'Didn’t respond', PP_NOREPLY_DAYS = 7, PP_THANKS = 'Thank-you';
  var PIPE = [
    { k: 'reach', t: 'Not reached out yet', todo: 'ready for a first email' },
    { k: 'wrote', t: 'Wrote back', todo: 'to answer' },
    { k: 'wait', t: 'Reached out, waiting on a reply', todo: 'have a follow-up email ready to send' },
    { k: 'noreply', t: 'No reply after both follow-ups', todo: 'to mark didn’t respond' },
    { k: 'no', t: 'Said no', todo: 'need a thank-you' },
    { k: 'gone', t: 'Didn’t respond' },
    { k: 'yes', t: 'Signed up, not paid', todo: 'have a payment reminder due' },
    { k: 'paid', t: 'Paid, send their packet', todo: 'to send' },
    { k: 'pksent', t: 'Packet sent, waiting for it back' },
    { k: 'pkback', t: 'Packet back: listing, jersey, banner', todo: 'to finish' },
    { k: 'done', t: 'All set' }
  ];
  var PP_SHUT_DEFAULT = { reach: true, wait: true, gone: true, done: true, pksent: true };
  function ppShut() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem('lybsPpShut') || 'null'); } catch (e) { }
    return v && typeof v === 'object' ? v : Object.assign({}, PP_SHUT_DEFAULT);
  }
  // Follow-up state for a row: every owner's rows when that list has come
  // in, else the signed-in person's own.
  function ppFu(s) {
    var F = S.ppFu || S.fu;
    if (!F || !F.items) return null;
    return F.items.filter(function (i) { return Number(i.row) === Number(s.row) && nameKey(i.company) === s.key; })[0] || null;
  }
  function ppDay(v) { var d = sheetDay(v); return d ? fmtDay(d) : String(v || ''); }
  // "2026-12-01 Thank-you" in Last follow-up: the day the thank-you went.
  function ppThanked(s) {
    var c = colOf(mainTab(), /^last follow/), v = c < 0 ? '' : String(s.cells[c] || '');
    return /thank/i.test(v) ? sheetDay(v) || 'yes' : '';
  }
  // What's left once their packet is back: their team (the jersey) and
  // their banner. The listing comes from what they sent in the packet.
  function ppLeft(s) {
    var left = [];
    if (!s.team) left.push('pick their team for the jersey');
    var bn = (A().banners && A().banners()) ? bannersFor(s) : [];
    if (s.owedBanner || !bn.length) left.push('their banner');
    return left;
  }
  // One sponsor: its step, its next move, and the buttons for it.
  // cls: 'you' when the next move is the board's, 'wait' when it's theirs.
  function ppItem(s) {
    if (!s || isPrize(s)) return null;
    var b = function (k, label, main) { return [k, label, !!main]; };
    var yn = [b('yes', 'They said yes'), b('no', 'They said no')];
    var mail = /@/.test(String(s.email || ''));
    if (isIn(s) || saidYes(s)) {
      var st = stepsOf(s);
      if (!st.paid.done) {
        var pn = payNudgeStatus(s), ready = pn && pn.state === 'ready', canRemind = pn && pn.state !== 'off';
        var when = s.signed ? 'Signed up ' + fmtDay(s.signed) + '. ' : 'No sign-up day: it was typed into the sheet by hand, so its reminder counts as due now. ';
        return { k: 'yes', cls: ready ? 'you' : 'wait', next: when + (pn ? pn.text.replace(' (Outreach, Follow-ups)', '') + '.' : 'Mark paid when the money comes in.'), lc: true,
                 acts: (canRemind ? [b('remind', 'Preview reminder', ready)] : []).concat([b('paid', 'Mark paid', !ready)], s.signed ? [] : [b('card', 'Set sign-up day')]) };
      }
      if (packetFor(s)) {
        var left = ppLeft(s);
        return left.length
          ? { k: 'pkback', cls: 'you', next: 'Still to do: ' + left.join(', ') + '. Their listing details are in the packet.', acts: [b('card', 'Open', 1)] }
          : { k: 'done', next: 'Team and banner set. Their listing details are in the packet.', acts: [] };
      }
      if (st.packet.done) return { k: 'pksent', cls: 'wait', next: st.packet.label.replace(/, waiting on it$/, '') + '. Waiting for them to fill it in.', acts: [] };
      return { k: 'paid', cls: 'you', next: st.receipt.label === 'No, add their email first' ? 'Add their email, then send the receipt with the packet link.' : 'Send their receipt. It carries the packet link.',
               acts: mail ? [b('receipts', 'Receipts', 1)] : [b('card', 'Add email', 1)] };
    }
    var cs = contactState(s);
    if (cs === 'not') {
      var th = ppThanked(s);
      if (th) return { k: 'no', next: 'Thanked' + (th === 'yes' ? '' : ' ' + fmtDay(th)) + '.', acts: [] };
      if (!mail) return { k: 'no', cls: 'wait', next: 'No email on the sheet for a thank-you.', acts: [b('card', 'Open')] };
      return { k: 'no', cls: 'you', next: 'Send a thank-you for considering it.',
               acts: S.ppOpen && S.ppOpen[s.row] ? [b('thanked', 'I sent it', 1), b('thanks', 'Open it again')] : [b('thanks', 'Write thank-you', 1)] };
    }
    if (cs === 'gone') return { k: 'gone', next: 'Done for this year.', acts: [b('undo', 'Undo')] };
    if (cs === 'none' && !/^contacted$/i.test(String(s.status || ''))) {
      return { k: 'reach', next: s.walkIn ? 'Walk-in only: drop off the printed form.' : mail ? 'Send the first email.' : 'No email on the sheet. Add one, or reach out in person.',
               acts: (mail && !s.walkIn ? [b('first', 'New asks', 1)] : [b('card', 'Open', 1)]).concat(yn) };
    }
    var fu = ppFu(s);
    if (fu && fu.replied) return { k: 'wrote', cls: 'you', next: 'Wrote back ' + ppDay(fu.replied) + '. Answer them, then mark yes or no.', said: fu.replyText || '', link: fu.replyLink || '',
                                   acts: [b('yes', 'They said yes', 1), b('no', 'They said no')] };
    if (fu && fu.n >= 2) {
      var last = sheetDay(fu.last);
      if (!last || daysSince(last) >= PP_NOREPLY_DAYS)
        return { k: 'noreply', cls: 'you', next: 'Last follow-up ' + ppDay(fu.last) + ', no reply.', acts: [b('gone', 'Mark didn’t respond', 1)].concat(yn) };
      return { k: 'wait', cls: 'wait', next: 'Last follow-up sent ' + fmtDay(last) + '. No reply by ' + fmtDay(dayPlus(last, PP_NOREPLY_DAYS)) + ' and it moves to mark as didn’t respond.', acts: yn };
    }
    if (fu && fuReady(fu)) return { k: 'wait', cls: 'you', next: (fu.n ? 'Last' : 'First') + ' follow-up ready to send.', acts: [b('follow', 'Follow-ups', 1)].concat(yn) };
    if (fu && fu.next && !fu.hold.length) return { k: 'wait', cls: 'wait', next: (fu.n ? 'Last' : 'First') + ' follow-up goes ' + ppDay(fu.next) + '.', acts: yn };
    if (fu && fu.hold.length) return { k: 'wait', cls: 'wait', next: fu.hold[0], acts: yn };
    return { k: 'wait', cls: 'wait', next: s.lastFollow ? 'Last touch ' + fmtDay(s.lastFollow) + '.' : 'Waiting on a reply.', acts: yn };
  }
  function ppAll() {
    if (!S.book || !canEdit()) return [];
    var own = S.ppOwner || '';
    return sponsors().map(function (s) { var it = ppItem(s); if (it) it.s = s; return it; }).filter(function (it) {
      if (!it) return false;
      if (own === '-') return !it.s.owner;
      return !own || it.s.owner === own;
    });
  }
  // Steps whose next move is outreach's to make: a reply to answer, a
  // didn't-respond to mark, a thank-you to send.
  function ppYours() {
    if (!S.book || !canEdit()) return 0;
    return ppAll().filter(function (it) { return it.cls === 'you' && (it.k === 'wrote' || it.k === 'noreply' || it.k === 'no'); }).length;
  }
  function loadPipeFu() {
    if (S.ppFuAsked || !canEdit()) return;
    S.ppFuAsked = true;
    A().apiPost({ action: 'followupList', owner: '' }).then(function (res) {
      if (res && res.ok) { S.ppFu = res; renderPipe(); syncSpTabs(); render(); }
      else S.ppFuAsked = false;
    }).catch(function () { S.ppFuAsked = false; });
  }
  function renderPipe() {
    var box = $('#spPipe'), esc = A().esc;
    if (!box) return;
    if (!S.book || !canEdit()) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    if (S.mode === 'outreach' && orSub() === 'steps') loadPipeFu();
    var all = ppAll(), by = {}, shut = ppShut(), owners = [];
    PIPE.forEach(function (p) { by[p.k] = []; });
    all.forEach(function (it) { (by[it.k] || (by[it.k] = [])).push(it); });
    sponsors().forEach(function (s) { if (s.owner && !/^(yes|no|y|n|x|true|false)$/i.test(s.owner) && owners.indexOf(s.owner) < 0) owners.push(s.owner); });
    if (!S.ppBanners && A().whenBannersLoaded) { S.ppBanners = true; A().whenBannersLoaded().then(function () { renderPipe(); }); }
    owners.sort();
    var opt = function (v, label) { return '<option value="' + esc(v) + '"' + (v === (S.ppOwner || '') ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    var money = { yes: 1, paid: 1, pksent: 1, pkback: 1, done: 1 };
    var row = function (it) {
      var s = it.s, mail = String(s.email || '').split(/[,;\s]+/).filter(function (x) { return /@/.test(x); })[0] || '';
      var tel = String(s.phone || '').replace(/[^0-9+]/g, '');
      var who = [s.contact ? esc(String(s.contact).replace(/^(manager|owner)\s*:\s*/i, '')) : '',
        mail ? '<a href="mailto:' + esc(mail) + '">' + esc(mail) + '</a>' : '',
        tel.length >= 7 ? '<a href="tel:' + esc(tel) + '">' + esc(s.phone) + '</a>' : ''].filter(Boolean);
      return '<li class="or-item" data-row="' + s.row + '"><div class="or-row"><div class="or-main">' +
        '<div class="pp-head">' + cameIcon(s) + '<button class="pp-name" type="button" data-pp="card">' + esc(shownName(s.company)) + '</button></div>' +
        '<div class="or-to">' + esc([s.tier && isIn(s) ? s.tier : '', isIn(s) && s.amount ? fmtMoney(s.amount) : '', s.owner ? 'Owner ' + s.owner : ''].filter(Boolean).join(' · ')) + '</div>' +
        (who.length ? '<div class="or-to pp-who">' + who.join('<span class="sep"> · </span>') + '</div>' : '<div class="or-to pp-who dim">No contact details on the sheet</div>') +
        '<p class="pp-next' + (it.cls ? ' ' + it.cls : '') + '">' + esc(it.next) + '</p>' +
        (it.said ? '<blockquote class="pp-said">“' + esc(it.said) + '”' + gmailOpen(it.link, 'Open it in Gmail') + '</blockquote>' : '') +
        (it.lc ? lastContactLine(s, 'pp-lc') : '') +
        (it.acts.length ? '<div class="pp-acts">' + it.acts.map(function (a) {
          return '<button class="btn small' + (a[2] ? ' primary' : '') + '" type="button" data-pp="' + a[0] + '">' + esc(a[1]) + '</button>';
        }).join('') + '</div>' : '') +
        '<div class="rc-msg" role="status"></div></div></div><div class="rc-preview hidden"></div></li>';
    };
    var html = '<h3>Steps</h3>' +
      '<p class="pp-path">Reached out → yes, no or no reply → signed up → paid → packet sent → packet back → listing, jersey and banner.</p>' +
      '<div class="or-top"><label>Owner <select data-pp="owner">' + opt('', 'Anyone') + opt('-', 'No owner') + owners.map(function (o) { return opt(o, o); }).join('') + '</select></label></div>' +
      (S.ppFu ? '' : '<p class="hint">Checking everyone’s follow-ups in Gmail…</p>') +
      '<div class="rc-msg pp-msg" role="status">' + (S.ppLast || '') + '</div>';
    PIPE.forEach(function (p) {
      var rows = by[p.k] || [];
      if (!rows.length) return;
      // The ones with a move to make first, then the biggest, then A to Z.
      rows.sort(function (a, b2) {
        return (a.cls === 'you' ? 0 : 1) - (b2.cls === 'you' ? 0 : 1) || (money[p.k] ? b2.s.amount - a.s.amount : 0) || a.s.company.localeCompare(b2.s.company);
      });
      var you = rows.filter(function (it) { return it.cls === 'you'; }).length;
      var open = shut[p.k] === undefined ? you > 0 : !shut[p.k];
      html += '<details class="rc-box pp-sec' + (you ? ' pp-you' : '') + '" data-k="' + p.k + '"' + (open ? ' open' : '') + '><summary><b>' + esc(p.t) +
        ' <span class="pp-n">' + rows.length + '</span></b>' +
        (you && p.todo ? '<span class="pp-todo">' + you + ' ' + esc(p.todo.replace(/^have /, you === 1 ? 'has ' : 'have ').replace(/^need /, you === 1 ? 'needs ' : 'need ')) + '</span>' : '') + '</summary>' +
        (p.k === 'noreply' && you > 1 ? '<p class="pp-all"><button class="btn small" type="button" data-pp="allgone">Mark all ' + you + ' didn’t respond</button></p>' : '') +
        '<ul class="or-list">' + rows.map(row).join('') + '</ul></details>';
    });
    if (!all.length) html += '<p class="hint">Nobody here for that owner.</p>';
    box.innerHTML = html;
    wireCame('#spPipe');
    loadLastContact(false);
  }
  function ppThankText(s) {
    var first = String(s.contact || '').trim().split(/\s+/)[0] || '';
    var greet = first && !/@/.test(first) && /^[A-Za-z][A-Za-z.'\-]*$/.test(first) ? first : shownName(s.company) + ' team';
    var sign = String((S.outreach && S.outreach.sign) || (S.ppFu && S.ppFu.sign) || (S.fu && S.fu.sign) || '').split('\n')[0];
    return ['Hi ' + greet + ',',
      'Thank you for considering a sponsorship with Lunenburg Youth Baseball & Softball this season, and for letting us know.',
      'If anything changes, we’d love to have ' + shownName(s.company) + ' with us in a future season.',
      'Thanks again,\n' + (sign ? sign + '\n' : '') + 'Lunenburg Youth Baseball & Softball'].join('\n\n');
  }
  function ppEdit(s, values, said, msg) {
    msg.textContent = 'Saving…';
    return A().apiPost({ action: 'sponsorEdit', row: s.row, company: s.company, values: values }).then(function (res) {
      if (!res || !res.ok) { msg.textContent = (res && res.error) || 'That did not save.'; return false; }
      S.ppLast = '<span class="sp-done">✓ ' + A().esc(said) + '</span>';
      return true;
    }).catch(function () { msg.textContent = 'Could not reach the backend. Nothing was saved. Try again.'; return false; });
  }
  function ppArm(btn, label) {
    if (btn.dataset.armed) return true;
    btn.dataset.armed = '1'; btn.dataset.was = btn.textContent; btn.textContent = label;
    setTimeout(function () { if (btn.isConnected && btn.dataset.armed && !btn.disabled) { delete btn.dataset.armed; btn.textContent = btn.dataset.was; } }, 6000);
    return false;
  }
  function ppAct(btn) {
    var k = btn.dataset.pp, li = btn.closest('.or-item'), t = mainTab();
    var s = li ? sponsorAt(li.dataset.row) : null, msg = li ? li.querySelector('.rc-msg') : $('#spPipe .pp-msg');
    var con = colOf(t, /^contacted/);
    S.ppLast = '';
    if (k === 'first' || k === 'follow') { setOrSub(k); return; }
    if (k === 'receipts') { goSub('receipts'); return; }
    if (k === 'card') { if (s) open(s.row); return; }
    if (k === 'yes') {
      // Signed up by email or the mailed sheet: pick their level on their card.
      if (!s) return;
      S.bc = { row: s.row, open: true, lv: '', amt: '', pay: '', ref: '' };
      open(s.row);
      return;
    }
    if (k === 'allgone') {
      var list = ppAll().filter(function (it) { return it.k === 'noreply' && it.cls === 'you'; });
      if (!list.length || con < 0) return;
      if (!ppArm(btn, 'Tap again to mark ' + list.length + ' didn’t respond')) return;
      btn.disabled = true;
      var v = {}; v[t.headers[con]] = DIDNT_RESPOND;
      var n = 0, step = function (i) {
        if (i >= list.length) { S.ppLast = '<span class="sp-done">✓ Marked ' + n + ' didn’t respond. No more emails go to them this year.</span>'; load().then(renderPipe); return; }
        msg.textContent = 'Saving ' + (i + 1) + ' of ' + list.length + '…';
        A().apiPost({ action: 'sponsorEdit', row: list[i].s.row, company: list[i].s.company, values: v }).then(function (r) { if (r && r.ok) n++; step(i + 1); })
          .catch(function () { step(i + 1); });
      };
      step(0);
      return;
    }
    if (!s) return;
    if (k === 'remind') { showPayNudge(rowPreview(li), s.row, msg); return; }
    if (k === 'paid') {
      if (!ppArm(btn, 'Tap again: ' + shownName(s.company) + ' paid')) return;
      btn.disabled = true;
      open(s.row);
      markPaid();
      return;
    }
    if (k === 'no' || k === 'gone' || k === 'undo') {
      if (con < 0) { msg.textContent = 'The sheet has no Contacted? column.'; return; }
      var to = k === 'no' ? 'Not sponsoring' : k === 'gone' ? DIDNT_RESPOND : 'Yes';
      if (k === 'no' && !ppArm(btn, 'Tap again: ' + shownName(s.company) + ' said no')) return;
      var vals = {}; vals[t.headers[con]] = to;
      btn.disabled = true;
      ppEdit(s, vals, k === 'no' ? shownName(s.company) + ' said no. A thank-you is ready in Said no.'
        : k === 'gone' ? shownName(s.company) + ' marked didn’t respond.' : shownName(s.company) + ' is back to waiting on a reply.', msg)
        .then(function (ok) { if (ok) load().then(renderPipe); else btn.disabled = false; });
      return;
    }
    if (k === 'thanks') {
      var c = { to: s.email.split(/[,;\s]+/).filter(function (x) { return /@/.test(x); })[0], subject: 'Thank you from Lunenburg Youth Baseball & Softball', text: ppThankText(s) };
      var win = gmailWindow();
      S.ppOpen = S.ppOpen || {}; S.ppOpen[s.row] = c;
      var went = gmailGo(win, c);
      S.ppLast = A().esc((went ? 'Opened a thank-you to ' + c.to + ' in your Gmail.' : 'Your browser blocked the new tab. Tap Open it again.') + ' Press Send there, then tap I sent it.');
      renderPipe();
      return;
    }
    if (k === 'thanked') {
      var lf = colOf(t, /^last follow/);
      if (lf < 0) { msg.textContent = 'The sheet has no Last follow-up column.'; return; }
      var tv = {}; tv[t.headers[lf]] = todayDay() + ' ' + PP_THANKS;
      btn.disabled = true;
      ppEdit(s, tv, 'Thank-you to ' + shownName(s.company) + ' noted.', msg).then(function (ok) {
        if (ok) { delete S.ppOpen[s.row]; load().then(renderPipe); } else btn.disabled = false;
      });
    }
  }

  // ---------- follow-ups ----------
  // A second note to businesses that got the first outreach email and never
  // answered: a week after it, once more two weeks later, then stop (Nate,
  // Nov 30). Only the script owner sees it, since it reads their Gmail and
  // sends from it as a reply in the same conversation. Shows the signed-in
  // person's own rows first. Tick up to a batch, preview, Send twice.

  // A busy moment (the app opens a lot of reads at once) can drop this one, and
  // a phone has no earlier copy to fall back on. So it tries again by itself,
  // and if it still can't, the box says so with a Try again button instead of
  // quietly staying hidden.
  var FU_REFUSED = /Only the sponsorship editors/i, FU_NOT_OWNER = /script owner/i, FU_RETRY = [4000, 10000];
  function loadFollowups(tries) {
    if (S.book && !canEdit()) { var b = $('#spFollowups'); if (b) b.classList.add('hidden'); return; }
    tries = tries || 0;
    var f = S.fuFilter, seq = S.fuSeq = (S.fuSeq || 0) + 1;
    if (!S.fu) { S.fuState = 'loading'; renderFollowups(); }
    var failed = function (why) {
      if (seq !== S.fuSeq) return;
      if (tries < FU_RETRY.length) { setTimeout(function () { if (seq === S.fuSeq) loadFollowups(tries + 1); }, FU_RETRY[tries]); return; }
      S.fuState = 'error'; S.fuErr = why || ''; renderFollowups();
    };
    // The first read is the signed-in person's own rows ('@me'), since each
    // row checks Gmail and everyone's rows take longer.
    side({ action: 'followupList', owner: f ? f.owner : '@me' }, function (res) {
      if (seq !== S.fuSeq && !(res && res.ok)) return;
      if (res && res.ok === false && FU_REFUSED.test(String(res.error || ''))) { S.fuState = 'refused'; renderFollowups(); return; }
      // Signed in here as someone other than the Gmail they go from: say so, so
      // an empty spot never looks like there's nothing due.
      if (res && res.ok === false && FU_NOT_OWNER.test(String(res.error || ''))) { S.fuState = 'owner'; renderFollowups(); return; }
      if (!res || !res.ok) { if (!S.fu) failed(res && res.error); else renderFollowups(); return; }
      if (!canEdit()) { renderFollowups(); return; }
      var keep = S.fu ? S.fu.picked : {};
      S.fu = res; S.fu.picked = keep || {}; S.fuState = '';
      if (!S.fuFilter) S.fuFilter = { owner: res.owner || '' };
      renderFollowups();
    }).catch(function () { if (!S.fu) failed(''); });
  }
  function fuKey(i) { return i.row + '|' + i.company; }
  function fuReady(i) { return i.due && !i.hold.length && !!i.email; }
  function fuPicked() { var F = S.fu; return F.items.filter(function (i) { return F.picked[fuKey(i)] && fuReady(i); }); }
  function fuRow(i) {
    var F = S.fu, esc = A().esc, ready = fuReady(i), on = ready && !!F.picked[fuKey(i)];
    var which = i.n === 0 ? 'First follow-up' : 'Last follow-up';
    return '<li class="or-item" data-k="' + esc(fuKey(i)) + '"><div class="or-row">' +
      (ready ? '<input type="checkbox" aria-label="Follow up with ' + esc(shownName(i.company)) + '"' + (on ? ' checked' : '') + '>' : '') +
      '<div class="or-main"><b>' + esc(shownName(i.company)) + '</b>' +
      '<div class="or-to">To ' + esc(i.email) + ' · Hi ' + esc(i.greet) + ',' + (i.owner ? ' · ' + esc(i.owner) : '') + '</div>' +
      '<p class="hint">' + (i.first ? 'First email ' + esc(fmtDay(i.first)) : 'No first email found') +
        (i.last ? ' · follow-up ' + i.n + ' on ' + esc(fmtDay(i.last)) : '') +
        (i.hold.length ? '' : ' · ' + which + (i.due ? ' due now' : ' due ' + esc(fmtDay(i.next)))) + '</p>' +
      i.hold.map(function (t) { return '<p class="or-flag hold">' + esc(t) + '</p>'; }).join('') +
      '</div>' + (i.hold.length ? '' : '<button class="btn small" type="button" data-fu="preview">Preview</button>') +
      '</div><div class="rc-preview hidden"></div></li>';
  }
  function renderFollowups() {
    var box = $('#spFollowups'), esc = A().esc, F = S.fu;
    if (!box) return;
    if (!F && canEdit() && (S.fuState === 'loading' || S.fuState === 'error' || S.fuState === 'owner')) {
      var who = typeof firebase !== 'undefined' && firebase.apps.length && firebase.auth().currentUser;
      box.classList.remove('hidden');
      box.innerHTML = '<h3>Follow-ups</h3>' + (S.fuState === 'owner'
        ? '<p class="or-flag hold">Follow-ups go from the Gmail that runs the sponsor app, so they only show when you’re signed in to this app with that account.' +
          (who && who.email ? ' This app is signed in as ' + esc(who.email) + '.' : '') + '</p>'
        : S.fuState === 'loading'
        ? '<p class="hint">Loading follow-ups… This checks your Gmail for each business, so it can take a few seconds.</p>'
        : '<p class="or-flag hold">Couldn’t load the follow-ups.' + (S.fuErr ? ' ' + esc(S.fuErr) : ' The connection dropped or the backend was busy.') + '</p>' +
          '<div class="or-foot"><button class="btn primary" type="button" data-fu="retry">Try again</button></div>');
      syncSpTabs(); return;
    }
    if (!F || !canEdit()) { box.classList.add('hidden'); syncSpTabs(); return; }
    box.classList.remove('hidden');
    var f = S.fuFilter || { owner: '' };
    var by = { ready: [], later: [], held: [] };
    F.items.forEach(function (i) { by[fuReady(i) ? 'ready' : i.hold.length ? 'held' : 'later'].push(i); });
    by.later.sort(function (a, b) { return a.next < b.next ? -1 : a.next > b.next ? 1 : 0; });
    var lim = Math.min(F.batchMax, F.dayLeft);
    if (!S.fuUnpicked && !fuPicked().length) by.ready.slice(0, lim).forEach(function (i) { F.picked[fuKey(i)] = 1; });
    var opt = function (v, label) { return '<option value="' + esc(v) + '"' + (v === f.owner ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    var list = function (rows) { return '<ul class="or-list">' + rows.map(fuRow).join('') + '</ul>'; };
    var grp = function (title, hint, rows) {
      return rows.length ? '<details class="rc-box or-grp"><summary><b>' + title + ' (' + rows.length + ')</b></summary>' +
        (hint ? '<p class="hint">' + hint + '</p>' : '') + list(rows) + '</details>' : '';
    };
    var n = fuPicked().length;
    box.innerHTML = '<h3>Follow-ups · ' + by.ready.length + ' due</h3>' +
      '<p class="hint">A short second note to businesses that got your first email and haven’t answered: a week after it, once more two weeks later, then it stops. ' +
        'Each goes from your Gmail as a reply in the same conversation, signed ' + esc(F.sign || 'by you') + '. Anyone who wrote back is held so you can answer them yourself. ' +
        'Nothing goes out until you tap Send twice. Sent ones get Last follow-up on the sheet.</p>' +
      (F.linksOk ? '' : '<p class="or-flag hold">The sponsor page and sign-up links aren’t set, so nothing can go out.</p>') +
      '<div class="or-top"><label>Owner <select data-fu="owner">' + opt('', 'Anyone') + F.owners.map(function (o) { return opt(o, o); }).join('') + '</select></label></div>' +
      '<section class="or-grp or-ready"><h4>Due now (' + by.ready.length + ')</h4>' +
        (by.ready.length
          ? '<p class="hint">The next batch of ' + lim + ' is ticked. Send it, and the next batch comes up ticked.</p>' +
            '<div class="or-foot"><button class="btn primary" type="button" data-fu="send"></button><span class="hint fu-count"></span>' +
            (n ? '<button class="linkish" type="button" data-fu="clear">Untick all</button>' : '<button class="linkish" type="button" data-fu="pick">Tick the next ' + lim + '</button>') + '</div>' +
            list(by.ready)
          : '<p class="hint">No follow-ups are due right now.</p>') + '</section>' +
      grp('Coming up', 'Not due yet. They move up on their day.', by.later) +
      grp('Held', 'These won’t get a follow-up from here.', by.held) +
      '<div class="rc-msg fu-msg" role="status">' + (S.fuLast || '') + '</div>';
    fuFoot();
    syncSpTabs();
  }
  function fuFoot() {
    var F = S.fu, n = fuPicked().length, btn = $('#spFollowups [data-fu="send"]');
    if (!btn) return;
    delete btn.dataset.armed;
    btn.disabled = !(n && F.linksOk);
    btn.textContent = 'Send ' + n + ' separate follow-up' + (n === 1 ? '' : 's');
    $('#spFollowups .fu-count').textContent = n + ' ticked · up to ' + F.batchMax + ' at a time · ' + F.dayLeft + ' left today';
  }
  function fuChange(e) {
    var t = e.target, F = S.fu;
    if (t.matches('select[data-fu="owner"]')) { S.fuFilter = { owner: t.value }; S.fuLast = ''; F.picked = {}; S.fuUnpicked = false; loadFollowups(); return; }
    if (t.matches('.or-item input[type=checkbox]')) {
      var key = t.closest('.or-item').dataset.k;
      if (t.checked && fuPicked().length >= Math.min(F.batchMax, F.dayLeft)) {
        t.checked = false; $('#spFollowups .fu-msg').textContent = 'That’s the most for one batch. Send these first.'; return;
      }
      if (t.checked) F.picked[key] = 1; else { delete F.picked[key]; if (!fuPicked().length) S.fuUnpicked = true; }
      fuFoot();
    }
  }
  function fuAct(btn) {
    var F = S.fu, esc = A().esc, msg = $('#spFollowups .fu-msg'), k = btn.dataset.fu;
    if (k === 'retry') { btn.disabled = true; loadFollowups(); return; }
    if (k === 'clear') { F.picked = {}; S.fuUnpicked = true; renderFollowups(); return; }
    if (k === 'pick') { F.picked = {}; S.fuUnpicked = false; renderFollowups(); return; }
    if (k === 'preview') {
      var li = btn.closest('.or-item'), it = F.items.filter(function (i) { return fuKey(i) === li.dataset.k; })[0];
      if (!it) return;
      msg.textContent = 'Building the preview…';
      A().apiPost({ action: 'followupPreview', row: it.row, company: it.company }).then(function (res) {
        msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
        if (!res.ok) return;
        framePane(rowPreview(li), res.subject, res.html, '',
          '<dl class="or-side"><dt>To</dt><dd>' + esc(res.to) + '</dd><dt>Greeting</dt><dd>Hi ' + esc(res.greet) + ',</dd>' +
          '<dt>Which</dt><dd>' + (res.which === 1 ? 'First follow-up' : 'Last follow-up') + '</dd>' +
          '<dt>First email</dt><dd>' + esc(res.first ? fmtDay(res.first) : 'not found') + '</dd></dl>' +
          res.hold.map(function (t) { return '<p class="or-flag look">' + esc(t) + '</p>'; }).join(''));
      }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (k === 'send') {
      var list = fuPicked();
      if (!list.length) return;
      if (!btn.dataset.armed) {
        btn.dataset.armed = '1';
        btn.textContent = 'Tap again to send ' + list.length + ' follow-up' + (list.length === 1 ? '' : 's') + ', one per business';
        msg.textContent = 'To: ' + list.map(function (i) { return shownName(i.company); }).join(', ') + '.';
        setTimeout(function () { if (btn.isConnected && !btn.disabled && btn.dataset.armed) { fuFoot(); msg.textContent = ''; } }, 8000);
        return;
      }
      btn.disabled = true; msg.textContent = 'Sending, one at a time…';
      A().apiPost({ action: 'followupSend', items: list.map(function (i) { return { row: i.row, company: i.company, email: i.email }; }) }).then(function (r) {
        if (!r.ok) { btn.disabled = false; delete btn.dataset.armed; msg.textContent = r.error || 'That did not go through. Nothing was sent.'; return; }
        F.picked = {};
        var bad = (r.results || []).filter(function (x) { return !x.sent; });
        S.fuLast = '<span class="sp-done">✓ ' + esc(r.message) + '</span>' +
          (bad.length ? '<ul class="or-res">' + bad.map(function (x) { return '<li>' + esc(x.company) + ': ' + esc(x.error) + '</li>'; }).join('') + '</ul>' : '');
        msg.innerHTML = S.fuLast;
        if (r.sent) load(true); else loadFollowups();
      }).catch(function () { btn.disabled = false; delete btn.dataset.armed; msg.textContent = 'Could not reach the backend. Some may have gone. Refresh before sending again.'; });
    }
  }

  // ---------- welcome emails ----------
  // The website's thank-you and next steps, for sponsors who didn't sign up
  // on the website (checks, and anyone added by hand). Each one waits for
  // Preview and two taps on Send; "Already had it" marks one without sending.

  function loadWelcome() {
    if (S.book && !canEdit()) { var b = $('#spWelcome'); if (b) b.classList.add('hidden'); return; }
    side({ action: 'welcomeList' }, function (res) {
      if (!res || !res.ok || !canEdit()) return;
      S.welcome = res;
      render();
    }).catch(function () { /* the box stays hidden */ });
  }
  function welcomeFor(s) {
    if (!s || !S.welcome) return null;
    return S.welcome.items.filter(function (i) { return i.row === s.row && i.company === s.company; })[0] || null;
  }
  function welcomeFact(s) {
    var w = welcomeFor(s);
    if (!w) return '';
    if (!w.had) return 'Needs welcome email';
    return w.had.how === 'website' ? 'Welcome email: from the website' : w.had.how === 'sent' ? 'Welcome email sent ' + fmtDay(w.had.at) : 'Welcome email: marked done';
  }
  function welcomeSender() {
    var W = S.welcome, okd = W.senders.filter(function (x) { return x.ok; });
    return W.senders.filter(function (x) { return x.id === S.wlSender && x.ok; })[0] || okd[0] || null;
  }
  function renderWelcome() {
    var box = $('#spWelcome'), esc = A().esc, W = S.welcome;
    if (!box) return;
    if (!box) return;
    if (!W || !canEdit()) { box.classList.add('hidden'); syncSpTabs(); return; }
    box.classList.remove('hidden');
    var f = S.wlFilter || 'needs', sender = welcomeSender(), compose = !!(sender && sender.how === 'compose'), allow = !!(sender && sender.how === 'allow');
    var shown = W.items.filter(function (i) { return f === 'all' || (f === 'needs' ? !i.had : !!i.had); });
    var opt = function (v, label) { return '<option value="' + v + '"' + (v === f ? ' selected' : '') + '>' + label + '</option>'; };
    box.innerHTML = '<h3>Thanks for signing up emails · ' + W.needs + ' still to send</h3>' +
      '<p class="hint"><b>The note that thanks a new sponsor and says what’s next</b>: pay, then we send their packet. The website sends it on its own when someone signs up there. ' +
        'These sponsors said yes another way (email, mail or in person), so nobody has sent it yet. ' +
        (allow ? 'Each one goes from your own Gmail, signed by you, after you Allow it once. Tap Send twice, then Back to the app on the page that opens.'
          : compose ? 'Each one opens filled in, in your own Gmail, from you and signed by you. Press Send there, then tap I sent it here.' : 'Nothing goes out until you tap Send twice.') + '</p>' +
      (S.wlLast ? '<p class="sp-done">✓ ' + esc(S.wlLast) + '</p>' : '') +
      '<div class="or-top">' +
        '<label>From <select data-wl="sender">' + W.senders.map(function (x) {
          return '<option value="' + esc(x.id) + '"' + (sender && x.id === sender.id ? ' selected' : '') + (x.ok ? '' : ' disabled') + '>' + esc(x.label) + (x.ok ? '' : ' (not set up)') + '</option>';
        }).join('') + '</select></label>' +
        '<label>Show <select data-wl="filter">' + opt('needs', 'Needs it') + opt('had', 'Had it') + opt('all', 'Everyone') + '</select></label>' +
      '</div>' +
      '<ul class="or-list">' + (shown.length ? shown.map(function (i) {
        var k = i.row + '|' + i.company, can = !i.had && !i.hold.length && !!sender;
        var had = i.had ? (i.had.how === 'website' ? 'Signed up on the website, so the website sent it.'
          : i.had.how === 'sent' ? 'Sent ' + fmtDay(i.had.at) + '.' : 'Marked as already welcomed ' + fmtDay(i.had.at) + '.') : '';
        return '<li class="or-item" data-k="' + esc(k) + '"><div class="or-row"><div class="or-main"><b>' + esc(i.company) + '</b>' +
          '<div class="or-to">' + (i.email ? 'To ' + esc(i.email) : 'No email') + ' · Hi ' + esc(i.greet) + ',' +
            (i.tier ? ' · ' + esc(i.tier) : '') + ' · ' + (i.paid ? 'paid' : 'not paid yet') + '</div>' +
          (had ? '<p class="or-flag">' + esc(had) + '</p>' : '') +
          (i.had ? '' : i.hold.map(function (t) { return '<p class="or-flag hold">' + esc(t) + '</p>'; }).join('') +
            i.look.map(function (t) { return '<p class="or-flag look">Look: ' + esc(t) + '</p>'; }).join('')) +
          '</div></div>' +
          (i.had ? '' : '<div class="rc-acts">' +
            (i.email ? '<button class="btn small" type="button" data-wl="preview">Preview</button>' : '') +
            (can && (compose || allow) && S.wlOpen && S.wlOpen[k] ? '<button class="btn small primary" type="button" data-wl="done">I sent it</button>' + (S.wlOpen[k].allow ? '' : gmailLinks(S.wlOpen[k])) : '') +
            (can && compose && !(S.wlOpen && S.wlOpen[k]) ? '<button class="btn small primary" type="button" data-wl="open">' + (i.look.length ? 'Looked, open in Gmail' : 'Open in Gmail') + '</button>' : '') +
            (can && !compose && !(allow && S.wlOpen && S.wlOpen[k]) ? '<button class="btn small primary" type="button" data-wl="send">' + (i.look.length ? 'Looked, send' : 'Send') + (allow ? ' from my Gmail' : '') + '</button>' : '') +
            '<button class="btn small" type="button" data-wl="mark">Already had it</button></div>') +
          '<div class="rc-msg" role="status"></div><div class="rc-preview hidden"></div></li>';
      }).join('') : '<li class="or-item hint">' + (f === 'needs' ? 'Every sponsor has had one.' : 'Nobody here.') + '</li>') + '</ul>';
    syncSpTabs();
  }
  function welcomeAct(btn) {
    var W = S.welcome, esc = A().esc, li = btn.closest('.or-item'), k = btn.dataset.wl;
    var it = W.items.filter(function (i) { return i.row + '|' + i.company === li.dataset.k; })[0];
    var msg = li.querySelector('.rc-msg'), sender = welcomeSender();
    if (!it) return;
    if (k === 'preview') {
      var pv = rowPreview(li);
      msg.textContent = 'Building the preview…';
      A().apiPost({ action: 'welcomePreview', row: it.row, company: it.company }).then(function (res) {
        msg.textContent = res.ok ? '' : (res.error || 'Could not build the preview.');
        if (!res.ok) return;
        framePane(pv, res.subject, res.html, '',
          '<dl class="or-side"><dt>To</dt><dd>' + esc(res.to || 'no address') + '</dd>' +
          '<dt>Greeting</dt><dd>Hi ' + esc(res.greet) + ',</dd>' +
          '<dt>Contact</dt><dd>' + esc(res.contact || 'none on the sheet') + '</dd>' +
          '<dt>From</dt><dd>' + esc(sender ? sender.label : 'nobody set up yet') + '</dd></dl>');
      }).catch(function () { msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (k === 'open' || k === 'done') {
      var wk = li.dataset.k, body0 = { action: 'welcomeSend', row: it.row, company: it.company, email: it.email, sender: 'mine', looked: it.look.length > 0 };
      S.wlOpen = S.wlOpen || {};
      var win = k === 'open' ? gmailWindow() : null;
      if (k === 'done') body0.composed = true;
      btn.disabled = true; msg.textContent = k === 'open' ? 'Filling in the email…' : 'Saving…';
      A().apiPost(body0).then(function (r) {
        if (!r.ok || (k === 'open' && !r.compose)) { if (win) win.close(); btn.disabled = false; msg.textContent = r.error || 'That did not go through.'; return; }
        if (k === 'open') {
          S.wlOpen[wk] = r.compose;
          var went = gmailGo(win, r.compose);
          S.wlLast = (went ? 'Opened ' + it.company + ' in your Gmail.' : 'Tap Open in Gmail again for ' + it.company + '.') + ' Press Send there, then tap I sent it.';
          renderWelcome();
          return;
        }
        delete S.wlOpen[wk];
        S.wlLast = r.message;
        loadWelcome();
      }).catch(function () { if (win) win.close(); btn.disabled = false; msg.textContent = 'Could not reach the backend. Try again.'; });
      return;
    }
    if (!btn.dataset.armed) {
      $$('#spWelcome [data-armed]').forEach(function (b) { delete b.dataset.armed; b.textContent = b.dataset.was; });
      btn.dataset.armed = '1'; btn.dataset.was = btn.textContent;
      btn.textContent = k === 'send' ? 'Tap again to send to ' + it.email : 'Tap again: already had it';
      setTimeout(function () { if (btn.isConnected && btn.dataset.armed && !btn.disabled) { delete btn.dataset.armed; btn.textContent = btn.dataset.was; } }, 6000);
      return;
    }
    var viaAllow = k === 'send' && sender && sender.how === 'allow', aw = viaAllow ? gmailWindow() : null;
    btn.disabled = true; msg.textContent = k === 'send' ? (viaAllow ? 'Getting it ready…' : 'Sending…') : 'Saving…';
    var body = { action: 'welcomeSend', row: it.row, company: it.company, email: it.email };
    if (k === 'mark') body.mark = true;
    else { body.sender = sender ? sender.id : ''; body.looked = it.look.length > 0; }
    A().apiPost(body).then(function (r) {
      if (!r.ok || (viaAllow && !r.open)) { if (aw) aw.close(); btn.disabled = false; delete btn.dataset.armed; btn.textContent = btn.dataset.was; msg.textContent = r.error || 'That did not go through.'; return; }
      if (viaAllow) {
        var went = sendWindowGo(aw, r.open);
        S.wlOpen = S.wlOpen || {};
        if (went) S.wlOpen[li.dataset.k] = { allow: true };
        S.wlLast = went ? 'Sending ' + it.company + ' from your Gmail in the new tab. Tap Back to the app there when it says Sent.'
                        : 'Your browser blocked the new tab. Allow pop-ups for this site and tap Send again.';
        renderWelcome();
        return;
      }
      S.wlLast = r.message;
      loadWelcome();
    }).catch(function () { if (aw) aw.close(); btn.disabled = false; delete btn.dataset.armed; btn.textContent = btn.dataset.was; msg.textContent = 'Could not reach the backend. Refresh before trying again.'; });
  }

  // ---------- emails sent from your own Gmail ----------
  // A board member who isn't the script owner sends as themselves: the app
  // fills the email in, it opens in their own Gmail, and they press Send there.
  function gmailUrl(c) {
    return 'https://mail.google.com/mail/?' + (c.from ? 'authuser=' + encodeURIComponent(c.from) + '&' : '') +
      'view=cm&fs=1&to=' + encodeURIComponent(c.to) + '&su=' + encodeURIComponent(c.subject) + '&body=' + encodeURIComponent(c.text);
  }
  function mailtoUrl(c) {
    return 'mailto:' + encodeURIComponent(c.to) + '?subject=' + encodeURIComponent(c.subject) + '&body=' + encodeURIComponent(c.text);
  }
  // Opened on the tap itself, so the browser doesn't block it; filled in once the email is ready.
  function gmailWindow() {
    try { var w = window.open('', '_blank'); if (w) w.opener = null; return w || null; } catch (e) { return null; }
  }
  function gmailGo(win, c) {
    if (win && !win.closed) { try { win.location.href = gmailUrl(c); return true; } catch (e) { /* use the link */ } }
    return false;
  }
  // The sender's page, in the tab opened on the tap (so a pop-up blocker lets it through).
  function sendWindowGo(win, url) {
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]+\/exec\?t=[A-Za-z0-9_\-]+&s=[A-Za-z0-9_\-]+$/.test(String(url))) { if (win) win.close(); return false; }
    if (win && !win.closed) { try { win.location.href = url; return true; } catch (e) { /* fall through */ } }
    return false;
  }
  function gmailLinks(c) {
    var esc = A().esc;
    return '<a class="btn small" target="_blank" rel="noopener" href="' + esc(gmailUrl(c)) + '">Open in Gmail again</a>' +
      '<a class="btn small" href="' + esc(mailtoUrl(c)) + '">Use my mail app</a>';
  }

  // ---------- one-tap jobs ----------
  // The three things the board does most sit at the top of the Sponsors tab:
  // add a sponsor, mark one paid, add a note. Each is a tap, a name and a
  // confirm. Same roles as everywhere else: anyone who can add sees Add,
  // the sponsorship editors see Mark paid and Add a note. Marking paid opens
  // that sponsor's receipt to check; it only goes out when someone taps Send.
  var QUICK_MAX = 8;
  function renderQuick() {
    var box = $('#spQuick');
    if (!box || !S.book) return;
    var canAdd = !!(S.book.writable && S.book.canAdd), ed = canEdit();
    box.classList.toggle('hidden', !canAdd && !ed);
    $$('#spQuick .sp-q').forEach(function (b) {
      var k = b.dataset.q;
      b.classList.toggle('hidden', k === 'add' ? !canAdd : !ed);
      b.setAttribute('aria-pressed', String(S.quick === k));
    });
    // What's waiting shows as a number on its own tab (syncSpTabs), not as links here.
    syncSpTabs();
    if (ed && !S.toOrderAsked && window.Season && window.Season.counts) {
      S.toOrderAsked = true;
      window.Season.counts().then(function (c) { if (c && c.order !== S.toOrder) { S.toOrder = c.order; syncSpTabs(); } }).catch(function () { });
    }
    if (S.quick && !ed) closeQuick();
  }
  function goSub(sub) {
    if (TAB_OF[sub]) S.focusJob = sub;
    var b = document.querySelector('.tab-btn[data-view="sponsors"][data-sp="' + (TAB_OF[sub] || sub) + '"]');
    if (b) b.click(); else if (window.Sponsors) window.Sponsors.show(sub);
  }
  // Add sponsor and Record a payment open right under the quick buttons on the
  // Sponsors tab (Nate, Dec 16: no More tab).
  function openJobBox(k) {
    goList();
    var box = $(k === 'add' ? '#spAddBox' : '#spPayBox'), other = $(k === 'add' ? '#spPayBox' : '#spAddBox');
    if (!box) return;
    if (other) other.classList.remove('sp-open');
    box.classList.add('sp-open');
    box.open = true;
    setTimeout(function () {
      if (box.scrollIntoView) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      var f = $(k === 'add' ? '#spa_company' : '#spp_name'); if (f) f.focus();
    }, 50);
  }
  function closeQuick() {
    S.quick = ''; S.quickRow = 0; S.quickQ = '';
    $$('#spAddBox, #spPayBox').forEach(function (b) { b.classList.remove('sp-open'); });
    var pn = $('#spQuickPanel'); pn.classList.add('hidden'); pn.innerHTML = '';
    $$('#spQuick .sp-q').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
  }
  function quickTap(k) {
    if (k === 'add') { var was = $('#spAddBox').classList.contains('sp-open'); closeQuick(); if (!was) openJobBox('add'); return; }
    if (k === 'receipts') { closeQuick(); goSub('receipts'); return; }
    if (k === 'outreach') { closeQuick(); goOutreachReady(); return; }
    if (S.quick === k) { closeQuick(); return; }
    S.quick = k; S.quickRow = 0; S.quickQ = '';
    $$('#spQuick .sp-q').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.q === k)); });
    drawQuick(true);
  }
  function quickMatches(q) {
    var words = norm(q).split(' ').filter(Boolean);
    var list = sponsors().filter(function (s) {
      if (!words.length) return S.quick === 'paid' ? isIn(s) && !s.paid : isIn(s);
      var hay = norm([s.company, s.contact, s.owner, s.email].join(' '));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    if (S.quick === 'paid') list = list.filter(function (s) { return !s.paid; });
    list.sort(function (a, b) { return (isIn(b) - isIn(a)) || a.company.localeCompare(b.company); });
    return list;
  }
  function drawQuick(focus) {
    var pn = $('#spQuickPanel'), esc = A().esc;
    if (!S.quick) { closeQuick(); return; }
    var paid = S.quick === 'paid';
    var picked = S.quickRow ? sponsors().find(function (x) { return x.row === S.quickRow; }) : null;
    if (picked && !paid) {
      var last = String(picked.notes || '').split('\n')[0];
      pn.innerHTML = '<p class="sp-q-who"><b>' + esc(picked.company) + '</b> <button class="linkish" type="button" data-qa="back">Pick someone else</button></p>' +
        (last ? '<p class="hint">Last note: ' + esc(last.length > 140 ? last.slice(0, 140) + '…' : last) + '</p>' : '<p class="hint">No notes on this one yet.</p>') +
        '<label class="full">Note <textarea id="spQuickNote" rows="3" maxlength="500" placeholder="Called, wants an MVP banner. Check coming next week."></textarea></label>' +
        '<div class="sheet-acts"><button class="btn primary" type="button" data-qa="save">Save note</button>' +
        '<button class="btn small" type="button" data-qa="close">Cancel</button><span class="status sp-q-msg" role="status"></span></div>' +
        '<p class="hint">It goes on top of the Notes column on the sheet with today’s date and your name. Older notes stay under it.</p>';
      pn.classList.remove('hidden');
      if (focus) $('#spQuickNote').focus();
      return;
    }
    var list = quickMatches(S.quickQ), shown = list.slice(0, QUICK_MAX);
    var row = function (s) {
      var bits = [s.tier ? s.tier + (s.amountText ? ' ' + s.amountText : '') : (isIn(s) ? s.amountText : ''), s.owner ? 'Owner: ' + s.owner : '']
        .filter(Boolean).join(' · ');
      return '<li class="sp-q-row" data-row="' + s.row + '"><div><b>' + esc(s.company) + '</b>' + (bits ? '<span class="hint"> ' + esc(bits) + '</span>' : '') + '</div>' +
        '<button class="btn small' + (paid ? ' primary' : '') + '" type="button" data-qa="' + (paid ? 'paid' : 'pick') + '">' + (paid ? 'Paid' : 'Note') + '</button></li>';
    };
    var empty = S.quickQ ? 'Nobody on the sheet matches that.' : (paid ? 'Everyone signed up this season is marked paid.' : 'Type a name to find a sponsor.');
    var keep = $('#spQuickFind');
    if (!keep) {
      pn.innerHTML = '<label class="full sp-q-find">' + (paid ? 'Who paid?' : 'Note on who?') +
        ' <input id="spQuickFind" type="search" autocomplete="off" placeholder="Type a sponsor’s name"></label>' +
        '<ul class="sp-q-list"></ul><p class="sp-q-foot hint"></p><span class="status sp-q-msg" role="status"></span>';
      $('#spQuickFind').addEventListener('input', function (e) { S.quickQ = e.target.value; drawQuick(); });
    }
    $('#spQuickFind').value = S.quickQ;
    pn.querySelector('.sp-q-find').firstChild.textContent = (paid ? 'Who paid?' : 'Note on who?') + ' ';
    pn.querySelector('.sp-q-list').innerHTML = shown.length ? shown.map(row).join('') : '<li class="hint">' + empty + '</li>';
    pn.querySelector('.sp-q-foot').innerHTML = (list.length > shown.length ? (list.length - shown.length) + ' more: type more of the name. ' : '') +
      (paid ? (S.quickQ ? '' : 'Signed up, not paid yet. ') + 'Different amount, or not on the sheet? <button class="linkish" type="button" data-qa="pay">Record a payment</button>' : '');
    pn.classList.remove('hidden');
    if (focus) $('#spQuickFind').focus();
  }
  function quickAct(btn) {
    var act = btn.dataset.qa, li = btn.closest('[data-row]'), pn = $('#spQuickPanel');
    var msg = pn.querySelector('.sp-q-msg');
    if (act === 'close') { closeQuick(); return; }
    if (act === 'back') { S.quickRow = 0; pn.innerHTML = ''; drawQuick(true); return; }
    if (act === 'pay') { closeQuick(); openJobBox('pay'); return; }
    if (act === 'pick') { S.quickRow = Number(li.dataset.row); pn.innerHTML = ''; drawQuick(true); return; }
    if (act === 'paid') {
      var s = sponsors().find(function (x) { return x.row === Number(li.dataset.row); });
      if (!s) return;
      // Second tap confirms, so a slip of the thumb changes nothing.
      if (!btn.dataset.armed) {
        $$('#spQuickPanel [data-armed]').forEach(function (b) { delete b.dataset.armed; b.textContent = 'Paid'; });
        btn.dataset.armed = '1'; btn.textContent = 'Tap again: paid';
        clearTimeout(btn._t); btn._t = setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Paid'; } }, 6000);
        return;
      }
      closeQuick();
      open(s.row);
      markPaid();   // saves Paid? = Yes, then opens the receipt to check. Send is a separate tap.
      return;
    }
    if (act === 'save') {
      var p = sponsors().find(function (x) { return x.row === S.quickRow; }), text = $('#spQuickNote').value.trim();
      if (!p) return;
      if (!text) { msg.textContent = 'Write the note first.'; return; }
      btn.disabled = true; msg.textContent = 'Saving…';
      A().apiPost({ action: 'sponsorNote', row: p.row, company: p.company, text: text }).then(function (res) {
        btn.disabled = false;
        if (!res.ok) { msg.textContent = res.error || 'That did not save.'; return; }
        var who = p.company;
        return load().then(function () {
          S.quickRow = 0; S.quickQ = ''; pn.innerHTML = ''; drawQuick();
          var m = pn.querySelector('.sp-q-msg');
          if (m) m.innerHTML = '<span class="sp-done">✓ Note saved on ' + A().esc(who) + '.</span>';
        });
      }).catch(function () { btn.disabled = false; msg.textContent = 'Could not reach the backend. Nothing was saved. Try again.'; });
    }
  }
  function keepReportsState() {
    var d = $('#spReports');
    if (!d) return;
    try { d.open = localStorage.getItem('lybsSpReportsOpen') === '1'; } catch (e) { }
    d.addEventListener('toggle', function () { try { localStorage.setItem('lybsSpReportsOpen', d.open ? '1' : '0'); } catch (e) { } });
  }

  // ---------- My sponsors: a desk view for one board member ----------
  // Nate, Dec 16: Matt should work his sponsors in the app on his computer,
  // not the sheet: see just his, tap Follow up, write the email, and send it
  // from his own email. The app never sends: "Open in Gmail" opens a draft in
  // the Gmail account picked as From, and "I sent it" only records the day and
  // a line in Notes. Opens straight to it at lybs-sponsors.web.app/?mine.
  var FROM_KEY = 'lybsMineFroms';
  function myEmail() {
    try { var u = firebase.auth().currentUser; return u && u.email ? String(u.email).toLowerCase() : ''; } catch (e) { return ''; }
  }
  function mineFroms() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(FROM_KEY) || '[]'); } catch (e) { }
    var me = myEmail();
    return [me].concat(Array.isArray(list) ? list : []).filter(function (x, i, a) { return x && /@/.test(x) && a.indexOf(x) === i; });
  }
  function addFrom(addr) {
    addr = String(addr || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return false;
    var list = mineFroms().filter(function (x) { return x !== myEmail(); });
    if (list.indexOf(addr) < 0) list.push(addr);
    try { localStorage.setItem(FROM_KEY, JSON.stringify(list)); } catch (e) { }
    return true;
  }
  function mineDnc(s) {
    var it = S.outreach && S.outreach.items ? S.outreach.items.filter(function (i) { return Number(i.row) === Number(s.row); })[0] : null;
    return !!(it && it.dnc) || /^do not contact/i.test(String(s.notes || '').trim());
  }
  function mineGone(s) { return /^not sponsoring/i.test(String(s.status || '')) || mineDnc(s); }
  function mineList() {
    var me = String(S.me || '').trim().toLowerCase();
    return S.book && me ? sponsors().filter(function (s) { return String(s.owner || '').trim().toLowerCase() === me; }) : [];
  }
  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
  function mineDraft(s) {
    var hi = firstName(s.contact);
    var said = saidYes(s) || isIn(s);
    var body = (hi ? 'Hi ' + hi + ',' : 'Hi,') + '\n\n' +
      (said
        ? 'Thanks again for signing on to sponsor Lunenburg Youth Baseball & Softball for 2027. I wanted to check in and see if you had any questions about getting it wrapped up.'
        : 'I wanted to follow up on sponsoring Lunenburg Youth Baseball & Softball for the 2027 season. We would love to have you with us again, and I am happy to answer any questions.') +
      (said ? '' : '\n\nYou can pick a level and sign up here: https://lybs-sponsors.web.app/sponsor.html?join') +
      '\n\nThanks!\n' + (firstName(S.me) || '');
    return { to: String(s.email || '').split(/[,;\s]+/).filter(function (x) { return /@/.test(x); })[0] || '', subject: 'LYBS 2027 sponsorship', body: body };
  }
  function gmailCompose(from, d) {
    var q = function (v) { return encodeURIComponent(v); };
    return 'https://mail.google.com/mail/?authuser=' + q(from) + '&view=cm&fs=1&tf=1&to=' + q(d.to) + '&su=' + q(d.subject) + '&body=' + q(d.body);
  }
  function renderMine() {
    var box = $('#spMine'); if (!box) return;
    var show = !!(S.book && S.me && canEdit());
    box.classList.toggle('hidden', !show);
    if (!show) { box.innerHTML = ''; return; }
    if (box.contains(document.activeElement) && box.querySelector('.mine-compose')) return;  // don't redraw under someone typing
    var esc = A().esc, all = mineList();
    var work = all.filter(function (s) { return !isIn(s) && !isPrize(s) && !mineGone(s); }).sort(function (a, b) {
      return (a.lastFollow || '0') < (b.lastFollow || '0') ? -1 : (a.lastFollow || '0') > (b.lastFollow || '0') ? 1 : a.company.localeCompare(b.company);
    });
    var unpaid = all.filter(function (s) { return isIn(s) && !s.paid; });
    var paid = all.filter(function (s) { return isIn(s) && s.paid; });
    var gone = all.filter(function (s) { return !isIn(s) && mineGone(s); });
    var row = function (s, can) {
      var st = isIn(s) ? (s.paid ? 'Paid' : 'Said yes, not paid') : (s.status || 'Not contacted');
      var last = s.lastFollow ? fmtDay(s.lastFollow) + ' (' + daysSince(s.lastFollow) + 'd ago)' : 'None yet';
      var em = mineDraft(s).to;
      return '<li class="mine-row" data-row="' + s.row + '">' +
        '<div class="mine-co"><b>' + esc(s.company) + '</b><span class="hint">' + esc([s.contact, s.email || 'No email on the sheet'].filter(Boolean).join(' · ')) + '</span></div>' +
        '<div class="mine-st">' + esc(st) + '</div>' +
        '<div class="mine-last"><span class="mine-lbl">Last follow-up </span>' + esc(last) + '</div>' +
        '<div class="mine-act">' + (!can ? '' : em ? '<button class="btn small primary" type="button" data-mine="open">Follow up</button>' : '<span class="hint">Add an email first</span>') + '</div>' +
        '<div class="mine-pane"></div></li>';
    };
    var hold = todayDay() < '2027-01-01'
      ? '<p class="mine-hold">Nate’s call: no sponsor follow-ups until after New Year’s.</p>' : '';
    box.innerHTML = '<h2 class="rc-h">My sponsors: ' + esc(S.me) + ' <span class="sp-sec-n">' + all.length + '</span></h2>' + hold +
      '<h3 class="mine-h">To follow up <span class="sp-sec-n">' + (work.length + unpaid.length) + '</span></h3>' +
      (work.length + unpaid.length ? '<ul class="mine-list">' + unpaid.concat(work).map(function (s) { return row(s, true); }).join('') + '</ul>'
        : '<p class="hint">Nobody to follow up with right now.</p>') +
      (paid.length ? '<details class="rc-more"><summary>Paid (' + paid.length + ')</summary><ul class="mine-list">' + paid.map(function (s) { return row(s, true); }).join('') + '</ul></details>' : '') +
      (gone.length ? '<details class="rc-more"><summary>Not sponsoring or do not contact (' + gone.length + ')</summary><ul class="mine-list">' + gone.map(function (s) { return row(s, false); }).join('') + '</ul></details>' : '');
    if (!S.mineEntry) {
      S.mineEntry = true;
      if (/[?&]mine\b/.test(location.search) && S.mode !== 'mine') goSub('mine');
    }
  }
  function mineCompose(li) {
    var s = sponsorAt(Number(li.dataset.row)); if (!s) return;
    $$('#spMine .mine-pane').forEach(function (p) { if (p !== li.querySelector('.mine-pane')) p.innerHTML = ''; });
    var esc = A().esc, d = mineDraft(s), froms = mineFroms(), pane = li.querySelector('.mine-pane');
    pane.innerHTML = '<div class="mine-compose field-grid">' +
      '<label>From <select data-mine-f="from">' + froms.map(function (f) { return '<option>' + esc(f) + '</option>'; }).join('') +
        '<option value="__add">Another Gmail on this computer…</option></select></label>' +
      '<label class="mine-add hidden">That Gmail address <input type="email" data-mine-f="add" maxlength="120" placeholder="name@gmail.com"></label>' +
      '<label>To <input type="email" data-mine-f="to" maxlength="200" value="' + esc(d.to) + '"></label>' +
      '<label class="full">Subject <input type="text" data-mine-f="subject" maxlength="150" value="' + esc(d.subject) + '"></label>' +
      '<label class="full">Email <textarea data-mine-f="body" rows="9" maxlength="4000">' + esc(d.body) + '</textarea></label>' +
      '<p class="hint full">Open in Gmail makes a draft in the From account, so it goes out from you when you hit Send there. The league addresses like president@ can’t be picked from a personal Gmail.</p>' +
      '<div class="sheet-acts full"><button class="btn primary" type="button" data-mine="gmail">Open in Gmail</button>' +
        '<button class="btn" type="button" data-mine="copy">Copy email</button>' +
        '<button class="btn" type="button" data-mine="log">I sent it: log it</button>' +
        '<button class="btn" type="button" data-mine="close">Close</button></div>' +
      '<p class="rc-msg full" role="status"></p></div>';
    var f = pane.querySelector('[data-mine-f="body"]'); if (f) f.focus();
  }
  function mineAct(e) {
    var b = e.target.closest('button[data-mine]'); if (!b) return;
    var li = b.closest('.mine-row'); if (!li) return;
    var act = b.dataset.mine, pane = li.querySelector('.mine-pane'), msg = pane.querySelector('.rc-msg');
    var val = function (k) { var el = pane.querySelector('[data-mine-f="' + k + '"]'); return el ? el.value.trim() : ''; };
    if (act === 'open') { mineCompose(li); return; }
    if (act === 'close') { pane.innerHTML = ''; return; }
    var s = sponsorAt(Number(li.dataset.row)); if (!s) return;
    var from = val('from') === '__add' ? val('add').toLowerCase() : val('from');
    if (act === 'gmail') {
      if (val('from') === '__add' && !addFrom(from)) { msg.textContent = 'Type the Gmail address to send from.'; return; }
      if (!/@/.test(val('to'))) { msg.textContent = 'Add who it goes to.'; return; }
      window.open(gmailCompose(from, { to: val('to'), subject: val('subject'), body: pane.querySelector('[data-mine-f="body"]').value }), '_blank', 'noopener');
      msg.textContent = 'Gmail opened with your draft. After you send it there, tap “I sent it: log it”.';
      return;
    }
    if (act === 'copy') {
      var text = pane.querySelector('[data-mine-f="body"]').value;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { msg.textContent = 'Copied.'; }, function () { msg.textContent = 'Could not copy. Select the text and copy it.'; });
      return;
    }
    if (act === 'log') {
      b.disabled = true; msg.textContent = 'Logging it…';
      var what = 'Follow-up email' + (from ? ' from ' + from : '') + (val('subject') ? ': ' + val('subject') : '');
      A().apiPost({ action: 'sponsorFollowupLog', row: s.row, company: s.company, text: what }).then(function (res) {
        b.disabled = false;
        if (!res || !res.ok) { msg.textContent = (res && res.error) || 'That did not save.'; return; }
        msg.textContent = '✓ ' + (res.message || 'Logged.');
        setTimeout(function () { load(true); }, 1200);
      }).catch(function () { b.disabled = false; msg.textContent = 'Could not reach the backend. Nothing was logged. Try again.'; });
    }
  }
  function mineChange(e) {
    var t = e.target; if (!t.matches || !t.matches('select[data-mine-f="from"]')) return;
    var add = t.closest('.mine-compose').querySelector('.mine-add');
    if (add) add.classList.toggle('hidden', t.value !== '__add');
  }

  // ---------- the Sponsors tab's own tabs ----------
  // Receipts, Follow-ups, Add sponsor and Record payment sit in the top bar
  // next to Sponsors. Each shows only its own box, opened; Sponsors shows the
  // list without them. A tab shows only when its box can be used.
  var SP_BOX = { mine: '#spMine', receipts: '#spReceipts', pkwait: '#spPkWait', followups: '#spNudges', ortabs: '#spOrTabs', pipe: '#spPipe', payrem: '#spPayRem', fu: '#spFollowups', outreach: '#spOutreach', callouts: '#spCallouts' };
  // The tabs and the jobs on each (Nate, Nov 22: far fewer tabs). Teams is
  // the sponsor list again, opening each one on where it goes.
  // No More tab (Nate, Dec 16): its follow-up rounds went to Outreach >
  // Follow-ups, the packet-waiting list to Receipts & packets, and Add sponsor
  // and Record a payment open on the Sponsors tab from the quick buttons.
  var SP_TAB = { mine: ['mine'], receipts: ['receipts', 'pkwait'], outreach: ['ortabs', 'pipe', 'outreach', 'payrem', 'fu', 'followups'], teams: [], callouts: ['callouts'] };
  // Outreach has tabs of its own (Nate, Nov 30): Steps, every sponsor's step
  // and next move; First emails; and Follow-ups, which holds payment
  // reminders and the no-reply follow-ups.
  var OR_SUB = { steps: ['pipe'], first: ['outreach'], follow: ['payrem', 'fu', 'followups'] };
  var TAB_OF = { followups: 'outreach', pkwait: 'receipts' };
  function applyMode() {
    var view = $('#view-sponsors'), tab = SP_TAB[S.mode] ? S.mode : '', jobs = SP_TAB[tab] || [];
    if (!view) return;
    view.classList.toggle('sp-sub', jobs.length > 0);
    view.classList.toggle('sp-teams', tab === 'teams');
    var focus = S.focusJob && jobs.indexOf(S.focusJob) >= 0 ? S.focusJob : jobs.length === 1 ? jobs[0] : '';
    Object.keys(SP_BOX).forEach(function (k) {
      var box = $(SP_BOX[k]); if (!box) return;
      box.classList.toggle('sp-on', jobs.indexOf(k) >= 0);
      if (k === focus) {
        var d = box.tagName === 'DETAILS' ? box : box.querySelector('details.rc-box');
        if (d && !d.open) d.open = true;
        if (S.focusJob === k) { S.focusJob = ''; setTimeout(function () { if (box.scrollIntoView) box.scrollIntoView({ block: 'start' }); }, 30); }
      }
    });
    applyOrSub();
    var shown = jobs.some(function (k) { var b = $(SP_BOX[k]); return b && k !== 'ortabs' && !b.classList.contains('hidden') && !b.classList.contains('sp-subhide'); });
    $('#spModeEmpty').classList.toggle('hidden', !jobs.length || shown);
    syncSpTabs();
  }
  // What's waiting on each tab, as a blue circle with the number on it.
  function tabCounts() {
    var c = {};
    c.receipts = S.receipts && S.receipts.items ? S.receipts.items.filter(function (i) {
      var st = stepsOf(sponsorAt(i.row), i); return !st.receipt.done || !st.packet.done;
    }).length : 0;
    var oc = orCounts(); c.outreach = oc.steps + oc.first + oc.follow;
    c.callouts = S.book ? coNeedCount() : 0;
    c.banners = S.toOrder || 0;
    return c;
  }
  function tabBadge(b, n, what) {
    if (!b.dataset.label) b.dataset.label = b.textContent.replace(/\s*\(\d+\)$/, '').trim();
    b.textContent = b.dataset.label;
    if (n) {
      var i = document.createElement('span');
      i.className = 'tab-badge';
      i.textContent = n > 99 ? '99+' : String(n);
      i.setAttribute('aria-label', n + ' ' + what);
      b.appendChild(i);
    }
  }
  function syncSpTabs() {
    $$('.tab-btn[data-sp]').forEach(function (b) {
      var t = b.dataset.sp, jobs = SP_TAB[t] || [];
      var can = t === S.mode || (t === 'teams' ? !!S.book : jobs.some(function (k) { var x = $(SP_BOX[k]); return x && !x.classList.contains('hidden'); }));
      b.classList.toggle('hidden', !can);
    });
    var c = tabCounts();
    var what = { receipts: 'to send', outreach: 'ready for outreach', callouts: 'need a day' };
    Object.keys(what).forEach(function (k) {
      var b = document.querySelector('.tab-btn[data-sp="' + k + '"]');
      if (b) tabBadge(b, c[k] || 0, what[k]);
    });
    var bb = document.querySelector('.tab-btn[data-group="banners"]');
    if (bb) tabBadge(bb, c.banners || 0, 'banners to order');
    renderOrTabs();
  }

  window.Sponsors = {
    show: function (sub) {
      if (TAB_OF[sub]) S.focusJob = sub;
      sub = TAB_OF[sub] || sub;
      S.mode = SP_TAB[sub] ? sub : '';
      applyMode();
      if (typeof firebase === 'undefined' || !firebase.apps.length || !firebase.auth().currentUser) return;
      if (!S.book) load(); else render();
    },
    reset: function () {
      S.book = null; S.outreach = null; S.fu = null; S.welcome = null; S.orOpen = null; S.wlOpen = null; S.teams = null; S.current = null; S.history = null; S.committed = null; S.early = false;
      $('#spYoY').classList.add('hidden'); $('#spYoY').innerHTML = '';
      $('#spList').innerHTML = ''; $('#spSummary').innerHTML = ''; $('#spOther').innerHTML = ''; $('#spSource').innerHTML = ''; $('#spWeb').classList.add('hidden'); S.web = null;
    }
  };

  document.addEventListener('DOMContentLoaded', wire);
})();
