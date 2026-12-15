/**
 * The sponsor's own info page, opened from the link in their receipt.
 * Public: no sign-in, only the personal token in the link (?t=...). The
 * backend shows this page that one sponsor's business, contact name, the
 * level they paid for and the levels above it, and nothing else.
 */
(function () {
  'use strict';

  var URL_ = (window.APP_CONFIG || {}).APPS_SCRIPT_URL;
  var MAX_FILE = 15 * 1024 * 1024;
  var Q = new URLSearchParams(location.search);
  var token = Q.get('t') || '';
  // Sign-up for NEW sponsors: every level can be picked, the suggested one
  // (MVP unless the link says ?level=) starts picked, they fill in their
  // info, Save, then Finish and pay: pay now online, mail a check or money
  // order, or submit now and pay later. ?join is the email invite's link:
  // it saves to the board's sign-ups tab (Signup.gs). ?preview runs it with
  // made-up levels and saves nothing, so the board can try it on a phone.
  var PREVIEW = Q.has('preview');
  var SIGNUP = PREVIEW || Q.has('join');
  var savedInfo = null;  // sign-up: what they saved, for the pay step
  var amountFor_ = '';   // sign-up: the level the amount box was last set for
  var $ = function (id) { return document.getElementById(id); };
  var P = null;          // what the backend sent
  var pick = '';         // the upgrade they picked, or '' for the level they paid for

  function call(body) {
    return fetch(URL_, {
      method: 'POST',
      // text/plain skips a CORS preflight, which Apps Script /exec can't answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ t: token }, body))
    }).then(function (r) { return r.json(); });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    n = Number(n) || 0;
    return '$' + (n % 1 ? n.toFixed(2) : String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function readFile(input, kind) {
    var f = input.files && input.files[0];
    if (!f) return Promise.resolve(null);
    if (f.size > MAX_FILE) return Promise.reject(new Error(f.name + ' is larger than 15 MB. Paste a share link for it instead.'));
    return new Promise(function (resolve, reject) {
      var rd = new FileReader();
      rd.onload = function () { resolve({ kind: kind, data: rd.result }); };
      rd.onerror = function () { reject(new Error('Could not read ' + f.name + '.')); };
      rd.readAsDataURL(f);
    });
  }

  function level() {
    if (SIGNUP) return P.levels.filter(function (l) { return l.name === pick; })[0] || P.levels[0];
    var want = pick || P.paid.level;
    return P.levels.filter(function (l) { return l.name === want; })[0] || level0();
  }

  // What each level gets, in plain words, from what it asks for.
  function gets(l) {
    return [l.jersey ? 'Name on the jersey' : 'Business name only', l.logo ? 'your logo' : '',
      l.writeup ? 'a ' + l.writeup + '-character write-up' : '', l.banner ? '3x5 banner at the field' : '']
      .filter(Boolean).join(', ');
  }

  // Each level's perks, as a check-list: what it has, and (greyed) what it doesn't.
  function perks(l) {
    var listing = l.writeup >= 700 ? 'Full-width spot on our sponsor page, ' + l.writeup + '-character write-up and link'
      : l.writeup >= 300 ? 'Half-width spot on our sponsor page, ' + l.writeup + '-character write-up and link'
      : l.writeup ? 'Logo, link and a short ' + l.writeup + '-character write-up on our sponsor page'
      : l.logo ? 'Logo and link on our sponsor page' : 'Name on our sponsor page';
    return [
      [true, 'Logo on our homepage'],
      [true, listing],
      [l.jersey, 'Business name on a team jersey'],
      [l.banner, "3' x 5' outfield banner"],
      [l.photo, 'Framed team photo'],
      [!!l.social, l.social > 1 ? '2 to 3 social media spotlights a year' : 'Social media spotlight']
    ];
  }
  // One short line: what this level adds over the one below it.
  function tagline(l, i) {
    var prev = i > 0 ? P.levels[i - 1] : null;
    if (!prev) return l.price ? 'Support the league' : 'Any amount helps';
    if (l.jersey && !prev.jersey) return 'Your name on a team jersey';
    if (l.banner && !prev.banner) return prev.writeup ? 'Adds a banner and a longer write-up' : 'Adds a banner and a write-up';
    if (l.writeup > prev.writeup) return 'Our biggest spotlight';
    return 'More time in the spotlight';
  }
  function priceText(l) { return l.price ? money(l.price) + (l.plus ? '+' : '') : 'Any amount'; }

  // The levels side by side, low to high, like a price table: theirs
  // highlighted as paid, higher ones with an Upgrade button for the
  // difference, lower ones greyed with no button. On a phone they swipe.
  function renderLevels() {
    if (SIGNUP) { renderPicks(); return; }
    var html = P.levels.map(function (l, i) {
      var paid = l.state === 'paid', below = l.state === 'below', on = paid ? !pick : pick === l.name;
      var kind = paid && P.paid.inKind;
      var badge = kind ? '<span class="lv-badge">Your level · In-kind donation</span>'
        : paid ? '<span class="lv-badge">Your level · Paid</span>'
        : on ? '<span class="lv-badge lv-badge-up">Upgrade picked</span>' : '';
      var price = kind ? 'In-kind donation' : paid && P.paid.amount ? money(P.paid.amount) : priceText(l);
      var sub = kind ? (P.paid.amount ? 'Credited at ' + money(P.paid.amount) + ' for the ' : 'For the ') + esc(P.season || '') + ' season'
        : paid ? 'Paid for the ' + esc(P.season || '') + ' season'
        : below ? 'Included in your level' : money(l.owed) + ' more than you paid';
      var act = paid
        ? (pick ? '<button type="button" class="btn small lv-act" data-keep="1">Keep ' + esc(l.name) + '</button>'
                : '<div class="lv-lock">Your info for this level goes below.</div>')
        : below ? ''
        : on ? '<div class="lv-lock lv-lock-up">Picked. How to pay the difference is below.</div>'
        : '<button type="button" class="btn primary lv-act" data-up="' + esc(l.name) + '"><span>Upgrade for ' + money(l.owed) + '</span></button>';
      var list = perks(l).map(function (p) {
        return '<li class="' + (p[0] ? 'lv-yes' : 'lv-no') + '">' + esc(p[1]) + '</li>';
      }).join('');
      return '<li class="lv' + (paid ? ' lv-paid' : below ? ' lv-below' : ' lv-up') + (on ? ' lv-on' : '') + '"' + (on ? ' data-mine="1"' : '') + '>' +
        badge + '<div class="lv-head"><div class="lv-name">' + esc(l.name) + '</div><div class="lv-tag">' + esc(tagline(l, i)) + '</div>' +
        '<div class="lv-price">' + price + '</div><div class="lv-sub">' + sub + '</div></div>' +
        '<ul class="lv-perks">' + list + '</ul>' +
        // The button (or their level's note) sits at the bottom, so every
        // card's perk list starts at the same height.
        '<div class="lv-foot">' + act + '</div></li>';
    }).join('');
    $('levelList').innerHTML = html;
    alignRows();
    // On a phone, bring their level (or the upgrade they picked) into view.
    var mine = $('levelList').querySelector('[data-mine]'), list = $('levelList');
    if (mine && list.scrollWidth > list.clientWidth + 4) list.scrollLeft = mine.offsetLeft - (list.clientWidth - mine.offsetWidth) / 2;
    var lv = level();
    $('formFor').textContent = 'Your info for ' + lv.name + '.';
    showFields();
    $('writeup').maxLength = lv.writeup || 0;
    $('writeupMax').textContent = lv.writeup || 0;
    if ($('writeup').value.length > lv.writeup) $('writeup').value = $('writeup').value.slice(0, lv.writeup);
    $('writeupCount').textContent = $('writeup').value.length;
    renderPay($('payBox'), pick ? lv : null);
  }

  // Sign-up: the same cards, each one pickable. The suggested level wears a
  // "Most popular" badge; the picked one is highlighted with a button down
  // to the form.
  function renderPicks() {
    var html = P.levels.map(function (l, i) {
      var on = pick === l.name, pop = l.name === P.suggest;
      var badge = on ? '<span class="lv-badge lv-badge-up">' + (pop ? 'Most popular · ' : '') + 'Your pick</span>'
        : pop ? '<span class="lv-badge lv-badge-pop">Most popular</span>' : '';
      var sub = !l.price ? 'You choose the amount' : l.plus ? money(l.price) + ' or more, for the ' + esc(P.season || '') + ' season'
        : 'For the ' + esc(P.season || '') + ' season';
      var act = on ? '<button type="button" class="btn primary lv-act" data-go="1"><span>Next: your info ↓</span></button>'
        : '<button type="button" class="btn lv-act lv-choose" data-up="' + esc(l.name) + '"><span>Choose ' + esc(l.name) + '</span></button>';
      var list = perks(l).map(function (p) {
        return '<li class="' + (p[0] ? 'lv-yes' : 'lv-no') + '">' + esc(p[1]) + '</li>';
      }).join('');
      return '<li class="lv lv-up' + (on ? ' lv-on' : '') + (pop ? ' lv-pop' : '') + '"' + (on ? ' data-mine="1"' : '') + '>' +
        badge + '<div class="lv-head"><div class="lv-name">' + esc(l.name) + '</div><div class="lv-tag">' + esc(tagline(l, i)) + '</div>' +
        '<div class="lv-price">' + priceText(l) + '</div><div class="lv-sub">' + sub + '</div></div>' +
        '<ul class="lv-perks">' + list + '</ul><div class="lv-foot">' + act + '</div></li>';
    }).join('');
    $('levelList').innerHTML = html;
    alignRows();
    var mine = $('levelList').querySelector('[data-mine]'), list = $('levelList');
    if (mine && list.scrollWidth > list.clientWidth + 4) list.scrollLeft = mine.offsetLeft - (list.clientWidth - mine.offsetWidth) / 2;
    var lv = level();
    $('formFor').textContent = 'Your info for ' + lv.name + (lv.price ? ' (' + priceText(lv) + ')' : '') + '.';
    // Gameday: any amount, asked for. Championship: $750 and up, starts at $750.
    var any = !lv.price, plus = !!lv.plus;
    $('amountWrap').classList.toggle('hidden', !any && !plus);
    $('amount').min = any ? 1 : lv.price;
    if (amountFor_ !== lv.name) { $('amount').value = plus ? lv.price : ''; amountFor_ = lv.name; }
    $('amountHint').textContent = any ? 'Any amount helps.' : plus ? money(lv.price) + ' or more.' : '';
    showFields();
    $('writeup').maxLength = lv.writeup || 0;
    $('writeupMax').textContent = lv.writeup || 0;
    if ($('writeup').value.length > lv.writeup) $('writeup').value = $('writeup').value.slice(0, lv.writeup);
    $('writeupCount').textContent = $('writeup').value.length;
    $('payBox').classList.add('hidden');
  }
  function amountFor(lv) {
    var a = Number($('amount').value);
    return !lv.price || lv.plus ? (a > 0 ? a : lv.price) : lv.price;
  }
  function toForm() {
    var f = $('pageForm'); f.classList.remove('hidden');
    if (f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Sign-up, after Save: what they picked and that their info is in, with
  // Finish and pay.
  function showSaved() {
    var s = savedInfo;
    ['pageForm', 'levels', 'keepBox'].forEach(function (id) { $(id).classList.add('hidden'); });
    $('savedText').innerHTML = '<b>' + esc(s.business) + '</b>, ' + esc(s.level) + ' sponsor, ' + esc(money(s.amount)) +
      '. Your info is in. Last step: choose how you\'d like to pay.';
    $('saved').classList.remove('hidden');
    window.scrollTo(0, 0);
  }

  // Finish and pay: the website pop-up's three choices. Card isn't the only
  // way: a check or money order, or pay later, are just as good.
  function popOpen() { $('payPop').classList.remove('hidden'); document.body.classList.add('pp-open'); popPick(); }
  function popClose() { $('payPop').classList.add('hidden'); document.body.classList.remove('pp-open'); }
  function popPick() {
    var s = savedInfo;
    $('ppBody').innerHTML =
      '<div class="pp-done">You picked <b>' + esc(s.level) + '</b> (' + esc(money(s.amount)) + ') and we have your info for <b>' + esc(s.business) + '</b>.</div>' +
      '<h2>How would you like to pay?</h2>' +
      '<button type="button" class="pp-opt main" data-plan="online"><b>Pay now online</b><span>Card or bank account on our secure donation page.</span></button>' +
      '<button type="button" class="pp-opt" data-plan="check"><b>Mail a check or money order</b><span>We\'ll show you who to make it out to and where to send it.</span></button>' +
      '<button type="button" class="pp-opt" data-plan="later"><b>Submit now, pay later</b><span>Your spot is saved. We\'ll email you how to pay.</span></button>';
  }
  function envelope() {
    var p = P.pay || {}, addr = String(p.address || '').split(/,\s*/), street = addr.shift() || '', city = addr.join(', ');
    return '<div class="lv-check pp-env">' +
      '<div><span>Payable to:</span><span>' + esc(p.checkTo || 'the league') + '</span></div>' +
      (street ? '<div><span>Mail to:</span><span>' + esc(street) + (city ? '<br>' + esc(city) : '') + '</span></div>' : '') +
      '<div><span>Amount:</span><span>' + esc(money(savedInfo.amount)) + '</span></div>' +
      '<div><span>Memo:</span><span>' + esc(savedInfo.business) + ', ' + esc(savedInfo.level) + '</span></div></div>';
  }
  function popPlan(plan) {
    var s = savedInfo, p = P.pay || {}, back = '<button type="button" class="keep-edit" data-back="1">Back to the choices</button>';
    var body;
    if (plan === 'online') {
      body = '<h2>Pay ' + esc(money(s.amount)) + ' online</h2>' +
        '<p>Our donation page opens in a new tab. Enter <b>' + esc(money(s.amount)) + '</b> and put <b>' + esc(s.business) + ', ' + esc(s.level) + ' sponsorship</b> in the note.</p>' +
        (PREVIEW ? '<p class="pp-demo">Preview: in the live version this takes them to the donation page.</p>'
          : /^https:\/\//.test(p.online || '') ? '<a class="btn primary pp-go" href="' + esc(p.online) + '" target="_blank" rel="noopener">Open the donation page</a>' : '');
    } else if (plan === 'check') {
      body = '<h2>Mail a check or money order</h2><p>Your ' + esc(s.level) + ' spot is saved. Send it here:</p>' + envelope();
    } else {
      body = '<h2>You\'re all set</h2><p>Your <b>' + esc(s.level) + '</b> spot is saved for <b>' + esc(s.business) + '</b>. We\'ll email you how to pay. ' +
        'You can pay online, or by check or money order, any time before ' + esc(P.deadline || 'the season') + '.</p>';
    }
    $('ppBody').innerHTML = body + '<button type="button" class="btn primary pp-finish" data-finish="' + esc(plan) + '">Done</button>' + back;
    savePlan(plan);
  }
  // The board sees how they chose to pay. The preview saves nothing.
  function savePlan(plan) {
    if (PREVIEW || !savedInfo.id) return;
    call({ action: 'sponsorSignupPlan', id: savedInfo.id, choice: plan }).catch(function () { });
  }
  function popFinish(plan) {
    popClose();
    $('saved').classList.add('hidden');
    $('doneText').textContent = plan === 'later'
      ? 'Your ' + savedInfo.level + ' sponsorship is saved. Watch your email for how to pay.'
      : plan === 'check' ? 'Your ' + savedInfo.level + ' sponsorship is saved. We\'ll email you when your check arrives.'
      : 'Your ' + savedInfo.level + ' sponsorship is saved. We\'ll email you a receipt once your payment comes through.';
    $('done').classList.remove('hidden');
    window.scrollTo(0, 0);
  }

  // Line the cards up like a comparison table: the top part and each perk
  // row get the height of the tallest one across the four cards, so every
  // benefit sits on the same line on every card.
  function alignRows() {
    var cards = Array.prototype.slice.call(document.querySelectorAll('#levelList .lv'));
    if (!cards.length) return;
    var rows = [cards.map(function (c) { return c.querySelector('.lv-head'); })];
    var n = cards[0].querySelectorAll('.lv-perks li').length;
    for (var i = 0; i < n; i++) rows.push(cards.map(function (c) { return c.querySelectorAll('.lv-perks li')[i]; }));
    rows.forEach(function (row) {
      row.forEach(function (el) { if (el) el.style.minHeight = ''; });
      var h = Math.max.apply(null, row.map(function (el) { return el ? el.getBoundingClientRect().height : 0; }));
      if (h > 0) row.forEach(function (el) { if (el) el.style.minHeight = h + 'px'; });
    });
  }
  var alignT = 0;
  window.addEventListener('resize', function () { clearTimeout(alignT); alignT = setTimeout(alignRows, 120); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { alignRows(); });

  // How to pay the difference for an upgrade.
  function renderPay(box, lv) {
    if (!lv) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var p = P.pay || {}, ways = [];
    if (p.venmo) ways.push('<li><b>Venmo:</b> ' + esc(p.venmo) + '. Put your business name in the note.</li>');
    if (p.online) ways.push('<li><b>Online:</b> <a href="' + esc(p.online) + '" target="_blank" rel="noopener">pay on our website\'s donation page</a>. Put your business name in the note.</li>');
    // Check or money order laid out like an envelope: who it's payable to,
    // where it goes, and what to put on the memo line. Cash isn't offered.
    var addr = String(p.address || '').split(/,\s*/), street = addr.shift() || '', city = addr.join(', ');
    ways.push('<li><b>Check or money order</b><div class="lv-check">' +
      '<div><span>Payable to:</span><span>' + esc(p.checkTo || 'the league') + '</span></div>' +
      (street ? '<div><span>Mail to:</span><span>' + esc(street) + (city ? '<br>' + esc(city) : '') + '</span></div>' : '') +
      '<div><span>Memo:</span><span>Your business name</span></div></div></li>');
    box.innerHTML = '<h2>Pay the ' + esc(money(lv.owed)) + ' difference</h2>' +
      '<p>' + esc(thanks(lv.name, lv.owed)) + '</p><ul class="lv-ways">' + ways.join('') + '</ul>';
    box.classList.remove('hidden');
  }
  function thanks(name, owed) {
    return 'Thank you so much for upgrading to ' + name + '! Please send along the ' + money(owed) + ' difference to receive your additional benefits.';
  }
  function level0() { return P.levels.filter(function (l) { return l.state === 'paid'; })[0] || {}; }

  // "Same as last year" (returning sponsors): which parts of this level we
  // already have from last season. A part last year's level didn't have stays
  // a normal question.
  function sameCovers(need) { return !!(P && P.lastYear && $('sameLast').checked && P.lastYear[need]); }
  function sameOn() { return !!(P && P.lastYear && $('sameLast').checked); }

  // Only the fields this level uses, minus what "Same as last year" covers.
  function showFields() {
    var lv = level(), same = sameOn();
    Array.prototype.forEach.call(document.querySelectorAll('[data-need]'), function (el) {
      var need = el.getAttribute('data-need');
      el.classList.toggle('hidden', !lv[need] || sameCovers(need));
    });
    // The rest of the listing (business name, website, socials) is last
    // year's too, so it folds away; the listing shows only what's still asked.
    var set = $('listingSet');
    Array.prototype.forEach.call(set.querySelectorAll('label:not([data-need])'), function (el) { el.classList.toggle('hidden', same); });
    set.classList.toggle('hidden', !Array.prototype.some.call(set.querySelectorAll('label'), function (el) { return !el.classList.contains('hidden'); }));
    if (P && P.lastYear) {
      var keep = [lv.logo && P.lastYear.logo ? 'logo' : '', lv.jersey && P.lastYear.jersey ? 'jersey name' : '',
        lv.banner && P.lastYear.banner ? 'banner' : '', lv.writeup && P.lastYear.writeup ? 'write-up' : '', 'listing'].filter(Boolean);
      var list = keep.length > 1 ? keep.slice(0, -1).join(', ') + ' and ' + keep[keep.length - 1] : keep[0];
      $('sameWhat').textContent = 'We\'ll reuse your ' + list + ' from last season. Just check your contact info and tap Send.';
      $('keepWhat').textContent = 'Nothing changed since last year? We\'ll reuse your ' + list + ' from last season' +
        (oneTap() ? ', and you\'re done.' : '. We\'ll only ask what\'s new.');
    }
    syncKeep();
  }

  // "Keep last year's info": shown to a returning sponsor until they choose
  // to make changes or pick an upgrade. The form waits behind it.
  var editing = false;
  function oneTap() {
    var lv = level(), y = P && P.lastYear;
    return !!(y && y.contact && ['jersey', 'logo', 'writeup', 'banner'].every(function (n) { return !lv[n] || y[n]; }));
  }
  function syncKeep() {
    var on = !!(P && P.lastYear && !P.sent && !editing && !pick && !SIGNUP);
    $('keepBox').classList.toggle('hidden', !on);
    $('pageForm').classList.toggle('hidden', on || !P);
    $('lvNext').classList.toggle('hidden', on);
  }
  function openForm(same) {
    editing = true; $('sameLast').checked = !!same; showFields();
    var f = $('pageForm'); if (f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function keep() {
    // Something new on their level, or no email on file: the short form,
    // with only what's still needed.
    if (!oneTap()) { openForm(true); return; }
    var msg = $('keepMsg');
    $('keepBtn').disabled = true; $('editBtn').disabled = true;
    msg.textContent = 'Sending…';
    call({ action: 'sponsorPageSubmit', upgradeTo: pick,
      fields: { same: true, contactName: $('contactName').value, contactEmail: '', more: '' }, files: [] })
      .then(function (res) {
        if (!res.ok) throw Object.assign(new Error(res.error), { fromBackend: true });
        finish(res, true);
      }).catch(function (err) {
        msg.textContent = err && err.fromBackend ? err.message : "That didn't go through. Check your connection and tap the button again.";
      }).finally(function () { $('keepBtn').disabled = false; $('editBtn').disabled = false; });
  }
  function finish(res, kept) {
    ['pageForm', 'levels', 'greet', 'keepBox'].forEach(function (id) { $(id).classList.add('hidden'); });
    // An upgrade keeps the pay box (with its thank-you) above this, so the
    // done note doesn't repeat it.
    $('doneText').textContent = res.upgrade
      ? 'We have your info.'
      : kept ? "We'll use what we have from last season. If anything's missing, we'll reach out by email."
      : "We have your info. If we need anything else, we'll reach out by email.";
    if (!res.upgrade) renderPay($('payBox'), null);
    $('done').classList.remove('hidden');
    window.scrollTo(0, 0);
  }

  function showChoice() {
    var v = $('bannerChoice').value;
    $('designWrap').classList.toggle('hidden', v.indexOf('attaching') < 0);
    $('bannerTextWrap').classList.toggle('hidden', !v || v.indexOf('Reuse') === 0);
  }

  // This sponsor's page as last loaded on this device, so a second visit
  // shows at once while a fresh copy loads. Only their own business name,
  // contact name, levels and how to pay; kept a week.
  var SAVE_KEY = 'lybsSponsorPage_' + token.slice(0, 12), SAVE_DAYS = 7;
  function saved() {
    try {
      var o = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return o && o.t === token && o.at > Date.now() - SAVE_DAYS * 864e5 && o.res && o.res.ok ? o.res : null;
    } catch (e) { return null; }
  }
  function save(res) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ t: token, at: Date.now(), res: res })); } catch (e) { }
  }

  // Fills the page from what the backend sent. The form's own boxes are only
  // filled while empty, so a fresh copy never writes over what they typed.
  function show(res) {
    P = res;
    // Their business name a touch bigger and bold, the ask on its own line.
    $('greet').innerHTML = 'Thank you, <b class="greet-co">' + esc(res.company) + '</b>!<br>Please send us your info by ' + esc(res.deadline) + '.' +
      (res.sent ? ' We already have your info; sending again adds an update.' : '');
    if (res.contactName && !$('contactName').value) $('contactName').value = res.contactName.replace(/^(manager|owner)\s*:\s*/i, '');
    if (res.contactEmail && !$('contactEmail').value) $('contactEmail').value = res.contactEmail;
    if (res.contactPhone && !$('contactPhone').value) $('contactPhone').value = res.contactPhone;
    if (!$('business').value) $('business').value = res.company;
    $('sameBox').classList.toggle('hidden', !res.lastYear);
    $('jerseyName').placeholder = res.company;
    if (res.upgrade) {
      $('pending').textContent = thanks(res.upgrade.to, res.upgrade.owed);
      $('pending').classList.remove('hidden');
    } else $('pending').classList.add('hidden');
    $('levels').classList.remove('hidden');
    // One card (in kind): nothing to swipe through.
    var sw = document.querySelector('.lv-swipe'); if (sw) sw.classList.toggle('hidden', res.levels.length < 2);
    renderLevels();
    syncKeep();
  }

  // Made-up levels for the preview, the same as the league's packet. No
  // sponsor's data: they type their own.
  function demo() {
    var L = function (name, price, o) { return Object.assign({ name: name, price: price, plus: false, jersey: false, logo: false, writeup: 0, banner: false, photo: false, social: 0, state: 'pick' }, o); };
    var want = String(Q.get('level') || 'MVP');
    var res = {
      ok: true, signup: true, season: '2027', deadline: 'March 20', company: '',
      levels: [L('Gameday', 0), L('All-Star', 300, { jersey: true, logo: true, writeup: 100 }),
        L('MVP', 500, { jersey: true, logo: true, writeup: 300, banner: true, photo: true, social: 1 }),
        L('Championship', 750, { plus: true, jersey: true, logo: true, writeup: 700, banner: true, photo: true, social: 2 })],
      pay: { checkTo: 'Lunenburg Youth Baseball & Softball', address: 'PO Box 314, Lunenburg, MA 01462' }
    };
    res.suggest = res.levels.filter(function (l) { return l.name.toLowerCase() === want.toLowerCase(); }).length ? want : 'MVP';
    res.suggest = res.levels.filter(function (l) { return l.name.toLowerCase() === res.suggest.toLowerCase(); })[0].name;
    return res;
  }
  function showSignup(res) {
    P = res; pick = res.suggest;
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.classList.add('signup');
    document.title = 'Become an LYBS Sponsor';
    $('pageTitle').innerHTML = 'Become a <span class="accent">Sponsor</span>';
    $('greet').innerHTML = 'Thank you for supporting Lunenburg Youth Baseball &amp; Softball!<br>Pick a level, tell us about your business, then choose how to pay.' +
      (PREVIEW ? '<br><span class="pp-demo">Preview: nothing you type here is saved or sent.</span>' : '');
    document.querySelector('.lv-h').textContent = 'Choose your level';
    $('lvNext').classList.add('hidden');
    $('sendBtn').textContent = 'Save my info';
    $('business').required = true;
    var bl = $('business').parentNode; if (bl.firstChild && bl.firstChild.nodeType === 3) bl.firstChild.textContent = 'Business name ';
    bl.insertBefore(Object.assign(document.createElement('span'), { className: 'req', textContent: '*' }), $('business'));
    // A new sponsor may not have the logo handy: it can come later.
    var logoReq = document.querySelector('[data-need="logo"] .req'); if (logoReq) logoReq.remove();
    var logoHint = document.querySelector('[data-need="logo"] small'); if (logoHint) logoHint.textContent += ' No file handy? Send it later.';
    $('sameBox').classList.add('hidden');
    $('levels').classList.remove('hidden');
    $('pageForm').classList.remove('hidden');
    renderLevels();
  }

  function load() {
    if (PREVIEW) { showSignup(demo()); return; }
    if (SIGNUP) {
      call({ action: 'sponsorSignupGet' }).then(function (res) {
        if (!res || !res.ok) throw new Error();
        var want = String(Q.get('level') || '').toLowerCase();
        res.levels.forEach(function (l) { if (l.name.toLowerCase() === want) res.suggest = l.name; });
        showSignup(res);
      }).catch(function () {
        $('greet').textContent = "We couldn't load the sponsor levels. Check your connection and refresh, or email info@lunenburgybs.com.";
      });
      return;
    }
    if (!token) {
      $('greet').textContent = 'This page needs the personal link from your LYBS receipt email. Please open it from there, or just reply to that email.';
      return;
    }
    var early = saved(), fresh = false;
    if (early) show(early);
    // If the backend never answers, say so rather than sit on "Loading".
    var slow = setTimeout(function () {
      if (!fresh && !early) $('greet').textContent = "This is taking longer than it should. Refresh the page, or just reply to the email and we'll sort it out.";
    }, 20000);
    call({ action: 'sponsorPageGet' }).then(function (res) {
      clearTimeout(slow); fresh = true;
      if (!res || !res.ok) {
        try { localStorage.removeItem(SAVE_KEY); } catch (e) { }
        $('levels').classList.add('hidden'); $('pageForm').classList.add('hidden');
        $('greet').textContent = (res && res.error) || "We couldn't load your page. Refresh, or just reply to the email.";
        return;
      }
      save(res);
      show(res);
    }).catch(function () {
      clearTimeout(slow);
      if (!early) $('greet').textContent = "We couldn't load your page. Check your connection and refresh, or just reply to the email.";
    });
  }

  function submitSignup(msg, lv) {
    var need = [['business', 'your business name'], ['contactName', 'your name'], ['contactEmail', 'your email']];
    if (lv.jersey) need.push(['jerseyName', 'the name for the jersey']);
    if (lv.banner) need.push(['bannerChoice', 'a banner choice']);
    for (var i = 0; i < need.length; i++) {
      if (!$(need[i][0]).value.trim()) { msg.textContent = 'Please add ' + need[i][1] + '.'; $(need[i][0]).focus(); return; }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('contactEmail').value.trim())) {
      msg.textContent = 'Please check your email address.'; $('contactEmail').focus(); return;
    }
    var amt = amountFor(lv);
    if ((!lv.price || lv.plus) && !(amt >= Math.max(1, lv.price))) {
      msg.textContent = lv.price ? 'Championship starts at ' + money(lv.price) + '.' : 'Please add the amount you\'d like to give.';
      $('amount').focus(); return;
    }
    var info = { level: lv.name, amount: amt, business: $('business').value.trim(), email: $('contactEmail').value.trim() };
    $('sendBtn').disabled = true; msg.textContent = 'Saving… big files can take a minute.';
    if (PREVIEW) {
      setTimeout(function () { $('sendBtn').disabled = false; msg.textContent = ''; savedInfo = info; showSaved(); }, 400);
      return;
    }
    (lv.logo ? readFile($('logoFile'), 'logo') : Promise.resolve(null)).then(function (logo) {
      return call({
        action: 'sponsorSignup', from: 'email', level: lv.name, amount: amt, hp: $('hpBox') ? $('hpBox').value : '',
        fields: {
          business: $('business').value, contactName: $('contactName').value, contactEmail: $('contactEmail').value,
          contactPhone: $('contactPhone').value, jerseyName: lv.jersey ? $('jerseyName').value : '',
          website: $('website').value, facebook: $('facebook').value, instagram: $('instagram').value, otherSocial: $('otherSocial').value,
          writeup: lv.writeup ? $('writeup').value : '', sponsoring: $('sponsoring').value,
          bannerChoice: lv.banner ? $('bannerChoice').value : '', bannerText: lv.banner ? $('bannerText').value : '',
          fileLink: $('fileLink').value, more: $('more').value
        },
        files: logo ? [logo] : []
      });
    }).then(function (res) {
      if (!res || !res.ok) throw Object.assign(new Error(res && res.error), { fromBackend: true });
      info.id = res.id; savedInfo = info; msg.textContent = ''; showSaved();
    }).catch(function (err) {
      msg.textContent = err && (err.fromBackend || /15 MB|read /.test(err.message)) && err.message
        ? err.message : "That didn't save. Check your connection and tap Save again.";
    }).finally(function () { $('sendBtn').disabled = false; });
  }

  function submit(e) {
    e.preventDefault();
    var msg = $('formMsg'), lv = level();
    if (SIGNUP) { submitSignup(msg, lv); return; }
    var need = [['contactName', 'your name'], ['contactEmail', 'your email']];
    if (lv.jersey && !sameCovers('jersey')) need.push(['jerseyName', 'the name for the jersey']);
    if (lv.banner && !sameCovers('banner')) need.push(['bannerChoice', 'a banner choice']);
    for (var i = 0; i < need.length; i++) {
      if (!$(need[i][0]).value.trim()) { msg.textContent = 'Please add ' + need[i][1] + '.'; $(need[i][0]).focus(); return; }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('contactEmail').value.trim())) {
      msg.textContent = 'Please check your email address.'; $('contactEmail').focus(); return;
    }
    if (lv.logo && !P.sent && !sameCovers('logo') && !$('logoFile').files.length && !$('fileLink').value.trim()) {
      msg.textContent = 'Please attach your logo, or paste a link to it.'; return;
    }
    $('sendBtn').disabled = true;
    msg.textContent = 'Sending… big files can take a minute.';
    var same = sameOn();
    var files = [lv.logo && !sameCovers('logo') ? readFile($('logoFile'), 'logo') : null,
      lv.banner && !sameCovers('banner') ? readFile($('designFile'), 'design') : null];
    Promise.all(files).then(function (got) {
      return call({
        action: 'sponsorPageSubmit',
        upgradeTo: pick,
        fields: {
          contactName: $('contactName').value, contactEmail: $('contactEmail').value, contactPhone: $('contactPhone').value,
          // With "Same as last year" on, a part it covers goes blank and the
          // league reuses last season's.
          business: same ? '' : $('business').value, jerseyName: lv.jersey && !sameCovers('jersey') ? $('jerseyName').value : '',
          website: same ? '' : $('website').value, facebook: same ? '' : $('facebook').value,
          instagram: same ? '' : $('instagram').value, otherSocial: same ? '' : $('otherSocial').value,
          writeup: lv.writeup && !sameCovers('writeup') ? $('writeup').value : '', sponsoring: same ? '' : $('sponsoring').value,
          bannerChoice: lv.banner && !sameCovers('banner') ? $('bannerChoice').value : '',
          bannerText: lv.banner && !sameCovers('banner') ? $('bannerText').value : '',
          same: same,
          fileLink: $('fileLink').value, more: $('more').value
        },
        files: got.filter(Boolean)
      });
    }).then(function (res) {
      if (!res.ok) throw Object.assign(new Error(res.error), { fromBackend: true });
      finish(res, false);
    }).catch(function (err) {
      msg.textContent = err && (err.fromBackend || /15 MB|read /.test(err.message))
        ? err.message
        : "That didn't go through. Check your connection and tap Send again.";
    }).finally(function () { $('sendBtn').disabled = false; });
  }

  $('levelList').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (SIGNUP && b.hasAttribute('data-go')) { toForm(); return; }
    pick = b.getAttribute('data-up') || '';
    renderLevels();
    // Sign-up: choosing a level takes them straight down to their info.
    if (SIGNUP) toForm();
  });
  $('finishBtn').addEventListener('click', popOpen);
  $('changeBtn').addEventListener('click', function () {
    $('saved').classList.add('hidden'); $('levels').classList.remove('hidden'); $('pageForm').classList.remove('hidden'); renderLevels(); toForm();
  });
  $('ppClose').addEventListener('click', popClose);
  $('payPop').addEventListener('click', function (e) {
    if (e.target === $('payPop')) { popClose(); return; }
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-plan')) popPlan(b.getAttribute('data-plan'));
    else if (b.hasAttribute('data-back')) popPick();
    else if (b.hasAttribute('data-finish')) popFinish(b.getAttribute('data-finish'));
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('payPop').classList.contains('hidden')) popClose(); });
  $('bannerChoice').addEventListener('change', showChoice);
  $('sameLast').addEventListener('change', showFields);
  $('keepBtn').addEventListener('click', keep);
  $('editBtn').addEventListener('click', function () { openForm(false); });
  $('writeup').addEventListener('input', function () { $('writeupCount').textContent = $('writeup').value.length; });
  $('pageForm').addEventListener('submit', submit);
  // Lets a tap show the Upgrade button's pressed glow on iPhones too.
  document.addEventListener('touchstart', function () { }, { passive: true });
  load();
})();
