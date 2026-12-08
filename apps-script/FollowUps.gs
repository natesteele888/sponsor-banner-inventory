/**
 * Follow-ups: a short second note to businesses that got the first outreach
 * email and never answered. Lives next to Code.gs in the same Apps Script
 * project (Files → + → Script, name it "FollowUps"). Uses Outreach.gs for the
 * sheet rows, the links and the sign-off.
 *
 *   Sponsors tab → Outreach → Follow-ups due: rows the sheet still has as
 *   "Contacted", whose first email went from the script owner's Gmail
 *        │  each row is checked against that Gmail every time it's read
 *        ▼
 *   the owner ticks up to a batch, previews any of them, and taps Send twice
 *        │  one email per business, only their own address in To, sent as a
 *        │  reply in the same Gmail conversation as the first email
 *        ▼
 *   "Last follow-up" on the sheet gets the day and which follow-up it was,
 *   and it is remembered here so it is never sent twice
 *
 * Cadence: the first follow-up two weeks after the first email (Nate, Dec 8:
 * "14 to 15 days is the sweet spot"), one more two weeks after that, then stop.
 *
 * Held (can't be picked): they wrote back to the owner's Gmail after the
 * first email (an auto-reply, a "we got your email" note, an out-of-office
 * or a newsletter doesn't count), the first email
 * bounced, no first email is found in the owner's sent mail, both follow-ups
 * already went, or the row was set aside for review.
 *
 * Only the script owner sees this list: it reads the owner's own mail, and
 * the follow-ups go from the owner's own Gmail. Nothing runs on a schedule
 * and nothing goes out without that tap.
 */

var FOLLOWUP_PROP = 'FOLLOWUP_' + SEASON;
var FOLLOWUP_FIRST_DAYS = 14;    // after the first email (Nate, Dec 8)
var FOLLOWUP_SECOND_DAYS = 14;   // after the first follow-up
var FOLLOWUP_MAX = 2;
var FOLLOWUP_DAY_MAX = 40;
var FOLLOWUP_FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|me|mac|comcast|verizon|charter|att|sbcglobal|protonmail)\./i;
var FOLLOWUP_AUTO = /^(automatic reply|auto.?reply|auto.?response|out of (the )?office|undeliverable|delivery status|mail delivery|returned mail)|^(re:\s*)?(thank(s| you) for (your (email|message|inquiry|note)|contacting|reaching out|writing)|we('ve| have) received your|your (message|email|request|inquiry) (has been|was) received)/i;
// An automatic answer or a mailing list says so in its headers: a
// "we got your email" note or a newsletter is not
// someone writing back.
function followupIsAuto_(h) {
  var auto = String(h['auto-submitted'] || '').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (/^(bulk|junk|list|auto_reply)$/i.test(String(h['precedence'] || '').trim())) return true;
  if (h['x-autoreply'] || h['x-autorespond'] || h['x-auto-response-suppress'] && /all|oof|autoreply/i.test(h['x-auto-response-suppress'])) return true;
  if (h['list-unsubscribe'] || h['list-id']) return true;
  return FOLLOWUP_AUTO.test(String(h.subject || '').trim());
}

function followupLog_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(FOLLOWUP_PROP) || '{}') || {}; } catch (e) { return {}; }
}
function saveFollowupLog_(log) { PropertiesService.getScriptProperties().setProperty(FOLLOWUP_PROP, JSON.stringify(log)); }
function followupSentToday_(log) {
  var today = dayOf_(new Date()), n = 0;
  Object.keys(log).forEach(function (k) { (log[k].sent || []).forEach(function (x) { if (x.at === today) n++; }); });
  return n;
}

// A Gmail message id carries its send time: drop the last 5 hex digits.
function gmailIdTime_(id) { return parseInt(String(id).slice(0, -5), 16) || 0; }
function gmailList_(q, max) {
  try { return Gmail.Users.Messages.list('me', { q: q, maxResults: max || 20 }).messages || []; }
  catch (e) { console.log('followup gmail: ' + e); return null; }
}
function gmailHeader_(id, names) {
  var out = {};
  try {
    var m = Gmail.Users.Messages.get('me', id, { format: 'metadata', metadataHeaders: names });
    ((m.payload && m.payload.headers) || []).forEach(function (h) { out[h.name.toLowerCase()] = h.value; });
  } catch (e) { console.log('followup header: ' + e); }
  return out;
}

