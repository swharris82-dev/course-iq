/* Admin: reports and budget, crew roster, areas and holes, logins, settings and integrations. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;

  /* reports */
  C.route('/reports', function (main) {
    var month = C.today().slice(0, 7), year = +C.today().slice(0, 4);
    Promise.all([C.api('/api/reports/monthly?month=' + month), C.api('/api/budget?year=' + year)]).then(function (r) {
      var m = r[0], B = r[1];
      var tot = B.lines.reduce(function (s, l) { return s + l.budget; }, 0), act = B.lines.reduce(function (s, l) { return s + l.actual; }, 0);
      main.innerHTML = '<h1 class="pg">' + t('Reports') + '</h1>' +
        '<div class="card"><h3>Printable reports</h3><div class="row" style="margin:8px 0"><input type="month" id="mo" value="' + month + '" style="max-width:200px"><a class="btn sm" id="pm" target="_blank">Monthly report</a></div>' +
        '<div class="row"><input type="date" id="f" value="' + year + '-01-01" style="max-width:170px"><input type="date" id="to" value="' + C.today() + '" style="max-width:170px"><a class="btn sm ghost" id="ps" target="_blank">Application records</a></div>' +
        '<p class="tiny muted">Reports carry the club crest and print or save to PDF. The application record has what a state inspection asks for: applicator and license, site, target, product, EPA number, rate, amount and weather.</p></div>' +
        '<h2 class="sec">This month so far</h2><div class="kpis"><div class="kpi"><b>' + C.num(m.labor.total.hours, 0) + '</b><span>labor hours</span></div><div class="kpi"><b>' + C.money(m.labor.total.cost) + '</b><span>labor cost</span></div>' +
        '<div class="kpi"><b>' + m.applications.length + '</b><span>applications · ' + C.money(m.spray_cost) + '</span></div><div class="kpi"><b>' + m.repairs.length + '</b><span>repairs logged</span></div></div>' +
        '<h2 class="sec">Budget ' + year + '<a href="#" id="eb" class="small" style="margin-left:8px;text-transform:none;letter-spacing:0">edit</a></h2><div class="card">' +
        (tot ? '<div class="row small" style="margin-bottom:6px"><b class="grow">Total</b><span>' + C.money(act) + ' of ' + C.money(tot) + '</span></div>' : '<p class="small muted">No budget entered yet. Tap edit to enter the year\'s numbers; actuals fill in from labor, spray and fleet records.</p>') +
        B.lines.map(function (l) {
          var pct = l.budget ? Math.round(100 * l.actual / l.budget) : 0, over = l.budget && l.actual > l.pace * 1.05;
          return '<div style="margin:10px 0"><div class="row small"><b class="grow">' + esc(l.name) + '</b><span>' + C.money(l.actual) + (l.budget ? ' / ' + C.money(l.budget) : '') + '</span></div>' +
            (l.budget ? '<div class="bar ' + (over ? 'r' : pct > 85 ? 'a' : '') + '"><i style="width:' + Math.min(100, pct) + '%"></i></div><div class="tiny muted">' + pct + '% used · on pace for ' + C.money(l.pace) + ' by now' + (over ? ' · <b style="color:#9A2A23">ahead of pace</b>' : '') + '</div>' : '') + '</div>';
        }).join('') + '</div>' +
        '<div class="btns"><a class="btn ghost" href="#/crew/labor">Labor detail</a><a class="btn ghost" href="#/spray">Spray and nutrients</a><a class="btn ghost" href="#/fleet">Fleet</a></div>';
      var links = function () { $('#pm').href = C.printUrl('/print/monthly?month=' + $('#mo').value); $('#ps').href = C.printUrl('/print/spray-log?from=' + $('#f').value + '&to=' + $('#to').value); };
      ['mo', 'f', 'to'].forEach(function (id) { $('#' + id).onchange = links; }); links();
      $('#eb').onclick = function (e) {
        e.preventDefault();
        C.sheet('Budget ' + year, B.lines.map(function (l) { return '<label class="f"><span>' + esc(l.name) + '</span><input type="number" data-c="' + l.category + '" value="' + (l.budget || '') + '"></label>'; }).join('') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
          $('#sv', r).onclick = function () { C.api('/api/budget', { method: 'PUT', body: { year: year, lines: $$('[data-c]', r).map(function (i) { return { category: i.dataset.c, amount: +i.value || 0 }; }) } }).then(function () { close(); C.render(); }).catch(C.fail); };
        });
      };
    }).catch(C.fail);
  }, 'home');

  /* crew roster */
  C.route('/staff', function (main) {
    var draw = function () {
      C.load(['staff'], true).then(function (c) {
        main.innerHTML = '<h1 class="pg">Crew roster<span class="sp"></span><button class="btn sm" id="add">+ Person</button></h1><div class="card list">' + (c.staff.map(function (s) {
          var exp = s.license_exp && s.license_exp <= C.shift(C.today(), 60);
          return '<div class="item" data-id="' + s.id + '"' + (s.active ? '' : ' style="opacity:.5"') + '><div class="grow"><div class="t">' + esc(s.name) + (s.lang === 'es' ? ' <span class="pill">ES</span>' : '') + (s.license_no ? ' <span class="pill ' + (exp ? 'r' : 'g') + '">Applicator</span>' : '') + '</div><div class="s">' + esc(s.position) + ' · ' + C.money(s.wage) + '/hr' + (s.pin ? ' · PIN set' : ' · no PIN') + (exp ? ' · license expires ' + esc(s.license_exp) : '') + '</div></div>›</div>';
        }).join('') || '<div class="empty small">Add your crew.</div>') + '</div>';
        $('#add').onclick = function () { edit(); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { edit(c.staff.find(function (s) { return s.id === +el.dataset.id; })); }; });
      }).catch(C.fail);
    };
    var edit = function (s) {
      s = s || { position: 'Crew', lang: 'en', active: 1 };
      var f = function (k, label, type) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="' + type + '" step="any"' : '') + ' value="' + esc(s[k] == null ? '' : s[k]) + '"></label>'; };
      C.sheet(s.id ? s.name : 'New crew member', f('name', 'Name') + '<div class="grid2">' + f('position', 'Position') + f('wage', 'Hourly wage $', 'number') + '</div>' +
        '<div class="grid2"><label class="f"><span>' + t('Language') + '</span><select name="lang"><option value="en">English</option><option value="es"' + (s.lang === 'es' ? ' selected' : '') + '>Español</option></select></label>' + f('phone', 'Phone', 'tel') + '</div>' +
        '<div class="grid2">' + f('license_no', 'Applicator license #') + f('license_exp', 'License expires', 'date') + '</div>' +
        '<div class="grid2">' + f('pin', 'Kiosk PIN (4 digits)') + f('sort', 'Order on lists', 'number') + '</div>' +
        (s.id ? '<label class="chk"><input type="checkbox" name="active"' + (s.active ? ' checked' : '') + '> Active</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        $('#sv', r).onclick = function () { (s.id ? C.api('/api/staff/' + s.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/staff', { body: C.formData(r) })).then(function () { close(); draw(); }).catch(C.fail); };
      });
    };
    draw();
  }, 'home');

  /* areas and holes */
  var KINDS = ['greens', 'tees', 'fairways', 'rough', 'bunkers', 'practice', 'grounds', 'tennis', 'other'];
  C.route('/areas', function (main) {
    var draw = function () {
      C.load(['areas', 'holes'], true).then(function (c) {
        var total = c.areas.reduce(function (s, a) { return s + a.acres; }, 0);
        main.innerHTML = '<h1 class="pg">Areas and holes<span class="sp"></span><button class="btn sm" id="add">+ Area</button></h1>' +
          '<div class="infobox">Acres drive spray amounts, nutrient math and cost per acre. Measure them once (GPS walk, the course map or the architect\'s plans) and enter them here.</div>' +
          '<div class="card list">' + c.areas.map(function (a) { return '<div class="item" data-id="' + a.id + '"><div class="grow"><div class="t">' + esc(a.name) + '</div><div class="s">' + esc(a.kind) + (a.grass ? ' · ' + esc(a.grass) : '') + (a.hoc ? ' · HOC ' + esc(a.hoc) : '') + '</div></div><b>' + C.num(a.acres, 2) + ' ac</b></div>'; }).join('') +
          '<div class="item"><div class="grow t">Total</div><b>' + C.num(total, 1) + ' ac</b></div></div>' +
          '<h2 class="sec">Holes</h2><div class="card scroll"><table class="t"><tr><th>#</th><th>Par</th><th class="n">Yards</th><th class="n">Green ft²</th><th>Green GPS</th></tr>' + c.holes.map(function (h) {
            return '<tr data-h="' + h.number + '" style="cursor:pointer"><td><b>' + h.number + '</b></td><td>' + h.par + '</td><td class="n">' + (h.yards || '') + '</td><td class="n">' + (h.green_sqft ? C.num(h.green_sqft, 0) : '') + '</td><td class="small">' + (h.green_lat != null ? '📍' : '<span class="muted">tap to set</span>') + '</td></tr>';
          }).join('') + '</table></div>';
        $('#add').onclick = function () { edit(); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { edit(c.areas.find(function (a) { return a.id === +el.dataset.id; })); }; });
        $$('[data-h]', main).forEach(function (el) { el.onclick = function () { hole(c.holes.find(function (h) { return h.number === +el.dataset.h; })); }; });
      }).catch(C.fail);
    };
    var edit = function (a) {
      a = a || { kind: 'other' };
      C.sheet(a.id ? a.name : 'New area', '<label class="f"><span>' + t('Name') + '</span><input name="name" value="' + esc(a.name || '') + '"></label><div class="grid2"><label class="f"><span>Type</span><select name="kind">' + KINDS.map(function (k) { return '<option' + (k === a.kind ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>' +
        '<label class="f"><span>Acres</span><input type="number" step="0.01" name="acres" value="' + (a.acres || '') + '"></label></div><div class="grid2"><label class="f"><span>Grass</span><input name="grass" value="' + esc(a.grass || '') + '" placeholder="Champion bermuda, bentgrass, zoysia"></label><label class="f"><span>Height of cut</span><input name="hoc" value="' + esc(a.hoc || '') + '"></label></div>' +
        (a.id ? '<label class="chk"><input type="checkbox" name="active" checked> Active</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        $('#sv', r).onclick = function () { (a.id ? C.api('/api/areas/' + a.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/areas', { body: C.formData(r) })).then(function () { close(); C.bust('areas'); C.api('/api/settings', { method: 'PUT', body: { areas_estimated: '0' } }).catch(function () {}); draw(); }).catch(C.fail); };
      });
    };
    var hole = function (h) {
      C.sheet('Hole ' + h.number, '<div class="grid3"><label class="f"><span>Par</span><input type="number" name="par" value="' + h.par + '"></label><label class="f"><span>Yards</span><input type="number" name="yards" value="' + (h.yards || '') + '"></label><label class="f"><span>Green ft²</span><input type="number" name="green_sqft" value="' + (h.green_sqft || '') + '"></label></div>' +
        '<div class="grid2"><label class="f"><span>Green lat</span><input type="number" step="any" name="green_lat" value="' + (h.green_lat ?? '') + '"></label><label class="f"><span>Green lng</span><input type="number" step="any" name="green_lng" value="' + (h.green_lng ?? '') + '"></label></div>' +
        '<button class="btn ghost block" id="here">📍 Standing on the green: use my location</button><br><label class="f"><span>' + t('Notes') + '</span><input name="notes" value="' + esc(h.notes || '') + '"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        $('#here', r).onclick = function () { navigator.geolocation.getCurrentPosition(function (p) { $('[name=green_lat]', r).value = p.coords.latitude.toFixed(6); $('[name=green_lng]', r).value = p.coords.longitude.toFixed(6); }, function (e) { C.toast(e.message, true); }, { enableHighAccuracy: true }); };
        $('#sv', r).onclick = function () { var b = C.formData(r); ['green_lat', 'green_lng'].forEach(function (k) { if (b[k] === '') b[k] = null; }); C.api('/api/holes/' + h.number, { method: 'PUT', body: b }).then(function () { close(); draw(); }).catch(C.fail); };
      });
    };
    draw();
  }, 'home');

  /* logins */
  C.route('/users', function (main) {
    var ROLE = { admin: 'Admin: everything', super: 'Superintendent: everything', assistant: 'Assistant: everything but logins', mechanic: 'Equipment manager: fleet and parts', crew: 'Crew: their jobs, problems, notes, readings' };
    var draw = function () {
      Promise.all([C.api('/api/users'), C.load(['staff'], true)]).then(function (r) {
        var users = r[0].users, staff = r[1].staff;
        main.innerHTML = '<h1 class="pg">Logins<span class="sp"></span><button class="btn sm" id="add">+ Login</button></h1><div class="infobox">Crew members do not need a login: the shop TV and the kiosk work without one. Give a login to anyone who should use the app on their phone, and link crew logins to their name on the roster so they see their own jobs.</div><div class="card list">' +
          users.map(function (u) { var s = staff.find(function (x) { return x.id === u.staff_id; }); return '<div class="item" data-id="' + u.id + '"' + (u.active ? '' : ' style="opacity:.55"') + '><div class="grow"><div class="t">' + esc(u.name) + ' <span class="pill">' + esc(u.role) + '</span>' + (u.active ? '' : ' <span class="pill a">waiting / off</span>') + '</div><div class="s">' + esc(u.email) + (s ? ' · roster: ' + esc(s.name) : '') + '</div></div>›</div>'; }).join('') + '</div>';
        var edit = function (u) {
          u = u || { role: 'crew', active: 1 };
          C.sheet(u.id ? u.name : 'New login', (u.id ? '' : '<label class="f"><span>' + t('Email') + '</span><input name="email" type="email"></label>') + '<label class="f"><span>' + t('Name') + '</span><input name="name" value="' + esc(u.name || '') + '"></label>' +
            '<label class="f"><span>Role</span><select name="role">' + Object.keys(ROLE).filter(function (k) { return k !== 'admin' || C.S.user.role === 'admin'; }).map(function (k) { return '<option value="' + k + '"' + (k === u.role ? ' selected' : '') + '>' + ROLE[k] + '</option>'; }).join('') + '</select></label>' +
            '<label class="f"><span>Roster name (crew see their jobs)</span><select name="staff_id">' + C.opts(staff, u.staff_id, function (s) { return s.name; }, null, '—') + '</select></label>' +
            '<label class="f"><span>' + (u.id ? 'Reset password (leave blank to keep)' : 'Starting password (8+)') + '</span><input name="password" type="text"></label>' +
            (u.id ? '<label class="chk"><input type="checkbox" name="active"' + (u.active ? ' checked' : '') + '> Can sign in</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
            $('#sv', r).onclick = function () { var b = C.formData(r); if (!b.password) delete b.password; (u.id ? C.api('/api/users/' + u.id, { method: 'PUT', body: b }) : C.api('/api/users', { body: b })).then(function () { close(); draw(); }).catch(C.fail); };
          });
        };
        $('#add').onclick = function () { edit(); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { edit(users.find(function (u) { return u.id === +el.dataset.id; })); }; });
      }).catch(C.fail);
    };
    draw();
  }, 'home');

  /* settings and integrations */
  C.route('/settings', function (main) {
    C.api('/api/settings').then(function (j) {
      var s = j.settings;
      var f = function (k, label, ph, type) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="' + type + '" step="any"' : '') + ' value="' + esc(s[k] || '') + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></label>'; };
      var example = JSON.stringify({ readings: [{ source: 'pogo', device: 'Green 7', metric: 'moisture', value: 22.4, unit: '%' }, { source: 'davis', metric: 'rain', value: 0.12, unit: 'in' }, { source: 'toro-intelli360', device: 'FM-1', metric: 'hours', value: 1822.5 }] }, null, 1);
      main.innerHTML = '<h1 class="pg">Settings and integrations</h1>' +
        '<div class="card"><h3>Club</h3><div class="grid2">' + f('club_name', 'Club name') + f('club_city', 'City') + '</div><div class="grid3">' + f('state', 'State', 'AR') + f('lat', 'Latitude', '', 'number') + f('lng', 'Longitude', '', 'number') + '</div>' +
        '<div class="grid2">' + f('super_name', 'Superintendent (for records)') + f('super_license', 'Superintendent license #') + '</div></div>' +
        '<div class="card"><h3>Agronomy models</h3><div class="grid3">' + f('gdd_base', 'GDD base (°C)', '0', 'number') + f('pgr_gdd_default', 'Default PGR interval (GDD °C)', '200', 'number') + f('dollar_spot_threshold', 'Dollar spot threshold %', '20', 'number') + '</div>' +
        '<p class="tiny muted">PGR intervals vary by product, rate and grass. Set them per product in Products; this is the fallback.</p></div>' +
        '<button class="btn block" id="sv">' + t('Save') + '</button>' +
        '<h2 class="sec">Integrations</h2><div class="card"><h3>Sensors, weather stations and other systems</h3><p class="small">Anything that can send a web request can post readings: soil moisture probes, an on-site weather station, the pump station, or a script that pulls from Toro Intelli360 or John Deere Operations Center. Readings show under Course › Sensors. Hour meters posted with a machine tag update that machine.</p>' +
        '<label class="f"><span>Ingest URL</span><input readonly value="' + esc(location.origin) + '/api/ingest"></label><label class="f"><span>Ingest key (send as header X-Ingest-Key)</span><input readonly value="' + esc(s.ingest_key || '') + '" onclick="this.select()"></label>' +
        '<label class="f"><span>Example body</span><textarea readonly style="font-family:monospace;font-size:12.5px;min-height:150px">' + esc(example) + '</textarea></label></div>' +
        '<div class="card"><h3>AI</h3><p class="small">Turf photo diagnosis, equipment diagnosis, the morning brief and Ask Course IQ use Google Gemini (GEMINI_API_KEY on the server), with Anthropic as an optional backup.</p><button class="btn sm ghost" id="ai">Check AI connection</button><div id="aio"></div></div>' +
        '<div class="card"><h3>Course map</h3><p class="small">Import the course outline, greens, tees, fairways, bunkers, water and holes from OpenStreetMap. This replaces traced shapes and acres for those areas; hand-entered yards stay.</p><button class="btn sm ghost" id="osm">Import course from OpenStreetMap</button><div id="osmo"></div></div>' +
        '<div class="card"><h3>Google 3D course view</h3><p class="small">Photorealistic 3D flyovers of every hole (Map › 3D). Uses a Google Maps Platform key with the <b>Map Tiles API</b> turned on. Google gives 1,000 3D loads a month free, then $6 per 1,000.</p>' +
        '<label class="f"><span>Google Maps Platform API key</span><input name="google_maps_key" value="' + esc(s.google_maps_key || '') + '" placeholder="AIza…" autocomplete="off"></label>' +
        '<details class="small"><summary><b>How to get the key</b></summary><ol><li>Go to console.cloud.google.com and sign in. Create a project named Course IQ.</li><li>Billing: link a billing account (a card is required even inside the free amount).</li><li>APIs &amp; Services › Library: search <b>Map Tiles API</b> and click Enable.</li><li>APIs &amp; Services › Credentials › Create credentials › API key.</li><li>Edit the key: Application restrictions › Websites, add <code>' + esc(location.origin) + '/*</code>. API restrictions › Map Tiles API only.</li><li>Billing › Budgets &amp; alerts: set a $10 monthly budget with email alerts.</li><li>Paste the key above and tap Save at the top of this page.</li></ol></details></div>' +
        '<div class="card"><h3>Drone imagery</h3><p class="small">Put your latest drone map under every layer on the course map. Paste the XYZ tile link your drone mapping software gives you (DroneDeploy, Pix4D, OpenDroneMap and others), like <code>https://…/{z}/{x}/{y}.png</code>.</p>' +
        '<label class="f"><span>Tile link</span><input name="drone_tiles_url" value="' + esc(s.drone_tiles_url || '') + '" placeholder="https://tiles.example.com/flight/{z}/{x}/{y}.png"></label><div class="grid2"><label class="f"><span>Flight date</span><input type="date" name="drone_date" value="' + esc(s.drone_date || '') + '"></label><label class="f"><span>Opacity (0.1 to 1)</span><input type="number" step="0.1" name="drone_opacity" value="' + esc(s.drone_opacity || '1') + '"></label></div></div>' +
        '<button class="btn block" id="sv2">' + t('Save') + '</button><br>' +
        '<div class="card"><h3>Weather</h3><p class="small">Daily weather, ET and humidity come from Open-Meteo for the coordinates above, refreshed every 3 hours.</p><button class="btn sm ghost" id="wx">Refresh weather now</button></div>' +
        (C.isSuper() ? '<div class="card"><h3>Backup</h3><p class="small">One file with everything. Download one before big changes and keep a copy off the server.</p><div class="btns"><a class="btn sm" href="' + C.printUrl('/api/admin/backup') + '">Download backup</a>' + (C.S.user.role === 'admin' ? '<button class="btn sm ghost red" style="color:#fff" id="rs">Restore from file</button>' : '') + '</div></div>' : '');
      $('#sv').onclick = $('#sv2').onclick = function () { C.api('/api/settings', { method: 'PUT', body: C.formData(main) }).then(function () { C.toast(t('Saved')); }).catch(C.fail); };
      $('#ai').onclick = function () {
        $('#aio').innerHTML = '<p class="small muted">Checking…</p>';
        C.api('/api/ai/status').then(function (x) { $('#aio').innerHTML = (x.services || []).map(function (sv) { return '<p class="small"><b>' + esc(sv.name || sv.provider) + ':</b> ' + esc(sv.ok ? 'working' : (sv.error || 'not set up')) + '</p>'; }).join('') || '<p class="small">No AI key on the server yet.</p>'; }).catch(C.fail);
      };
      $('#osm').onclick = function () {
        if (!confirm('Import the course from OpenStreetMap? Traced shapes and acres for greens, tees, fairways, bunkers and water are replaced.')) return;
        $('#osmo').innerHTML = '<p class="small muted">Importing…</p>';
        C.api('/api/map/import-osm', { body: {} }).then(function (r) { C.bust('areas', 'holes'); $('#osmo').innerHTML = '<p class="small">✓ ' + r.holes + ' holes and ' + Object.keys(r.areas).length + ' areas imported. <a href="#/map">Open the map</a></p>'; }).catch(function (e) { $('#osmo').innerHTML = '<div class="warnbox">' + esc(e.message) + '</div>'; });
      };
      $('#wx').onclick = function () { C.api('/api/weather/refresh', { body: {} }).then(function (x) { C.toast('Weather updated (' + x.days + ' days)'); }).catch(C.fail); };
      if ($('#rs')) $('#rs').onclick = function () {
        var i = document.createElement('input'); i.type = 'file'; i.accept = '.db';
        i.onchange = function () {
          if (!confirm('Replace everything in Course IQ with this backup? The current data is kept beside it on the server.')) return;
          fetch('/api/admin/restore', { method: 'POST', headers: { Authorization: 'Bearer ' + C.S.token, 'Content-Type': 'application/octet-stream' }, body: i.files[0] })
            .then(function (r) { return r.json(); }).then(function (x) { if (x.error) throw new Error(x.error); C.toast('Restored. Reloading…'); setTimeout(function () { location.reload(); }, 4000); }).catch(C.fail);
        };
        i.click();
      };
    }).catch(C.fail);
  }, 'home');
})(CIQ);
