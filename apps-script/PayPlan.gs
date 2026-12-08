/**
 * How a new sponsor says they'll pay, picked right after they submit the
 * sponsor sign-up form on the league website (Nate, Dec 8):
 *   online  Pay now online (they went on to the donation page)
 *   later   I'll pay later
 *   check   I'll mail a check or money order
 *
 * Lives next to Code.gs (Files → + → Script, "PayPlan").
 *
 * The website's pop-up sends the pick here through the one public door,
 * sponsorPayPlan. That door can only ADD a line to its own tab, "Payment
 * plans", in the sponsorship spreadsheet. It never reads anything back, never
 * touches the board's sponsor rows, and sends no email. Each line holds what
 * the sponsor typed on the form (business, email, level) and their pick.
 *
 * Signed-in board members read the tab with sponsorPayPlans; the Sponsors
 * app shows the latest pick on that sponsor's card ("Said they'll pay by
 * check", with the day).
 *
 * Limits on the public door: only the three picks; short, cleaned text (no
 * formulas); at most PAY_PLAN_MAX_PER_HOUR lines an hour in all; the same
 * email and pick only once every ten minutes.
 */

var PAY_PLAN_TAB = 'Payment plans';
var PAY_PLAN_HEAD = ['When', 'Business', 'Email', 'Level', 'Plan', 'From'];
var PAY_PLAN_CHOICES = { online: 'Pay online', later: 'Pay later', check: 'Check or money order' };
var PAY_PLAN_LEVELS = /^(championship|mvp|all-star|game ?day)?$/i;
var PAY_PLAN_MAX_PER_HOUR = 40;

// The website's pick. Answers only ok or a short reason, never any data.
function sponsorPayPlan(data) {
  var choice = String(data.choice || '').toLowerCase();
  if (!PAY_PLAN_CHOICES[choice]) return fail('Unknown choice.');
  var biz = String(data.business || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  var email = String(data.email || '').replace(/\s+/g, '').trim().slice(0, 120);
  var level = String(data.level || '').trim();
  if (!biz && !email) return fail('Missing business.');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) email = '';
  if (!PAY_PLAN_LEVELS.test(level)) level = '';

  var cache = CacheService.getScriptCache();
  var hour = 'payplan_n_' + Utilities.formatDate(new Date(), 'Etc/UTC', 'yyyyMMddHH');
  var n = Number(cache.get(hour) || 0);
  if (n >= PAY_PLAN_MAX_PER_HOUR) return fail('Busy, try again later.');
  var same = 'payplan_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    (email || biz).toLowerCase())).slice(0, 40);
  // Skip a repeat of their latest pick; a change of mind is always saved.
  if (cache.get(same) === choice) return ok({});

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var tab = payPlanTab_(true);
    tab.appendRow([new Date(), clean(biz, 120), clean(email, 120), clean(level, 20), PAY_PLAN_CHOICES[choice], 'Website sign-up']);
  } finally { lock.releaseLock(); }
  cache.put(hour, String(n + 1), 3600);
  cache.put(same, choice, 600);
  return ok({});
}

function payPlanTab_(make) {
  var ss = sponsorSpreadsheet_();
  var tab = ss.getSheetByName(PAY_PLAN_TAB);
  if (!tab && make) {
    tab = ss.insertSheet(PAY_PLAN_TAB);
    tab.getRange(1, 1, 1, PAY_PLAN_HEAD.length).setValues([PAY_PLAN_HEAD]).setFontWeight('bold');
    tab.setFrozenRows(1);
  }
  return tab;
}

// Signed in: every pick, newest last, for the app to match to sponsors by
// email or business name.
function sponsorPayPlans() {
  var tab = payPlanTab_(false);
  if (!tab || tab.getLastRow() < 2) return { plans: [] };
  var rows = tab.getRange(2, 1, tab.getLastRow() - 1, PAY_PLAN_HEAD.length).getValues();
  return { plans: rows.map(payPlanRow_).filter(function (p) { return p.plan; }) };
}

function payPlanRow_(r) {
  var when = r[0] instanceof Date ? Utilities.formatDate(r[0], 'America/New_York', 'yyyy-MM-dd') : String(r[0] || '').slice(0, 10);
  return { at: when, company: String(r[1] || ''), email: String(r[2] || '').toLowerCase(), level: String(r[3] || ''), plan: String(r[4] || '') };
}
