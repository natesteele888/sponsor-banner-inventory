/*
 * Fields tab: one drawing per LYBS field, with a dot wherever a banner hangs.
 * Tap a dot to see that banner; from a banner's own page, pick a field and
 * tap the drawing to say where it hangs.
 *
 * Where a banner hangs is kept in the banner row's existing `locationLabel`
 * column as "spot:<field id>@<x>,<y>" (x and y run 0 to 100 across the
 * drawing). No new column, so the Apps Script backend is unchanged.
 * The old lat/lng columns are left alone.
 *
 * The drawings are a plain diamond per field, not a survey: tell this file a
 * field's quirks (a snack shack, a short porch) under `extras` and it draws them.
 * The Fields tab also lists banners with no spot ("Place here"), lets whoever
 * is hanging them mark one hung from its dot, and prints a hang sheet.
 * Field names only here; never a sponsor's name or any sheet data.
 *
 * A field whose fence panels have been counted (spots.js) gets numbered spots
 * in a 3D view instead of dots: one sponsor per spot, saved on the sponsor's
 * row of the season's banner list.
 */
(function () {
  'use strict';

  var A = function () { return window.BannerApp; };
  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  // kind: 'baseball' (bigger diamond and fence) or 'softball'.
  var FIELDS = [
    { id: 'marshall-baseball', name: 'Powell Field', sub: 'Marshall Park', kind: 'baseball',
      extras: [{ type: 'pressbox' }, { type: 'snack', side: 'right' }] },
    { id: 'marshall-softball', name: 'Marshall Park', sub: 'Upper softball field', kind: 'softball',
      extras: [{ type: 'pressbox', big: true }] },
    { id: 'powell', name: 'Fitzgerald Field Baseball', sub: '', kind: 'baseball', extras: [] },
    { id: 'mcnally', name: 'McNally Park', sub: '', kind: 'baseball', extras: [] },
    { id: 'fitzgerald', name: 'Fitzgerald Field Softball', sub: '', kind: 'baseball', extras: [] }
  ];

  var SPOT_RE = /^spot:([a-z0-9-]{1,40})@(\d{1,3}(?:\.\d+)?),(\d{1,3}(?:\.\d+)?)$/;

  function byId(id) { return FIELDS.find(function (f) { return f.id === id; }) || null; }
  function label(f) { return f ? f.name + (f.sub ? ' (' + f.sub + ')' : '') : ''; }
  function clamp(n) { return Math.max(0, Math.min(100, Math.round(n * 10) / 10)); }

  // locationLabel -> {field, x, y}, or null if it isn't a spot on a known field.
  function parse(text) {
    var m = SPOT_RE.exec(String(text || '').trim());
    if (!m || !byId(m[1])) return null;
    var x = Number(m[2]), y = Number(m[3]);
    if (x > 100 || y > 100) return null;
    return { field: m[1], x: x, y: y };
  }
  function format(spot) {
    return spot && byId(spot.field) ? 'spot:' + spot.field + '@' + clamp(spot.x) + ',' + clamp(spot.y) : '';
  }

  // ---------- the drawing ----------

  var HOME = { x: 50, y: 86 };
  function pt(r, deg) { // deg 90 = straight out to center field
    var a = deg * Math.PI / 180;
    return { x: HOME.x + r * Math.cos(a), y: HOME.y - r * Math.sin(a) };
  }
  function p(o) { return o.x.toFixed(2) + ' ' + o.y.toFixed(2); }
  function arc(r, from, to) { // counter-clockwise on screen from `from` to `to` degrees
    return 'M' + p(pt(r, from)) + ' A' + r + ' ' + r + ' 0 0 0 ' + p(pt(r, to));
  }
  function txt(x, y, s, cls) {
    return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" class="fd-label' + (cls ? ' ' + cls : '') + '" text-anchor="middle">' + s + '</text>';
  }

  function fieldSvg(f) {
    var soft = f.kind === 'softball';
    var fence = soft ? 56 : 66, dirt = soft ? 24 : 27, base = soft ? 14 : 18;
    var b1 = pt(base, 45), b2 = pt(base * Math.SQRT2, 90), b3 = pt(base, 135);
    var lf = pt(fence, 135), rf = pt(fence, 45);
    var out = [];
    // grass inside the fence
    out.push('<path class="fd-grass" d="M' + p(HOME) + ' L' + p(rf) + ' A' + fence + ' ' + fence + ' 0 0 0 ' + p(lf) + ' Z"/>');
    // infield dirt and the grass inside the bases
    out.push('<path class="fd-dirt" d="M' + p(HOME) + ' L' + p(pt(dirt, 45)) + ' A' + dirt + ' ' + dirt + ' 0 0 0 ' + p(pt(dirt, 135)) + ' Z"/>');
    if (!soft) {
      var g = 0.78;
      out.push('<path class="fd-grass" d="M' + p(pt(base * g, 45)) + ' L' + p(pt(base * g * Math.SQRT2, 90)) + ' L' + p(pt(base * g, 135)) + ' L' + p({ x: HOME.x, y: HOME.y - 3 }) + ' Z"/>');
    }
    // foul lines, bases, mound, plate
    out.push('<path class="fd-line" d="M' + p(HOME) + ' L' + p(rf) + ' M' + p(HOME) + ' L' + p(lf) + '"/>');
    [b1, b2, b3].forEach(function (b) {
      out.push('<rect class="fd-base" x="' + (b.x - 1.1).toFixed(2) + '" y="' + (b.y - 1.1).toFixed(2) + '" width="2.2" height="2.2" transform="rotate(45 ' + p(b).replace(' ', ' ') + ')"/>');
    });
    var mound = pt(base * 0.72, 90);
    out.push('<circle class="fd-dirt-dark" cx="' + mound.x.toFixed(2) + '" cy="' + mound.y.toFixed(2) + '" r="' + (soft ? 1.6 : 2.2) + '"/>');
    out.push('<path class="fd-base" d="M48.8 85.4 L51.2 85.4 L51.2 86.6 L50 87.6 L48.8 86.6 Z"/>');
    // the fences banners hang on: outfield, the two lines, the backstop
    out.push('<path class="fd-fence" d="' + arc(fence, 45, 135) + '"/>');
    var off = 7, side1 = pt(fence, 45), side3 = pt(fence, 135);
    var n1 = { x: 0.7071, y: 0.7071 }, n3 = { x: -0.7071, y: 0.7071 }; // outward from each foul line
    var r0 = 10;
    var s1a = { x: pt(r0, 45).x + n1.x * off, y: pt(r0, 45).y + n1.y * off }, s1b = { x: side1.x + n1.x * 1.5, y: side1.y + n1.y * 1.5 };
    var s3a = { x: pt(r0, 135).x + n3.x * off, y: pt(r0, 135).y + n3.y * off }, s3b = { x: side3.x + n3.x * 1.5, y: side3.y + n3.y * 1.5 };
    out.push('<path class="fd-fence" d="M' + p(s1a) + ' L' + p(s1b) + ' M' + p(s3a) + ' L' + p(s3b) + '"/>');
    out.push('<path class="fd-fence" d="M' + p(s3a) + ' Q50 ' + (HOME.y + 13).toFixed(1) + ' ' + p(s1a) + '"/>');
    // foul poles
    out.push('<circle class="fd-pole" cx="' + rf.x.toFixed(2) + '" cy="' + rf.y.toFixed(2) + '" r="0.9"/><circle class="fd-pole" cx="' + lf.x.toFixed(2) + '" cy="' + lf.y.toFixed(2) + '" r="0.9"/>');
    // dugouts, just outside each line near the infield
    var d1 = { x: pt(9, 45).x + n1.x * 4.2, y: pt(9, 45).y + n1.y * 4.2 }, d3 = { x: pt(9, 135).x + n3.x * 4.2, y: pt(9, 135).y + n3.y * 4.2 };
    out.push('<rect class="fd-build" x="-5" y="-1.4" width="10" height="2.8" rx="0.6" transform="translate(' + p(d1) + ') rotate(-45)"/>');
    out.push('<rect class="fd-build" x="-5" y="-1.4" width="10" height="2.8" rx="0.6" transform="translate(' + p(d3) + ') rotate(45)"/>');
    out.push(txt(d3.x - 3, d3.y + 6, '3B dugout'));
    out.push(txt(d1.x + 3, d1.y + 6, '1B dugout'));
    (f.extras || []).forEach(function (e) {
      if (e.type === 'pressbox') {
        var w = e.big ? 14 : 10;
        out.push('<rect class="fd-build" x="' + (50 - w / 2) + '" y="' + (HOME.y + 8.5) + '" width="' + w + '" height="3.6" rx="0.6"/>');
        out.push(txt(50, HOME.y + 11.3, 'Press box', 'fd-in'));
      }
      if (e.type === 'snack') {
        var sx = e.side === 'left' ? 9 : 91, sy = 64;
        out.push('<rect class="fd-build" x="' + (sx - 5) + '" y="' + sy + '" width="10" height="5" rx="0.6"/>');
        out.push(txt(sx, sy + 8.2, 'Snack shack'));
      }
    });
    out.push(txt(50, HOME.y - fence - 2.2, 'Outfield fence'));
    return out.join('');
  }

  // spots: [{n, x, y, cls, id}] drawn on top. cls adds 'hung', 'mine', 'dim' or 'on'.
  function diagram(f, spots, ariaLabel) {
    var dots = (spots || []).map(function (s) {
      return '<g class="fd-spot ' + (s.cls || '') + '"' + (s.id != null ? ' data-spot="' + A().esc(s.id) + '" role="button" tabindex="0" aria-label="' + A().esc(s.name || 'Banner') + '"' : '') + '>' +
        '<circle cx="' + s.x + '" cy="' + s.y + '" r="2.8"/>' +
        (s.n != null ? '<text x="' + s.x + '" y="' + (s.y + 1.05) + '" text-anchor="middle">' + s.n + '</text>' : '') +
      '</g>';
    }).join('');
    return '<svg class="fd" viewBox="0 0 100 100" role="img" aria-label="' + A().esc(ariaLabel || label(f)) + '">' +
      fieldSvg(f) + dots + '</svg>';
  }

  // Where on the drawing a tap landed, 0 to 100 (the drawing is kept square).
  function tapPoint(svg, ev) {
    var r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: clamp((ev.clientX - r.left) / r.width * 100), y: clamp((ev.clientY - r.top) / r.height * 100) };
  }

  // ---------- Fields tab ----------

  var S = { field: FIELDS[0].id, selected: null };

  function placed() {
    return A().banners().map(function (b) { return { b: b, spot: parse(b.locationLabel) }; })
      .filter(function (o) { return o.spot; });
  }

  // Numbered left field to right field, so the list reads the way you walk the fence.
  function onField(id) {
    return placed().filter(function (o) { return o.spot.field === id; })
      .sort(function (a, b) { return (a.spot.x - b.spot.x) || (a.spot.y - b.spot.y); });
  }

  function render() {
    var esc = A().esc;
    var all = placed();
    $('#fieldPick').innerHTML = FIELDS.map(function (f) {
      var n = numbered(f.id) ? taken(f.id).length : all.filter(function (o) { return o.spot.field === f.id; }).length;
      return '<button type="button" class="seg' + (f.id === S.field ? ' on' : '') + '" data-field="' + f.id + '" aria-pressed="' + (f.id === S.field) + '">' +
        '<b>' + esc(f.name) + '</b>' + (f.sub ? '<span>' + esc(f.sub) + '</span>' : '') +
        '<i>' + (n ? n + ' banner' + (n === 1 ? '' : 's') : 'none yet') + '</i></button>';
    }).join('');

    var f = byId(S.field), list = onField(S.field), by3d = numbered(f.id);
    $('#spotView').classList.toggle('hidden', !by3d);
    $('#dotView').classList.toggle('hidden', by3d);
    $('#fieldPrintTitle').textContent = label(f) + ': banners';
    if (by3d) { renderSpots(f); return; }
    if (S.selected && !list.some(function (o) { return String(o.b.id) === String(S.selected); })) S.selected = null;
    $('#fieldDiagram').innerHTML = diagram(f, list.map(function (o, i) {
      return { n: i + 1, x: o.spot.x, y: o.spot.y, id: o.b.id, name: o.b.sponsorName,
        cls: (o.b.hung ? 'hung' : '') + (String(o.b.id) === String(S.selected) ? ' on' : '') };
    }), label(f) + ', ' + list.length + ' banners placed');

    $('#fieldList').innerHTML = list.length ? list.map(function (o, i) {
      return '<li><button type="button" class="frow' + (String(o.b.id) === String(S.selected) ? ' on' : '') + '" data-pick="' + esc(o.b.id) + '">' +
        '<span class="fnum' + (o.b.hung ? ' hung' : '') + '">' + (i + 1) + '</span>' +
        '<span class="fname">' + esc(o.b.sponsorName || '(unnamed)') + '</span>' +
        '<span class="fstate">' + (o.b.hung ? 'Hung' : 'Not hung yet') + '</span></button></li>';
    }).join('') : '';

    var loose = looseThisSeason();
    $('#fieldEmpty').textContent = list.length ? '' :
      'No banners placed on this field yet. Tap Place next to a banner below, then tap the drawing.';
    $('#fieldLoose').innerHTML = loose === null ? '<p class="hint">Loading this season’s banner sponsors…</p>' : loose.length ?
      '<h3 class="ss-h">Not placed yet (' + loose.length + ')</h3>' +
      '<p class="hint">This season’s sponsors whose level comes with a banner.</p><ul class="flist loose">' + loose.map(function (o) {
        return '<li class="frow static"><span class="fname">' + esc(o.name) + '</span>' +
          (o.b ? '<button type="button" class="btn small" data-place="' + esc(o.b.id) + '">Place here</button>'
            : '<span class="fstate">' + (o.order ? 'New banner to order' : 'No banner in stock yet') + '</span>') + '</li>';
      }).join('') + '</ul>' : '<p class="hint">Every banner sponsor this season has a spot.</p>';
    $('#fieldPrint').disabled = !list.length;
    renderCard();
  }

  // Not placed yet: only this season's sponsors whose level comes with a
  // banner, not the whole stock (Nate, Dec 1). Each with its banner from
  // stock, or none when theirs is still to be ordered. null while loading.
  function key(n) { return String(n || '').replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ''); }
  // A season row's banner from stock: the one picked for it, or one under the same name.
  function bannerFor(r) {
    var all = A().banners(), c = key(r.company);
    var b = all.find(function (x) { return String(r.assignedBannerId) === String(x.id); });
    if (b || r.extraOf) return b || null;   // a second banner is only ever the one picked for it
    return all.find(function (x) {
      var k = key(x.sponsorName), lo = Math.min(k.length, c.length), hi = Math.max(k.length, c.length);
      return !!k && !!c && (k === c || (lo >= 6 && lo / hi >= 0.6 && (k.indexOf(c) === 0 || c.indexOf(k) === 0)));
    }) || null;
  }
  function looseThisSeason() {
    var rows = window.Season && window.Season.rows ? window.Season.rows() : [];
    if (rows === null) {
      if (!S.seasonAsked && window.Season.load) { S.seasonAsked = true; window.Season.load().then(function () { render(); }); }
      return null;
    }
    var seen = {};
    return rows.filter(function (r) { return !spotOf(r); }).map(function (r) {
      var b = bannerFor(r);
      return { name: r.company, b: b, order: /order/i.test(String(r.bannerStatus || '')) };
    }).filter(function (o) {
      var id = o.b ? 'b' + o.b.id : 'n' + key(o.name);
      if (seen[id]) return false;
      seen[id] = 1;
      return !o.b || !parse(o.b.locationLabel);
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }

  function renderCard() {
    var esc = A().esc, box = $('#fieldCard');
    var b = S.selected != null && A().banners().find(function (x) { return String(x.id) === String(S.selected); });
    if (!b) { box.innerHTML = '<p class="hint">Tap a dot to see the banner hung there.</p>'; return; }
    box.innerHTML = '<div class="fcard">' +
      '<div class="thumb-placeholder" data-thumb="' + esc(b.driveFileId) + '"></div>' +
      '<div class="info"><div class="name">' + esc(b.sponsorName || '(unnamed)') + '</div>' +
      '<div class="facts">' + esc([b.tier, b.onSponsorList ? '2026 sponsor' : 'Past sponsor'].filter(Boolean).join(' · ')) + '</div></div>' +
      A().badge(b.hung ? 'Hung' : 'Not hung', b.hung ? 'ok' : 'muted') +
      '</div><div class="fcard-acts">' +
      '<button type="button" class="btn small' + (b.hung ? '' : ' primary') + '" id="fieldHung">' + (b.hung ? 'Mark not hung' : 'Mark hung') + '</button>' +
      '<button type="button" class="btn small" id="fieldOpen">Open banner</button>' +
      '<span class="hint" id="fieldStatus" role="status"></span></div>';
    A().loadThumbs();
    $('#fieldOpen').addEventListener('click', function () { A().openDetail(b.id); });
    $('#fieldHung').addEventListener('click', function () { setHung(b, !b.hung); });
  }

  // One tap at the field, for whoever is hanging them. Sends only the hung flag.
  function setHung(b, on) {
    var btn = $('#fieldHung');
    btn.disabled = true;
    $('#fieldStatus').textContent = 'Saving…';
    A().apiPost({ action: 'update', id: b.id, hung: on }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      b.hung = on;
      render();
      A().refreshList();
      $('#fieldStatus').textContent = on ? 'Marked hung.' : 'Marked not hung.';
    }).catch(function (err) {
      A().noteProblem('Field hung toggle failed', err);
      btn.disabled = false;
      $('#fieldStatus').textContent = A().sendErrorText(err, "Couldn't save. Check your signal, then tap again.");
    });
  }

  function select(id) {
    S.selected = String(S.selected) === String(id) ? null : id;
    render();
  }

  function show() {
    A().whenBannersLoaded().then(render, function () {
      $('#fieldEmpty').textContent = "Can't reach the banner list. Check your signal, then open this tab again.";
    });
  }

  function wire() {
    $('#fieldPick').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-field]');
      if (!btn) return;
      S.field = btn.dataset.field; S.selected = null;
      N.view = 'whole'; N.sel = null; N.carry = null; N.cam = null; N.say = ''; render();
    });
    $('#fieldDiagram').addEventListener('click', function (e) {
      var g = e.target.closest('[data-spot]');
      if (g) select(g.getAttribute('data-spot'));
    });
    $('#fieldDiagram').addEventListener('keydown', function (e) {
      var g = e.target.closest('[data-spot]');
      if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(g.getAttribute('data-spot')); }
    });
    $('#fieldList').addEventListener('click', function (e) {
      var r = e.target.closest('[data-pick]');
      if (r) select(r.dataset.pick);
    });
    $('#fieldLoose').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-place]');
      if (!btn) return;
      A().openDetail(btn.dataset.place);
      pickerPreset(S.field);
    });
    $('#fieldPrint').addEventListener('click', function () { window.print(); });
  }

  // ---------- "Where it hangs" on a banner's page ----------

  // P.spot: undefined = unchanged, null = cleared, {field,x,y} = new spot.
  var P = { banner: null, field: '', spot: undefined };

  function pickerOpen(b) {
    P.banner = b; P.spot = undefined;
    var cur = parse(b.locationLabel);
    P.field = cur ? cur.field : '';
    $('#spotField').innerHTML = '<option value="">Not placed</option>' + FIELDS.map(function (f) {
      return '<option value="' + f.id + '">' + A().esc(label(f)) + '</option>';
    }).join('');
    $('#spotField').value = P.field;
    pickerDraw();
  }

  function pickerSpot() {
    if (P.spot !== undefined) return P.spot;
    return parse(P.banner && P.banner.locationLabel);
  }

  function pickerDraw() {
    var f = byId(P.field), mine = pickerSpot(), box = $('#spotPicker');
    if (!f) {
      box.innerHTML = '';
      $('#spotStatus').textContent = mine ? '' : 'Pick the field this banner hangs at, then tap where on the fence.';
      if (P.spot === null) $('#spotStatus').textContent = 'No spot. Tap Save to keep it that way.';
      $('#spotClear').classList.add('hidden');
      return;
    }
    if (numbered(f.id)) {
      box.innerHTML = '<p class="hint">' + A().esc(label(f)) + ' has numbered spots now. Pick this sponsor’s spot there.</p>' +
        '<button type="button" class="btn small" id="spotGo">Open ' + A().esc(label(f)) + '</button>';
      $('#spotStatus').textContent = '';
      $('#spotClear').classList.toggle('hidden', !mine);
      $('#spotGo').addEventListener('click', function () { $('#detailClose').click(); openField(f.id); });
      return;
    }
    var others = placed().filter(function (o) { return o.spot.field === f.id && String(o.b.id) !== String(P.banner.id); })
      .map(function (o) { return { x: o.spot.x, y: o.spot.y, cls: 'dim' }; });
    var here = mine && mine.field === f.id ? [{ x: mine.x, y: mine.y, cls: 'mine' }] : [];
    box.innerHTML = diagram(f, others.concat(here), 'Tap where this banner hangs at ' + label(f));
    $('#spotStatus').textContent = here.length
      ? (P.spot !== undefined ? 'Spot set at ' + label(f) + '. Tap Save to keep it.' : 'Hangs here at ' + label(f) + '. Tap the drawing to move it.')
      : 'Tap the drawing where this banner hangs.' + (others.length ? ' Faded dots are other banners.' : '');
    $('#spotClear').classList.toggle('hidden', !here.length);
  }

  // Open the picker on a field, ready for a tap (from "Place here").
  function pickerPreset(fieldId) {
    if (!byId(fieldId) || !P.banner) return;
    P.field = fieldId;
    $('#spotField').value = fieldId;
    pickerDraw();
    var box = $('#spotPicker');
    if (box.scrollIntoView) box.scrollIntoView({ block: 'center' });
  }

  // What Save should send: the new locationLabel, or undefined if unchanged.
  function pickerValue() {
    return P.spot === undefined ? undefined : format(P.spot);
  }

  function wirePicker() {
    $('#spotField').addEventListener('change', function () {
      P.field = $('#spotField').value;
      var cur = pickerSpot();
      if (!P.field) P.spot = null;
      else if (cur && cur.field !== P.field) P.spot = null;
      pickerDraw();
    });
    $('#spotPicker').addEventListener('click', function (e) {
      var svg = e.target.closest('svg');
      if (!svg || !P.field || numbered(P.field)) return;
      var at = tapPoint(svg, e);
      if (!at) return;
      P.spot = { field: P.field, x: at.x, y: at.y };
      pickerDraw();
    });
    $('#spotClear').addEventListener('click', function () {
      P.spot = null; P.field = ''; $('#spotField').value = ''; pickerDraw();
    });
  }

  // ---------- numbered spots, in 3D ----------

  // view: whole, a stretch of fence, or 'spot' (standing in front of one).
  // carry: the sponsor being placed. undo: the last change, for one tap back.
  var N = { view: 'whole', sel: null, carry: null, cam: null, going: 0, hits: [], undo: null, busy: false, say: '' };

  function numbered(id) { return !!(window.Spots && window.Spots.has(id)); }
  function spotOf(r) { return window.Spots ? window.Spots.parse(r.spot) : null; }
  function seasonRows() { return window.Season && window.Season.bannerRows ? window.Season.bannerRows() : []; }
  function taken(fieldId) {
    return (seasonRows() || []).filter(function (r) { var s = spotOf(r); return s && s.field === fieldId; });
  }
  function holder(fieldId, id) { return taken(fieldId).find(function (r) { return spotOf(r).id === id; }) || null; }
  function level(r) { var t = String(r.tier); return /champ/i.test(t) ? 'champ' : /mvp/i.test(t) ? 'mvp' : /all.?star/i.test(t) ? 'allstar' : 'other'; }
  function rowPaid(r) { return String(r.paid).toUpperCase() === 'TRUE'; }
  function bannerState(r, b) {
    if (b && b.hung) return 'Hung';
    if (/reprint/i.test(r.bannerStatus)) return 'Needs a reprint';
    if (/^ordered/i.test(r.bannerStatus)) return 'Banner ordered';
    if (/^order new/i.test(r.bannerStatus)) return 'New banner to order';
    return b ? 'Banner in stock' : 'No banner yet';
  }
  function pill(r) { return '<span class="pill lv lv-' + level(r) + '">' + A().esc(r.tier || 'Level not set') + '</span>'; }
  function openField(id) { S.field = id; var b = document.querySelector('[data-bview="fields"]'); if (b) b.click(); else render(); }

  function renderSpots(f) {
    var rows = seasonRows(), esc = A().esc, Sp = window.Spots;
    if (rows === null) {
      $('#spotTray').innerHTML = '<p class="hint">Loading this season’s banner sponsors…</p>';
      if (!S.seasonAsked && window.Season.load) { S.seasonAsked = true; window.Season.load().then(function () { render(); }); }
      rows = [];
    }
    // The backend adds the spot column. Without it a save would say "Saved" and keep nothing.
    N.ready = !rows.length || rows[0].spot !== undefined;
    var all = Sp.list(f.id), used = taken(f.id);
    $('#spotCount').textContent = used.length + ' of ' + all.length;
    $('#spotCountText').textContent = ' spots taken';
    var seen = {};
    used.forEach(function (r) { seen[level(r)] = r.tier; });
    $('#spotKey').innerHTML = [['champ', 'Championship'], ['mvp', 'MVP'], ['allstar', 'All-Star']].filter(function (k) { return seen[k[0]]; })
      .map(function (k) { return '<span class="k-' + k[0] + '">' + k[1] + '</span>'; }).join('') + '<span class="k-open">Open</span>';
    $('#spotViews').innerHTML = Sp.fence(f.id).views.map(function (v) {
      return '<button type="button" data-look="' + v.id + '" aria-pressed="' + (v.id === N.view) + '">' + esc(v.name) + '</button>';
    }).join('');
    drawSpots();
    spotCard(f);
    if (window.Season.bannerRows() !== null) spotTray(f, rows);
    $('#fieldPrint').disabled = !used.length;
    $('#spotPrint').innerHTML = Sp.plan(f.id, function (id) { return holder(f.id, id); }, esc) + '<ol class="flist">' +
      all.map(function (p) { return { p: p, r: holder(f.id, p.id) }; }).filter(function (o) { return o.r; }).map(function (o) {
        return '<li class="frow"><span class="fnum">' + esc(o.p.id) + '</span><span class="fname">' + esc(o.r.company) + '</span></li>';
      }).join('') + '</ol>';
  }

  function sceneSize() {
    var w = Math.round($('#spotScene').parentNode.clientWidth) || 360;
    return { W: w, H: Math.round(w < 560 ? w * 0.74 : Math.min(520, w * 0.52)) };
  }
  function drawSpots() {
    var svg = $('#spotScene'), z = sceneSize(), Sp = window.Spots;
    if (!numbered(S.field) || $('#spotView').classList.contains('hidden')) return;
    if (!N.cam) N.cam = Sp.camFor(S.field, N.view, N.sel, z.W, z.H);
    var out = Sp.draw(S.field, { W: z.W, H: z.H, cam: N.cam, sel: N.sel, near: Sp.nearFor(S.field, N.view, N.sel), esc: A().esc, who: function (id) {
      var r = holder(S.field, id), b = r && bannerFor(r);
      return r && { name: r.company, level: level(r), hung: !!(b && b.hung) };
    } });
    svg.setAttribute('viewBox', '0 0 ' + z.W + ' ' + z.H);
    svg.innerHTML = out.svg;
    N.hits = out.hits;
  }
  // Glide to where the view wants to stand (or jump, when motion is turned down).
  function glide() {
    var z = sceneSize(), from = N.cam, to = window.Spots.camFor(S.field, N.view, N.sel, z.W, z.H), t0 = null, run = ++N.going;
    if (!from || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { N.cam = to; drawSpots(); return; }
    requestAnimationFrame(function step(t) {
      if (run !== N.going) return;
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / 450), e = 1 - Math.pow(1 - k, 3);
      N.cam = k < 1 ? window.Spots.mix(from, to, e) : to;
      drawSpots();
      if (k < 1) requestAnimationFrame(step);
    });
  }
  function look(view) { N.view = view; if (view !== 'spot') N.sel = null; N.say = ''; renderSpots(byId(S.field)); glide(); }
  function goSpot(id) { N.sel = id; N.view = 'spot'; N.say = ''; renderSpots(byId(S.field)); glide(); }
  function stepSpot(d) {
    var l = window.Spots.list(S.field), i = l.findIndex(function (p) { return p.id === N.sel; });
    if (i < 0) i = l.findIndex(function (p) { return p.id === '1'; }) - d;
    goSpot(l[(i + d + l.length) % l.length].id);
  }

  function spotCard(f) {
    var esc = A().esc, box = $('#spotCard'), Sp = window.Spots, p = N.sel && Sp.find(f.id, N.sel);
    var carry = N.carry && (seasonRows() || []).find(function (r) { return r.key === N.carry; });
    if (!carry) N.carry = null;
    $('#spotPlacing').classList.toggle('hidden', !carry || !!p);
    $('#spotPlacing').innerHTML = carry ? 'Tap a spot for <b>' + esc(carry.company) + '</b>' : '';
    var note = N.say ? '<p class="hint" role="status">' + esc(N.say) + (N.undo ? ' <button type="button" class="link" id="spotUndo">Undo</button>' : '') + '</p>' : '';
    if (!p) { box.innerHTML = note || (carry ? '' : '<p class="hint">Tap the fence to walk up to a spot.</p>'); wireUndo(); return; }
    var r = holder(f.id, p.id), b = r && bannerFor(r), warn = [p.check ? 'Behind the green windscreen, so check at the field that this panel is here' : '', p.note].filter(Boolean);
    var h = '<div class="b3-card"><div class="b3-big' + (r ? ' lv-' + level(r) : '') + '">' + esc(p.id) + '</div><div class="info">';
    if (r) h += '<div class="name">' + esc(r.company) + '</div><div class="facts">' + pill(r) + ' ' + esc([Sp.where(p), bannerState(r, b), rowPaid(r) ? '' : 'Not paid yet'].filter(Boolean).join(' · ')) + '</div>';
    else h += '<div class="name">Open spot</div><div class="facts">' + esc(Sp.where(p)) + '</div>';
    if (warn.length) h += '<div class="b3-warn">' + esc(warn.join('. ')) + '.</div>';
    h += '</div>' + (b ? '<div class="thumb-placeholder" data-thumb="' + esc(b.driveFileId) + '"></div>' : '') + '</div><div class="fcard-acts">';
    if (!r && carry) h += '<button type="button" class="btn primary" id="spotPut">Put ' + esc(carry.company) + ' on ' + esc(p.id) + '</button><button type="button" class="btn small" id="spotDrop">Cancel</button>';
    else if (r && carry && carry !== r) h += '<span class="hint">Taken. Pick an open spot for ' + esc(carry.company) + '.</span><button type="button" class="btn small" id="spotDrop">Cancel</button>';
    else if (r) h += '<button type="button" class="btn small" id="spotMove">Move</button><button type="button" class="btn small" id="spotOff">Take off</button>' +
      (b ? '<button type="button" class="btn small" id="spotHung">' + (b.hung ? 'Mark not hung' : 'Mark hung') + '</button>' : '');
    else h += '<span class="hint">Tap a sponsor below to put it here.</span>';
    box.innerHTML = h + '</div>' + note;
    A().loadThumbs();
    function on(id, fn) { var el = $(id); if (el) { el.disabled = N.busy; el.addEventListener('click', fn); } }
    on('#spotPut', function () { saveSpot(carry, p.id); });
    on('#spotDrop', function () { N.carry = null; renderSpots(f); });
    on('#spotMove', function () { N.carry = r.key; look('whole'); });
    on('#spotOff', function () { saveSpot(r, null); });
    on('#spotHung', function () { hungFromSpot(r, b); });
    wireUndo();
  }
  function wireUndo() {
    var el = $('#spotUndo');
    if (el) el.addEventListener('click', function () { var u = N.undo; if (u && !N.busy) saveSpot(u.row, u.id, true); });
  }

  function spotTray(f, rows) {
    var esc = A().esc, open = rows.filter(function (r) { return !spotOf(r); });
    open.sort(function (a, b) {
      var o = { champ: 0, mvp: 1, allstar: 2, other: 3 };
      return (rowPaid(b) - rowPaid(a)) || (o[level(a)] - o[level(b)]) || String(a.company).localeCompare(String(b.company));
    });
    var dots = onField(f.id);
    $('#spotTray').innerHTML =
      (N.ready ? '' : '<p class="b3-warn">Numbered spots aren’t switched on yet, so nothing can be saved here.</p>') +
      (open.length ? '<h3 class="ss-h">Needs a spot (' + open.length + ')</h3><div class="b3-tray">' + open.map(function (r) {
        return '<button type="button" class="b3-chip lv-' + level(r) + (r.key === N.carry ? ' on' : '') + '" data-carry="' + esc(r.key) + '" aria-pressed="' + (r.key === N.carry) + '"><b>' + esc(r.company) + '</b><span>' +
          esc((r.tier || 'Level not set') + (rowPaid(r) ? '' : ' · Not paid yet')) + '</span></button>';
      }).join('') + '</div>' : rows.length ? '<p class="hint">Every banner sponsor this season has a spot.</p>' : '') +
      (dots.length ? '<h3 class="ss-h">From the old drawing (' + dots.length + ')</h3><p class="hint">These were placed with a dot, before the spots had numbers. Each keeps its dot until its sponsor gets a number.</p><ul class="flist">' +
        dots.map(function (o) { return '<li class="frow static"><span class="fname">' + esc(o.b.sponsorName || '(unnamed)') + '</span><span class="fstate">' + (o.b.hung ? 'Hung' : 'Not hung yet') + '</span></li>'; }).join('') + '</ul>' : '');
  }

  // Saves one sponsor's spot (null takes it off). The backend has the last word on a taken spot.
  function saveSpot(row, id, undoing) {
    if (N.busy || !N.ready) return;
    var was = spotOf(row), value = id ? window.Spots.format(S.field, id) : '';
    N.busy = true; N.say = 'Saving…'; N.undo = null;
    spotCard(byId(S.field));
    A().apiPost({ action: 'seasonSpot', key: row.key, spot: value }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      row.spot = value;
      N.busy = false; N.carry = null;
      N.say = id ? row.company + ' is on spot ' + id + '.' : row.company + ' is off the fence.';
      N.undo = undoing || (was && was.field !== S.field) ? null : { row: row, id: was ? was.id : null };
      if (undoing && id) { N.sel = id; N.view = 'spot'; }
      renderSpots(byId(S.field)); render(); glide();
    }).catch(function (err) {
      A().noteProblem('Spot save failed', err);
      N.busy = false;
      N.say = A().sendErrorText(err, "Couldn't save. Check your signal, then try again.");
      renderSpots(byId(S.field));
    });
  }
  function hungFromSpot(r, b) {
    var to = !b.hung;
    if (N.busy) return;
    N.busy = true; N.say = 'Saving…'; N.undo = null; spotCard(byId(S.field));
    A().apiPost({ action: 'update', id: b.id, hung: to }).then(function (res) {
      if (!res.ok) throw A().backendError(res.error || 'Save failed.');
      b.hung = to; N.busy = false; N.say = r.company + (to ? ' is marked hung.' : ' is marked not hung.');
      render(); A().refreshList();
    }).catch(function (err) {
      A().noteProblem('Spot hung toggle failed', err);
      N.busy = false; N.say = A().sendErrorText(err, "Couldn't save. Check your signal, then tap again."); render();
    });
  }

  function wireSpots() {
    $('#spotScene').addEventListener('click', function (e) {
      var r = $('#spotScene').getBoundingClientRect(), z = sceneSize(), x = (e.clientX - r.left) * z.W / r.width, y = (e.clientY - r.top) * z.H / r.height, best = null;
      N.hits.forEach(function (h) {
        var dx = Math.max(0, Math.abs(h.x - x) - h.w / 2), d = Math.sqrt(dx * dx + Math.pow((h.y - y) * 0.8, 2));
        if (d < 46 && (!best || d < best.d)) best = { d: d, id: h.id };
      });
      if (best) goSpot(best.id);
    });
    $('#spotViews').addEventListener('click', function (e) { var b = e.target.closest('[data-look]'); if (b) look(b.dataset.look); });
    $('#spotPrev').addEventListener('click', function () { stepSpot(-1); });
    $('#spotNext').addEventListener('click', function () { stepSpot(1); });
    $('#spotTray').addEventListener('click', function (e) {
      var b = e.target.closest('[data-carry]');
      if (!b || N.busy) return;
      N.carry = N.carry === b.dataset.carry ? null : b.dataset.carry; N.say = '';
      renderSpots(byId(S.field));
      // The fence is above the list: bring it back in sight for the next tap.
      if (N.carry) $('.b3-stage').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    window.addEventListener('resize', function () {
      if (!numbered(S.field)) return;
      N.cam = null; drawSpots();
    });
  }

  document.addEventListener('DOMContentLoaded', function () { wire(); wirePicker(); wireSpots(); });

  window.Fields = {
    list: FIELDS, byId: byId, label: label, parse: parse, format: format, diagram: diagram, pickerPreset: pickerPreset,
    show: show, render: render,
    pickerOpen: pickerOpen, pickerValue: pickerValue, openField: openField
  };
})();
