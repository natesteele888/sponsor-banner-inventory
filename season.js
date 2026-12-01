/**
 * The 2027 tab: every banner-level sponsor for the season ($500 and up),
 * however they came in, with what's left to do for each banner.
 *
 *   found by the hourly scan (Season.gs)  →  info email  →  sponsor fills the form
 *                                         →  banner from stock, or one to order
 *
 * Rows live on the "2027 Banners" tab of the private data Sheet and only come
 * through the signed-in backend, like the rest of the app.
 */
(function () {
  'use strict';

  var A = function () { return window.BannerApp; };
  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  var S = { rows: [], statuses: [], order: null, loaded: false, loading: null, filter: 'all', current: null, entry: false, skipPop: false };

  function isMatchNeeded(r) { return String(r.company).indexOf('Needs a match') === 0; }
  // No payment, no email and no banner (Nate's rule).
  function isPaid(r) { return String(r.paid).toUpperCase() === 'TRUE'; }
  function isUnpaid(r) { return !isMatchNeeded(r) && !isPaid(r); }
  // A sponsor's second banner (like an in-kind sponsor's extra one): its own
  // wording, design and order status, but not a sponsor of its own.
  function isExtra(r) { return !!r.extraOf; }
  function isSponsor(r) { return !isExtra(r); }
  function isWaiting(r) { return !isExtra(r) && !isMatchNeeded(r) && isPaid(r) && r.requestStatus !== 'Info received'; }
  function isOrder(r) { return r.bannerStatus === 'Order new' || r.bannerStatus === 'Reprint needed'; }
  function isStock(r) { return r.bannerStatus === 'Use banner from stock' || !!r.assignedBannerId; }
  // From their info packet: a print-ready file came in, or the banner still needs designing.
  function isReady(r) { return isOrder(r) && isPaid(r) && r.design === 'File in hand, ready to order'; }
  function isDesign(r) { return isOrder(r) && isPaid(r) && (r.design === 'Design needed' || r.design === 'Check with sponsor'); }
  // Paid banners still to buy (Ordered and Ready to hang are done).
  function toBuy(r) { return isOrder(r) && isPaid(r) && !isMatchNeeded(r); }

  function matches(r) {
    if (S.filter === 'order') return isOrder(r);
    if (S.filter === 'stock') return isStock(r);
    if (S.filter === 'ready') return isReady(r);
    if (S.filter === 'design') return isDesign(r);
    if (S.filter === 'unpaid') return isUnpaid(r);
    if (S.filter === 'waiting') return isWaiting(r);
    if (S.filter === 'received') return r.requestStatus === 'Info received';
    if (S.filter === 'match') return isMatchNeeded(r);
    if (S.filter === 'sponsors') return isSponsor(r);
    return true;
  }

  function load() {
    if (S.loading) return S.loading;
    $('#seasonStatus').textContent = 'Loading 2027 sponsors…';
    S.loading = Promise.all([A().apiPost({ action: 'seasonList' }), A().whenBannersLoaded()]).then(function (out) {
      var res = out[0];
      if (!res.ok) throw A().backendError(res.error || 'Could not load the 2027 list.');
      S.rows = res.rows;
      S.statuses = res.statuses;
      S.order = res.order || null;
      S.loaded = true;
      $('#seasonStatus').textContent = '';
      render();
    }).catch(function (err) {
      A().noteProblem('2027 list did not load', err);
      $('#seasonStatus').textContent = A().sendErrorText(err, "Can't reach the 2027 list. Check your signal, then open the tab again.");
    }).finally(function () { S.loading = null; });
    return S.loading;
  }

  function count(fn) { return S.rows.filter(fn).length; }

  function render() {
    var esc = A().esc, badge = A().badge, facts = A().facts;
    $('#seasonSummary').innerHTML =
      stat(count(isSponsor), 'banner sponsors', 'all') +
      stat(count(isUnpaid), 'waiting on payment', 'unpaid') +
      stat(count(isOrder), 'to order', 'order') +
      stat(count(isStock), 'from stock', 'stock') +
      stat(count(isWaiting), 'waiting on info', 'waiting') +
      stat(count(isReady), 'ready to order', 'ready') +
      stat(count(isDesign), 'need a design', 'design');
    // Every count opens who's behind it.
    $$('#seasonSummary [data-show]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.filter = b.dataset.show;
        var sel = $('#seasonFilter'); if (sel) sel.value = S.filter;
        render();
        var list = $('#seasonList'); if (list && list.scrollIntoView) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    renderOrder();
    renderStock();

    // "1000" on the sheet reads as $1,000; anything else shows as written.
    var dollars = function (v) {
      var t = String(v).trim(), n = Number(t.replace(/[$,]/g, ''));
      return /^\$?[\d,]+(\.\d+)?$/.test(t) && isFinite(n) ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : t;
    };
    var items = S.rows.filter(matches).sort(function (a, b) { return String(a.company).localeCompare(String(b.company)); });
    $('#seasonList').innerHTML = items.map(function (r) {
      var banner = r.assignedBannerId ? bannerName(r.assignedBannerId) : '';
      return '<li class="banner-card season-card" role="button" tabindex="0" data-key="' + esc(r.key) + '">' +
        '<div class="info">' +
          '<div class="name">' + esc(r.company) + '</div>' +
          facts([
            isExtra(r) ? 'Second banner: "' + r.bannerText + '"' : '',
            r.tier && !isExtra(r) ? r.tier + (r.amount ? ' ' + dollars(r.amount) : '') : '',
            'Banner: ' + (banner ? 'in stock (' + banner + ')' : isOrder(r) ? 'to order' : (r.bannerStatus || 'Not decided')),
            isExtra(r) || isMatchNeeded(r) || isUnpaid(r) ? '' : r.submittedAt ? 'Packet in ' + shortDay(r.submittedAt) : 'Packet not in yet',
            r.design && r.design !== 'In stock' ? r.design : ''
          ]) +
        '</div>' +
        (isUnpaid(r) ? badge('Waiting on payment', 'warn') :
          isExtra(r) ? badge('Second banner', 'muted') :
          isMatchNeeded(r) ? badge('Needs a match', 'warn') :
          r.requestStatus === 'Info received' ? badge('Info received', 'ok') :
          badge(requestLabel(r), 'muted')) +
      '</li>';
    }).join('') || '<p class="hint">' + (S.rows.length ? 'No sponsors match that filter.' :
      'No 2027 banner sponsors yet. They show up here as they are logged on the sponsorship sheet, sent in from the website, or paid online.') + '</p>';

    $$('#seasonList .season-card').forEach(function (card) {
      card.addEventListener('click', function () { open(card.dataset.key); });
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(card.dataset.key); }
      });
    });
  }

  function shortDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) : String(s);
  }

  // What this year's new banners will cost: the paid ones still to buy, at the
  // per-banner price kept in the backend's settings. Pricing only.
  function renderOrder() {
    var box = $('#seasonOrder');
    if (!box) return;
    var esc = A().esc, buy = S.rows.filter(toBuy), n = buy.length, o = S.order || {};
    if (!n) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    var money = function (v) { return '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var ready = buy.filter(isReady).length, design = buy.filter(isDesign).length, open = n - ready - design;
    box.classList.remove('hidden');
    // Each banner to order, by name, with what it's waiting on (Nate, Nov 30:
    // "it doesn't tell me which banners need to be ordered"). Tap one to open it.
    var why = function (r) {
      var good = suggestions(r).filter(reusable);
      if (/reuse|last season|same banner/i.test(String(r.bannerChoice || '')) && good.length)
        return 'They asked to reuse their banner, and a good one is in stock. Use that instead of ordering?';
      if (isReady(r)) return 'Ready to order: their print file is in hand.';
      if (r.design === 'Design needed') return 'Needs a design before it can be ordered.';
      if (r.design === 'Check with sponsor') return 'Check with the sponsor before ordering.';
      return 'Waiting on their info packet.';
    };
    var list = buy.slice().sort(function (a, b) { return String(a.company).localeCompare(String(b.company)); });
    box.innerHTML = '<h3>' + n + ' new banner' + (n === 1 ? '' : 's') + ' to order' +
      (o.each ? ': about ' + money(n * o.each) : '') + '</h3>' +
      '<p class="hint">' + [ready ? ready + ' ready to order' : '', design ? design + ' need a design first' : '',
        open ? open + ' waiting on their info packet' : ''].filter(Boolean).join(', ') + '.</p>' +
      '<ul class="so-list">' + list.map(function (r) {
        // A banner they asked to reuse shows the one in stock; a new one has nothing to show yet.
        var stock = /reuse|last season|same banner/i.test(String(r.bannerChoice || '')) ? suggestions(r).filter(reusable)[0] : null;
        return '<li class="so-li">' + thumb(stock, stock ? '' : 'New banner, no picture yet') + '<button type="button" class="so-item" data-key="' + esc(r.key) + '">' +
          '<b>' + esc(r.company) + '</b>' + (o.each ? '<span class="so-cost">' + money(o.each) + '</span>' : '') +
          '<span class="so-why' + (isReady(r) ? ' ok' : '') + '">' + esc(why(r)) + '</span>' +
          (r.bannerChoice && !isExtra(r) ? '<span class="so-said">They asked: ' + esc(String(r.bannerChoice).slice(0, 80)) + '</span>' : '') +
          '</button></li>';
      }).join('') + '</ul>' +
      (o.each ? '<p class="hint">About ' + money(o.each) + ' a banner all in' + (o.vendor ? ' at ' + esc(o.vendor) : '') + '. ' + esc(o.note) + '</p>'
        : '<p class="hint">Set the per-banner price in the backend settings to see the cost.</p>') +
      '<p class="hint">Pricing only. Nothing is ordered from here.</p>';
    $$('#seasonOrder .so-item').forEach(function (b) { b.addEventListener('click', function () { open(b.dataset.key); }); });
    wireThumbs('#seasonOrder');
  }

  // A banner's picture, the same one Banner Stock shows. Tap it to see it big.
  function thumb(b, none) {
    var esc = A().esc;
    if (!b || !b.driveFileId) return '<span class="so-thumb none" title="' + esc(none || 'No picture on file') + '"><span>' + esc(none ? 'No picture yet' : 'No picture') + '</span></span>';
    return '<button type="button" class="so-thumb" data-big="' + esc(b.driveFileId) + '" aria-label="See the ' + esc(b.sponsorName || '') + ' banner bigger">' +
      '<span class="thumb-placeholder" data-thumb="' + esc(b.driveFileId) + '"></span></button>';
  }
  function wireThumbs(root) {
    $$(root + ' .so-thumb[data-big]').forEach(function (t) {
      t.addEventListener('click', function (e) { e.stopPropagation(); bigBanner(t.dataset.big, t.getAttribute('aria-label')); });
    });
    A().loadThumbs();
  }
  function bigBanner(id, label) {
    var old = $('#soBig');
    if (old) old.remove();
    var box = document.createElement('div');
    box.id = 'soBig'; box.className = 'so-big'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', label || 'Banner');
    box.innerHTML = '<button type="button" class="so-big-x" aria-label="Close">✕</button><p class="hint">Loading the banner…</p>';
    var shut = function () { box.remove(); document.removeEventListener('keydown', key); };
    var key = function (e) { if (e.key === 'Escape') shut(); };
    box.addEventListener('click', shut);
    document.addEventListener('keydown', key);
    document.body.appendChild(box);
    A().image(id, 'full').then(function (uri) {
      if (!box.isConnected) return;
      if (!uri) { box.querySelector('.hint').textContent = 'That picture didn’t load. Tap to close.'; return; }
      var img = document.createElement('img'); img.src = uri; img.alt = label || '';
      box.querySelector('.hint').replaceWith(img);
    });
  }

  // A banner on file is good to use again unless its condition says it's worn
  // out (Nate, Nov 30: "basically yes or no if the banner is good to use").
  function reusable(b) { return !/poor|damag|torn|faded|replace|reprint|bad/i.test(String(b.condition || '')); }
  // Every banner on file, good to reuse or not, and whether that sponsor is
  // in for 2027. A worn one needs a new banner if they come back.
  function renderStock() {
    var box = $('#seasonStock');
    if (!box) return;
    var esc = A().esc, all = (A().banners() || []).slice();
    if (!all.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    // The whole name has to line up, not just its start, so two groups that
    // both begin with the town's name don't count as one.
    var bare = function (n) { return nameKey(String(n || '').replace(/\([^)]*\)/g, ' ')); };
    var inFor = function (b) {
      var k = bare(b.sponsorName);
      return S.rows.some(function (r) {
        if (isExtra(r) || isMatchNeeded(r)) return false;
        if (String(r.assignedBannerId) === String(b.id)) return true;
        var c = bare(r.company);
        var lo = Math.min(k.length, c.length), hi = Math.max(k.length, c.length);
        return !!k && !!c && (k === c || (lo >= 6 && lo / hi >= 0.6 && (k.indexOf(c) === 0 || c.indexOf(k) === 0)));
      });
    };
    all.sort(function (a, b) {
      return (reusable(a) ? 1 : 0) - (reusable(b) ? 1 : 0) || (inFor(b) ? 1 : 0) - (inFor(a) ? 1 : 0) || String(a.sponsorName).localeCompare(String(b.sponsorName));
    });
    var bad = all.filter(function (b) { return !reusable(b); }).length;
    box.classList.remove('hidden');
    box.innerHTML = '<details' + (S.stockOpen ? ' open' : '') + '><summary><h3>Banners in stock: ' + all.length + '</h3></summary>' +
      '<p class="hint">' + (all.length - bad) + ' good to use again' + (bad ? ', ' + bad + (bad === 1 ? ' needs' : ' need') + ' a new one if they come back' : '') + '.</p>' +
      '<ul class="so-list">' + all.map(function (b) {
        var ok = reusable(b), back = inFor(b);
        return '<li class="st-item">' + thumb(b) + '<b>' + esc(b.sponsorName) + '</b>' +
          '<span class="st-ok' + (ok ? ' ok' : ' no') + '">' + (ok ? '\ud83d\udc4d Reuse: yes' : 'Reuse: no') + '</span>' +
          '<span class="so-said">' + esc([b.condition || 'Condition not noted', back ? 'In for 2027' : '', b.hung ? 'Hung' : ''].filter(Boolean).join(' \u00b7 ')) +
          (ok ? '' : '. Needs a new banner if they sponsor again.') + '</span></li>';
      }).join('') + '</ul></details>';
    var d = box.querySelector('details');
    d.addEventListener('toggle', function () { S.stockOpen = d.open; if (d.open) A().loadThumbs(); });
    wireThumbs('#seasonStock');
  }

  function stat(n, label, show) {
    var on = show && S.filter === show && show !== 'all' ? ' on' : '';
    return show
      ? '<button type="button" class="stat stat-tap' + on + '" data-show="' + show + '" aria-label="Show ' + n + ' ' + label + '"><b>' + n + '</b><span>' + label + '</span></button>'
      : '<div class="stat"><b>' + n + '</b><span>' + label + '</span></div>';
  }

  function requestLabel(r) {
    if (isMatchNeeded(r)) return 'Needs a match';
    if (r.requestStatus === 'Info received') return 'Info received';
    if (r.requestStatus) return 'Email: ' + r.requestStatus.replace('Draft in Gmail', 'draft');
    return r.contactEmail ? 'Paid, email not made yet' : 'Paid, no email on file';
  }

  function bannerName(id) {
    var b = A().banners().find(function (x) { return String(x.id) === String(id); });
    return b ? b.sponsorName : 'banner #' + id;
  }

  function nameKey(s) { return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ''); }

  // Banners in stock that look like this sponsor's, best guess first.
  function suggestions(r) {
    var k = nameKey(r.company).slice(0, 8);
    if (k.length < 4) return [];
    return A().banners().filter(function (b) { return nameKey(b.sponsorName).indexOf(k) === 0 || nameKey(r.company).indexOf(nameKey(b.sponsorName).slice(0, 8)) === 0; });
  }

  function takenBy(bannerId, exceptKey) {
    var hit = S.rows.find(function (x) { return x.key !== exceptKey && String(x.assignedBannerId) === String(bannerId); });
    return hit ? hit.company : '';
  }

  function open(key) {
    var r = S.rows.find(function (x) { return x.key === key; });
    if (!r) return;
    S.current = r;
    var esc = A().esc;
    $('#ssTitle').textContent = r.company;
    A().setBadge($('#ssBadge'), r.tier || '', 'muted');
    $('#ssSource').textContent = 'Came in by: ' + (r.source || 'unknown') + (r.addedAt ? ' · added ' + r.addedAt : '');
    ['company', 'amount', 'contactName', 'contactEmail', 'contactPhone', 'notes'].forEach(function (k) { $('#s_' + k).value = r[k] || ''; });
    // Championship+ was folded into Championship (it is $750 and up now), but
    // rows filed before that still say Championship+. Show it as Championship,
    // and keep any other level the list doesn't have, so Save never blanks it.
    var tier = /^championship\s*(\+|plus)$/i.test(r.tier || '') ? 'Championship' : (r.tier || '');
    var tierSel = $('#s_tier');
    if (tier && !Array.prototype.some.call(tierSel.options, function (o) { return o.value === tier; })) {
      var o = document.createElement('option'); o.textContent = tier; tierSel.appendChild(o);
    }
    tierSel.value = tier;
    $('#s_paid').checked = isPaid(r);
    $('#ssPaidVia').textContent = isPaid(r) ? (r.paidVia || '') : 'Not paid yet. Tick this once their payment is in, then Save.';

    $('#s_bannerStatus').innerHTML = S.statuses.map(function (s) {
      return '<option' + (s === (r.bannerStatus || 'Not decided') ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');

    var sugg = suggestions(r);
    var others = A().banners().slice().sort(function (a, b) { return String(a.sponsorName).localeCompare(String(b.sponsorName)); });
    var opt = function (b) {
      var taken = takenBy(b.id, r.key);
      return '<option value="' + esc(b.id) + '"' + (String(b.id) === String(r.assignedBannerId) ? ' selected' : '') + '>' +
        esc(b.sponsorName) + (b.condition && b.condition !== 'Good' ? ' (' + esc(b.condition) + ')' : '') +
        (taken ? ' — already for ' + esc(taken) : '') + '</option>';
    };
    $('#s_assignedBannerId').innerHTML = '<option value="">None</option>' +
      (sugg.length ? '<optgroup label="Looks like theirs">' + sugg.map(opt).join('') + '</optgroup>' : '') +
      '<optgroup label="All banners">' + others.map(opt).join('') + '</optgroup>';
    $('#ssSuggest').textContent = (!r.assignedBannerId && sugg.length)
      ? 'There is a banner in stock that looks like theirs: ' + sugg.map(function (b) { return b.sponsorName; }).join(', ') + '.'
      : (!r.assignedBannerId ? 'No banner in stock matches their name.' : '');

    $('#ssRequest').textContent = isMatchNeeded(r)
      ? 'This was a website payment with no form. Put in the company and email, save, then make the email.'
      : (r.requestStatus ? r.requestStatus + (r.requestAt ? ' (' + r.requestAt + ')' : '') + (r.requestStatus === 'Draft in Gmail' ? '. Check it, then press Send in Gmail.' : '') :
          (!isPaid(r) ? 'Waiting on their payment. No email goes to them until it is in.' :
            (r.contactEmail ? 'Not made yet. The next hourly check puts it in your Gmail Drafts for you to check and send.' : 'Add their email to make it.')));
    $('#ssDraftBtn').disabled = !r.contactEmail || isMatchNeeded(r) || !isPaid(r);
    $('#ssCopyBtn').disabled = !r.intakeLink || !isPaid(r);

    var got = $('#ssReceived');
    if (r.submittedAt) {
      got.classList.remove('hidden');
      got.innerHTML = '<h3 class="ss-h">What they sent (' + esc(r.submittedAt) + ')</h3>' +
        row('Jersey name', r.jerseyName) + row('Website', r.website) + row('Write-up', r.writeup) +
        row('Packet', r.packetNote) + row('Banner', r.bannerChoice) + row('What the banner needs', r.design) + row('Banner notes', r.bannerText) +
        (r.fileFolderId ? '<p><a class="btn small" target="_blank" rel="noopener" href="https://drive.google.com/drive/folders/' +
          encodeURIComponent(r.fileFolderId) + '">Open their files in Drive</a></p>' : '') +
        (r.fileLink ? row('Link they pasted (check it before opening)', r.fileLink) : '');
    } else {
      got.classList.add('hidden');
      got.innerHTML = '';
    }

    $('#ssStatus').textContent = '';
    $('#detailScrim').classList.remove('hidden');
    $('#seasonSheet').classList.remove('hidden');
    if (!S.entry) { history.pushState({ seasonSheet: true }, ''); S.entry = true; }
  }

  function row(label, val) {
    if (!val) return '';
    return '<p class="ss-row"><span>' + A().esc(label) + '</span>' + A().esc(val) + '</p>';
  }

  function hide() {
    $('#seasonSheet').classList.add('hidden');
    if ($('#detailSheet').classList.contains('hidden')) $('#detailScrim').classList.add('hidden');
    S.current = null;
  }

  function close() {
    hide();
    if (S.entry) { S.entry = false; S.skipPop = true; history.back(); }
  }

  function save() {
    var r = S.current;
    if (!r) return;
    var payload = { action: 'seasonUpdate', key: r.key };
    ['company', 'tier', 'amount', 'contactName', 'contactEmail', 'contactPhone', 'bannerStatus', 'assignedBannerId', 'notes'].forEach(function (k) {
      payload[k] = $('#s_' + k).value;
    });
    payload.paid = $('#s_paid').checked;
    // Picking a banner from stock with no plan yet means the plan is "use it".
    if (payload.assignedBannerId && payload.bannerStatus === 'Not decided') payload.bannerStatus = 'Use banner from stock';
    var taken = payload.assignedBannerId && takenBy(payload.assignedBannerId, r.key);
    if (taken && !confirmTaken(taken)) return;
    $('#ssStatus').textContent = 'Saving…';
    return A().apiPost(payload).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      $('#ssStatus').textContent = 'Saved.';
      return reload().then(function () { setTimeout(close, 300); });
    }).catch(function (err) {
      A().noteProblem('2027 sponsor save failed', err);
      $('#ssStatus').textContent = A().sendErrorText(err, "Couldn't save. Check your signal, then tap Save again.");
    });
  }

  // A plain in-page note rather than a browser pop-up.
  function confirmTaken(company) {
    var el = $('#ssStatus');
    if (el.dataset.warned === company) { el.dataset.warned = ''; return true; }
    el.dataset.warned = company;
    el.textContent = 'That banner is already picked for ' + company + '. Tap Save again to move it here.';
    return false;
  }

  function makeDraft() {
    var r = S.current;
    if (!r) return;
    $('#ssStatus').textContent = 'Making the draft…';
    A().apiPost({ action: 'seasonRequest', key: r.key }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Could not make the email.');
      $('#ssStatus').textContent = res.message;
      return reload();
    }).catch(function (err) {
      A().noteProblem('2027 sponsor email failed', err);
      $('#ssStatus').textContent = A().sendErrorText(err, "Couldn't make the email. Check your signal and try again.");
    });
  }

  function copyLink() {
    var r = S.current;
    if (!r || !r.intakeLink) return;
    var done = function () { $('#ssStatus').textContent = 'Form link copied. It only works for ' + r.company + '.'; };
    if (navigator.clipboard) navigator.clipboard.writeText(r.intakeLink).then(done, function () { $('#ssStatus').textContent = r.intakeLink; });
    else $('#ssStatus').textContent = r.intakeLink;
  }

  function reload() {
    S.loaded = false;
    return load();
  }

  function scan() {
    $('#seasonStatus').textContent = 'Checking the sponsorship sheet, website form and payments…';
    $('#seasonScanBtn').disabled = true;
    A().apiPost({ action: 'seasonScan' }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Check failed.');
      return reload().then(function () {
        $('#seasonStatus').textContent = res.added ? res.added + ' new sponsor' + (res.added > 1 ? 's' : '') + ' added.' : 'No new sponsors.';
      });
    }).catch(function (err) {
      A().noteProblem('2027 scan failed', err);
      $('#seasonStatus').textContent = A().sendErrorText(err, "Couldn't check right now. Try again in a minute.");
    }).finally(function () { $('#seasonScanBtn').disabled = false; });
  }

  function add(e) {
    e.preventDefault();
    var payload = { action: 'seasonAdd' };
    ['company', 'tier', 'amount', 'source', 'contactName', 'contactEmail', 'contactPhone', 'notes'].forEach(function (k) {
      payload[k] = $('#sa_' + k).value;
    });
    payload.paid = $('#sa_paid').checked;
    $('#sa_status').textContent = 'Adding…';
    A().apiPost(payload).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Could not add.');
      $('#seasonAddForm').reset();
      $('#seasonAddForm').classList.add('hidden');
      $('#sa_status').textContent = '';
      return reload();
    }).catch(function (err) {
      A().noteProblem('2027 add failed', err);
      $('#sa_status').textContent = A().sendErrorText(err, "Couldn't add. Check your signal and try again.");
    });
  }

  function wire() {
    $('#seasonFilter').addEventListener('change', function (e) { S.filter = e.target.value; render(); });
    $('#seasonScanBtn').addEventListener('click', scan);
    $('#seasonAddBtn').addEventListener('click', function () { $('#seasonAddForm').classList.toggle('hidden'); });
    $('#sa_cancel').addEventListener('click', function () { $('#seasonAddForm').classList.add('hidden'); });
    $('#seasonAddForm').addEventListener('submit', add);
    $('#ssClose').addEventListener('click', close);
    $('#detailScrim').addEventListener('click', function () { if (S.current) close(); });
    $('#ssSave').addEventListener('click', save);
    $('#ssDraftBtn').addEventListener('click', makeDraft);
    $('#ssCopyBtn').addEventListener('click', copyLink);
    window.addEventListener('popstate', function () {
      if (S.skipPop) { S.skipPop = false; return; }
      if (S.entry) { S.entry = false; hide(); }
    });
  }

  window.Season = {
    show: function () { if (!S.loaded) load(); else render(); },
    // For the Sponsors tab's to-do line: how many banners there are to order.
    counts: function () {
      var c = function () { return { order: count(toBuy) }; };
      return S.loaded ? Promise.resolve(c()) : (load() || Promise.resolve()).then(function () { return S.loaded ? c() : null; });
    },
    // Opened from a count: show just those.
    filter: function (f) { S.filter = f; var sel = $('#seasonFilter'); if (sel) sel.value = f; if (S.loaded) render(); },
    // For the Fields tab: this season's sponsors whose level comes with a banner.
    rows: function () { return S.loaded ? S.rows.filter(function (r) { return !isExtra(r) && !isMatchNeeded(r); }) : null; },
    load: function () { return S.loaded ? Promise.resolve() : (load() || Promise.resolve()); },
    reset: function () { S.rows = []; S.loaded = false; $('#seasonList').innerHTML = ''; $('#seasonSummary').innerHTML = ''; }
  };

  document.addEventListener('DOMContentLoaded', wire);
})();