// One message's headers, its preview text and its conversation.
function gmailMeta_(id, names) {
  var out = { h: {}, snippet: '', thread: '' };
  try {
    var m = Gmail.Users.Messages.get('me', id, { format: 'metadata', metadataHeaders: names });
    ((m.payload && m.payload.headers) || []).forEach(function (h) { out.h[h.name.toLowerCase()] = h.value; });
    out.snippet = gmailText_(m.snippet || ''); out.thread = m.threadId || '';
  } catch (e) { console.log('followup meta: ' + e); }
  return out;
}
// Gmail's preview text comes with &#39; and the like; plain words, one line.
function gmailText_(s) {
  return String(s || '').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
// A link that opens one conversation in the owner's own Gmail.
function gmailThreadUrl_(thread) {
  if (!/^[0-9a-f]{8,24}$/i.test(String(thread || ''))) return '';
  return 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(myEmail_()) + '#all/' + thread;
}

// The first outreach email to this address from the owner's Gmail, and
// whether anyone at that business has written back since.
function followupMail_(email, fresh) {
  email = String(email || '').toLowerCase();
  var cache = CacheService.getScriptCache(), ck = 'fu3.' + Utilities.base64EncodeWebSafe(email).slice(0, 200);
  if (!fresh) { var hit = cache.get(ck); if (hit) { try { return JSON.parse(hit); } catch (e) { } } }
  var out = { first: '', firstId: '', thread: '', replied: '', replyText: '', replyThread: '', bounced: false, error: '' };
  var sent = gmailList_('in:sent to:' + email + ' subject:"' + OUTREACH_SUBJECT + '"', 20);
  if (sent === null) { out.error = 'Gmail could not be read.'; return out; }
  if (sent.length) {
    var oldest = sent[sent.length - 1];
    out.firstId = oldest.id; out.thread = oldest.threadId;
    out.first = dayOf_(new Date(gmailIdTime_(oldest.id)));
    var after = Math.floor(gmailIdTime_(oldest.id) / 1000);
    var dom = email.split('@')[1] || '';
    var from = FOLLOWUP_FREE_MAIL.test(dom) ? email : email + ' OR ' + dom;
    var back = gmailList_('-in:sent -in:chats after:' + after + ' from:(' + from + ')', 10) || [];
    back.some(function (m) {
      var g = gmailMeta_(m.id, ['Subject', 'Auto-Submitted', 'Precedence', 'X-Autoreply', 'X-Autorespond', 'X-Auto-Response-Suppress', 'List-Unsubscribe', 'List-Id']);
      if (followupIsAuto_(g.h)) return false;
      out.replied = dayOf_(new Date(gmailIdTime_(m.id)));
      // What they said, so it can be answered from the list (Nate, Dec 1).
      out.replyText = lastContactGist_(g.snippet, g.h.subject, false);
      out.replyThread = g.thread || m.threadId || '';
      return true;
    });
    var bounce = gmailList_('after:' + after + ' from:(mailer-daemon OR postmaster) "' + email + '"', 1) || [];
    out.bounced = bounce.length > 0;
  }
  try { cache.put(ck, JSON.stringify(out), 1200); } catch (e) { }
  return out;
}

// Who can get a follow-up: Status "Contacted", not paid, no level picked,
// not walk-in only, with an address.
function followupRows_() {
  return outreachRows_().filter(function (r) {
    if (!/^contacted$/i.test(r.status)) return false;
    if (isYes_(r.paid) || (r.tier && !/^none/i.test(r.tier))) return false;
    if (isYes_(r.walk)) return false;
    return !!firstEmail_(r.emailCell);
  });
}

// Where a row stands: which follow-up is next, when it's due, and anything
// that holds it.
function followupState_(r, log, rev, today, fresh) {
  var email = firstEmail_(r.emailCell), key = companyKey_(r.company);
  var mail = followupMail_(email, fresh), past = (log[key] && log[key].sent) || [];
  var st = { row: r.row, company: r.company, biz: outreachBizName_(r) || r.company, contact: r.contact, email: email, owner: r.owner, greet: outreachGreet_(r),
             first: mail.first, replied: mail.replied, replyText: mail.replyText, replyLink: gmailThreadUrl_(mail.replyThread), n: past.length, last: past.length ? past[past.length - 1].at : '',
             thread: mail.thread, firstId: mail.firstId, hold: [], due: false, next: '' };
  if (rev[key]) st.hold.push('Set aside for review.');
  if (mail.error) st.hold.push(mail.error);
  else if (!mail.first) st.hold.push('No first email to ' + email + ' in your sent mail.');
  if (mail.replied) st.hold.push('They wrote back on ' + mail.replied + '. Answer them yourself.');
  if (mail.bounced) st.hold.push('Your first email to ' + email + ' bounced.');
  if (past.length >= FOLLOWUP_MAX) st.hold.push('Both follow-ups went. That’s the last one.');
  if (mail.first && past.length < FOLLOWUP_MAX) {
    var from = past.length ? st.last : mail.first, wait = past.length ? FOLLOWUP_SECOND_DAYS : FOLLOWUP_FIRST_DAYS;
    var d = new Date(Date.parse(from + 'T12:00:00Z') + wait * 864e5);
    st.next = Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
    st.due = st.next <= today;
  }
  return st;
}

function followupText_(st, s) {
  var biz = st.biz || st.company;
  var paras = ['Hi ' + st.greet + ','];
  if (st.n === 0) {
    paras.push('Thanks again for taking a look at my earlier note about sponsoring Lunenburg Youth Baseball & Softball this season. I wanted to bring it back to the top of your inbox in case it got buried.');
    paras.push('Sponsors help us cover uniforms, equipment and field upkeep for kids right here in Lunenburg. Our ' + SEASON + ' levels are here:\n' + s.levels);
    paras.push('If ' + biz + ' would like to be part of it, the sign-up form is here:\n' + s.signup);
    paras.push('Any questions, just reply here. Thanks!');
  } else {
    paras.push('Thank you again for considering Lunenburg Youth Baseball & Softball. This is my last note about sponsoring this season, since I know your inbox is busy.');
    paras.push('If ' + biz + ' would like to be part of ' + SEASON + ', the sign-up form is here:\n' + s.signup);
    paras.push('And if the timing isn’t right this year, no worries at all. Thanks for reading!');
  }
  paras.push(s.sign || RECEIPT_ORG);
  return paras.join('\n\n');
}

// One follow-up, as a reply in the first email's Gmail conversation, after
// the same checks every sponsor email gets (Mail.gs).
function followupSendOne_(st, text) {
  var m = { company: st.company, to: st.email, subject: 'Re: ' + OUTREACH_SUBJECT, text: text, html: outreachHtml_(text) };
  var why = mailCheck_('outreach', m);
  if (why) return refuseMail_('outreach', m, why);
  var h = st.firstId ? gmailHeader_(st.firstId, ['Message-ID', 'Message-Id']) : {};
  var mid = h['message-id'] || '';
  if (!st.thread || !mid) return sendGuarded_('outreach', m);
  var enc = function (v) { return '=?UTF-8?B?' + Utilities.base64Encode(String(v), Utilities.Charset.UTF_8) + '?='; };
  var b = 'lybs' + Utilities.getUuid().replace(/-/g, '');
  var name = String((outreachSign_() || '').split('\n')[0] || RECEIPT_ORG);
  var raw = ['MIME-Version: 1.0', 'From: ' + enc(name) + ' <' + myEmail_() + '>', 'To: ' + emailsIn_(st.email)[0],
    'Subject: ' + enc(m.subject), 'In-Reply-To: ' + mid, 'References: ' + mid,
    'Content-Type: multipart/alternative; boundary="' + b + '"', '',
    '--' + b, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Utilities.base64Encode(m.text, Utilities.Charset.UTF_8),
    '--' + b, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Utilities.base64Encode(m.html, Utilities.Charset.UTF_8),
    '--' + b + '--'].join('\r\n');
  Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(raw, Utilities.Charset.UTF_8), threadId: st.thread }, 'me');
  return { ok: true };
}

