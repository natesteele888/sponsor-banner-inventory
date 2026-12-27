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
    if (S.filter === 'order') return isToOrder(r);
    if (S.filter === 'stock') return isStockNow(r);
    if (S.filter === 'ready') return isReady(r);
    if (S.filter === 'design') return isDesign(r);
    if (S.filter === 'unpaid') return isUnpaid(r);
    if (S.filter === 'waiting') return isWaitingNow(r);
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
    // Four numbers (Nate, Dec 16: "how many of our sponsors need banners, how
    // many we have in stock, which ones we need to order, and who's waiting").
    $('#seasonSummary').innerHTML =
      stat(count(needsBanner), 'need banners', 'all') +
      stat(count(isStockNow), 'from stock', 'stock') +
      stat(count(isToOrder), 'to order', 'order') +
      stat(count(isWaitingNow), 'waiting on info', 'waiting');
    // Every count opens who's behind it.
    $$('#seasonSummary [data-show]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.filter = b.dataset.show;
        S.sbTab = b.dataset.show === 'all' ? 'need' : b.dataset.show;
        var sel = $('#seasonFilter'); if (sel) sel.value = S.filter;
        render();
        var list = $('#seasonList'); if (list && list.scrollIntoView) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    renderOrder();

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

  // Who needs a banner this season: every banner sponsor but a second banner
  // or a row still waiting on a match.
  function needsBanner(r) { return isSponsor(r) && !isMatchNeeded(r); }
  // Covered by a banner on file, so nothing to order.
  // A banner to buy: a sponsor's own or a second one.
  function isToOrder(r) { return isOrder(r) && !isMatchNeeded(r); }
  function isStockNow(r) { return needsBanner(r) && !isOrder(r) && isStock(r); }
  // Not decided yet: no packet back, or not paid yet.
  function isWaitingNow(r) { return needsBanner(r) && !isOrder(r) && !isStockNow(r); }
  // The banner on file for a sponsor using one from stock: the one picked, or the best match.
  function stockBanner(r) {
    if (r.assignedBannerId) {
      var b = A().banners().find(function (x) { return String(x.id) === String(r.assignedBannerId); });
      if (b) return b;
    }
    return suggestions(r).filter(reusable)[0] || suggestions(r)[0] || null;
  }
  // When to order (Nate, Dec 16): every banner up well before Parade Day and
  // the Hit-A-Thon, Sat May 15, 2027. Last spring's 48HourPrint order took
  // about 8 days from order to doorstep (ordered Apr 29, arrived May 7, 2026),
  // so ordering by Thu Apr 1 leaves time for a proof, a reprint and hanging
  // before the season starts. Planning only: nothing is ordered from here.
  var ORDER_PLAN = { by: '2027-04-01', byText: 'Thu, Apr 1, 2027', event: 'Parade Day and the Hit-A-Thon, Sat May 15',
    lead: 'Last spring’s order took about 8 days from order to doorstep (Apr 29 to May 7).' };
  // League banners the board reuses every year, apart from sponsor banners
  // (Nate, Dec 16): one per division, and the 75th anniversary banner for
  // each field (1952 to 2027). Ideas to plan with Matt; nothing ordered.
  var LEAGUE_BANNERS = {
    anniversary: { title: '75th anniversary', note: 'LYBS 75 years, 1952 to 2027. One for each field.', fields: ['McNally', 'Marshall', 'Fitzgerald'] },
    divisions: ['Co-ed T-Ball', 'Rookies', 'Minors', 'Majors', 'Softball 8U', 'Softball 10U', 'Softball 12U', 'Softball 16U']
  };
  // A simple design idea for the 75th banner, in the app's navy and blue.
  function anniversaryArt() {
    return '<svg class="sb-art" viewBox="0 0 600 200" role="img" aria-label="Design idea: LYBS 75 years, 1952 to 2027">' +
      '<rect width="600" height="200" rx="6" fill="#141A2B"/><rect x="10" y="10" width="580" height="180" rx="4" fill="none" stroke="#2E52E8" stroke-width="4"/>' +
      '<text x="150" y="132" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="120" fill="#fff">75</text>' +
      '<text x="390" y="78" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="46" fill="#fff" letter-spacing="2">LYBS 75 YEARS</text>' +
      '<text x="390" y="118" text-anchor="middle" font-family="DM Sans, Arial, sans-serif" font-size="18" fill="#C9D3FF">Lunenburg Youth Baseball &amp; Softball</text>' +
      '<rect x="300" y="136" width="180" height="34" rx="17" fill="#2E52E8"/>' +
      '<text x="390" y="159" text-anchor="middle" font-family="DM Sans, Arial, sans-serif" font-size="18" font-weight="700" fill="#fff">1952 · 2027</text></svg>';
  }

  // The 2027 banners at a glance (Nate, Dec 16: "just simplify it a little
  // bit"): what to order and whether a design is in, who's covered from stock
  // with the banner showing, and who we're waiting on. Tap a name to open it.
  var SB_TAB_KEY = 'lybsSbTab', SB_TABS = ['need', 'stock', 'order', 'waiting'];
  function sbTab() {
    var k = S.sbTab;
    if (!k) { try { k = localStorage.getItem(SB_TAB_KEY) || ''; } catch (e) { k = ''; } }
    return SB_TABS.indexOf(k) >= 0 ? k : 'need';
  }
  // Show one banner section in place, as the Sponsors tab does.
  function showSb(k) {
    S.sbTab = k;
    try { localStorage.setItem(SB_TAB_KEY, k); } catch (e) { }
    $$('#seasonOrder .sp-stage-tab').forEach(function (b) {
      var on = b.dataset.sb === k;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    $$('#seasonOrder .sb-panel').forEach(function (p) { p.hidden = p.dataset.sb !== k; });
  }


  // The league's own banners for the year (Nate, Dec 16: its own section, not
  // in the middle of the sponsors). Planning only: nothing is ordered here.
  function renderLeague() {
    var box = $('#leagueBanners');
    if (!box) return;
    var esc = A().esc;
    var sec = function (title, n, extra, body) {
      return '<section class="sb-sec"><h3>' + title + ' <span class="sp-sec-n">' + n + '</span>' + (extra ? ' <span class="sb-extra">' + extra + '</span>' : '') + '</h3>' + body + '</section>';
    };
    box.innerHTML =
      '<p class="sb-orderby"><b>Order by ' + esc(ORDER_PLAN.byText) + '</b>, the same date as sponsor banners, to have them up for ' + esc(ORDER_PLAN.event) + '.</p>' +
      sec('2027 league banners', LEAGUE_BANNERS.anniversary.fields.length + LEAGUE_BANNERS.divisions.length, 'reused every year, planning only',
        '<p class="hint">Not sponsor banners. Nothing here is ordered.</p>' +
        '<div class="sb-anniv">' + anniversaryArt() + '<div><b>' + esc(LEAGUE_BANNERS.anniversary.title) + '</b> <span class="badge muted">Idea</span>' +
          '<p class="hint">' + esc(LEAGUE_BANNERS.anniversary.note) + '</p><ul class="sb-list">' + LEAGUE_BANNERS.anniversary.fields.map(function (f) {
            return '<li class="sb-row"><span class="sb-name">' + esc(f) + '</span><span class="badge muted">Planned</span></li>';
          }).join('') + '</ul></div></div>' +
        '<h4 class="sb-sub">Division banners</h4><ul class="sb-list">' + LEAGUE_BANNERS.divisions.map(function (d) {
          return '<li class="sb-row"><span class="sb-name">' + esc(d) + '</span><span class="badge muted">Idea</span></li>';
        }).join('') + '</ul>');
  }

  function renderOrder() {
    var box = $('#seasonOrder');
    if (!box) return;
    var esc = A().esc, o = S.order || {};
    var byName = function (a, b) { return String(a.company).localeCompare(String(b.company)); };
    var order = S.rows.filter(isToOrder).sort(byName);
    var stock = S.rows.filter(isStockNow).sort(byName);
    var wait = S.rows.filter(isWaitingNow).sort(byName);
    if (!order.length && !stock.length && !wait.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    var money = function (v) { return '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }); };
    var paidOrder = order.filter(toBuy).length;
    var design = function (r) {
      if (!isPaid(r)) return ['Waiting on payment', 'muted'];
      if (isReady(r)) return ['Design provided', 'ok'];
      if (r.design === 'Design needed') return ['Design needed', 'warn'];
      if (r.design === 'Check with sponsor') return ['Check with sponsor', 'warn'];
      return ['Waiting on their packet', 'muted'];
    };
    var name = function (r) { return '<button type="button" class="so-item sb-name" data-key="' + esc(r.key) + '"><b>' + esc(r.company) + '</b>' + (isExtra(r) && !/second banner/i.test(r.company) ? ' <span class="hint">(second banner)</span>' : '') + '</button>'; };
    var sec = function (title, n, extra, body) {
      return '<section class="sb-sec"><h3>' + title + ' <span class="sp-sec-n">' + n + '</span>' + (extra ? ' <span class="sb-extra">' + extra + '</span>' : '') + '</h3>' + body + '</section>';
    };
    // Same section tabs as the Sponsors tab (Nate, Dec 16): one list shows at a time.
    var need = S.rows.filter(needsBanner).sort(byName);
    var waitBadge = function (r) { return !isPaid(r) ? ['Not paid yet', 'muted'] : r.requestStatus === 'Info received' ? ['Info in, banner not picked', 'warn'] : ['Packet not back', 'muted']; };
    var tabs = [['need', 'Need banners', need.length], ['stock', 'From stock', stock.length], ['order', 'To order', order.length], ['waiting', 'Waiting on info', wait.length]];
    var cur = sbTab();
    var panel = function (k, body) { return '<div class="sb-panel" data-sb="' + k + '" id="sbSec-' + k + '" role="tabpanel" aria-labelledby="sbTab-' + k + '"' + (k === cur ? '' : ' hidden') + '>' + body + '</div>'; };
    box.classList.remove('hidden');
    box.innerHTML =
      '<p class="sb-orderby"><b>Order by ' + esc(ORDER_PLAN.byText) + '</b> to have them up well before ' + esc(ORDER_PLAN.event) + '. <span class="hint">' + esc(ORDER_PLAN.lead) + '</span></p>' +
      '<div class="sp-stage-tabs" role="tablist" aria-label="Banner sections">' + tabs.map(function (t) {
        var on = t[0] === cur;
        return '<button type="button" class="sp-stage-tab" role="tab" id="sbTab-' + t[0] + '" aria-controls="sbSec-' + t[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-sb="' + t[0] + '">' +
          esc(t[1]) + ' <span class="sp-sec-n">' + t[2] + '</span></button>';
      }).join('') + '</div>' +
      // Grouped by plan (Nate, Dec 16): from stock, then to order, then still waiting.
      panel('need', need.length ? [['From stock', isStockNow], ['To order', isToOrder], ['Waiting on info', function (r) { return !isStockNow(r) && !isToOrder(r); }]].map(function (g) {
        var rows = need.filter(g[1]);
        return rows.length ? '<h4 class="sb-sub">' + esc(g[0]) + ' <span class="sp-sec-n">' + rows.length + '</span></h4><ul class="sb-list">' + rows.map(function (r) {
          var b = isToOrder(r) ? ['To order', 'warn'] : isStockNow(r) ? ['From stock', 'ok'] : waitBadge(r);
          return '<li class="sb-row">' + name(r) + '<span class="badge ' + b[1] + '">' + esc(b[0]) + '</span></li>';
        }).join('') + '</ul>' : '';
      }).join('') : '<p class="hint">No sponsors need a banner yet.</p>') +
      panel('order', (o.each && paidOrder ? '<p class="hint">About ' + money(paidOrder * o.each) + ' for these.</p>' : '') + (
        order.length ? '<ul class="sb-list">' + order.map(function (r) {
          var d = design(r);
          return '<li class="sb-row">' + name(r) + '<span class="badge ' + d[1] + '">' + esc(d[0]) + '</span></li>';
        }).join('') + '</ul>' : '<p class="hint">Nothing to order right now.</p>')) +
      panel('stock',
        stock.length ? '<ul class="sb-list sb-stock">' + stock.map(function (r) {
          var b = stockBanner(r);
          return '<li class="sb-row">' + thumb(b, 'No picture on file') + name(r) +
            (b && !r.assignedBannerId ? '<span class="so-said">Best match, not picked yet</span>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="hint">Nobody is set to use a banner from stock yet.</p>') +
      panel('waiting',
        wait.length ? '<ul class="sb-list">' + wait.map(function (r) {
          var w = waitBadge(r);
          return '<li class="sb-row">' + name(r) + '<span class="badge ' + w[1] + '">' + esc(w[0]) + '</span></li>';
        }).join('') + '</ul>' : '<p class="hint">Nobody. Every banner is decided.</p>') +
      (o.each ? '<p class="hint">About ' + money(o.each) + ' a banner' + (o.vendor ? ' at ' + esc(o.vendor) : '') + ', paid ones only. Pricing only: nothing is ordered from here.</p>' : '');
    $$('#seasonOrder .so-item').forEach(function (b) { b.addEventListener('click', function () { open(b.dataset.key); }); });
    $$('#seasonOrder .sp-stage-tab').forEach(function (b, i, all) {
      b.addEventListener('click', function () { showSb(b.dataset.sb); });
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        var nb = all[(i + d + all.length) % all.length];
        showSb(nb.dataset.sb); nb.focus();
      });
    });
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
    showLeague: renderLeague,
    // For the Sponsors tab's to-do line: how many banners there are to order.
    counts: function () {
      var c = function () { return { order: count(toBuy) }; };
      return S.loaded ? Promise.resolve(c()) : (load() || Promise.resolve()).then(function () { return S.loaded ? c() : null; });
    },
    // Opened from a count: show just those.
    filter: function (f) { S.filter = f; var sel = $('#seasonFilter'); if (sel) sel.value = f; if (S.loaded) render(); },
    // For the Fields tab: this season's sponsors whose level comes with a banner.
    rows: function () { return S.loaded ? S.rows.filter(function (r) { return !isExtra(r) && !isMatchNeeded(r); }) : null; },
    // Every banner this season, a sponsor's second one included: each can hold its own spot.
    bannerRows: function () { return S.loaded ? S.rows.filter(function (r) { return !isMatchNeeded(r); }) : null; },
    load: function () { return S.loaded ? Promise.resolve() : (load() || Promise.resolve()); },
    reset: function () { S.rows = []; S.loaded = false; $('#seasonList').innerHTML = ''; $('#seasonSummary').innerHTML = ''; }
  };

  document.addEventListener('DOMContentLoaded', wire);
})();
