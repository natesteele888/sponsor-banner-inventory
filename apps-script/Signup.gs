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
 *                      and on "Payment plans", so the app's cards show it.
 * Nothing here reads back, changes or deletes the board's sponsor rows.
 *
 * Limits: short, cleaned text (no formulas); one file up to 15 MB, checked
 * by its bytes; at most SIGNUP_MAX_PER_HOUR sign-ups an hour in all; the
 * same info once every ten minutes (a second Save answers the first id);
 * a hidden box that only bots fill in.
 */

var SIGNUP_TAB = SEASON + ' Sponsor sign-ups';
var SIGNUP_HEAD = ['When', 'Id', 'From', 'Level', 'Amount', 'Business', 'Contact name', 'Email', 'Phone', 'Name on jersey',
  'Website', 'Social', 'Write-up', 'Logo', 'Banner', 'Sponsoring', 'Comments', 'Pay plan', 'Pay plan at', 'Paid'];
var SIGNUP_MAX_PER_HOUR = 30;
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

function sponsorSignup(data) {
  // The hidden box people never see: a bot that fills it gets a quiet "ok".
  if (String(data.hp || '').trim()) return ok({ id: '' });
  var chk = signupFields_(data, sponsorLevels_());
  if (chk.error) return fail(chk.error);
  var v = chk.v, level = chk.level;
  var from = SIGNUP_FROM[String(data.from || '')] || SIGNUP_FROM.website;

  var cache = CacheService.getScriptCache();
  var hour = 'signup_n_' + Utilities.formatDate(new Date(), 'Etc/UTC', 'yyyyMMddHH');
  var n = Number(cache.get(hour) || 0);
  if (n >= SIGNUP_MAX_PER_HOUR) return fail('We are getting a lot of sign-ups right now. Please try again in a bit, or email info@lunenburgybs.com.');
  // A second tap on Save with nothing changed answers the first id; a change
  // (from "Change something") is saved as a new line, the newest one counts.
  var same = 'signup_' + signupKey_(v.email + '|' + level.name + '|' + chk.amount + '|' + JSON.stringify(v));
  var had = cache.get(same);
  if (had) return ok({ id: had, again: true });

  // The logo, if attached: checked by its bytes, kept in its own folder.
  var logo = v.fileLink ? 'Link: ' + v.fileLink : (level.logo ? 'Send later' : '');
  var file = (data.files || [])[0];
  if (file && file.data) {
    var parts = String(file.data).split(','), bytes = Utilities.base64Decode(parts[parts.length - 1]);
    if (bytes.length > INTAKE_MAX_FILE) return fail('Your logo is larger than 15 MB. Paste a share link for it instead.');
    var t = sniffDesign_(bytes);
    if (!t) return fail('We could not read your logo file. PNG, JPG, PDF, AI, EPS, PSD and TIFF all work.');
    var packetSs = packetSpreadsheet_();
    if (packetSs) {
      var folder = packetFolderFor_(packetSs, v.business);
      folder.createFile(Utilities.newBlob(bytes, t.mime, String(v.business).replace(/[^A-Za-z0-9]+/g, '') + '_logo.' + t.ext));
      logo = folder.getUrl() + (v.fileLink ? ' (and link: ' + v.fileLink + ')' : '');
    } else {
      logo = 'Attached, but the packet folder was not found' + (v.fileLink ? '; link: ' + v.fileLink : '');
    }
  }

  var id = Utilities.getUuid().replace(/-/g, '');
  var banner = v.banner + (v.bannerText ? ' (' + v.bannerText + ')' : '');
  var row = [new Date(), id, from, level.name, chk.amount, v.business, v.contactName, v.email, v.phone, v.jersey,
    v.website, v.social, v.writeup, logo, banner, v.sponsoring, v.more, '', '', 'No'];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { signupTab_(true).appendRow(row); } finally { lock.releaseLock(); }
  cache.put(hour, String(n + 1), 3600);
  cache.put(same, id, 600);

  // Always to the script owner, never to the sponsor.
  ownerAlert_(myEmail_(), SEASON + ' new sponsor sign-up: ' + v.business + ' (' + level.name + ')',
    v.business + ' signed up as ' + level.name + ' (' + money_(chk.amount) + ') from the ' + from.toLowerCase() + '.\n' +
    'Contact: ' + v.contactName + ', ' + v.email + (v.phone ? ', ' + v.phone : '') + '\n' +
    'Logo: ' + (logo || 'not needed at this level') + '\n\n' +
    'Their full info is on the "' + SIGNUP_TAB + '" tab. Their pay pick lands there too once they choose.\n\n' + APP_URL + '#sponsors');
  return ok({ id: id });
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
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var biz, email, level;
  try {
    var hit = tab.getRange(2, 2, Math.max(1, tab.getLastRow() - 1), 1).createTextFinder(id).matchEntireCell(true).findNext();
    if (!hit) return fail('That sign-up was not found.');
    var r = hit.getRow(), vals = tab.getRange(r, 1, 1, SIGNUP_HEAD.length).getValues()[0];
    level = String(vals[3]); biz = String(vals[5]); email = String(vals[7]);
    tab.getRange(r, SIGNUP_HEAD.indexOf('Pay plan') + 1, 1, 2).setValues([[PAY_PLAN_CHOICES[choice], new Date()]]);
    // The app's sponsor cards read their pay pick from "Payment plans".
    payPlanTab_(true).appendRow([new Date(), clean(biz, 120), clean(email, 120), clean(level, 20), PAY_PLAN_CHOICES[choice], 'Sign-up ' + vals[2]]);
  } finally { lock.releaseLock(); }
  cache.put(seen, choice, 600);
  return ok({});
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