// ---------- the app's calls ----------

function followupOk_() {
  if (!canEditSponsors_()) return 'Only the sponsorship editors can send follow-ups.';
  if (!outreachIsOwner_()) return 'Follow-ups go from the script owner’s Gmail, so only they see this list.';
  return '';
}

// data: { owner } ('' for everyone; the app sends the signed-in person's name)
function followupList(data) {
  var no = followupOk_();
  if (no) return fail(no);
  var s = outreachFor_('send'), log = followupLog_(), today = dayOf_(new Date());
  var owner = String((data && data.owner) || '').trim();
  if (owner === '@me') owner = sponsorMe_();
  var shownOwner = owner;
  owner = owner.toLowerCase();
  var rows = followupRows_(), owners = [];
  rows.forEach(function (r) { if (r.owner && owners.indexOf(r.owner) < 0) owners.push(r.owner); });
  if (owner) rows = rows.filter(function (r) { return String(r.owner || '').trim().toLowerCase() === owner; });
  var ciLog = checkinLog_();
  var items = rows.map(function (r) {
    var st = followupState_(r, log, s.review, today, false);
    // A past sponsor someone else reached out to: the check-in (Checkin.gs).
    var ci = null;
    if (checkinFits_(r, st.first)) {
      var c = checkinState_(r, ciLog, s.review, today, false, followupMail_(st.email, false));
      ci = { due: c.due, next: c.next, from: c.from, hold: c.hold, sent: c.sent };
    }
    return { row: st.row, company: st.company, contact: st.contact, email: st.email, owner: st.owner, greet: st.greet,
             first: st.first, n: st.n, last: st.last, next: st.next, due: st.due, hold: st.hold, replied: st.replied,
             replyText: st.replyText, replyLink: st.replyLink, ci: ci };
  });
  return ok({ items: items, owners: owners.sort(), owner: shownOwner, me: sponsorMe_(), linksOk: s.linksOk, batchMax: OUTREACH_BATCH_MAX,
              dayLeft: Math.max(0, FOLLOWUP_DAY_MAX - followupSentToday_(log)), waitDays: FOLLOWUP_FIRST_DAYS, sign: String(s.sign || '').split('\n')[0] });
}

