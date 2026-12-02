/* Course: weather and disease models, readings, GPS notes on the map, irrigation, member conditions, sensors. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;
  var TABS = [['weather', 'Weather'], ['readings', 'Readings'], ['map', 'Course notes'], ['irrigation', 'Irrigation'], ['conditions', 'Conditions'], ['sensors', 'Sensors']];
  var NOTE_KINDS = [['disease', 'Disease', '#8A3FB0'], ['insect', 'Insect', '#B8322A'], ['weed', 'Weed', '#C27B12'], ['wet', 'Wet spot', '#2F78B7'], ['dry', 'Dry spot', '#B08A3E'], ['irrigation', 'Irrigation', '#1C5F9E'], ['damage', 'Damage', '#555'], ['note', 'Note', '#2E7D4F']];
  var kindColor = function (k) { return (NOTE_KINDS.find(function (x) { return x[0] === k; }) || NOTE_KINDS[7])[2]; };

  function tabs(on) {
    return '<h1 class="pg">' + t('Course') + '<span class="sp"></span><a class="btn sm" href="#/map">Open course map</a></h1><div class="seg">' + TABS.map(function (x) { return '<button data-tab="' + x[0] + '" class="' + (x[0] === on ? 'on' : '') + '">' + t(x[1]) + '</button>'; }).join('') + '</div><div id="tab"></div>';
  }
  C.route('/course', function () { location.replace('#/course/weather'); }, 'course');
  C.route('/course/:tab', function (main, tab) {
    main.innerHTML = tabs(tab);
    $$('[data-tab]', main).forEach(function (b) { b.onclick = function () { C.go('/course/' + b.dataset.tab); }; });
    var el = $('#tab');
    ({ weather: weather, readings: readings, map: map, irrigation: irrigation, conditions: conditions, sensors: sensors }[tab] || weather)(el);
  }, 'course');

  /* weather */
  function weather(el) {
    Promise.all([C.api('/api/weather?days=30'), C.api('/api/gdd')]).then(function (r) {
      var w = r[0], past = w.days.filter(function (d) { return !d.forecast; }), fc = w.days.filter(function (d) { return d.forecast || d.day === C.today(); });
      var lbl = function (d) { return d.day.slice(5); };
      el.innerHTML = '<div class="kpis"><div class="kpi"><b>' + r[1].gdd + '</b><span>GDD (°C) since Jan 1</span></div><div class="kpi ' + (w.water.deficit > 0.5 ? 'warn' : '') + '"><b>' + C.num(w.water.deficit, 2) + '"</b><span>7-day deficit</span></div>' +
        '<div class="kpi"><b>' + C.num(w.water.rain, 2) + '"</b><span>rain, 7 days</span></div><div class="kpi"><b>' + C.num(w.water.et, 2) + '"</b><span>ET, 7 days</span></div></div>' +
        '<div class="card"><div class="row"><h3 class="grow">Forecast and spray windows</h3>' + (C.isMgr() ? '<button class="btn sm ghost" id="rf">Refresh</button>' : '') + '</div>' + C.wxStrip(fc, w.spray_windows) +
        '<p class="tiny muted">Spray rating looks at wind over 12 mph, rain of 0.15" or more, highs of 90°F and up, and lows of 35°F and below.</p></div>' +
        '<div class="card"><h3>Dollar spot probability (Smith-Kerns)</h3>' + C.chart([{ name: 'Probability %', color: '#8A3FB0', points: w.dollar_spot.map(function (d) { return [d.day.slice(5), d.pct == null ? null : d.pct]; }) }], { min: 0, max: 100, band: [0, 20] }) +
        '<p class="tiny muted">Shaded band is under the spray threshold. Past days and the 7-day forecast. Valid when the 5-day mean air temperature is 10 to 35°C.</p></div>' +
        '<div class="card"><h3>Disease and stress today</h3>' + w.risks.map(function (x) { return '<div class="row" style="padding:6px 0;border-bottom:1px solid var(--edge)"><b class="grow">' + esc(x.name) + '</b><span class="small">' + esc(x.value) + '</span><span class="pill ' + C.LV[x.level] + '">' + x.level + '</span></div>'; }).join('') + '</div>' +
        '<div class="card"><h3>Temperature · 30 days</h3>' + C.chart([{ name: 'High °F', color: '#C27B12', points: past.map(function (d) { return [lbl(d), d.hi_f]; }) }, { name: 'Low °F', color: '#2F78B7', points: past.map(function (d) { return [lbl(d), d.lo_f]; }) }]) + '</div>' +
        '<div class="card"><h3>Rain vs ET · 30 days (inches)</h3>' + C.chart([{ name: 'Rain', color: '#2F78B7', points: past.map(function (d) { return [lbl(d), d.rain_in]; }) }, { name: 'ET', color: '#C27B12', points: past.map(function (d) { return [lbl(d), d.et_in]; }) }], { min: 0 }) + '</div>' +
        '<p class="tiny muted">Weather from Open-Meteo for the club\'s coordinates. An on-site station can post to Course IQ instead; see Sensors.</p>';
      if ($('#rf')) $('#rf').onclick = function () { C.api('/api/weather/refresh', { body: {} }).then(function () { C.toast('Weather updated'); weather(el); }).catch(C.fail); };
    }).catch(C.fail);
  }

  /* readings */
  var rkind = 'green_speed';
  function readings(el) {
    C.api('/api/readings?days=45&kind=' + rkind).then(function (j) {
      var byDay = {};
      j.readings.forEach(function (r) { (byDay[r.day] = byDay[r.day] || []).push(r.value); });
      var days = Object.keys(byDay).sort();
      var R = C.READ;
      el.innerHTML = '<div class="row" style="margin-bottom:10px"><select id="rk" class="grow">' + Object.keys(R).map(function (k) { return '<option value="' + k + '"' + (k === rkind ? ' selected' : '') + '>' + C.readName(k) + (R[k][1] ? ' (' + R[k][1] + ')' : '') + '</option>'; }).join('') + '</select><button class="btn" id="add">+ ' + t('Add reading') + '</button></div>' +
        '<div class="card"><h3>' + C.readName(rkind) + ' · daily average</h3>' + C.chart([{ name: C.readName(rkind), color: '#2E7D4F', points: days.map(function (d) { var v = byDay[d]; return [d.slice(5), +(v.reduce(function (s, x) { return s + x; }, 0) / v.length).toFixed(2)]; }) }]) + '</div>' +
        '<div class="card scroll"><table class="t"><tr><th>' + t('Date') + '</th><th>' + t('Area') + '</th><th>' + t('Spot') + '</th><th class="n">' + t('Value') + '</th><th>By</th></tr>' + (j.readings.slice(0, 120).map(function (r) {
          return '<tr><td>' + esc(C.dayName(r.day)) + '</td><td>' + esc(r.area || '') + '</td><td>' + esc(r.spot || '') + '</td><td class="n"><b>' + r.value + '</b></td><td class="small muted">' + esc(r.by) + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="muted">No readings yet</td></tr>') + '</table></div>';
      $('#rk').onchange = function () { rkind = this.value; readings(el); };
      $('#add').onclick = function () { C.readingSheet(rkind, function () { readings(el); }); };
    }).catch(C.fail);
  }
  // Quick entry: pick the reading, then one value per spot (green 1 to 18, or any spots).
  C.readingSheet = function (kind, after) {
    kind = kind || 'green_speed';
    C.load(['areas']).then(function (c) {
      var greens = c.areas.find(function (a) { return a.kind === 'greens'; });
      var rows = function (n) { var h = ''; for (var i = 1; i <= n; i++) h += '<div class="row" style="margin-bottom:6px"><input data-spot value="' + (n === 18 ? 'Green ' + i : '') + '" placeholder="' + t('Spot') + '" class="grow"><input data-val type="number" step="0.01" inputmode="decimal" style="width:110px" placeholder="' + t('Value') + '"></div>'; return h; };
      C.sheet(t('Add reading'), '<div class="grid2"><label class="f"><span>Reading</span><select name="kind">' + Object.keys(C.READ).map(function (k) { return '<option value="' + k + '"' + (k === kind ? ' selected' : '') + '>' + C.readName(k) + '</option>'; }).join('') + '</select></label>' +
        '<label class="f"><span>' + t('Area') + '</span><select name="area_id">' + C.opts(c.areas, greens && greens.id, function (a) { return a.name; }, null, '—') + '</select></label></div>' +
        '<div class="btns" style="margin-bottom:8px"><button class="btn sm ghost" id="one">1 value</button><button class="btn sm ghost" id="six">6 spots</button><button class="btn sm ghost" id="all">18 greens</button></div><div id="rows">' + rows(1) + '</div>' +
        '<label class="f"><span>' + t('Notes') + '</span><input name="notes"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        $('#one', r).onclick = function () { $('#rows', r).innerHTML = rows(1); };
        $('#six', r).onclick = function () { $('#rows', r).innerHTML = rows(6); };
        $('#all', r).onclick = function () { $('#rows', r).innerHTML = rows(18); };
        $('#sv', r).onclick = function () {
          var b = C.formData(r);
          var list = $$('#rows .row', r).map(function (row) { return { kind: b.kind, area_id: b.area_id, notes: b.notes, spot: $('[data-spot]', row).value, value: $('[data-val]', row).value }; }).filter(function (x) { return x.value !== ''; });
          if (!list.length) return C.toast('Enter at least one value', true);
          C.api('/api/readings', { body: list }).then(function (j) { close(); C.toast(j.saved + ' saved'); after && after(); }).catch(C.fail);
        };
      });
    });
  };

  /* map and notes */
  var noteStatus = 'open';
  function map(el) {
    Promise.all([C.api('/api/notes?status=' + noteStatus), C.api('/api/settings')]).then(function (r) {
      var notes = r[0].notes, s = r[1].settings;
      el.innerHTML = '<div class="row" style="margin-bottom:10px"><div class="seg grow" style="margin:0">' + [['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(function (x) { return '<button data-ns="' + x[0] + '" class="' + (x[0] === noteStatus ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div><button class="btn" id="add">+ ' + t('New note') + '</button></div>' +
        '<div id="map"></div><p class="tiny muted">Tap the map to drop a note at that spot. Satellite imagery from Esri.</p><div class="card list" id="nl">' + (notes.map(function (n) {
          return '<div class="item" data-n="' + n.id + '"><i class="dot" style="background:' + kindColor(n.kind) + '"></i><div class="grow"><div class="t">' + esc(n.title) + '</div><div class="s">' + esc([n.hole && 'Hole ' + n.hole, n.area, n.by, C.when(n.at)].filter(Boolean).join(' · ')) + '</div></div>' + (n.has_photo ? '📷' : '') + (n.ai_json ? ' ✦' : '') + '</div>';
        }).join('') || '<div class="empty small">No notes.</div>') + '</div>';
      $$('[data-ns]', el).forEach(function (b) { b.onclick = function () { noteStatus = b.dataset.ns; map(el); }; });
      $('#add').onclick = function () { C.noteSheet({}, function () { map(el); }); };
      $$('[data-n]', el).forEach(function (x) { x.onclick = function () { noteView(notes.find(function (n) { return n.id === +x.dataset.n; }), function () { map(el); }); }; });
      var init = function () {
        if (!window.L) return setTimeout(init, 200);
        var m = L.map('map').setView([+s.lat || 34.7736, +s.lng || -92.3311], 16);
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri' }).addTo(m);
        notes.forEach(function (n) {
          if (n.lat == null) return;
          L.circleMarker([n.lat, n.lng], { radius: 9, color: '#fff', weight: 2, fillColor: kindColor(n.kind), fillOpacity: .95 }).addTo(m)
            .on('click', function () { noteView(n, function () { map(el); }); });
        });
        m.on('click', function (e) { C.noteSheet({ lat: e.latlng.lat, lng: e.latlng.lng }, function () { map(el); }); });
      };
      init();
    }).catch(C.fail);
  }

  function noteView(n, after) {
    var ai = n.ai_json ? JSON.parse(n.ai_json) : null;
    C.sheet(n.title, '<div class="chips"><span class="pill" style="background:' + kindColor(n.kind) + ';color:#fff;border:0">' + esc(n.kind) + '</span>' + (n.hole ? '<span class="pill">Hole ' + esc(n.hole) + '</span>' : '') + '<span class="pill">' + esc(n.status) + '</span></div>' +
      '<p class="small muted">' + esc(n.by) + ' · ' + esc(C.when(n.at)) + '</p>' + (n.body ? '<p>' + esc(n.body) + '</p>' : '') +
      (n.has_photo ? '<img class="photo-prev" src="' + C.printUrl('/api/notes/' + n.id + '/photo') + '">' : '') + (ai ? aiTurfHtml(ai) : '') +
      '<div class="btns">' + (n.status === 'open' ? '<button class="btn" id="cl">Mark resolved</button>' : '<button class="btn ghost" id="ro">Reopen</button>') + (n.lat != null ? '<a class="btn ghost" target="_blank" href="https://maps.google.com/?q=' + n.lat + ',' + n.lng + '">Directions</a>' : '') + '</div>', function (r, close) {
      var set = function (st) { C.api('/api/notes/' + n.id, { method: 'PUT', body: { status: st } }).then(function () { close(); after(); }).catch(C.fail); };
      if ($('#cl', r)) $('#cl', r).onclick = function () { set('closed'); };
      if ($('#ro', r)) $('#ro', r).onclick = function () { set('open'); };
    });
  }
  function aiTurfHtml(x) {
    return '<div class="card ai"><h3>✦ AI diagnosis' + (x.urgency ? ' · <span class="pill a">' + esc(x.urgency) + '</span>' : '') + '</h3><p class="small">' + esc(x.summary || '') + '</p>' +
      (x.likely || []).map(function (l) { return '<p class="small"><b>' + esc(l.name) + '</b> <span class="pill">' + esc(l.confidence) + '</span><br>' + esc(l.why) + '</p>'; }).join('') +
      (x.confirm && x.confirm.length ? '<b class="small">Confirm</b><ul class="small">' + x.confirm.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' : '') +
      (x.cultural && x.cultural.length ? '<b class="small">Cultural</b><ul class="small">' + x.cultural.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' : '') +
      (x.chemical && x.chemical.length ? '<b class="small">Chemical options</b><ul class="small">' + x.chemical.map(function (s) { return '<li>' + esc(s.option) + (s.group ? ' (group ' + esc(s.group) + ')' : '') + (s.note ? ': ' + esc(s.note) : '') + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="tiny muted">AI guidance. Confirm in the field and follow the label.</p></div>';
  }

  C.noteSheet = function (o, after) {
    o = o || {};
    C.load(['areas']).then(function (c) {
      var photo = null, ai = null;
      C.sheet(t('New note'), '<div class="chips" style="margin-bottom:10px">' + NOTE_KINDS.map(function (k) { return '<label class="chk' + (k[0] === (o.kind || 'note') ? ' on' : '') + '"><input type="radio" name="kind" value="' + k[0] + '"' + (k[0] === (o.kind || 'note') ? ' checked' : '') + ' style="display:none"><i class="dot" style="background:' + k[2] + '"></i>' + t(k[1]) + '</label>'; }).join('') + '</div>' +
        '<label class="f"><span>' + t('Title') + '</span><input name="title" placeholder="Spots on 12 green, back left"></label><div class="grid2"><label class="f"><span>' + t('Hole') + '</span><input name="hole" inputmode="numeric"></label><label class="f"><span>' + t('Area') + '</span><select name="area_id">' + C.opts(c.areas, '', function (a) { return a.name; }, null, '—') + '</select></label></div>' +
        '<label class="f"><span>' + t('Details') + '</span><textarea name="body"></textarea></label><div class="small muted" id="loc">' + (o.lat != null ? '📍 Pinned on the map' : '') + '</div>' +
        '<div class="btns" style="margin:8px 0"><button class="btn ghost" id="ph">📷 ' + t('Photo') + '</button><button class="btn ghost" id="gps">📍 ' + t('Use my location') + '</button>' + (C.S.config.ai ? '<button class="btn ghost" id="ai">✦ ' + t('Diagnose with AI') + '</button>' : '') + '</div><div id="pv"></div><div id="aiout"></div>' +
        '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        var lat = o.lat, lng = o.lng;
        $$('input[name=kind]', r).forEach(function (x) { x.onchange = function () { $$('input[name=kind]', r).forEach(function (y) { y.closest('.chk').classList.toggle('on', y.checked); }); }; });
        $('#ph', r).onclick = function () { C.pickPhoto(function (d) { photo = d; $('#pv', r).innerHTML = '<img class="photo-prev" src="' + d + '">'; }); };
        $('#gps', r).onclick = function () {
          if (!navigator.geolocation) return C.toast('Location is not available', true);
          navigator.geolocation.getCurrentPosition(function (p) { lat = p.coords.latitude; lng = p.coords.longitude; $('#loc', r).textContent = '📍 ' + lat.toFixed(5) + ', ' + lng.toFixed(5) + ' (±' + Math.round(p.coords.accuracy) + ' m)'; }, function (e) { C.toast(e.message, true); }, { enableHighAccuracy: true, timeout: 15000 });
        };
        if ($('#ai', r)) $('#ai', r).onclick = function () {
          var b = C.formData(r), ar = c.areas.find(function (a) { return String(a.id) === b.area_id; });
          $('#aiout', r).innerHTML = '<div class="card ai"><div class="muted">Looking at it…</div></div>';
          C.api('/api/ai/turf', { body: { photo: photo, notes: b.title + '. ' + b.body + (b.hole ? ' Hole ' + b.hole : ''), area: ar && ar.name, grass: ar && ar.grass } })
            .then(function (j) { ai = j.result; $('#aiout', r).innerHTML = aiTurfHtml(ai); }).catch(function (e) { $('#aiout', r).innerHTML = '<div class="warnbox">' + esc(e.message) + '</div>'; });
        };
        if (!lat && navigator.geolocation && !o.noAuto) $('#gps', r).click();
        $('#sv', r).onclick = function () {
          var b = C.formData(r); b.kind = ($('input[name=kind]:checked', r) || {}).value || 'note';
          if (!b.title) return C.toast('Give the note a title', true);
          C.api('/api/notes', { body: Object.assign(b, { lat: lat, lng: lng, photo: photo, ai: ai }) }).then(function () { close(); C.toast(t('Saved')); after && after(); }).catch(C.fail);
        };
      });
    });
  };

  /* irrigation */
  function irrigation(el) {
    C.api('/api/irrigation').then(function (j) {
      var repairs = j.items.filter(function (x) { return x.kind !== 'pump_log'; });
      el.innerHTML = '<div class="btns" style="margin-bottom:10px"><button class="btn" id="add">+ ' + t('Irrigation problem') + '</button><button class="btn ghost" id="pump">+ Pump station log</button></div>' +
        '<div class="card list">' + (repairs.map(function (x) {
          return '<div class="item" data-i="' + x.id + '"><span class="pill ' + (x.status === 'open' ? 'b' : 'g') + '">' + esc(x.status) + '</span><div class="grow"><div class="t">' + esc(x.title) + '</div><div class="s">' + esc([x.hole && 'Hole ' + x.hole, x.head && 'Head ' + x.head, x.by, C.dayName(x.day)].filter(Boolean).join(' · ')) + '</div></div></div>';
        }).join('') || '<div class="empty small">No irrigation repairs logged.</div>') + '</div>' +
        '<h2 class="sec">Pump station</h2><div class="card">' + C.chart([{ name: 'PSI', color: '#2F78B7', points: j.pump.slice().reverse().map(function (p) { return [p.day.slice(5), p.psi]; }) }]) +
        '<table class="t"><tr><th>Date</th><th class="n">PSI</th><th class="n">GPM</th><th class="n">Gallons</th></tr>' + j.pump.slice(0, 20).map(function (p) { return '<tr><td>' + esc(C.dayName(p.day)) + '</td><td class="n">' + (p.psi ?? '') + '</td><td class="n">' + (p.gpm ?? '') + '</td><td class="n">' + C.num(p.gallons, 0) + '</td></tr>'; }).join('') + '</table></div>';
      $('#add').onclick = function () {
        C.sheet(t('Irrigation problem'), '<div class="grid2"><label class="f"><span>' + t('Hole') + '</span><input name="hole"></label><label class="f"><span>' + t('Head') + ' / zone</span><input name="head"></label></div><label class="f"><span>' + t('What is wrong?') + '</span><input name="title" placeholder="Head stuck on, leak at swing joint, low pressure"></label><label class="f"><span>' + t('Notes') + '</span><textarea name="notes"></textarea></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
          $('#sv', r).onclick = function () { C.api('/api/irrigation', { body: Object.assign(C.formData(r), { kind: 'repair' }) }).then(function () { close(); irrigation(el); }).catch(C.fail); };
        });
      };
      $('#pump').onclick = function () {
        C.sheet('Pump station log', '<div class="grid3"><label class="f"><span>PSI</span><input type="number" name="psi"></label><label class="f"><span>GPM</span><input type="number" name="gpm"></label><label class="f"><span>Gallons (meter)</span><input type="number" name="gallons"></label></div><label class="f"><span>' + t('Notes') + '</span><input name="notes"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
          $('#sv', r).onclick = function () { C.api('/api/irrigation', { body: Object.assign(C.formData(r), { kind: 'pump_log', title: 'Pump station check' }) }).then(function () { close(); irrigation(el); }).catch(C.fail); };
        });
      };
      $$('[data-i]', el).forEach(function (x) {
        x.onclick = function () {
          var it = repairs.find(function (i) { return i.id === +x.dataset.i; });
          C.sheet(it.title, '<p class="small muted">' + esc([it.hole && 'Hole ' + it.hole, it.head && 'Head ' + it.head, it.by].filter(Boolean).join(' · ')) + '</p><label class="f"><span>' + t('Notes') + '</span><textarea name="notes">' + esc(it.notes || '') + '</textarea></label>' +
            '<div class="btns"><button class="btn" id="dn">' + (it.status === 'open' ? 'Mark fixed' : 'Reopen') + '</button><button class="btn ghost" id="sv">' + t('Save') + '</button></div>', function (r, close) {
            $('#dn', r).onclick = function () { C.api('/api/irrigation/' + it.id, { method: 'PUT', body: { status: it.status === 'open' ? 'done' : 'open', notes: $('[name=notes]', r).value } }).then(function () { close(); irrigation(el); }).catch(C.fail); };
            $('#sv', r).onclick = function () { C.api('/api/irrigation/' + it.id, { method: 'PUT', body: { notes: $('[name=notes]', r).value } }).then(function () { close(); irrigation(el); }).catch(C.fail); };
          });
        };
      });
    }).catch(C.fail);
  }

  /* member conditions */
  function conditions(el) {
    C.api('/api/conditions/history').then(function (j) {
      var cur = j.history[0] || { course: 'open', carts: 'full', range: 'open', message: '' };
      var radio = function (name, list) { return '<div class="chips">' + list.map(function (x) { return '<label class="chk' + (cur[name] === x[0] ? ' on' : '') + '"><input type="radio" name="' + name + '" value="' + x[0] + '"' + (cur[name] === x[0] ? ' checked' : '') + ' style="display:none">' + t(x[1]) + '</label>'; }).join('') + '</div>'; };
      el.innerHTML = '<div class="card"><h3>Post an update for members</h3><p class="small muted">Shows on the member page, the shop TV and the home screen.</p>' +
        '<label class="f"><span>Course</span>' + radio('course', [['open', 'Open'], ['delayed', 'Delayed'], ['closed', 'Closed']]) + '</label>' +
        '<label class="f"><span>' + t('Carts') + '</span>' + radio('carts', [['full', 'Full'], ['ninety', '90 degree'], ['path_only', 'Cart path only'], ['no_carts', 'No carts']]) + '</label>' +
        '<label class="f"><span>Range</span>' + radio('range', [['open', 'Open'], ['closed', 'Closed']]) + '</label>' +
        '<label class="f"><span>Message</span><textarea name="message" placeholder="Frost delay until 9:30. Greens aerified, holes 1-9 sanded.">' + esc(cur.message || '') + '</textarea></label>' +
        (C.isMgr() ? '<div class="btns"><button class="btn" id="post">Post update</button><a class="btn ghost" target="_blank" href="/conditions.html">Open member page</a></div>' : '') + '</div>' +
        '<h2 class="sec">History</h2><div class="card list">' + j.history.map(function (h) { return '<div class="item"><div class="grow"><div class="t">' + esc(h.course) + ' · ' + esc(C.cartName(h.carts)) + '</div><div class="s">' + esc(h.message) + '</div><div class="tiny muted">' + esc(h.by) + ' · ' + esc(C.when(h.at)) + '</div></div></div>'; }).join('') + '</div>';
      $$('input[type=radio]', el).forEach(function (x) { x.onchange = function () { $$('input[name=' + x.name + ']', el).forEach(function (y) { y.closest('.chk').classList.toggle('on', y.checked); }); }; });
      if ($('#post')) $('#post').onclick = function () {
        var b = { message: $('[name=message]', el).value };
        ['course', 'carts', 'range'].forEach(function (k) { b[k] = ($('input[name=' + k + ']:checked', el) || {}).value; });
        C.api('/api/conditions', { body: b }).then(function () { C.toast('Posted'); conditions(el); }).catch(C.fail);
      };
    }).catch(C.fail);
  }

  /* sensors */
  function sensors(el) {
    C.api('/api/sensors?hours=168').then(function (j) {
      var metrics = {}; j.series.forEach(function (s) { var k = s.source + ' · ' + (s.device || '') + ' · ' + s.metric; (metrics[k] = metrics[k] || []).push(s); });
      el.innerHTML = '<div class="card"><h3>Latest from connected devices</h3>' + (j.latest.length ? '<table class="t"><tr><th>Source</th><th>Device</th><th>Reading</th><th class="n">Value</th><th>When</th></tr>' + j.latest.map(function (s) {
        return '<tr><td>' + esc(s.source) + '</td><td>' + esc(s.device || s.hole || '') + '</td><td>' + esc(s.metric) + '</td><td class="n"><b>' + s.value + '</b> ' + esc(s.unit) + '</td><td class="small muted">' + esc(C.when(s.at)) + '</td></tr>';
      }).join('') + '</table>' : '<div class="empty small">Nothing connected yet.</div>') + '</div>' +
        Object.keys(metrics).slice(0, 8).map(function (k) { return '<div class="card"><h3>' + esc(k) + ' · 7 days</h3>' + C.chart([{ name: k, color: '#2F78B7', points: metrics[k].map(function (s) { return [s.at.slice(5, 16), s.value]; }) }]) + '</div>'; }).join('') +
        '<div class="card"><h3>Connect a sensor, station or system</h3><p class="small">Soil moisture probes, an on-site weather station, the pump station controller, or mower telematics can post readings to Course IQ. Settings and integrations has the ingest key and an example. Hour meter readings posted with a machine tag update that machine automatically.</p>' + (C.isMgr() ? '<a class="btn sm ghost" href="#/settings">Open settings</a>' : '') + '</div>';
    }).catch(C.fail);
  }
})(CIQ);
