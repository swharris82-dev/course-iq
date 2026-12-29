/* Course IQ front end: core, shell, sign in, home dashboard, Ask Course IQ. */
window.CIQ = (function () {
  var S = { token: null, user: null, config: {}, cache: {} };
  try { S.token = localStorage.getItem('ciq_token'); S.user = JSON.parse(localStorage.getItem('ciq_user') || 'null'); } catch (e) {}

  /* ---------- helpers ---------- */
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n, d) { return (+n || 0).toLocaleString('en-US', { maximumFractionDigits: d == null ? 1 : d }); };
  var money = function (n) { return '$' + (+n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 }); };
  var today = function () { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  var shift = function (day, n) { var d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  var dayName = function (day, long) {
    if (day === today()) return t('Today');
    if (day === shift(today(), 1)) return t('Tomorrow');
    if (day === shift(today(), -1)) return t('Yesterday');
    return new Date(day + 'T12:00:00').toLocaleDateString(LANG === 'es' ? 'es-MX' : 'en-US', long ? { weekday: 'long', month: 'short', day: 'numeric' } : { weekday: 'short', month: 'numeric', day: 'numeric' });
  };
  var when = function (ts) { if (!ts) return ''; var d = new Date(ts.replace(' ', 'T') + (ts.length <= 19 ? 'Z' : '')); return d.toLocaleString(LANG === 'es' ? 'es-MX' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  // A club wall-clock time like 2026-12-29T17:14, shown as it stands on any phone.
  var hm = function (s) { var p = String(s || '').split(':'), h = +p[0]; return s ? (h % 12 || 12) + ':' + p[1] + (h < 12 ? ' AM' : ' PM') : ''; };
  var wall = function (s) { return dayName(s.slice(0, 10)) + ' ' + hm(s.slice(11, 16)); };
  var clock = function (ts) { if (!ts) return ''; var d = new Date(ts.replace(' ', 'T') + 'Z'); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var isMgr = function () { return S.user && ['admin', 'super', 'assistant'].indexOf(S.user.role) >= 0; };
  var isShop = function () { return isMgr() || (S.user && S.user.role === 'mechanic'); };
  var isSuper = function () { return S.user && ['admin', 'super'].indexOf(S.user.role) >= 0; };

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (S.token) headers.Authorization = 'Bearer ' + S.token;
    return fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 && !S.config.demo) { signOut(); throw new Error(j.error || 'Sign in again'); }
          if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
          return j;
        });
      });
  }
  // Printable pages open in a new tab with the token on the link.
  function printUrl(path) { return path + (path.indexOf('?') >= 0 ? '&' : '?') + 't=' + encodeURIComponent(S.token || ''); }

  function toast(msg, err) {
    var d = document.createElement('div'); d.className = 'toast' + (err ? ' err' : ''); d.textContent = msg;
    document.body.appendChild(d); setTimeout(function () { d.remove(); }, err ? 4200 : 2200);
  }
  var fail = function (e) { toast(e.message || t('Something went wrong'), true); };

  function sheet(title, html, onMount) {
    var v = document.createElement('div'); v.className = 'veil';
    v.innerHTML = '<div class="sheet"><h2>' + esc(title) + '<button class="x" aria-label="Close">×</button></h2><div class="sb">' + html + '</div></div>';
    var close = function () { v.remove(); };
    v.addEventListener('click', function (e) { if (e.target === v || e.target.classList.contains('x')) close(); });
    document.body.appendChild(v);
    if (onMount) onMount($('.sb', v), close);
    return close;
  }
  // Read a form's named fields into an object.
  function formData(root) {
    var o = {};
    $$('[name]', root).forEach(function (el) {
      if (el.type === 'checkbox') o[el.name] = el.checked;
      else if (el.type === 'number') o[el.name] = el.value === '' ? '' : +el.value;
      else o[el.name] = el.value;
    });
    return o;
  }
  function opts(list, val, label, value, blank) {
    return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(function (x) {
      var v = value ? value(x) : x.id; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(label(x)) + '</option>';
    }).join('');
  }
  // Pick a photo and shrink it so it uploads fast on a weak signal.
  function pickPhoto(cb) {
    var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.capture = 'environment';
    i.onchange = function () {
      var f = i.files[0]; if (!f) return;
      var img = new Image(), rd = new FileReader();
      rd.onload = function () { img.src = rd.result; };
      img.onload = function () {
        var max = 1400, w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); cb(c.toDataURL('image/jpeg', 0.82));
      };
      rd.readAsDataURL(f);
    };
    i.click();
  }
  // Small line chart. series: [{name, color, points:[[label,value],...]}]
  function chart(series, o) {
    o = o || {};
    var all = []; series.forEach(function (s) { s.points.forEach(function (p) { if (p[1] != null) all.push(+p[1]); }); });
    if (!all.length) return '<div class="empty small">No data yet</div>';
    var W = 600, H = o.h || 150, pad = 26, min = o.min != null ? o.min : Math.min.apply(null, all), max = o.max != null ? o.max : Math.max.apply(null, all);
    if (max === min) { max += 1; min -= 1; }
    var n = Math.max.apply(null, series.map(function (s) { return s.points.length; }));
    var x = function (i) { return pad + (W - pad * 2) * (n <= 1 ? 0.5 : i / (n - 1)); }, y = function (v) { return H - pad - (H - pad * 2) * ((v - min) / (max - min)); };
    var g = '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="height:' + H + 'px">';
    [min, (min + max) / 2, max].forEach(function (v) { g += '<line x1="' + pad + '" x2="' + (W - 4) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#E3E9E1"/><text x="2" y="' + (y(v) + 4) + '" font-size="11" fill="#76857A">' + num(v, 1) + '</text>'; });
    if (o.band) g += '<rect x="' + pad + '" width="' + (W - pad * 2) + '" y="' + y(o.band[1]) + '" height="' + (y(o.band[0]) - y(o.band[1])) + '" fill="rgba(46,125,79,.08)"/>';
    series.forEach(function (s) {
      var d = ''; s.points.forEach(function (p, i) { if (p[1] == null) return; d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(+p[1]).toFixed(1); });
      g += '<path d="' + d + '" fill="none" stroke="' + (s.color || '#2E7D4F') + '" stroke-width="2.5" stroke-linejoin="round"' + (s.dash ? ' stroke-dasharray="6 5"' : '') + '/>';
    });
    var first = series[0].points[0], last = series[0].points[series[0].points.length - 1];
    if (first) g += '<text x="' + pad + '" y="' + (H - 6) + '" font-size="11" fill="#76857A">' + esc(first[0]) + '</text><text x="' + (W - 4) + '" y="' + (H - 6) + '" font-size="11" text-anchor="end" fill="#76857A">' + esc(last[0]) + '</text>';
    return g + '</svg>' + (series.length > 1 ? '<div class="chips small">' + series.map(function (s) { return '<span class="pill"><i class="dot" style="background:' + s.color + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '');
  }

  var ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    crew: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.2c3 .1 5 2.6 5 5.8"/>',
    spray: '<path d="M7 3h6v4H7zM10 7v3"/><path d="M5 10h10l1 11H4z"/><path d="M17 5h4M18 8h3M17 11h4"/>',
    fleet: '<circle cx="7" cy="17" r="3"/><circle cx="18" cy="17" r="2"/><path d="M4 14V8h7l3 5h4l2 4M10 17h6"/>',
    course: '<path d="M6 21V3l10 4-10 4"/><ellipse cx="12" cy="20" rx="8" ry="2"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    lang: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/>'
  };
  var icon = function (k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + ICON[k] + '</svg>'; };

  /* ---------- cache of lists every screen needs ---------- */
  function load(keys, force) {
    var map = { areas: ['/api/areas', 'areas'], staff: ['/api/staff', 'staff'], tasks: ['/api/tasks', 'tasks'], equipment: ['/api/equipment', 'equipment'], products: ['/api/products', 'products'], holes: ['/api/holes', 'holes'] };
    return Promise.all(keys.map(function (k) {
      if (S.cache[k] && !force) return S.cache[k];
      return api(map[k][0]).then(function (j) { S.cache[k] = j[map[k][1]]; return S.cache[k]; });
    })).then(function () { return S.cache; });
  }
  function bust() { Array.prototype.forEach.call(arguments, function (k) { delete S.cache[k]; }); }

  /* ---------- router ---------- */
  var routes = [];
  function route(pattern, fn, tab) { routes.push({ re: new RegExp('^' + pattern.replace(/:(\w+)/g, '([^/]+)') + '$'), fn: fn, tab: tab }); }
  function go(hash) { if (location.hash === '#' + hash) render(); else location.hash = hash; }
  function render() {
    if (!S.token && !S.config.demo) return loginScreen();
    shell();
    var h = (location.hash || '#/home').slice(1);
    var main = $('main');
    for (var i = 0; i < routes.length; i++) {
      var m = h.match(routes[i].re);
      if (m) {
        $$('nav.tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === routes[i].tab); });
        main.innerHTML = window.CQskeleton ? CQskeleton() : '<div class="empty">' + t('Loading…') + '</div>';
        window.scrollTo(0, 0);
        try { routes[i].fn.apply(null, [main].concat(m.slice(1).map(decodeURIComponent))); } catch (e) { console.error(e); main.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
        return;
      }
    }
    go('/home');
  }

  function shell() {
    if ($('header')) return;
    var tabs = [['home', 'Home', '/home'], ['crew', 'Crew', '/crew'], ['map', 'Map', '/map'], ['spray', 'Spray', '/spray'], ['fleet', 'Fleet', '/fleet'], ['course', 'Course', '/course']];
    $('#app').innerHTML = '<header><div class="hdr"><div class="brand" id="hb"><img src="/crest.png" alt=""><div><div class="logo">Course <em>IQ</em></div><div class="club">' + esc(S.config.club || '') + (S.config.demo ? ' · demo' : '') + '</div></div></div>' +
      '<button class="hbtn" id="hl" aria-label="Language">' + icon('lang') + '</button><button class="hbtn" id="hm" aria-label="Menu">' + icon('menu') + '</button></div></header><main></main>' +
      '<nav class="tabs">' + tabs.map(function (x) { return '<button data-tab="' + x[0] + '" data-go="' + x[2] + '">' + icon(x[0]) + '<span>' + t(x[1]) + '</span></button>'; }).join('') + '</nav>';
    $$('nav.tabs button').forEach(function (b) { b.onclick = function () { go(b.dataset.go); }; });
    $('#hb').onclick = function () { go('/home'); };
    // Tap the crest to replay the intro.
    $('#hb img').onclick = function (e) { e.stopPropagation(); if (window.cqSplash) cqSplash(true); };
    $('#hl').onclick = function () { setLang(LANG === 'es' ? 'en' : 'es'); };
    $('#hm').onclick = menu;
  }

  function menu() {
    var items = [];
    if (isMgr()) items.push(['/reports', 'Reports', 'Monthly report, labor, spray log, budget']);
    items.push(['/dawn', 'Dawn Plan', 'Tomorrow morning: play, wind, frost and carts']);
    items.push(['/strips', 'Check strips', 'What each product is worth on this course']);
    items.push(['/ask', 'Ask Course IQ', 'Agronomy, equipment and crew questions']);
    if (isMgr()) items.push(['/products', 'Products and inventory', 'Chemicals, fertilizer, stock']);
    if (isShop()) items.push(['/parts', 'Parts room', 'Filters, bedknives, belts']);
    if (isMgr()) items.push(['/staff', 'Crew roster', 'People, wages, PINs, licenses']);
    if (isMgr()) items.push(['/areas', 'Areas and holes', 'Acres, grass, height of cut, GPS']);
    if (isMgr()) items.push(['/tasks', 'Job list', 'The jobs on the board, in English and Spanish']);
    if (isSuper()) items.push(['/users', 'Logins', 'Who can sign in and what they can do']);
    if (isMgr()) items.push(['/settings', 'Settings and integrations', 'Club, weather, sensors, backup']);
    sheet(t('More'), '<div class="list menu">' + items.map(function (i) { return '<div class="item" data-go="' + i[0] + '"><div class="grow"><div class="t">' + esc(t(i[1])) + '</div><div class="s">' + esc(i[2]) + '</div></div>›</div>'; }).join('') +
      '<div class="item" id="mlang"><div class="grow"><div class="t">' + t('Language') + '</div><div class="s">' + (LANG === 'es' ? 'Español' : 'English') + '</div></div>›</div>' +
      (S.config.demo || embedded ? '' : '<div class="item" id="mpw"><div class="grow"><div class="t">' + t('Change password') + '</div><div class="s">' + esc(S.user ? S.user.email : '') + '</div></div>›</div><div class="item" id="mout"><div class="grow"><div class="t">' + t('Sign out') + '</div></div></div>') +
      '</div><p class="tiny muted">Course IQ ' + esc(S.config.version || '') + ' · ' + esc(S.user ? S.user.name + ' (' + S.user.role + ')' : '') + '</p>', function (root, close) {
      $$('[data-go]', root).forEach(function (el) { el.onclick = function () { close(); go(el.dataset.go); }; });
      $('#mlang', root).onclick = function () { setLang(LANG === 'es' ? 'en' : 'es'); };
      if ($('#mout', root)) $('#mout', root).onclick = signOut;
      if ($('#mpw', root)) $('#mpw', root).onclick = function () { close(); passwordSheet(); };
    });
  }
  function passwordSheet() {
    sheet(t('Change password'), '<label class="f"><span>Current password</span><input type="password" name="current"></label><label class="f"><span>New password (8+)</span><input type="password" name="next"></label><button class="btn block" id="ok">' + t('Save') + '</button>', function (r, close) {
      $('#ok', r).onclick = function () { api('/api/me/password', { body: formData(r) }).then(function () { close(); toast(t('Saved')); }).catch(fail); };
    });
  }

  /* ---------- sign in ---------- */
  function loginScreen(signup) {
    $('#app').innerHTML = '<div class="login"><img class="crest" src="/crest.png" alt=""><h1>Course <em style="color:#B8963E;font-weight:400">IQ</em></h1><p class="c">' + esc(S.config.club || '') + '</p>' +
      '<div class="card">' + (signup ? '<label class="f"><span>' + t('Name') + '</span><input name="name" autocomplete="name"></label>' : '') +
      '<label class="f"><span>' + t('Email') + '</span><input name="email" type="email" autocomplete="email"></label>' +
      '<label class="f"><span>' + t('Password') + '</span><input name="password" type="password" autocomplete="' + (signup ? 'new-password' : 'current-password') + '"></label>' +
      '<button class="btn block" id="go">' + t(signup ? 'Create account' : 'Sign in') + '</button>' +
      (S.config.allowSignup ? '<p class="small" style="text-align:center;margin:12px 0 0"><a href="#" id="sw">' + (signup ? t('Sign in') : t('Create account')) + '</a></p>' : '') +
      '</div><p class="small" style="text-align:center"><a href="#" id="lg">' + (LANG === 'es' ? 'English' : 'Español') + '</a></p></div>';
    var root = $('.login');
    $('#lg').onclick = function (e) { e.preventDefault(); setLang(LANG === 'es' ? 'en' : 'es'); };
    if ($('#sw')) $('#sw').onclick = function (e) { e.preventDefault(); loginScreen(!signup); };
    var submit = function () {
      api(signup ? '/api/signup' : '/api/login', { body: formData(root) }).then(function (j) {
        if (j.pending) { toast(j.message); loginScreen(false); return; }
        S.token = j.token; S.user = j.user;
        localStorage.setItem('ciq_token', j.token); localStorage.setItem('ciq_user', JSON.stringify(j.user));
        render();
      }).catch(fail);
    };
    $('#go').onclick = submit;
    $$('input', root).forEach(function (i) { i.onkeydown = function (e) { if (e.key === 'Enter') submit(); }; });
  }
  var embedded = false;
  function signOut() {
    if (embedded && window.parent !== window) { S.token = null; try { window.parent.postMessage('course-iq:expired', '*'); } catch (e) {} return; }
    S.token = null; S.user = null; S.cache = {};
    try { localStorage.removeItem('ciq_token'); localStorage.removeItem('ciq_user'); } catch (e) {}
    $('#app').innerHTML = ''; document.querySelectorAll('.veil').forEach(function (v) { v.remove(); });
    loginScreen();
  }

  /* ---------- home ---------- */
  var LV = { high: 'r', moderate: 'a', low: 'g' };
  function wxStrip(days, windows) {
    return '<div class="wx">' + days.map(function (d) {
      var w = (windows || []).find(function (x) { return x.day === d.day; });
      return '<div class="d ' + (w ? w.rating : '') + '"><div class="tiny">' + esc(dayName(d.day)) + '</div>' + (CIQ.wxIcon ? CIQ.wxIcon(CIQ.wxGuess(d), true, 34) : '') + '<b>' + Math.round(d.hi_f) + '°</b><div class="muted">' + Math.round(d.lo_f) + '°</div>' +
        '<div class="tiny">' + (d.rain_in >= 0.01 ? '💧' + num(d.rain_in, 2) + '"' : '&nbsp;') + '</div><div class="tiny">' + num(d.wind_mph, 0) + ' mph</div>' +
        (w ? '<div class="tiny" style="font-weight:700;color:' + (w.rating === 'good' ? '#1F6E43' : w.rating === 'poor' ? '#9A2A23' : '#8A5A0B') + '">' + (w.rating === 'good' ? 'spray ✓' : w.rating === 'poor' ? 'no spray' : 'fair') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }

  route('/home', function (main) {
    if (!isMgr() && S.user && S.user.role !== 'mechanic') return crewHome(main);
    api('/api/dashboard').then(function (d) {
      var w = d.weather || {};
      var hr = new Date().getHours(), first = (S.user && S.user.name || '').split(' ')[0];
      var greet = (LANG === 'es' ? (hr < 12 ? 'Buenos días' : hr < 18 ? 'Buenas tardes' : 'Buenas noches') : (hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening')) + (first ? ', ' + first : '');
      var html = '<div class="hero" id="hero"><video muted playsinline loop preload="none"></video><div class="hero-topo"></div><div class="hero-in"><div class="hero-top"><div><div class="hero-g">' + esc(greet) + '</div><div class="hero-d">' + esc(new Date().toLocaleDateString(LANG === 'es' ? 'es-MX' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' })) + '</div></div>' +
        (S.config.ai ? '<button class="btn sm brass" id="brief">✦ Brief</button>' : '') + '</div><div class="hero-wx" id="herowx">' + (w.hi_f != null ? (CIQ.wxIcon ? CIQ.wxIcon(CIQ.wxGuess(w), true, 64) : '') + '<div><div class="big">' + Math.round(w.hi_f) + '°</div><div class="hero-s">High today · low ' + Math.round(w.lo_f) + '°</div></div>' : '') + '</div>' +
        '<div class="hero-cr" id="herocr"></div></div></div>';
      if (d.areas_estimated && isMgr()) html += '<div class="warnbox">Area acres are placeholders. Enter the real acres in <a href="#/areas">Areas and holes</a> so spray amounts and labor cost per acre are right.</div>';
      html += '<div id="briefbox"></div><div class="card tap" data-go="/dawn"><div class="row"><div class="grow"><h3>Dawn Plan</h3><div class="small muted">Stay ahead of play, spray away from people, frost and carts by hole</div></div>›</div></div><div class="kpis">' +
        '<div class="kpi tap" data-go="/crew"><b>' + d.jobs.done + '/' + d.jobs.total + '</b><span>jobs done · ' + d.jobs.working + ' working</span></div>' +
        '<div class="kpi tap ' + (d.fleet.down ? 'bad' : 'good') + '" data-go="/fleet"><b>' + d.fleet.down + '</b><span>machines down</span></div>' +
        '<div class="kpi tap ' + (d.fleet.pm_due ? 'warn' : '') + '" data-go="/fleet"><b>' + d.fleet.pm_due + '</b><span>service due · ' + d.fleet.open_repairs + ' repairs</span></div>' +
        '<div class="kpi tap ' + (d.water.deficit > 0.5 ? 'warn' : '') + '" data-go="/course"><b>' + num(d.water.deficit, 2) + '"</b><span>7-day water deficit (ET ' + d.water.et + '" − rain ' + d.water.rain + '")</span></div></div>';
      html += '<div class="card"><div class="row"><div class="grow"><h3>' + t('Weather') + ' · ' + (w.hi_f != null ? Math.round(w.hi_f) + '° / ' + Math.round(w.lo_f) + '°' : '—') + '</h3><div class="small muted">' + (w.rh_mean != null ? 'Humidity ' + Math.round(w.rh_mean) + '% · wind ' + num(w.wind_mph, 0) + ' mph · ET ' + num(w.et_in, 2) + '"' : 'Weather loads from the club\'s coordinates.') + '</div></div><a class="btn sm ghost" href="#/course/weather">Details</a></div>' +
        wxStrip([w].concat(d.forecast).filter(function (x) { return x && x.day; }), d.spray_windows) + '</div>';
      html += '<div class="grid-desktop"><div class="card"><h3>Disease and stress risk</h3>' + d.risks.map(function (r) {
        return '<div class="row" style="padding:6px 0;border-bottom:1px solid var(--edge)"><div class="grow"><b>' + esc(r.name) + '</b><div class="tiny muted">' + esc(r.detail) + '</div></div><span class="small">' + esc(r.value) + '</span><span class="pill ' + LV[r.level] + '">' + r.level + '</span></div>';
      }).join('') + '<p class="tiny muted">Model guidance from weather data. Scout to confirm.</p></div>';
      html += '<div class="card"><h3>Today on the course</h3>' +
        (d.conditions ? '<div class="row"><span class="pill ' + (d.conditions.course === 'open' ? 'g' : 'r') + '">Course ' + esc(d.conditions.course) + '</span><span class="pill b">Carts: ' + esc(cartName(d.conditions.carts)) + '</span></div><p class="small">' + esc(d.conditions.message) + '</p>' : '<p class="small muted">No member update posted.</p>') +
        '<div class="btns"><a class="btn sm ghost" href="#/course/conditions">Update conditions</a><a class="btn sm ghost" href="#/course/readings">Readings</a></div>' +
        (d.readings.length ? '<div class="chips" style="margin-top:10px">' + d.readings.map(function (r) { return '<span class="pill">' + esc(readName(r.kind)) + ': ' + r.v + '</span>'; }).join('') + '</div>' : '') + '</div></div>';
      var alerts = [];
      d.pgr.forEach(function (p) { alerts.push(['a', 'PGR on ' + p.area + ': ' + p.gdd + ' of ' + p.target + ' GDD (' + p.pct + '%)' + (p.next_day ? ', due ' + dayName(p.next_day) : ''), '/spray']); });
      d.planned_sprays.forEach(function (a) { alerts.push(['p', 'Planned spray ' + dayName(a.day) + ': ' + a.title, '/spray/' + a.id]); });
      if (d.strips_due) alerts.push(['b', d.strips_due + ' check strip(s) ready for a look', '/strips']);
      if (d.long_jobs) alerts.push(['a', d.long_jobs + ' job timer(s) ran over 12 hours. Check the time.', '/crew']);
      if (d.open_irrigation) alerts.push(['b', d.open_irrigation + ' irrigation repair(s) open', '/course/irrigation']);
      if (d.open_notes) alerts.push(['b', d.open_notes + ' open course note(s)', '/course/map']);
      d.expiring_licenses.forEach(function (s) { alerts.push(['r', s.name + ': applicator license expires ' + s.license_exp, '/staff']); });
      if (alerts.length) html += '<h2 class="sec">Needs attention</h2><div class="card list">' + alerts.map(function (a) { return '<div class="item" data-go="' + a[2] + '"><span class="pill ' + a[0] + '">●</span><div class="grow">' + esc(a[1]) + '</div>›</div>'; }).join('') + '</div>';
      html = html.replace('<div class="grid-desktop"><div class="card"><h3>Disease', '<div id="gwxbox"></div><div class="grid-desktop"><div class="card"><h3>Disease');
      main.innerHTML = html;
      $$('[data-go]', main).forEach(function (el) { el.onclick = function () { go(el.dataset.go); }; });
      heroLive();
      if ($('#brief')) $('#brief').onclick = function () {
        var b = $('#briefbox'); b.innerHTML = '<div class="card ai"><div class="muted">Writing the brief…</div></div>';
        api('/api/ai/brief').then(function (j) { b.innerHTML = '<div class="card ai"><h3>✦ Morning brief</h3><ul>' + (j.result.bullets || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'; })
          .catch(function (e) { b.innerHTML = '<div class="warnbox">' + esc(e.message) + '</div>'; });
      };
    }).catch(fail);
  }, 'home');

  // Live Google conditions in the hero, the hourly spray window and crew safety; the club flyover behind it all.
  function heroLive() {
    fetch('/api/public/flyover?o=' + (innerWidth < innerHeight ? 'portrait' : 'landscape')).then(function (r) { return r.json(); }).then(function (j) {
      var v = $('#hero video'); if (!j.url || !v) return;
      v.src = j.url; v.addEventListener('canplay', function () { v.classList.add('on'); v.play().catch(function () {}); }, { once: true });
      $('#herocr').textContent = j.credit || '';
    }).catch(function () {});
    if (!CIQ.gwx) return;
    CIQ.gwx().then(function (w) {
      if (!w || !$('#herowx')) return;
      var n = w.now;
      if (n) $('#herowx').innerHTML = CIQ.wxIcon(n.weatherCondition && n.weatherCondition.type, n.isDaytime, 64) + '<div><div class="big">' + Math.round(n.temperature.degrees) + '°</div><div class="hero-s">' + esc((n.weatherCondition && n.weatherCondition.description && n.weatherCondition.description.text) || '') +
        ' · feels ' + Math.round(n.feelsLikeTemperature.degrees) + '° · wind ' + Math.round(n.wind.speed.value) + ' ' + esc(n.wind.direction && n.wind.direction.cardinal ? n.wind.direction.cardinal.replace(/_/g, '').replace('NORTH', 'N').replace('SOUTH', 'S').replace('EAST', 'E').replace('WEST', 'W') : '') + ' · ' + n.relativeHumidity + '% RH</div><div class="hero-s"><span class="live-dot"></span> Live</div></div>';
      var box = $('#gwxbox'); if (!box) return;
      var good = w.hours.filter(function (h) { return h.isDaytime && CIQ.sprayHour(h).rating === 'good'; });
      box.innerHTML = (w.hours.length ? '<div class="card"><div class="row"><h3 class="grow">Next 24 hours · spray window</h3><span class="tiny muted"><span class="live-dot"></span> Google Weather</span></div>' +
        '<p class="small" style="margin:2px 0 8px">' + (good.length ? '<b>Best window:</b> ' + new Date(good[0].interval.startTime).toLocaleTimeString('en-US', { hour: 'numeric' }) + ' (' + good.length + ' good daylight hours)' : '<b>No good daylight spray hours</b> in the next 24.') + '</p>' + CIQ.hourStrip(w.hours) + '</div>' : '') + CIQ.safetyCard(w);
    }).catch(function () {});
  }

  var cartName = function (c) { return { full: t('Full'), ninety: t('90 degree'), path_only: t('Cart path only'), no_carts: t('No carts') }[c] || c; };
  var READ = { green_speed: ['Green speed', 'ft'], moisture: ['Soil moisture', '%'], clippings: ['Clippings', 'L'], firmness: ['Firmness', ''], soil_temp: ['Soil temp', '°F'], other: ['Other', ''] };
  var readName = function (k) { return t((READ[k] || [k])[0]); };

  // What a crew member sees on their phone.
  function crewHome(main) {
    api('/api/my-jobs').then(function (j) {
      var html = '<h1 class="pg">' + t('My jobs today') + '</h1>';
      if (!j.linked) html += '<div class="infobox">' + t('Your login is not linked to a crew member. Ask the superintendent.') + '</div>';
      else if (!j.jobs.length) html += '<div class="empty">' + t('No jobs assigned to you yet.') + '</div>';
      html += j.jobs.map(function (a) { return CIQ.jobCard(a, true); }).join('');
      html += '<h2 class="sec">' + t('Everything for today') + '</h2><div class="grid2"><button class="btn ghost" id="rp">' + t('Report a problem') + '</button><button class="btn ghost" id="hrs">' + t('Enter hours') + '</button>' +
        '<button class="btn ghost" id="nt">' + t('New note') + '</button><button class="btn ghost" id="rd">' + t('Add reading') + '</button></div>';
      main.innerHTML = html;
      CIQ.bindJobs(main, function () { crewHome(main); });
      $('#rp').onclick = function () { CIQ.reportProblem(); };
      $('#hrs').onclick = function () { CIQ.hoursSheet(); };
      $('#nt').onclick = function () { CIQ.noteSheet(); };
      $('#rd').onclick = function () { CIQ.readingSheet(); };
    }).catch(fail);
  }

  /* ---------- Ask Course IQ ---------- */
  route('/ask', function (main) {
    main.innerHTML = '<h1 class="pg">' + t('Ask Course IQ') + '</h1><div class="card"><textarea id="q" placeholder="Example: Dollar spot is showing on 4 and 12 greens after last week\'s Daconil. What should I rotate to?"></textarea>' +
      '<div class="btns" style="margin-top:8px"><button class="btn" id="ask">' + t('Ask') + '</button><button class="btn ghost" id="tp">Turf photo diagnosis</button><button class="btn ghost" id="ep">Equipment diagnosis</button></div></div><div id="ans"></div>';
    $('#ask').onclick = function () {
      var q = $('#q').value.trim(); if (!q) return;
      $('#ans').innerHTML = '<div class="card ai"><div class="muted">Thinking…</div></div>';
      api('/api/ai/ask', { body: { question: q } }).then(function (j) { $('#ans').innerHTML = '<div class="card ai"><h3>✦ Course IQ</h3><div style="white-space:pre-wrap">' + esc(j.answer) + '</div></div>'; })
        .catch(function (e) { $('#ans').innerHTML = '<div class="warnbox">' + esc(e.message) + '</div>'; });
    };
    $('#tp').onclick = function () { CIQ.noteSheet({ kind: 'disease', ai: true }); };
    $('#ep').onclick = function () { CIQ.reportProblem({ ai: true }); };
  }, 'home');

  function start() {
    fetch('/api/config').then(function (r) { return r.json(); }).then(function (c) {
      S.config = c;
      if (c.demo && !S.user) S.user = { id: 0, name: 'Demo Superintendent', role: 'super' };
      var boot = function () { window.addEventListener('hashchange', render); render(); };
      var m = /[#&]pass=([^&]+)/.exec(location.hash);
      if (!m) return boot();
      // Opened inside Clubhouse IQ: trade the one-use pass for a session, no second sign-in.
      document.body.classList.add('embed'); embedded = true;
      history.replaceState(null, '', location.pathname + '#/home');
      return api('/api/suite/session', { body: { pass: m[1] } }).then(function (j) {
        S.token = j.token; S.user = j.user;
        try { localStorage.setItem('ciq_token', j.token); localStorage.setItem('ciq_user', JSON.stringify(j.user)); } catch (e) {}
        boot();
      }).catch(function (e) { $('#app').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
    }).catch(function () { $('#app').innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
  }

  return { S: S, api: api, esc: esc, num: num, money: money, today: today, shift: shift, dayName: dayName, when: when, clock: clock, hm: hm, wall: wall, $: $, $$: $$,
    isMgr: isMgr, isShop: isShop, isSuper: isSuper, toast: toast, fail: fail, sheet: sheet, formData: formData, opts: opts, pickPhoto: pickPhoto,
    chart: chart, load: load, bust: bust, route: route, go: go, render: render, start: start, printUrl: printUrl, wxStrip: wxStrip,
    cartName: cartName, READ: READ, readName: readName, LV: LV };
})();