function followupFind_(data) {
  var row = Number(data && data.row);
  var r = followupRows_().filter(function (x) { return x.row === row; })[0];
  return r && companyKey_(r.company) === companyKey_(data.company) ? r : null;
}

function followupPreview(data) {
  var no = followupOk_();
  if (no) return fail(no);
  var r = followupFind_(data);
  if (!r) return fail('That row changed on the sheet. Refresh the list.');
  var s = outreachFor_('send'), st = followupState_(r, followupLog_(), s.review, dayOf_(new Date()), false);
  var text = followupText_(st, s);
  return ok({ subject: 'Re: ' + OUTREACH_SUBJECT, text: text, html: outreachHtml_(text), to: st.email, greet: st.greet,
              company: st.company, contact: st.contact, first: st.first, which: st.n + 1, hold: st.hold, due: st.due });
}

// data: { items: [{ row, company, email }] }. One email each, checked again
// against the owner's Gmail right before it goes.
function followupSend(data) {
  var no = followupOk_();
  if (no) return fail(no);
  if (!underRateLimit()) return fail('Too many changes in the last hour — try again shortly.');
  var items = (data && data.items) || [];
  if (!items.length) return fail('Tick at least one business.');
  if (items.length > OUTREACH_BATCH_MAX) return fail('Send ' + OUTREACH_BATCH_MAX + ' at most at a time.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail('Someone else is sending right now. Try again in a moment.');
  try {
    var s = outreachFor_('send'), log = followupLog_(), today = dayOf_(new Date());
    var left = Math.max(0, FOLLOWUP_DAY_MAX - followupSentToday_(log));
    var rows = followupRows_(), results = [], seen = {}, n = 0;
    items.forEach(function (it) {
      var res = { row: Number(it.row), company: String(it.company || '') };
      results.push(res);
      var r = rows.filter(function (x) { return x.row === res.row; })[0];
      if (!r || companyKey_(r.company) !== companyKey_(res.company)) { res.error = 'The row changed on the sheet. Not sent.'; return; }
      var st = followupState_(r, log, s.review, today, true);
      if (String(it.email || '').toLowerCase() !== st.email.toLowerCase()) { res.error = 'The address on the sheet changed. Not sent.'; return; }
      if (st.hold.length) { res.error = st.hold[0] + ' Not sent.'; return; }
      if (!st.due) { res.error = 'Not due until ' + st.next + '. Not sent.'; return; }
      var to = st.email.toLowerCase();
      if (seen[to]) { res.error = 'Same address as another one in this batch. Not sent.'; return; }
      if (left <= 0) { res.error = 'Today’s limit of ' + FOLLOWUP_DAY_MAX + ' is reached. Not sent.'; return; }
      try {
        var sent = followupSendOne_(st, followupText_(st, s));
        if (!sent.ok) { res.error = sent.error; return; }
      } catch (e) { res.error = 'Gmail refused it: ' + String(e.message || e).slice(0, 120); return; }
      seen[to] = 1; left--; n++;
      var key = companyKey_(r.company);
      log[key] = log[key] || { sent: [] };
      log[key].sent.push({ at: today, to: to, by: String(WHO.email || '') });
      saveFollowupLog_(log);
      noteOnBoardCopy_(r.company, 'Last follow-up', today + ' Follow-up ' + log[key].sent.length);
      res.sent = true; res.to = st.email;
    });
    return ok({ results: results, sent: n,
                message: n ? 'Sent ' + n + ' follow-up' + (n === 1 ? '' : 's') + ', one per business.' : 'Nothing was sent.' });
  } finally {
    lock.releaseLock();
  }
}

// ---------- last contact ----------
// Each signed-up sponsor's newest email with the owner's Gmail, either way:
// the day, sent or received, and a one-line gist. So the Sponsors tab can say
// whether anyone has reached out since they said yes (Nate, Dec 1: "did I
// already reach out to them about it? Like, I don't know."). Read only, the
// owner's own mail, and only the owner sees it.
var LAST_CONTACT_TTL = 1800;

// The words of a message, one line: no greeting, no quoted earlier email,
// and what kind of email it was when the app sent it.
function lastContactGist_(snippet, subject, mine) {
  var t = gmailText_(snippet).replace(/\s*On (Mon|Tue|Wed|Thu|Fri|Sat|Sun)[^]*? wrote:[^]*$/i, '')
    .replace(/^(hi|hello|hey|good (morning|afternoon)|dear)\b[^,!.]{0,40}[,!.]\s*/i, '').trim();
  var sub = String(subject || '').replace(/^\s*(re|fwd?):\s*/ig, '').trim();
  var kind = '';
  if (mine) {
    if (/donation receipt/i.test(sub)) kind = 'Receipt';
    else if (/^thank you for (sponsoring|your in.?kind sponsorship of) lunenburg/i.test(sub)) kind = 'Receipt and packet';
    else if (/^thank you for sponsoring lybs$/i.test(sub)) kind = 'Payment reminder';
    else if (sub === OUTREACH_SUBJECT) kind = /^\s*re:/i.test(String(subject)) ? 'Follow-up' : 'First email';
    else if (typeof WELCOME_SUBJECT !== 'undefined' && sub === WELCOME_SUBJECT) kind = 'Welcome email';
    else if (typeof CHECKIN_SUBJECT !== 'undefined' && sub === CHECKIN_SUBJECT) kind = 'Check-in';
  }
  if (!t) t = sub;
  if (t.length > 110) t = t.slice(0, 110).replace(/\s+\S*$/, '') + '…';
  return kind ? kind + ': ' + t : t;
}

function lastContactMail_(email, fresh) {
  email = String(email || '').toLowerCase();
  var cache = CacheService.getScriptCache(), ck = 'lc1.' + Utilities.base64EncodeWebSafe(email).slice(0, 200);
  if (!fresh) { var hit = cache.get(ck); if (hit) { try { return JSON.parse(hit); } catch (e) { } } }
  var dom = email.split('@')[1] || '', who = FOLLOWUP_FREE_MAIL.test(dom) || !dom ? email : email + ' OR ' + dom;
  var list = gmailList_('{from:(' + who + ') to:(' + who + ') cc:(' + who + ')} -in:chats -in:drafts', 6);
  if (list === null) return { error: 'Gmail could not be read.' };
  var me = String(myEmail_() || '').toLowerCase(), out = { at: '', dir: '', gist: '', link: '' };
  list.some(function (m) {
    var g = gmailMeta_(m.id, ['From', 'Subject', 'Auto-Submitted', 'Precedence', 'X-Autoreply', 'X-Autorespond', 'X-Auto-Response-Suppress', 'List-Unsubscribe', 'List-Id']);
    var from = emailsIn_(g.h.from)[0] || '', sent = !!from && from === me;
    if (!sent && followupIsAuto_(g.h)) return false;
    out.at = dayOf_(new Date(gmailIdTime_(m.id)));
    out.dir = sent ? 'sent' : 'received';
    out.gist = lastContactGist_(g.snippet, g.h.subject, sent);
    out.link = gmailThreadUrl_(g.thread || m.threadId);
    return true;
  });
  try { cache.put(ck, JSON.stringify(out), LAST_CONTACT_TTL); } catch (e) { }
  return out;
}

// data: { fresh }. Every row that said yes or paid, with an email.
function sponsorLastContact(data) {
  if (!canEditSponsors_()) return fail('Only the sponsorship editors can see this.');
  if (!outreachIsOwner_()) return fail('This reads the script owner’s Gmail, so only they see it.');
  var fresh = !!(data && data.fresh), items = [];
  outreachRows_().forEach(function (r) {
    var email = firstEmail_(r.emailCell);
    if (!email) return;
    if (/^not sponsoring/i.test(r.status) || /hit.?a.?thon prize/i.test(r.status)) return;
    var yes = /^(paid|signed up)/i.test(r.status) || isYes_(r.paid) || (r.tier && !/^none/i.test(r.tier));
    if (!yes) return;
    var m = lastContactMail_(email, fresh);
    items.push({ row: r.row, company: r.company, at: m.at || '', dir: m.dir || '', gist: m.gist || '', link: m.link || '', error: m.error || '' });
  });
  return ok({ items: items, at: new Date().toISOString() });
}
