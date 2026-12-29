/* The course map: satellite imagery with traced boundaries and live layers for
   sprays, PGR, nitrogen, labor cost, moisture, notes, irrigation, crew and holes.
   Draw areas to measure acres, measure distances, follow your GPS, drop notes. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;
  var KIND_COL = { greens: '#2BB673', tees: '#7DCB4B', fairways: '#4E9F3D', rough: '#8C9B3A', bunkers: '#E8D49A', practice: '#36A0A8', grounds: '#B07AA1', tennis: '#4A90D9', other: '#9AA5A0' };
  var MODES = [['kind', 'Type'], ['spray', 'Days since spray'], ['pgr', 'PGR timing'], ['n', 'Nitrogen YTD'], ['labor', 'Labor $ / acre']];
  var LAYERS = [['drone', 'Drone'], ['slope', 'Slope'], ['low', 'Low spots'], ['areas', 'Areas'], ['holes', 'Holes'], ['moisture', 'Moisture'], ['notes', 'Notes'], ['irrigation', 'Irrigation'], ['crew', 'Crew'], ['people', 'People']];
  var st = { mode: 'kind', on: { slope: false, low: false, areas: true, holes: true, moisture: true, notes: true, irrigation: true, crew: true, people: true } };
  try { var was = JSON.parse(localStorage.getItem('ciq_map') || '{}'); if (was.mode) st.mode = was.mode; Object.assign(st.on, was.on || {}); } catch (e) {}
  var save = function () { try { localStorage.setItem('ciq_map', JSON.stringify({ mode: st.mode, on: st.on })); } catch (e) {} };

  // Color ramps
  var ramp = function (stops, v) {
    for (var i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
      var a = stops[i - 1], b = stops[i], k = (v - a[0]) / (b[0] - a[0] || 1);
      var h = function (c, j) { return parseInt(c.slice(1 + j * 2, 3 + j * 2), 16); };
      return '#' + [0, 1, 2].map(function (j) { return Math.round(h(a[1], j) + (h(b[1], j) - h(a[1], j)) * Math.max(0, Math.min(1, k))).toString(16).padStart(2, '0'); }).join('');
    }
    return stops[stops.length - 1][1];
  };
  var GOOD_BAD = [[0, '#1FA05A'], [50, '#E3C23B'], [100, '#D9452F']];
  function areaColor(a, data) {
    if (st.mode === 'kind') return a.color || KIND_COL[a.kind] || KIND_COL.other;
    if (st.mode === 'spray') return a.last_spray ? ramp([[0, '#1FA05A'], [14, '#E3C23B'], [30, '#D9452F']], a.last_spray.days) : '#666';
    if (st.mode === 'pgr') return a.pgr ? ramp(GOOD_BAD, a.pgr.pct) : '#666';
    if (st.mode === 'n') { var mx = Math.max.apply(null, data.areas.map(function (x) { return x.n_ytd; }).concat([0.1])); return ramp([[0, '#F3E9C6'], [mx / 2, '#7CC36A'], [mx, '#0E6B3A']], a.n_ytd); }
    if (st.mode === 'labor') { var ml = Math.max.apply(null, data.areas.map(function (x) { return x.cost_per_acre || 0; }).concat([1])); return a.cost_per_acre == null ? '#666' : ramp([[0, '#DCEFF9'], [ml / 2, '#5BA3D9'], [ml, '#173F8A']], a.cost_per_acre); }
  }
  function legend(data) {
    var g = function (stops, a, b) { return '<div style="height:8px;border-radius:4px;background:linear-gradient(90deg,' + stops.join(',') + ')"></div><div class="row tiny"><span class="grow">' + a + '</span><span>' + b + '</span></div>'; };
    var mo = st.on.moisture && data.moisture.length ? '<div class="tiny" style="margin-top:4px">Moisture: <i class="dot" style="background:#D9452F"></i> under 15% <i class="dot" style="background:#E8A33B"></i> 15–20 <i class="dot" style="background:#1FA05A"></i> 20–32 <i class="dot" style="background:#2F78B7"></i> wet</div>' : '';
    return legendBody(data) + mo + (st.on.slope && data.slope && document.querySelector('main')._slopeLegend ? document.querySelector('main')._slopeLegend() : '');
  }
  function legendBody(data) {
    var g = function (stops, a, b) { return '<div style="height:8px;border-radius:4px;background:linear-gradient(90deg,' + stops.join(',') + ')"></div><div class="row tiny"><span class="grow">' + a + '</span><span>' + b + '</span></div>'; };
    if (st.mode === 'kind') return Object.keys(KIND_COL).filter(function (k) { return data.areas.some(function (a) { return a.kind === k && a.geo; }); }).map(function (k) { return '<span class="pill" style="margin:2px"><i class="dot" style="background:' + KIND_COL[k] + '"></i>' + k + '</span>'; }).join('') || '<span class="tiny">Trace areas to color them</span>';
    if (st.mode === 'spray') return g(['#1FA05A', '#E3C23B', '#D9452F'], 'sprayed today', '30+ days');
    if (st.mode === 'pgr') return g(['#1FA05A', '#E3C23B', '#D9452F'], 'just applied', 'reapply now');
    if (st.mode === 'n') return g(['#F3E9C6', '#7CC36A', '#0E6B3A'], '0 lb N', 'most N this year');
    return g(['#DCEFF9', '#5BA3D9', '#173F8A'], '$0 / ac', 'highest labor $ / ac');
  }
  var moistColor = function (v) { return v < 15 ? '#D9452F' : v < 20 ? '#E8A33B' : v <= 32 ? '#1FA05A' : '#2F78B7'; };
  var yd = function (m) { return Math.round(m * 1.09361); };

  C.route('/map', function (main) {
    document.body.classList.add('mapmode');
    main.innerHTML = '<div id="cmap"></div>' +
      '<div class="mtop"><div class="mchips">' + LAYERS.map(function (l) { return '<button data-l="' + l[0] + '" class="' + (st.on[l[0]] ? 'on' : '') + '">' + t(l[1]) + '</button>'; }).join('') + '</div>' +
      '<div class="row" style="gap:6px"><select id="mode">' + MODES.map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === st.mode ? ' selected' : '') + '>Color: ' + m[1] + '</option>'; }).join('') + '</select><select id="hole"><option value="">' + t('Hole') + '…</option></select></div><div id="legend" class="mlegend"></div></div>' +
      '<div class="mside"><button id="loc" title="My location">◎</button><button id="meas" title="Measure">📏</button>' + (C.isMgr() ? '<button id="draw" title="Trace an area">✏️</button>' : '') + '<button id="drop" title="Add here">＋</button><button id="go3d" title="3D view" style="font-size:14px;font-weight:800">3D</button><button id="fit" title="Whole course">⤢</button><button id="data" title="Weather, readings, irrigation">☰</button></div>' +
      '<div id="mpanel" class="mpanel" hidden></div>';
    var init = function () {
      if (!window.L) return setTimeout(init, 150);
      Promise.all([C.api('/api/map'), C.api('/api/map/slope').catch(function () { return {}; })]).then(function (r) { r[0].slope = r[1].data; r[0].slopeJob = r[1].job; build(r[0]); }).catch(C.fail);
    };
    init();

    function build(data) {
      var m = L.map('cmap', { zoomControl: false, maxZoom: 21 });
      L.control.zoom({ position: 'bottomleft' }).addTo(m);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 19, attribution: 'Imagery © Esri, Maxar' }).addTo(m);
      var groups = {}; LAYERS.forEach(function (l) { groups[l[0]] = L.layerGroup(); });
      // Drone orthomosaic: an XYZ tile link from DroneDeploy, Pix4D, OpenDroneMap or similar, saved in Settings.
      /* lidar slope: a colored grid, and pins where water collects */
      var SLOPE = [[0, '#2BB673'], [2, '#9BD36A'], [5, '#F1D04B'], [10, '#F08A3C'], [20, '#D9452F'], [35, '#7A2E8E']];
      var slopeCol = function (v) { for (var i = SLOPE.length - 1; i >= 0; i--) if (v >= SLOPE[i][0]) return SLOPE[i][1]; return SLOPE[0][1]; };
      if (data.slope) {
        var sd = data.slope, cv = document.createElement('canvas'); cv.width = sd.nx; cv.height = sd.ny;
        var cx = cv.getContext('2d');
        for (var j = 0; j < sd.ny; j++) for (var i = 0; i < sd.nx; i++) { var v = sd.slope[j * sd.nx + i]; if (v == null) continue; cx.fillStyle = slopeCol(v); cx.fillRect(i, sd.ny - 1 - j, 1, 1); }
        L.imageOverlay(cv.toDataURL(), sd.bounds, { opacity: .55, className: 'slopeimg' }).addTo(groups.slope);
        sd.low.forEach(function (p) {
          L.circleMarker([p.lat, p.lng], { radius: 5 + Math.min(6, p.depth_cm / 10), color: '#fff', weight: 1.5, fillColor: '#2F78B7', fillOpacity: .85 })
            .bindPopup('<b>Low spot</b><br>About ' + p.depth_cm + ' cm below the ground around it. Water may sit here after rain.').addTo(groups.low);
        });
      }
      main._slopeLegend = function () { return '<div style="margin-top:4px" class="tiny">Slope: ' + SLOPE.map(function (x, k) { return '<i class="dot" style="background:' + x[1] + '"></i> ' + x[0] + (k === SLOPE.length - 1 ? '%+' : '') + ' '; }).join('') + '</div>'; };
      if (data.drone) L.tileLayer(data.drone.url, { maxZoom: 23, maxNativeZoom: 22, opacity: data.drone.opacity, attribution: 'Drone imagery' + (data.drone.date ? ' ' + data.drone.date : '') }).addTo(groups.drone);
      else if ($('[data-l=drone]')) $('[data-l=drone]').style.display = 'none';
      if ($('#go3d')) $('#go3d').onclick = function () { C.go('/map3d'); };
      var traced = data.areas.filter(function (a) { return a.geo; });
      if (data.bounds) m.fitBounds(data.bounds); else if (traced.length) m.fitBounds(L.latLngBounds([].concat.apply([], traced.map(function (a) { return [].concat.apply([], a.geo.map(function (p) { return p.map(function (x) { return [x[1], x[0]]; }); })); })))); else m.setView(data.center, 16);
      var fitAll = function () { if (data.bounds) m.fitBounds(data.bounds); else m.setView(data.center, 16); };

      /* areas */
      var drawAreas = function () {
        groups.areas.clearLayers();
        traced.forEach(function (a) {
          var col = areaColor(a, data);
          a.geo.forEach(function (p) {
            L.polygon(p.map(function (x) { return [x[1], x[0]]; }), { color: '#fff', weight: 1.5, fillColor: col, fillOpacity: st.mode === 'kind' ? 0.38 : 0.6 })
              .addTo(groups.areas).on('click', function (e) { L.DomEvent.stop(e); if (!tool) areaPanel(a); });
          });
        });
        $('#legend').innerHTML = legend(data);
      };
      drawAreas();

      /* holes */
      var hs = $('#hole');
      data.holes.forEach(function (h) {
        if (h.green_lat == null) return;
        hs.insertAdjacentHTML('beforeend', '<option value="' + h.number + '">' + t('Hole') + ' ' + h.number + '</option>');
        L.marker([h.green_lat, h.green_lng], { icon: L.divIcon({ className: 'hflag', html: '<b>' + h.number + '</b>', iconSize: [26, 26] }) }).addTo(groups.holes)
          .on('click', function () { holePanel(h); });
        if (h.tee_lat != null) L.circleMarker([h.tee_lat, h.tee_lng], { radius: 5, color: '#fff', weight: 2, fillColor: '#1E4D36', fillOpacity: 1 }).bindTooltip('Tee ' + h.number).addTo(groups.holes);
      });
      if (hs.options.length === 1) hs.innerHTML = '<option value="">Set green GPS in Areas and holes</option>';
      hs.onchange = function () { var h = data.holes.find(function (x) { return x.number === +hs.value; }); if (h) { m.setView([h.green_lat, h.green_lng], 19); holePanel(h); } };

      /* moisture: value bubbles up close, colored dots when zoomed out */
      var drawMoist = function () {
        groups.moisture.clearLayers();
        var close = m.getZoom() >= 18;
        data.moisture.forEach(function (r) {
          var mk = close ? L.marker([r.lat, r.lng], { icon: L.divIcon({ className: 'mbub', html: '<span style="background:' + moistColor(r.value) + '">' + C.num(r.value, 1) + '%</span>', iconSize: [52, 22] }) })
            : L.circleMarker([r.lat, r.lng], { radius: 7, color: '#fff', weight: 2, fillColor: moistColor(r.value), fillOpacity: 1 });
          mk.bindPopup('<b>' + esc(r.spot || 'Moisture') + '</b><br>' + r.value + '% VWC<br><span class="tiny">' + esc(r.by) + ' · ' + esc(r.day) + '</span>').addTo(groups.moisture);
        });
      };
      drawMoist(); m.on('zoomend', drawMoist);
      /* notes */
      var NC = { disease: '#8A3FB0', insect: '#B8322A', weed: '#C27B12', wet: '#2F78B7', dry: '#B08A3E', irrigation: '#1C5F9E', damage: '#555', note: '#2E7D4F' };
      data.notes.forEach(function (n) {
        L.marker([n.lat, n.lng], { icon: L.divIcon({ className: 'npin', html: '<i style="background:' + (NC[n.kind] || '#2E7D4F') + '"></i>', iconSize: [22, 22] }) }).addTo(groups.notes)
          .on('click', function () { panel('<h3>' + esc(n.title) + '</h3><p class="small muted">' + esc(n.kind) + (n.hole ? ' · hole ' + esc(n.hole) : '') + ' · ' + esc(n.by) + ' · ' + esc(C.when(n.at)) + '</p>' + (n.has_photo ? '<img class="photo-prev" src="' + C.printUrl('/api/notes/' + n.id + '/photo') + '">' : '') + '<a class="btn sm ghost" href="#/course/map">All notes</a>'); });
      });
      /* irrigation */
      data.irrigation.forEach(function (x) {
        L.marker([x.lat, x.lng], { icon: L.divIcon({ className: 'npin', html: '<i style="background:#1C5F9E;border-radius:4px">💧</i>', iconSize: [22, 22] }) }).addTo(groups.irrigation)
          .on('click', function () { panel('<h3>💧 ' + esc(x.title) + '</h3><p class="small muted">' + esc([x.hole && 'Hole ' + x.hole, x.head && 'Head ' + x.head, x.by, x.day].filter(Boolean).join(' · ')) + '</p><a class="btn sm ghost" href="#/course/irrigation">Irrigation log</a>'); });
      });
      /* crew */
      var seen = {};
      data.crew.forEach(function (c) {
        if (seen[c.name]) return; seen[c.name] = 1;
        var ini = (c.name || '?').split(' ').map(function (w) { return w[0]; }).join('').slice(0, 2);
        L.marker([c.lat, c.lng], { icon: L.divIcon({ className: 'cpin', html: '<span style="background:' + esc(c.color || '#1E4D36') + '">' + esc(ini) + '</span>', iconSize: [32, 32] }) }).addTo(groups.crew)
          .bindPopup('<b>' + esc(c.name) + '</b><br>' + esc(c.task || '') + (c.tag ? ' · ' + esc(c.tag) : '') + '<br><span class="tiny">' + (c.status === 'working' ? 'working since ' : 'started ') + C.clock(c.started_at) + '</span>');
      });
      /* where people are: the Dawn Plan keeps spray drift away from these */
      (data.places || []).forEach(function (p) {
        L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'npin', html: '<i style="background:#B8963E;border-radius:4px"></i>', iconSize: [22, 22] }) }).addTo(groups.people)
          .on('click', function () { var q = panel('<h3>' + esc(p.name) + '</h3><p class="small muted">People place. The Dawn Plan holds sprays that would blow this way.</p>' + (C.isMgr() ? '<button class="btn sm ghost" id="pr">Remove</button>' : ''));
            if ($('#pr', q)) $('#pr', q).onclick = function () { C.api('/api/places/' + p.id, { method: 'DELETE' }).then(function () { C.render(); }).catch(C.fail); }; });
      });
      LAYERS.forEach(function (l) { if (st.on[l[0]]) groups[l[0]].addTo(m); });
      $$('[data-l]').forEach(function (b) {
        b.onclick = function () { var k = b.dataset.l; st.on[k] = !st.on[k]; b.classList.toggle('on', st.on[k]); st.on[k] ? groups[k].addTo(m) : m.removeLayer(groups[k]); save(); $('#legend').innerHTML = legend(data);
          if (k === 'slope' && st.on.slope && !data.slope) slopePanel(); };
      });
      $('#mode').onchange = function () { st.mode = this.value; save(); if (!st.on.areas) { st.on.areas = true; groups.areas.addTo(m); $('[data-l=areas]').classList.add('on'); } drawAreas(); };
      var importOsm = function () {
        var p = panel('<h3>Importing the course…</h3><p class="small">Pulling greens, tees, fairways, bunkers, water and holes from OpenStreetMap and measuring every acre.</p>');
        C.api('/api/map/import-osm', { body: {} }).then(function (r) {
          C.bust('areas', 'holes');
          var lines = Object.keys(r.areas).map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="n">' + (r.areas[k].shapes || '—') + '</td><td class="n"><b>' + C.num(r.areas[k].acres, 2) + '</b></td></tr>'; }).join('');
          panel('<h3>✓ Course imported</h3><p class="small">' + r.holes + ' holes with pins, tees, par and green size' + (r.course_acres ? ' · ' + r.course_acres + ' acres inside the course line' : '') + '.</p><table class="t"><tr><th>Area</th><th class="n">Shapes</th><th class="n">Acres</th></tr>' + lines + '</table><p class="tiny muted">Check a few against what you know and adjust any shape with ✏️.</p><button class="btn sm" id="ok">Show me</button>');
          $('#ok').onclick = function () { C.render(); };
        }).catch(function (e) { panel('<h3>Import did not work</h3><p class="small">' + esc(e.message) + '</p>'); });
      };
      if (!traced.length && C.isMgr()) {
        panel('<h3>Put the course on the map</h3><p class="small"><b>Fastest:</b> import the greens, tees, fairways, bunkers, water and all the holes already traced for this course in OpenStreetMap. Acres, hole pins, par and green sizes fill in on their own.</p><div class="btns"><button class="btn" id="imp">Import course</button></div><p class="small" style="margin-top:10px">Or tap ✏️ and trace areas yourself on the satellite photo.</p>');
        $('#imp').onclick = importOsm;
      }
      main._importOsm = importOsm;

      /* panels */
      function panel(html) { var p = $('#mpanel'); p.hidden = false; p.innerHTML = '<button class="mx">×</button>' + html; $('.mx', p).onclick = function () { p.hidden = true; }; return p; }
      function areaPanel(a) {
        var p = panel('<h3>' + esc(a.name) + '</h3><div class="small muted">' + esc([a.grass, a.hoc && 'HOC ' + a.hoc].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="kpis" style="margin:10px 0"><div class="kpi"><b>' + C.num(a.acres, 2) + '</b><span>acres' + (a.measured != null && Math.abs(a.measured - a.acres) > 0.01 ? ' · map says ' + C.num(a.measured, 2) : a.measured != null ? ' · measured' : '') + '</span></div>' +
          '<div class="kpi"><b>' + C.num(a.n_ytd, 2) + '</b><span>lb N / 1,000 this year</span></div><div class="kpi"><b>' + (a.cost_per_acre != null ? C.money(a.cost_per_acre) : '—') + '</b><span>labor $ / acre YTD</span></div></div>' +
          (function () { var sa = data.slope && data.slope.areas.find(function (x) { return x.id === a.id; }); return sa ? '<p class="small"><b>Slope:</b> average ' + sa.avg + '%, steepest ' + sa.max + '%' + (sa.steep_pct ? ', ' + sa.steep_pct + '% of it 15% or steeper (mow with care)' : '') + '</p>' : ''; })() +
          '<p class="small"><b>Last spray:</b> ' + (a.last_spray ? esc(a.last_spray.products) + ' · ' + a.last_spray.days + ' days ago' : 'none logged') + '<br><b>Next:</b> ' + (a.next_spray ? esc(a.next_spray.title || 'planned') + ' · ' + esc(C.dayName(a.next_spray.day)) : 'nothing planned') + '</p>' +
          (a.pgr ? '<div class="small"><b>PGR</b> ' + esc(a.pgr.product) + ': ' + a.pgr.gdd + ' / ' + a.pgr.target + ' GDD</div><div class="bar ' + (a.pgr.pct >= 100 ? 'r' : a.pgr.pct >= 80 ? 'a' : '') + '"><i style="width:' + a.pgr.pct + '%"></i></div>' : '') +
          '<div class="btns" style="margin-top:10px">' + (C.isMgr() ? '<a class="btn sm" href="#/spray/new?area=' + a.id + '">Plan a spray here</a><button class="btn sm ghost" id="tr">✏️ Edit shape</button>' : '') + (a.last_spray ? '<a class="btn sm ghost" href="#/spray/' + a.last_spray.id + '">Last spray</a>' : '') + '</div>');
        if ($('#tr', p)) $('#tr', p).onclick = function () { startDraw(a); };
      }
      function slopePanel() {
        var j = data.slopeJob || {};
        var p = panel('<h3>Lidar slope map</h3><p class="small">Ground shape from USGS lidar (about 1 meter detail): slope across the course, low spots where water sits, and every green measured for slope and how much of it can take a hole.</p>' +
          (j.running ? '<p class="small"><b>Building…</b> ' + j.done + ' of ' + j.total + ' points</p>' : (C.isMgr() ? '<button class="btn" id="bs">Build the slope map</button><p class="tiny muted">Takes about a minute or two.</p>' : '<p class="small muted">Ask the superintendent to build it.</p>')));
        if ($('#bs', p)) $('#bs', p).onclick = function () {
          C.api('/api/map/slope/build', { body: {} }).then(function () {
            var poll = setInterval(function () {
              C.api('/api/map/slope').then(function (r) {
                if (!$('#mpanel') || $('#mpanel').hidden) return clearInterval(poll);
                if (r.job.running) $('#mpanel').innerHTML = '<h3>Building the slope map…</h3><div class="bar"><i style="width:' + Math.round(100 * r.job.done / Math.max(1, r.job.total)) + '%;animation:none"></i></div><p class="small">' + r.job.done + ' of ' + r.job.total + ' lidar points</p>';
                else { clearInterval(poll); if (r.job.error) panel('<h3>Slope map failed</h3><p class="small">' + esc(r.job.error) + '</p>'); else { st.on.slope = true; save(); C.render(); } }
              });
            }, 2500);
          }).catch(C.fail);
        };
      }
      var greenSlope = function (n) { return data.slope && data.slope.greens.find(function (g) { return g.hole === n; }); };
      function holePanel(h) {
        var mo = data.moisture.filter(function (r) { return Math.abs(r.lat - h.green_lat) < 0.0002 && Math.abs(r.lng - h.green_lng) < 0.0002; })[0];
        var sp = data.speed.filter(function (r) { var mm = /(\d{1,2})/.exec(r.spot || ''); return mm && +mm[1] === h.number; })[0];
        var dist = h.tee_lat != null ? yd(L.latLng(h.tee_lat, h.tee_lng).distanceTo([h.green_lat, h.green_lng])) : null;
        panel('<h3>' + t('Hole') + ' ' + h.number + ' · par ' + h.par + '</h3><div class="kpis" style="margin:8px 0"><div class="kpi"><b>' + (h.yards || dist || '—') + '</b><span>yards' + (dist && !h.yards ? ' (tee to green on the map)' : '') + '</span></div>' +
          (function () { var g = greenSlope(h.number); return g ? '<div class="kpi"><b>' + g.pinnable_pct + '%</b><span>of green under 3% slope (pinnable)</span></div><div class="kpi"><b>' + g.avg + '%</b><span>avg slope · max ' + g.max + '% · ' + (g.relief_in != null ? g.relief_in + '" fall' : '') + '</span></div>' : ''; })() +
          '<div class="kpi"><b>' + (mo ? C.num(mo.value, 1) + '%' : '—') + '</b><span>green moisture</span></div><div class="kpi"><b>' + (sp ? sp.value : '—') + '</b><span>green speed</span></div>' + (h.green_sqft ? '<div class="kpi"><b>' + C.num(h.green_sqft, 0) + '</b><span>green ft²</span></div>' : '') + '</div>' + (h.notes ? '<p class="small">' + esc(h.notes) + '</p>' : ''));
      }

      /* my location: blue dot, accuracy ring, yards to the nearest green */
      var me = null, ring = null, watch = null, follow = false;
      $('#loc').onclick = function () {
        if (watch != null) { follow = !follow; $('#loc').classList.toggle('on', follow); if (me && follow) m.setView(me.getLatLng(), Math.max(m.getZoom(), 18)); return; }
        if (!navigator.geolocation) return C.toast('Location is not available', true);
        follow = true; $('#loc').classList.add('on');
        watch = navigator.geolocation.watchPosition(function (p) {
          var ll = [p.coords.latitude, p.coords.longitude];
          if (!me) { me = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).addTo(m); ring = L.circle(ll, { radius: p.coords.accuracy, color: '#1A73E8', weight: 1, fillOpacity: .1 }).addTo(m); }
          me.setLatLng(ll); ring.setLatLng(ll).setRadius(p.coords.accuracy);
          if (follow) m.setView(ll, Math.max(m.getZoom(), 18));
          var near = null; data.holes.forEach(function (h) { if (h.green_lat == null) return; var d = L.latLng(ll).distanceTo([h.green_lat, h.green_lng]); if (!near || d < near.d) near = { h: h, d: d }; });
          if (near) me.bindTooltip(near.h.number + ' green · ' + yd(near.d) + ' yd', { permanent: true, direction: 'top', offset: [0, -8], className: 'metip' });
        }, function (e) { C.toast(e.message, true); }, { enableHighAccuracy: true, maximumAge: 2000 });
      };
      main._cleanup = function () { if (watch != null) navigator.geolocation.clearWatch(watch); };

      /* tools: measure and trace share one click handler */
      var tool = null, pts = [], line = null, shape = null, label = null, shapes = [], target = null, drawn = null;
      var reset = function () { pts = []; [line, shape, label].forEach(function (x) { if (x) m.removeLayer(x); }); line = shape = label = null; };
      var stopTool = function () { reset(); if (drawn) m.removeLayer(drawn); drawn = null; tool = null; shapes = []; target = null; $('#cmap').classList.remove('xhair'); $$('.mside button').forEach(function (b) { b.classList.remove('on'); }); $('#mpanel').hidden = true; };
      var ringM2 = function (p) { // planar approximation is fine at golf course scale
        if (p.length < 3) return 0; var lat0 = p[0].lat * Math.PI / 180, R = 6378137, s = 0;
        var xy = p.map(function (q) { return [q.lng * Math.PI / 180 * R * Math.cos(lat0), q.lat * Math.PI / 180 * R]; });
        for (var i = 0; i < xy.length; i++) { var a = xy[i], b = xy[(i + 1) % xy.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s / 2);
      };
      var redraw = function () {
        [line, shape, label].forEach(function (x) { if (x) m.removeLayer(x); });
        if (!pts.length) return;
        line = L.polyline(pts, { color: '#FFD54A', weight: 3, dashArray: '6 6' }).addTo(m);
        var len = 0; for (var i = 1; i < pts.length; i++) len += pts[i - 1].distanceTo(pts[i]);
        var area = ringM2(pts);
        if (pts.length >= 3) shape = L.polygon(pts, { color: '#FFD54A', weight: 2, fillOpacity: .25 }).addTo(m);
        var txt = tool === 'measure' ? yd(len) + ' yd · ' + Math.round(len * 3.28084) + ' ft' + (area ? '<br>' + C.num(area * 10.7639, 0) + ' ft² · ' + C.num(area / 4046.86, 3) + ' ac' : '') : C.num(area * 10.7639, 0) + ' ft² · ' + C.num(area / 4046.86, 3) + ' ac';
        label = L.marker(pts[pts.length - 1], { icon: L.divIcon({ className: 'mlabel', html: '<span>' + txt + '</span>', iconSize: [10, 10] }) }).addTo(m);
        if (tool === 'draw') toolPanel();
      };
      m.on('click', function (e) {
        if (tool === 'measure' || tool === 'draw') { pts.push(e.latlng); redraw(); return; }
        if (tool === 'drop') { tool = null; $('#cmap').classList.remove('xhair'); $('#drop').classList.remove('on'); dropMenu(e.latlng); }
      });
      $('#meas').onclick = function () {
        if (tool === 'measure') return stopTool();
        stopTool(); tool = 'measure'; $('#meas').classList.add('on'); $('#cmap').classList.add('xhair');
        var p = panel('<h3>📏 Measure</h3><p class="small">Tap points on the map. Distance shows in yards and feet; three or more points also show the area.</p><div class="btns"><button class="btn sm ghost" id="mu">Undo</button><button class="btn sm ghost" id="mc">Clear</button><button class="btn sm" id="md">Done</button></div>');
        $('#mu', p).onclick = function () { pts.pop(); redraw(); }; $('#mc', p).onclick = function () { reset(); }; $('#md', p).onclick = stopTool;
      };
      $('#drop').onclick = function () {
        if (tool === 'drop') return stopTool();
        stopTool(); tool = 'drop'; $('#drop').classList.add('on'); $('#cmap').classList.add('xhair');
        panel('<h3>＋ Add to the map</h3><p class="small">Tap the spot, or add it where you are standing.</p><button class="btn sm" id="here">Where I am</button>');
        $('#here').onclick = function () { navigator.geolocation.getCurrentPosition(function (p) { stopTool(); dropMenu(L.latLng(p.coords.latitude, p.coords.longitude)); }, function (e) { C.toast(e.message, true); }, { enableHighAccuracy: true }); };
      };
      function dropMenu(ll) {
        var pin = L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#FFD54A', fillOpacity: 1 }).addTo(m);
        var p = panel('<h3>Add here</h3><div class="grid2"><button class="btn" id="dn">' + t('New note') + '</button><button class="btn blue" id="di">💧 ' + t('Irrigation problem') + '</button><button class="btn ghost" id="dm">Moisture reading</button>' + (C.isMgr() ? '<button class="btn ghost" id="dg">Set as a green pin</button><button class="btn ghost" id="dpp">People place</button>' : '') + '</div>');
        var done = function () { m.removeLayer(pin); p.hidden = true; C.render(); };
        $('#dn', p).onclick = function () { C.noteSheet({ lat: ll.lat, lng: ll.lng, noAuto: true }, done); };
        $('#di', p).onclick = function () {
          C.sheet(t('Irrigation problem'), '<div class="grid2"><label class="f"><span>' + t('Hole') + '</span><input name="hole"></label><label class="f"><span>' + t('Head') + '</span><input name="head"></label></div><label class="f"><span>' + t('What is wrong?') + '</span><input name="title"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
            $('#sv', r).onclick = function () { C.api('/api/irrigation', { body: Object.assign(C.formData(r), { kind: 'repair', lat: ll.lat, lng: ll.lng }) }).then(function () { close(); done(); }).catch(C.fail); };
          });
        };
        $('#dm', p).onclick = function () {
          C.sheet('Moisture reading', '<label class="f"><span>' + t('Spot') + '</span><input name="spot" placeholder="Green 7, front"></label><label class="f"><span>% VWC</span><input type="number" step="0.1" name="value" inputmode="decimal"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
            $('#sv', r).onclick = function () { var b = C.formData(r); C.api('/api/readings', { body: [{ kind: 'moisture', spot: b.spot, value: b.value, lat: ll.lat, lng: ll.lng }] }).then(function () { close(); done(); }).catch(C.fail); };
          });
        };
        if ($('#dpp', p)) $('#dpp', p).onclick = function () {
          var nm = prompt('What is here? For example: pool, patio, tennis courts, homes on the lake'); if (!nm) return;
          C.api('/api/places', { body: { name: nm, lat: ll.lat, lng: ll.lng } }).then(done).catch(C.fail);
        };
        if ($('#dg', p)) $('#dg', p).onclick = function () {
          var n = prompt('Which hole is this green?'); if (!n) return;
          var h = data.holes.find(function (x) { return x.number === +n; }) || { number: +n, par: 4 };
          C.api('/api/holes/' + (+n), { method: 'PUT', body: Object.assign({}, h, { green_lat: ll.lat, green_lng: ll.lng }) }).then(done).catch(C.fail);
        };
      }

      /* trace an area: every shape tapped out is added to that area */
      function startDraw(a) {
        stopTool(); tool = 'draw'; target = a || null; $('#draw') && $('#draw').classList.add('on'); $('#cmap').classList.add('xhair');
        shapes = target && target.geo ? target.geo.map(function (p) { return p.map(function (x) { return L.latLng(x[1], x[0]); }); }) : [];
        showDrawn(); toolPanel();
      }
      function showDrawn() {
        if (drawn) m.removeLayer(drawn);
        drawn = L.layerGroup(shapes.map(function (s, i) {
          return L.polygon(s, { color: '#FFD54A', weight: 2, fillColor: '#FFD54A', fillOpacity: .3 }).bindTooltip('Shape ' + (i + 1));
        })).addTo(m);
      }
      function toolPanel() {
        var total = shapes.reduce(function (s, p) { return s + ringM2(p); }, 0) + (pts.length >= 3 ? ringM2(pts) : 0);
        var p = panel('<h3>✏️ Trace an area</h3><select id="ta">' + C.opts(data.areas, target && target.id, function (a) { return a.name + (a.geo ? ' (' + a.geo.length + ' shapes)' : ''); }, null, 'Pick the area you are tracing') + '</select>' +
          '<p class="small" style="margin:8px 0">Tap around the edge. <b>Close shape</b> finishes one (one green, one bunker) and starts the next. ' + shapes.length + ' shape(s) so far, <b>' + C.num(total * 10.7639, 0) + ' ft² · ' + C.num(total / 4046.86, 3) + ' ac</b>.</p>' +
          '<div class="btns"><button class="btn sm ghost" id="du">Undo point</button><button class="btn sm ghost" id="dc"' + (pts.length < 3 ? ' disabled' : '') + '>Close shape</button><button class="btn sm ghost" id="dx">Remove last shape</button><button class="btn sm" id="ds">Save and set acres</button><button class="btn sm ghost" id="dq">Cancel</button></div>');
        $('#ta', p).onchange = function () { var a = data.areas.find(function (x) { return String(x.id) === this.value; }, this); reset(); target = a; shapes = a && a.geo ? a.geo.map(function (q) { return q.map(function (x) { return L.latLng(x[1], x[0]); }); }) : []; showDrawn(); toolPanel(); if (shapes.length) m.fitBounds(drawn.getLayers()[0].getBounds().pad(2)); };
        $('#du', p).onclick = function () { pts.pop(); redraw(); toolPanel(); };
        $('#dc', p).onclick = function () { if (pts.length >= 3) { shapes.push(pts.slice()); reset(); showDrawn(); toolPanel(); } };
        $('#dx', p).onclick = function () { shapes.pop(); showDrawn(); toolPanel(); };
        $('#dq', p).onclick = stopTool;
        $('#ds', p).onclick = function () {
          if (!target) return C.toast('Pick the area first', true);
          if (pts.length >= 3) { shapes.push(pts.slice()); reset(); }
          C.api('/api/areas/' + target.id + '/geo', { method: 'PUT', body: { polygons: shapes.map(function (s) { return s.map(function (q) { return [q.lng, q.lat]; }); }) } })
            .then(function (j) { C.bust('areas'); C.toast(target.name + ': ' + C.num(j.acres, 2) + ' acres'); stopTool(); C.render(); }).catch(C.fail);
        };
      }
      if ($('#draw')) $('#draw').onclick = function () { tool === 'draw' ? stopTool() : startDraw(null); };
      $('#fit').onclick = fitAll;
      if (C.isMgr()) {
        $('#legend').insertAdjacentHTML('afterend', '<button class="mlink" id="sv">Save this view as the course view</button>');
        $('#sv').onclick = function () {
          var b = m.getBounds(), bb = [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]];
          C.api('/api/map/view', { method: 'PUT', body: { bounds: bb } }).then(function () { data.bounds = bb; C.toast('Course view saved for everyone'); }).catch(C.fail);
        };
      }
      $('#data').onclick = function () { C.go('/course/weather'); };
    }
  }, 'map');

  // Leaving the map puts the normal page layout back.
  window.addEventListener('hashchange', function () {
    if (!/^#\/map/.test(location.hash)) { document.body.classList.remove('mapmode'); var mm = document.querySelector('main'); if (mm && mm._cleanup) { mm._cleanup(); mm._cleanup = null; } }
  });
})(CIQ);
