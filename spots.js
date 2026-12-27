/*
 * Numbered banner spots (Nate, Dec 27: "spot one to this, spot two to that ...
 * and know exactly where they go"). A field whose fence has been counted gets a
 * 3D view: every fence panel is one numbered spot, one sponsor per spot. Tap a
 * spot, tap a sponsor, done. Fields not counted yet keep the old drawing with
 * dots (fields.js).
 *
 * A sponsor's spot is kept on its row of the season's banner list (Season.gs,
 * column "spot") as "<field>:<spot>", like "mcnally:12", because most sponsors
 * have no banner in stock yet. The backend refuses a spot that is taken.
 *
 * Fence facts only here, in feet, home plate at 0,0 and center field up; never
 * a sponsor's name or any sheet data.
 */
(function () {
  'use strict';

  // ---------- the fences ----------

  // Counted from Nate's ground photos and aerial of Dec 27, 2026. `check`
  // spots sit behind the green windscreen: the posts can't be seen, only that
  // the width fits that many panels. Someone should look before hanging there.
  var FENCES = {
    mcnally: {
      // Fence distance by angle from center (left is minus). 180, 186 and 160 are Nate's.
      wall: [[-45, 180], [-27, 181], [-15, 184], [-5, 186], [0, 186], [9, 184], [15, 183], [25, 180], [34, 174], [45, 160]],
      stretches: [
        { id: '3B', name: '3rd base side', from: [-49, 9], to: [-97.7, 46.8], n: 6, h: 4 },
        { id: '3B', from: [-90.4, 50.8], to: [-153.3, 105.1], n: 8, h: 8, start: 7 },
        { id: 'LC', name: 'Left corner', pieces: [[-153.3, 105.1, -146.4, 111], 'gate', [-137.8, 118.3, -131.6, 123.6], [-131.6, 123.6, -127.3, 127.3]], h: 4 },
        { id: '', name: 'Outfield', arc: [-45, -1.93], n: 14, h: 4, cap: true },
        { id: '', arc: [-0.87, 45], n: 14, h: 4, cap: true, start: 15 },
        { id: 'RC', name: 'Right corner', pieces: [[113.1, 113.1, 119.8, 106.4]], h: 4 },
        { id: '1B', name: '1st base side', from: [126, 100], to: [46, 13], n: 13, h: 4, down: true }
      ],
      gates: [[-146.4, 111, -137.8, 118.3], [-6.3, 185.9, -2.8, 186]],
      plain: [[119.8, 106.4, 126, 100]], // fence with a tree in front: not a spot
      screen: ['12', '13', '14', '15', '16', '17', '18', '19'],
      check: ['12', '13', '14', '15', '16', '17'],
      notes: { '10': 'Bleachers right behind it', '11': 'Bleachers right behind it',
        '1B-2': 'Bleachers right behind it', '1B-3': 'Bleachers right behind it', '1B-5': 'Under the scoreboard', '1B-6': 'Under the scoreboard',
        '3B-2': 'Bleachers right behind it', '3B-3': 'Bleachers right behind it', '3B-4': 'Bleachers right behind it' },
      views: [
        { id: 'whole', name: 'Whole field' },
        { id: 'left', name: 'Left field', from: '1', to: '10' },
        { id: 'center', name: 'Center', from: '10', to: '19' },
        { id: 'right', name: 'Right field', from: '19', to: '28' },
        { id: '1b', name: '1st base side', from: '1B-13', to: '1B-1' },
        { id: '3b', name: '3rd base side', from: '3B-1', to: '3B-14' }
      ],
      things: [
        { k: 'bench', x: -47.5, y: 186.5, w: 24, d: 8, h: 5, a: -14, c: '#dfe5ee' },
        { k: 'house', x: -3, y: 204, w: 24, d: 13, h: 9, a: 0, c: '#24493a' },
        { k: 'dugout', x: -40, y: -2, w: 24, d: 8, h: 8, a: 48, c: '#1f4a37' },
        { k: 'dugout', x: 35, y: 0, w: 24, d: 8, h: 8, a: -48, c: '#1f4a37' },
        { k: 'bench', x: -80, y: 20, w: 20, d: 8, h: 5, a: 38, c: '#3f6fd0' },
        { k: 'bench', x: 69, y: 20, w: 18, d: 8, h: 5, a: -48, c: '#3f6fd0' },
        { k: 'board', x: 87, y: 45, w: 15, h: 17, low: 8, a: -47, c: '#2f5fc0' }
      ],
      trees: [[133, 112, 26], [140, 84, 30], [128, 58, 32], [112, 30, 34], [98, 6, 30], [-165, 135, 34], [-185, 110, 36], [-150, 160, 34]],
      infield: 50, mound: 46, base: 60,
      zones: [[9, 'Left field fence'], [14, 'Left-center fence'], [20, 'Right-center fence'], [28, 'Right field fence']],
      before: [[-31, -10], [-49, 9], [-97.7, 46.8], [-90.4, 50.8], [-153.3, 105.1]],
      after: [[126, 100], [46, 13], [27, -8], [12, -24], [-14, -24]]
    },
    // Powell Field, lower Marshall. Nate, Nov 19: only the left field pole to
    // center, plus the 60 ft of fence outside the right field line. 200 ft all
    // around is his too. The rest of the fence is drawn but holds no spots.
    'marshall-baseball': {
      wall: [[-45, 200], [45, 200]],
      stretches: [
        { id: '', name: 'Outfield', arc: [-42.7, 0], n: 15, h: 4, cap: true },
        { id: 'RF', name: 'Right field line', from: [140, 116], to: [99.4, 71.9], n: 6, h: 4, cap: true }
      ],
      gates: [[147, 125, 140, 116]],
      plain: [[99.4, 71.9, 70, 40], [-72, 40, -150, 132], [-150, 132, -135.6, 147]],
      rest: [[0, 5.7, 2, true], [5.7, 45, 14, false]],
      screen: ['13', '14', '15'], check: ['13', '14', '15'], notes: {},
      zones: [[8, 'Left field fence'], [15, 'Left-center fence']],
      views: [
        { id: 'whole', name: 'Whole field' },
        { id: 'left', name: 'Left field', from: '1', to: '8' },
        { id: 'center', name: 'Center', from: '8', to: '15' },
        { id: 'rf', name: 'Right field line', from: 'RF-6', to: 'RF-1' }
      ],
      things: [
        { k: 'dugout', x: -61, y: 21, w: 24, d: 8, h: 8, a: -45, c: '#c89a5b' },
        { k: 'dugout', x: 55, y: 21, w: 24, d: 8, h: 8, a: 45, c: '#c89a5b' },
        { k: 'board', x: -101, y: 60, w: 13, h: 18, low: 7, a: -50, c: '#2b3b8f' },
        { k: 'house', x: 152, y: 152, w: 20, d: 14, h: 11, a: 45, c: '#1f5a3c' },
        { k: 'house', x: 145, y: 82, w: 18, d: 8, h: 8, a: -45, c: '#ece6d2' }
      ],
      trees: [[-170, 150, 38], [-150, 180, 40], [-115, 205, 38], [-75, 225, 40], [-30, 236, 38], [15, 238, 36], [-165, 100, 38], [-140, 60, 40], [-120, 25, 38], [100, 25, 34]],
      infield: 52, mound: 45, base: 60, foul: [[-14, -24], [-31, -10], [-49, 8], [-56, 42], [0, 0], [56, 42], [45, 8], [20, -22]],
      before: [[-31, -10], [-49, 8], [-72, 40], [-150, 132]],
      after: [[140, 116], [70, 40], [45, 8], [20, -22], [-14, -24]]
    },
    // The softball field, upper Marshall. Nate, Nov 19: right field pole to
    // center only. 200 ft and the all gravel infield are his too.
    'marshall-softball': {
      wall: [[-45, 200], [45, 200]],
      stretches: [{ id: '', name: 'Outfield', arc: [0, 42.4], n: 15, h: 4, cap: true }],
      gates: [[134.9, 147.7, 141.4, 141.4]],
      plain: [[-141.4, 141.4, -152, 128], [-152, 128, -58, 34], [152, 128, 141.4, 141.4], [152, 128, 62, 34]],
      rest: [[-45, -8.5, 13, false], [-8.5, 0, 3, true]],
      screen: ['1', '2', '3'], check: ['1', '2', '3'], notes: {},
      zones: [[8, 'Right-center fence'], [15, 'Right field fence']],
      views: [
        { id: 'whole', name: 'Whole field' },
        { id: 'center', name: 'Center', from: '1', to: '8' },
        { id: 'right', name: 'Right field', from: '8', to: '15' }
      ],
      things: [
        { k: 'dugout', x: 52, y: 12, w: 22, d: 8, h: 8, a: 45, c: '#24407a' },
        { k: 'dugout', x: -36, y: 12, w: 22, d: 8, h: 8, a: -45, c: '#24407a' },
        { k: 'cage', x: 136, y: 64, w: 60, d: 12, h: 11, a: -45, c: '#7d8798' },
        { k: 'board', x: -165, y: 138, w: 14, h: 18, low: 7, a: -48, c: '#2b3b8f' }
      ],
      trees: [[175, 100, 36], [165, 150, 38], [130, 185, 38], [90, 212, 38], [50, 230, 36], [120, 20, 34], [95, -10, 34]],
      infield: 60, mound: 40, base: 60, gravel: true, // gravel all the way
      before: [[-30, -10], [-58, 34], [-152, 128]],
      after: [[152, 128], [62, 34], [38, 0], [16, -22], [-14, -24]]
    }
  };

  function rad(d) { return d * Math.PI / 180; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wallAt(F, deg) {
    var w = F.wall;
    for (var i = 1; i < w.length; i++) if (deg <= w[i][0]) return lerp(w[i - 1][1], w[i][1], (deg - w[i - 1][0]) / (w[i][0] - w[i - 1][0]));
    return w[w.length - 1][1];
  }
  function onWall(F, deg) { var r = wallAt(F, deg); return [r * Math.sin(rad(deg)), r * Math.cos(rad(deg))]; }

  // Every spot in the order you walk the fence: 3rd base dugout, left corner,
  // the outfield left to right, then down the 1st base side.
  var built = {};
  function spots(fieldId) {
    if (built[fieldId]) return built[fieldId];
    var F = FENCES[fieldId], out = [];
    if (!F) return [];
    var name = '';
    F.stretches.forEach(function (s) {
      name = s.name || name;
      function add(n, a, b) {
        var id = s.id ? s.id + '-' + n : String(n);
        out.push({ id: id, a: a, b: b, h: s.h, cap: !!s.cap, where: name, zones: F.zones,
          screen: F.screen.indexOf(id) >= 0, check: F.check.indexOf(id) >= 0, note: F.notes[id] || '' });
      }
      if (s.pieces) {
        var k = 0;
        s.pieces.forEach(function (p) { if (p !== 'gate') add(++k, [p[0], p[1]], [p[2], p[3]]); });
        return;
      }
      for (var i = 0; i < s.n; i++) {
        var t0 = i / s.n, t1 = (i + 1) / s.n;
        var a = s.arc ? onWall(F, lerp(s.arc[0], s.arc[1], t0)) : [lerp(s.from[0], s.to[0], t0), lerp(s.from[1], s.to[1], t0)];
        var b = s.arc ? onWall(F, lerp(s.arc[0], s.arc[1], t1)) : [lerp(s.from[0], s.to[0], t1), lerp(s.from[1], s.to[1], t1)];
        add(s.down ? s.n - i : (s.start || 1) + i, a, b);
      }
    });
    return (built[fieldId] = out);
  }
  function find(fieldId, id) { return spots(fieldId).find(function (p) { return p.id === String(id); }) || null; }

  // "mcnally:12" -> {field, id}, or null when it isn't a spot we know.
  function parse(text) {
    var m = /^([a-z0-9-]{1,40}):([A-Z0-9]{1,3}(?:-\d{1,2})?)$/.exec(String(text || '').trim());
    return m && find(m[1], m[2]) ? { field: m[1], id: m[2] } : null;
  }
  function format(fieldId, id) { return find(fieldId, id) ? fieldId + ':' + id : ''; }
  function title(p) { return 'Spot ' + p.id; }
  function where(p) {
    if (p.where !== 'Outfield') return p.where;
    var z = p.zones.find(function (q) { return Number(p.id) <= q[0]; });
    return z ? z[1] : 'Outfield fence';
  }

  // ---------- the 3D view ----------

  function norm(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  // cam: {p: where it stands, t: what it looks at, zoom, tall: how much the fence is stretched up}
  function lens(cam, W, H) {
    var f = norm([cam.t[0] - cam.p[0], cam.t[1] - cam.p[1], cam.t[2] - cam.p[2]]);
    var r = norm(cross(f, [0, 0, 1])), u = cross(r, f), k = cam.zoom * W;
    function view(q) { var d = [q[0] - cam.p[0], q[1] - cam.p[1], (q[2] || 0) - cam.p[2]]; return [dot(d, r), dot(d, u), dot(d, f)]; }
    function flat(v) { return [W / 2 + k * v[0] / v[2], H / 2 - k * v[1] / v[2]]; }
    var NEAR = 2;
    return {
      depth: function (q) { return view(q)[2]; },
      pt: function (q) { var v = view(q); return v[2] < NEAR ? null : flat(v); },
      size: function (q) { var z = view(q)[2]; return z < NEAR ? 0 : k / z; }, // pixels per foot there
      poly: function (list) { // cut off what is behind the camera, then flatten
        var v = list.map(view), out = [];
        for (var i = 0; i < v.length; i++) {
          var a = v[i], b = v[(i + 1) % v.length];
          if (a[2] >= NEAR) out.push(a);
          if ((a[2] >= NEAR) !== (b[2] >= NEAR)) { var t = (NEAR - a[2]) / (b[2] - a[2]); out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), NEAR]); }
        }
        return out.map(flat);
      },
      horizon: H / 2 + k * f[2] / Math.sqrt(1 - f[2] * f[2])
    };
  }

  function n1(x) { return (Math.round(x * 10) / 10); }
  function path(pts) { return pts.length < 3 ? '' : 'M' + pts.map(function (q) { return n1(q[0]) + ' ' + n1(q[1]); }).join('L') + 'Z'; }
  function shape(L, list, cls, extra) { var d = path(L.poly(list)); return d ? '<path class="' + cls + '" d="' + d + '"' + (extra || '') + '/>' : ''; }

  function outline(F) {
    var o = F.before.slice();
    for (var d = -45; d <= 45; d += 3) o.push(onWall(F, d));
    o = o.concat(F.after);
    return o;
  }
  function ring(cx, cy, r, from, to, step) {
    var o = [];
    for (var d = from; d <= to; d += step || 6) o.push([cx + r * Math.sin(rad(d)), cy + r * Math.cos(rad(d))]);
    return o;
  }

  function ground(F, L) {
    var out = [], field = outline(F), i;
    out.push(shape(L, field, 'b3-grass'));
    for (i = 1; i < 7; i++) { // mowing rings
      var s = 1 - i / 7;
      out.push(shape(L, field.map(function (q) { return [q[0] * s, 40 + (q[1] - 40) * s]; }), i % 2 ? 'b3-grass2' : 'b3-grass'));
    }
    var b = F.base * Math.SQRT1_2, ff = [];
    if (F.foul) out.push(shape(L, F.foul, 'b3-dirt')); // no grass in foul ground by the plate
    var dirt = F.gravel ? 'b3-gravel' : 'b3-dirt';
    out.push(shape(L, [[0, -4]].concat(ring(0, F.mound, F.infield, -112, 112), [[0, -4]]), dirt));
    out.push(shape(L, ring(0, 0, 13, 0, 354), dirt));
    ff = [[0, 9], [b - 5, b], [0, 2 * b - 5], [-b + 5, b]];
    if (!F.gravel) out.push(shape(L, ff, 'b3-grass2'));
    out.push(shape(L, ring(0, F.mound, 8, 0, 350, 14), F.gravel ? 'b3-circle' : 'b3-dirt'));
    [-45, 45].forEach(function (a) { // foul lines, half a foot wide
      var e = onWall(F, a), x = 0.35;
      out.push(shape(L, [[-x, 0], [x, 0], [e[0] + x, e[1]], [e[0] - x, e[1]]], 'b3-chalk'));
    });
    [[b, b], [0, 2 * b], [-b, b]].forEach(function (q) {
      out.push(shape(L, [[q[0] - 1.6, q[1]], [q[0], q[1] + 1.6], [q[0] + 1.6, q[1]], [q[0], q[1] - 1.6]], 'b3-chalk'));
    });
    out.push(shape(L, [[-1, 1], [1, 1], [1, 0], [0, -1], [-1, 0]], 'b3-chalk'));
    return out.join('');
  }

  function box(L, t) { // a building or a set of bleachers
    var a = rad(t.a), c = Math.cos(a), s = Math.sin(a), low = t.low || 0;
    function at(x, y, z) { return [t.x + x * c + y * s, t.y - x * s + y * c, z]; }
    var w = t.w / 2, d = (t.d || 0.6) / 2, h = t.h;
    var cs = [[-w, -d], [w, -d], [w, d], [-w, d]];
    var faces = cs.map(function (p, i) { var q = cs[(i + 1) % 4]; return [at(p[0], p[1], low), at(q[0], q[1], low), at(q[0], q[1], h), at(p[0], p[1], h)]; });
    faces.sort(function (m, n) { return L.depth(n[0]) + L.depth(n[1]) - L.depth(m[0]) - L.depth(m[1]); });
    var out = '';
    if (low) [-w * 0.6, w * 0.6].forEach(function (x) { out += shape(L, [at(x - 0.4, 0, 0), at(x + 0.4, 0, 0), at(x + 0.4, 0, low), at(x - 0.4, 0, low)], 'b3-leg'); });
    out += faces.map(function (f, i) { return shape(L, f, 'b3-box', ' fill="' + t.c + '"' + (i % 2 ? ' fill-opacity=".85"' : '')); }).join('');
    out += shape(L, cs.map(function (p) { return at(p[0], p[1], h); }), 'b3-box', ' fill="' + t.c + '"') + shape(L, cs.map(function (p) { return at(p[0], p[1], h); }), 'b3-roof');
    return out;
  }

  // Up to two lines, sized to fit a banner 100 wide and `h` tall.
  function words(name, h, esc) {
    var t = String(name || '').replace(/\s*\([^)]*\)/g, '').trim(), ws = t.split(/\s+/), lines = [t];
    if (t.length > 10 && ws.length > 1) {
      var best = null;
      for (var i = 1; i < ws.length; i++) {
        var a = ws.slice(0, i).join(' '), b = ws.slice(i).join(' '), m = Math.max(a.length, b.length);
        if (!best || m < best.m) best = { m: m, l: [a, b] };
      }
      lines = best.l;
    }
    var long = Math.max.apply(null, lines.map(function (l) { return l.length; }));
    var fs = Math.min(92 / (long * 0.63), h * (lines.length > 1 ? 0.4 : 0.58));
    return lines.map(function (l, i) {
      var y = h / 2 + fs * 0.35 + (lines.length > 1 ? (i ? 0.54 : -0.54) * fs : 0);
      return '<text x="50" y="' + n1(y) + '" font-size="' + n1(fs) + '" text-anchor="middle">' + esc(l) + '</text>';
    }).join('');
  }

  // opts: {W, H, cam, sel, near: the stretch whose numbers show, who(id) -> {name, level, hung} or null, esc}
  function draw(fieldId, opts) {
    var F = FENCES[fieldId], L = lens(opts.cam, opts.W, opts.H), W = opts.W, H = opts.H, esc = opts.esc, tall = opts.cam.tall || 1;
    var all = spots(fieldId), hy = Math.max(-10, Math.min(H + 10, L.horizon)), marks = [], hits = [];
    var o = ['<rect class="b3-sky" width="' + W + '" height="' + H + '"/><rect class="b3-out" y="' + n1(hy) + '" width="' + W + '" height="' + n1(Math.max(0, H - hy)) + '"/>', ground(F, L)];
    var items = [];
    function up(q, z) { return [q[0], q[1], z * tall]; }

    F.trees.forEach(function (t) {
      items.push({ z: L.depth([t[0], t[1], 0]), draw: function () {
        var c = L.pt([t[0], t[1], t[2] * 0.62]), k = L.size([t[0], t[1], 0]);
        if (!c || k <= 0 || L.depth([t[0], t[1], 0]) < 14) return '';
        var g = L.pt([t[0], t[1], 0]);
        return '<line class="b3-trunk" x1="' + n1(g[0]) + '" y1="' + n1(g[1]) + '" x2="' + n1(c[0]) + '" y2="' + n1(c[1]) + '" stroke-width="' + n1(k * 1.6) + '"/>' +
          '<ellipse class="b3-tree" cx="' + n1(c[0]) + '" cy="' + n1(c[1]) + '" rx="' + n1(k * t[2] * 0.36) + '" ry="' + n1(k * t[2] * 0.44) + '"/>';
      } });
    });
    F.things.forEach(function (t) { items.push({ z: L.depth([t.x, t.y, 0]) + (t.k === 'dugout' ? 0 : 1), draw: function () { return box(L, t); } }); });
    // The stretches of outfield fence that take no banners.
    (F.rest || []).forEach(function (r) {
      for (var i = 0; i < r[2]; i++) (function (a, b) {
        items.push({ z: L.depth([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]), draw: function () {
          var A = L.pt(up(a, 4)), B = L.pt(up(b, 4));
          return shape(L, [up(a, 0), up(b, 0), up(b, 4), up(a, 4)], r[3] ? 'b3-screen' : 'b3-mesh') +
            (A && B ? '<line class="b3-cap" stroke-width="1.6" x1="' + n1(A[0]) + '" y1="' + n1(A[1]) + '" x2="' + n1(B[0]) + '" y2="' + n1(B[1]) + '"/>' : '');
        } });
      })(onWall(F, lerp(r[0], r[1], i / r[2])), onWall(F, lerp(r[0], r[1], (i + 1) / r[2])));
    });
    F.gates.concat(F.plain).forEach(function (g, i) {
      var a = [g[0], g[1]], b = [g[2], g[3]];
      items.push({ z: L.depth([(g[0] + g[2]) / 2, (g[1] + g[3]) / 2, 0]), draw: function () {
        return shape(L, [up(a, 0), up(b, 0), up(b, 4), up(a, 4)], i < F.gates.length ? 'b3-gate' : 'b3-mesh');
      } });
    });
    all.forEach(function (p) {
      var mid = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2, 0];
      items.push({ z: L.depth(mid), draw: function () {
        var who = opts.who(p.id), on = opts.sel === p.id, top = p.h, s = '';
        var quad = L.poly([up(p.a, 0), up(p.b, 0), up(p.b, top), up(p.a, top)]);
        if (quad.length < 3) return '';
        var A = L.pt(up(p.a, top)), B = L.pt(up(p.b, top)), A0 = L.pt(up(p.a, 0)), B0 = L.pt(up(p.b, 0));
        s += '<path class="' + (p.screen ? 'b3-screen' : 'b3-mesh') + '" d="' + path(quad) + '"/>';
        if (!A || !B || !A0 || !B0) return s;
        var wide = Math.abs(B[0] - A[0]);
        [[A, A0], [B, B0]].forEach(function (q) { s += '<line class="b3-post" x1="' + n1(q[0][0]) + '" y1="' + n1(q[0][1]) + '" x2="' + n1(q[1][0]) + '" y2="' + n1(q[1][1]) + '"/>'; });
        s += '<line class="' + (p.cap ? 'b3-cap' : 'b3-rail') + '" style="stroke-width:' + n1(Math.max(1.2, wide * 0.045)) + '" x1="' + n1(A[0]) + '" y1="' + n1(A[1]) + '" x2="' + n1(B[0]) + '" y2="' + n1(B[1]) + '"/>';
        // the banner, or the open spot, hung a little inside its panel
        var x0 = 0.05, x1 = 0.95, z0 = top > 5 ? 0.42 : 0.08, z1 = 0.9;
        function on3(x, z) { return L.pt([lerp(p.a[0], p.b[0], x), lerp(p.a[1], p.b[1], x), z * top * tall]); }
        var tl = on3(x0, z1), tr = on3(x1, z1), bl = on3(x0, z0), br = on3(x1, z0);
        if (tl && tr && bl && br) {
          var cls = who ? 'b3-ban lv-' + who.level + (who.hung ? ' hung' : '') : 'b3-open' + (p.check ? ' check' : '');
          s += '<path class="' + cls + (on ? ' on' : '') + '" d="' + path([tl, tr, br, bl]) + '"/>';
          if (who && wide > 30) {
            var asp = 100 * Math.sqrt(Math.pow(bl[0] - tl[0], 2) + Math.pow(bl[1] - tl[1], 2)) / Math.max(1, Math.sqrt(Math.pow(tr[0] - tl[0], 2) + Math.pow(tr[1] - tl[1], 2)));
            s += '<g class="b3-name" transform="matrix(' + [(tr[0] - tl[0]) / 100, (tr[1] - tl[1]) / 100, (bl[0] - tl[0]) / asp, (bl[1] - tl[1]) / asp, tl[0], tl[1]].map(function (v) { return Math.round(v * 1000) / 1000; }).join(' ') + ')">' + words(who.name, asp, esc) + '</g>';
          }
          var cx = (A0[0] + B0[0]) / 2, cy = (A0[1] + B0[1]) / 2;
          hits.push({ id: p.id, x: cx, y: (cy + (A[1] + B[1]) / 2) / 2, w: wide });
          marks.push({ p: p, who: who, on: on, x: cx, y: cy, w: wide, topY: Math.min(A[1], B[1]) });
        }
        return s;
      } });
    });
    items.sort(function (a, b) { return b.z - a.z; });
    items.forEach(function (it) { if (it.z > 1) o.push(it.draw()); });

    // Numbers, painted on the grass in front of each panel. From far away only
    // every fifth one fits, so the rest show up close.
    marks.forEach(function (m) {
      // The sides start over at 1, so their numbers only show when looking there.
      if (!m.on && opts.near && opts.near !== m.p.where) return;
      var short = m.p.id.replace(/^.*-/, ''), far = m.w < 19;
      if (far && !m.on && !(m.p.where === 'Outfield' && (short === '1' || Number(short) % (all.length > 25 ? 7 : 5) === 0))) return;
      var r = m.on ? 13 : far ? 9 : Math.max(9, Math.min(14, m.w * 0.24)), y = far ? m.topY - r - 4 : m.y + r + 5;
      o.push('<g class="b3-num' + (m.on ? ' on' : '') + (m.who ? ' full' : '') + '"><circle cx="' + n1(m.x) + '" cy="' + n1(y) + '" r="' + n1(r) + '"/><text x="' + n1(m.x) + '" y="' + n1(y + r * 0.38) + '" font-size="' + n1(r * 1.08) + '" text-anchor="middle">' + esc(short) + '</text></g>');
    });
    return { svg: o.join(''), hits: hits };
  }

  // Where the camera stands for each view.
  function camFor(fieldId, view, sel, W, H) {
    var F = FENCES[fieldId], list = spots(fieldId), wide = W / H;
    if (view === 'spot' && sel) {
      var p = find(fieldId, sel), m = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], n = inward(p.a, p.b);
      return { p: [m[0] + n[0] * 36, m[1] + n[1] * 36, 9], t: [m[0], m[1], p.h > 5 ? 3 : 0.5], zoom: 1, tall: 1.35 };
    }
    var v = F.views.find(function (x) { return x.id === view; });
    if (v && v.from) {
      var i = list.findIndex(function (q) { return q.id === v.from; }), j = list.findIndex(function (q) { return q.id === v.to; });
      var a = list[Math.min(i, j)].a, b = list[Math.max(i, j)].b, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = inward(a, b);
      var span = Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2));
      var q = list[Math.round((i + j) / 2)], back = [(q.a[0] + c[0]) / 2, (q.a[1] + c[1]) / 2];
      return { p: [back[0] + k[0] * span * 0.98, back[1] + k[1] * span * 0.98, 30], t: [back[0], back[1], -1], zoom: 0.93, tall: 2.3 };
    }
    return { p: [0, -118, 128], t: [0, 68, 0], zoom: wide > 1.6 ? 0.66 : 0.8, tall: 3 };
  }
  function inward(a, b) { // straight off the fence, toward the infield
    var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dx * dx + dy * dy) || 1, n = [dy / l, -dx / l], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return n[0] * (0 - m[0]) + n[1] * (60 - m[1]) > 0 ? n : [-n[0], -n[1]];
  }
  // Whose numbers to show: the outfield from far away, else the stretch in front.
  function nearFor(fieldId, view, sel) {
    var v = FENCES[fieldId].views.find(function (x) { return x.id === view; }), p = find(fieldId, view === 'spot' ? sel : v && v.from);
    return p ? p.where : 'Outfield';
  }
  function mix(a, b, t) {
    function m3(x, y) { return x.map(function (v, i) { return lerp(v, y[i], t); }); }
    return { p: m3(a.p, b.p), t: m3(a.t, b.t), zoom: lerp(a.zoom, b.zoom, t), tall: lerp(a.tall, b.tall, t) };
  }

  // ---------- the flat map on the printed hang sheet ----------

  function plan(fieldId, who, esc) {
    var F = FENCES[fieldId], S = 1.5, X = 190, Y = 215;
    function q(p) { return n1((p[0] + X) * S) + ' ' + n1((Y - p[1]) * S); }
    var o = ['<path class="pl-field" d="M' + outline(F).map(q).join('L') + 'Z"/>', '<path class="pl-line" d="M' + q(onWall(F, -45)) + 'L' + q([0, 0]) + 'L' + q(onWall(F, 45)) + '"/>'];
    spots(fieldId).forEach(function (p) {
      var n = inward(p.a, p.b), m = [(p.a[0] + p.b[0]) / 2 + n[0] * -9, (p.a[1] + p.b[1]) / 2 + n[1] * -9], full = !!who(p.id), c = q(m).split(' ');
      o.push('<path class="pl-panel' + (full ? ' full' : '') + '" d="M' + q(p.a) + 'L' + q(p.b) + '"/>');
      o.push('<text class="' + (full ? 'full' : '') + '" x="' + c[0] + '" y="' + (Number(c[1]) + 3) + '" text-anchor="middle">' + esc(p.id.replace('-', '')) + '</text>');
    });
    return '<svg class="pl" viewBox="0 0 520 390" role="img" aria-label="Map of the numbered spots">' + o.join('') + '</svg>';
  }

  window.Spots = { has: function (f) { return !!FENCES[f]; }, fence: function (f) { return FENCES[f]; }, list: spots, find: find,
    parse: parse, format: format, title: title, where: where, draw: draw, camFor: camFor, nearFor: nearFor, mix: mix, plan: plan };
})();
