/* Spray: application planner with live tank math, records, PGR timing, nutrients, products and inventory. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;
  var TYPES = { fungicide: 'Fungicide', herbicide: 'Herbicide', insecticide: 'Insecticide', pgr: 'Growth regulator', fertilizer: 'Fertilizer', wetting_agent: 'Wetting agent', adjuvant: 'Adjuvant', other: 'Other' };
  var TCOL = { fungicide: 'p', herbicide: 'a', insecticide: 'r', pgr: 'b', fertilizer: 'g', wetting_agent: 'b', adjuvant: '', other: '' };
  var basisName = function (b) { return b === 'acre' ? 'acre' : '1,000 ft²'; };

  C.route('/spray', function (main) {
    Promise.all([C.api('/api/agronomy'), C.api('/api/applications?status=done&from=' + C.shift(C.today(), -60))]).then(function (r) {
      var A = r[0], done = r[1].applications;
      var html = '<h1 class="pg">' + t('Spray') + '<span class="sp"></span>' + (C.isMgr() ? '<a class="btn sm" href="#/spray/new">+ Application</a>' : '') + '</h1>' +
        '<div class="btns" style="margin-bottom:12px"><a class="btn sm ghost" target="_blank" href="' + C.printUrl('/print/spray-log') + '">State record (YTD)</a>' + (C.isMgr() ? '<a class="btn sm ghost" href="#/products">Products & inventory</a>' : '') + '<a class="btn sm ghost" href="#/course/weather">Spray windows</a></div>';
      if (A.rei.length) html += A.rei.map(function (x) { return '<div class="warnbox"><b>' + t('Re-entry') + ':</b> ' + esc(x.title) + '. ' + t('Do not enter until') + ' ' + esc(C.wall(x.rei_until)) + '.</div>'; }).join('');
      if (A.low.length) html += '<div class="warnbox"><b>Low stock:</b> ' + A.low.map(function (p) { return esc(p.name) + ' (' + C.num(p.on_hand) + ' ' + esc(p.unit) + ')'; }).join(', ') + '</div>';
      html += '<h2 class="sec">PGR timing (growing degree days)</h2><div class="card">' + (A.pgr.length ? A.pgr.map(function (p) {
        return '<div style="margin:8px 0"><div class="row small"><b class="grow">' + esc(p.area) + ' · ' + esc(p.product) + '</b><span>' + p.gdd + ' / ' + p.target + ' GDD</span></div><div class="bar ' + (p.pct >= 100 ? 'r' : p.pct >= 80 ? 'a' : '') + '"><i style="width:' + p.pct + '%"></i></div>' +
          '<div class="tiny muted">Last applied ' + esc(C.dayName(p.last_day)) + (p.next_day ? ' · reapply about ' + esc(C.dayName(p.next_day)) : ' · reapply date beyond the 7-day forecast') + '</div></div>';
      }).join('') : '<div class="empty small">Log a growth regulator application and its GDD clock starts here.</div>') + '</div>';
      html += '<h2 class="sec">Planned</h2>' + (A.planned.length ? A.planned.map(appCard).join('') : '<div class="card empty small">Nothing planned.</div>');
      html += '<h2 class="sec">Applied · last 60 days</h2>' + (done.length ? done.map(appCard).join('') : '<div class="card empty small">No applications logged yet.</div>');
      html += '<h2 class="sec">Nutrients this year (lb per 1,000 ft²)</h2><div class="card scroll"><table class="t"><tr><th>Area</th><th class="n">N</th><th class="n">P₂O₅</th><th class="n">K₂O</th></tr>' +
        A.nutrients.map(function (n) { return '<tr><td>' + esc(n.name) + '</td><td class="n"><b>' + n.n + '</b></td><td class="n">' + n.p + '</td><td class="n">' + n.k + '</td></tr>'; }).join('') + '</table></div>';
      if (A.spend.length) html += '<h2 class="sec">Product spend this year</h2><div class="card">' + A.spend.map(function (s) { return '<div class="row small" style="padding:4px 0"><span class="pill ' + (TCOL[s.type] || '') + '">' + esc(TYPES[s.type] || s.type) + '</span><span class="grow"></span><b>' + C.money(s.cost) + '</b></div>'; }).join('') + '</div>';
      main.innerHTML = html.replace('<h2 class="sec">PGR timing', '<div id="sprayhrs"></div><h2 class="sec">PGR timing');
      $$('[data-app]', main).forEach(function (el) { el.onclick = function () { C.go('/spray/' + el.dataset.app); }; });
      if (C.gwx) C.gwx().then(function (w) { if (w && w.hours.length && $('#sprayhrs')) $('#sprayhrs').innerHTML = '<h2 class="sec">Spray window · next 24 hours</h2><div class="card">' + C.hourStrip(w.hours) + '</div>'; }).catch(function () {});
    }).catch(C.fail);
  }, 'spray');

  function appCard(a) {
    return '<div class="card tap" data-app="' + a.id + '"><div class="row"><div class="grow"><h3>' + esc(a.title || a.products.map(function (l) { return l.name; }).join(' + ')) + '</h3>' +
      '<div class="small muted">' + esc(C.dayName(a.day)) + ' · ' + esc(a.areas.map(function (x) { return x.name; }).join(', ')) + ' · ' + C.num(a.acres, 2) + ' ac' + (a.applicator ? ' · ' + esc(a.applicator) : '') + '</div>' +
      '<div class="chips" style="margin-top:6px">' + a.products.map(function (l) { return '<span class="pill ' + (TCOL[l.type] || '') + '">' + esc(l.name) + ' ' + C.num(l.rate, 3) + '/' + (l.rate_basis === 'k' ? 'M' : 'ac') + '</span>'; }).join('') + '</div></div>' +
      '<div style="text-align:right"><span class="pill ' + (a.status === 'done' ? 'g' : 'p') + '">' + (a.status === 'done' ? 'applied' : 'planned') + '</span><div class="small" style="margin-top:6px"><b>' + C.money(a.cost) + '</b></div></div></div>' +
      (a.warnings && a.warnings.length ? '<div class="tiny" style="color:#8A5A0B;margin-top:6px">⚠ ' + esc(a.warnings[0]) + '</div>' : '') + '</div>';
  }

  /* the planner */
  C.route('/spray/:id', function (main, id) {
    var isNew = id.indexOf('new') === 0;
    var preArea = +((/area=(\d+)/.exec(id) || [])[1] || 0);
    Promise.all([C.load(['areas', 'staff', 'products', 'equipment'], true), isNew ? Promise.resolve({}) : C.api('/api/applications/' + id)]).then(function (r) {
      var c = r[0], a = r[1].application || { day: C.today(), carrier_gpa: 87, tank_size: '', areas: preArea ? [{ area_id: preArea, acres: (c.areas.find(function (x) { return x.id === preArea; }) || {}).acres }] : [], products: [], status: 'planned' };
      var sprayers = c.equipment.filter(function (e) { return e.kind === 'sprayer' || e.kind === 'utility'; });
      var applicators = c.staff.filter(function (s) { return s.active; });
      var canEdit = C.isMgr() && a.status !== 'void';
      var html = '<h1 class="pg">' + (isNew ? 'New application' : 'Application #' + a.id) + '<span class="sp"></span>' + (!isNew ? '<span class="pill ' + (a.status === 'done' ? 'g' : 'p') + '">' + (a.status === 'done' ? 'applied' : a.status === 'void' ? 'void' : 'planned') + '</span>' : '') + '</h1>' + (a.void_note ? '<div class="warnbox">' + esc(a.void_note) + '</div>' : '') +
        '<div class="card"><div class="grid2"><label class="f"><span>' + t('Date') + '</span><input type="date" name="day" value="' + esc(a.day) + '"></label><label class="f"><span>' + t('Title') + '</span><input name="title" value="' + esc(a.title || '') + '" placeholder="Greens fungicide + PGR"></label></div>' +
        '<label class="f"><span>Target pest or purpose</span><input name="target" value="' + esc(a.target || '') + '" placeholder="Dollar spot, crabgrass pre-emergent, fall feeding"></label>' +
        '<div class="grid2"><label class="f"><span>Applicator</span><select name="applicator_id">' + C.opts(applicators, a.applicator_id, function (s) { return s.name + (s.license_no ? ' · ' + s.license_no : ''); }, null, '—') + '</select></label>' +
        '<label class="f"><span>Sprayer / spreader</span><select name="equipment_id">' + C.opts(sprayers, a.equipment_id, function (e) { return e.tag + ' · ' + e.name; }, null, 'None / walk spreader') + '</select></label></div></div>' +
        '<h2 class="sec">Where</h2><div class="card"><div id="areas">' + c.areas.map(function (ar) {
          var hit = a.areas.find(function (x) { return x.area_id === ar.id; });
          return '<div class="row" style="margin-bottom:6px"><label class="chk grow' + (hit ? ' on' : '') + '"><input type="checkbox" data-area="' + ar.id + '"' + (hit ? ' checked' : '') + '> ' + esc(ar.name) + '</label><input type="number" step="0.01" data-acres="' + ar.id + '" value="' + (hit ? hit.acres : ar.acres) + '" style="width:96px" title="Acres"><span class="small muted">ac</span></div>';
        }).join('') + '<p class="tiny muted">Change the acres for a partial spray (spot treatment, a few holes).</p></div>' +
        '<h2 class="sec">Tank mix</h2><div class="card"><div id="lines"></div><button class="btn ghost block" id="addl">+ Product</button>' +
        '<div class="grid2" style="margin-top:12px"><label class="f"><span>Carrier (gal water per acre)</span><input type="number" name="carrier_gpa" value="' + esc(a.carrier_gpa || '') + '"></label><label class="f"><span>Tank size (gal)</span><input type="number" name="tank_size" value="' + esc(a.tank_size || '') + '" placeholder="300"></label></div></div>' +
        '<div class="card" id="calc" style="border-color:#BFE0CB;background:#F4FAF6"></div>' +
        '<h2 class="sec">Conditions at application</h2><div class="card"><div class="grid3"><label class="f"><span>Start</span><input type="time" name="start_time" value="' + esc(a.start_time || '') + '"></label><label class="f"><span>End</span><input type="time" name="end_time" value="' + esc(a.end_time || '') + '"></label><label class="f"><span>Temp °F</span><input type="number" name="temp_f" value="' + esc(a.temp_f ?? '') + '"></label>' +
        '<label class="f"><span>Wind mph</span><input type="number" name="wind_mph" value="' + esc(a.wind_mph ?? '') + '"></label><label class="f"><span>Wind from</span><input name="wind_dir" value="' + esc(a.wind_dir || '') + '" placeholder="SW"></label><label class="f"><span>Humidity %</span><input type="number" name="humidity" value="' + esc(a.humidity ?? '') + '"></label></div>' +
        '<label class="f"><span>Sky</span><input name="sky" value="' + esc(a.sky || '') + '" placeholder="Clear, overcast, dew present"></label><label class="f"><span>' + t('Notes') + '</span><textarea name="notes">' + esc(a.notes || '') + '</textarea></label></div>' +
        (canEdit ? '<div class="btns noprint" style="position:sticky;bottom:calc(var(--nav-h) + 10px);background:var(--page);padding:8px 0"><button class="btn" id="plan">' + (isNew ? 'Save as planned' : t('Save')) + '</button>' +
          (a.status !== 'done' ? '<button class="btn brass" id="applied">Save as applied</button>' : '<button class="btn ghost" id="unapply">Mark not applied</button>') +
          (!isNew ? '<a class="btn ghost" target="_blank" href="' + C.printUrl('/print/application/' + a.id) + '">Print record</a><button class="btn ghost" id="copy">Copy as new</button><button class="btn ghost" id="strip">Check strip</button><button class="btn red" id="del">' + (a.status === 'done' ? 'Void record' : t('Delete')) + '</button>' : '') + '</div>' : '');
      main.innerHTML = html;
      var products = c.products;
      var addLine = function (l) {
        l = l || {};
        var d = document.createElement('div'); d.className = 'line'; d.style.marginBottom = '10px';
        d.innerHTML = '<select data-p>' + '<option value="">Product…</option>' + Object.keys(TYPES).map(function (ty) {
          var list = products.filter(function (p) { return p.type === ty; }); if (!list.length) return '';
          return '<optgroup label="' + TYPES[ty] + '">' + list.map(function (p) { return '<option value="' + p.id + '"' + (p.id === l.product_id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</optgroup>';
        }).join('') + '</select><input type="number" step="0.001" data-rate placeholder="rate" value="' + esc(l.rate || '') + '"><select data-basis><option value="k"' + (l.rate_basis !== 'acre' ? ' selected' : '') + '>/1,000</option><option value="acre"' + (l.rate_basis === 'acre' ? ' selected' : '') + '>/acre</option></select><button class="btn sm ghost" data-x>×</button>';
        $('#lines').appendChild(d);
        $('[data-p]', d).onchange = function () {
          var p = products.find(function (x) { return String(x.id) === this.value; }, this);
          if (p) { $('[data-basis]', d).value = p.rate_basis || 'k'; if (!$('[data-rate]', d).value && p.rate_low) $('[data-rate]', d).value = p.rate_low; }
          recalc();
        };
        $('[data-x]', d).onclick = function () { d.remove(); recalc(); };
      };
      (a.products.length ? a.products : [{}]).forEach(addLine);
      $('#addl').onclick = function () { addLine(); };

      var body = function () {
        var b = C.formData(main);
        delete b.undefined;
        b.areas = $$('[data-area]', main).filter(function (x) { return x.checked; }).map(function (x) { return { area_id: +x.dataset.area, acres: $('[data-acres="' + x.dataset.area + '"]', main).value }; });
        b.products = $$('.line', main).map(function (d) { return { product_id: +$('[data-p]', d).value, rate: +$('[data-rate]', d).value, rate_basis: $('[data-basis]', d).value }; }).filter(function (l) { return l.product_id && l.rate > 0; });
        if (!isNew) b.id = a.id;
        return b;
      };
      var timer;
      var recalc = function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          C.api('/api/applications/calc', { body: body() }).then(function (k) {
            $('#calc').innerHTML = '<div class="kpis" style="margin:0 0 8px"><div class="kpi"><b>' + C.num(k.acres, 2) + '</b><span>acres · ' + C.num(k.sqft / 1000, 1) + 'k ft²</span></div><div class="kpi"><b>' + (k.water_gal ? C.num(k.water_gal, 0) : '—') + '</b><span>gal water' + (k.tanks ? ' · ' + C.num(k.tanks, 2) + ' tanks' : '') + '</span></div>' +
              '<div class="kpi"><b>' + C.money(k.cost) + '</b><span>product cost</span></div><div class="kpi"><b>' + C.num(k.n_per_k, 3) + '</b><span>lb N / 1,000</span></div></div>' +
              (k.lines.length ? '<table class="t"><tr><th>Product</th><th class="n">Total</th>' + (k.tanks ? '<th class="n">Per full tank</th>' : '') + '<th class="n">On hand</th></tr>' + k.lines.map(function (l) {
                return '<tr><td>' + esc(l.name) + '</td><td class="n"><b>' + C.num(l.amount, 2) + '</b> ' + esc(l.unit) + '</td>' + (k.tanks ? '<td class="n">' + C.num(l.per_tank, 2) + ' ' + esc(l.unit) + '</td>' : '') + '<td class="n"' + (l.short ? ' style="color:#9A2A23;font-weight:700"' : '') + '>' + C.num(l.on_hand, 1) + (l.short ? ' short' : '') + '</td></tr>';
              }).join('') + '</table>' : '<div class="small muted">Pick areas and products to see amounts.</div>') +
              k.warnings.map(function (w) { return '<div class="warnbox" style="margin:8px 0 0">⚠ ' + esc(w) + '</div>'; }).join('');
          }).catch(function () {});
        }, 250);
      };
      main.addEventListener('input', recalc); main.addEventListener('change', function (e) {
        if (e.target.dataset && e.target.dataset.area) e.target.closest('.chk').classList.toggle('on', e.target.checked);
        recalc();
      });
      recalc();
      if (!canEdit) { $$('input,select,textarea', main).forEach(function (x) { x.disabled = true; }); return; }

      var save = function (status) {
        var b = body();
        if (!b.areas.length) return C.toast('Pick at least one area', true);
        if (!b.products.length) return C.toast('Add at least one product with a rate', true);
        var p = isNew ? C.api('/api/applications', { body: Object.assign(b, { status: status }) })
          : C.api('/api/applications/' + a.id, { method: 'PUT', body: b }).then(function (j) { return status && status !== a.status ? C.api('/api/applications/' + a.id + '/done', { body: { done: status === 'done' } }) : j; });
        p.then(function (j) { C.bust('products'); C.toast(status === 'done' ? 'Logged as applied. Inventory updated.' : t('Saved')); C.go('/spray/' + j.application.id); }).catch(C.fail);
      };
      $('#plan').onclick = function () { save(isNew ? 'planned' : null); };
      if ($('#applied')) $('#applied').onclick = function () { save('done'); };
      if ($('#unapply')) $('#unapply').onclick = function () { C.api('/api/applications/' + a.id + '/done', { body: { done: false } }).then(function () { C.bust('products'); C.render(); }).catch(C.fail); };
      if ($('#del')) $('#del').onclick = function () {
        var b = {};
        if (a.status === 'done') { b.reason = prompt('Void this record? It stays on file, marked void, and the product goes back in stock. Why is it wrong?'); if (b.reason == null) return; }
        else if (!confirm('Delete this plan?')) return;
        C.api('/api/applications/' + a.id, { method: 'DELETE', body: b }).then(function () { C.bust('products'); C.go('/spray'); }).catch(C.fail);
      };
      if ($('#strip')) $('#strip').onclick = function () { CIQ.stripSheet({ application_id: a.id, product: a.products.map(function (l) { return l.name; }).join(' + '), target: a.target, day: a.day }, function () { C.go('/strips'); }); };
      if ($('#copy')) $('#copy').onclick = function () {
        var b = body(); delete b.id; b.day = C.today(); b.start_time = b.end_time = ''; b.temp_f = b.wind_mph = b.humidity = null; b.wind_dir = b.sky = '';
        C.api('/api/applications', { body: Object.assign(b, { status: 'planned' }) }).then(function (j) { C.go('/spray/' + j.application.id); }).catch(C.fail);
      };
    }).catch(C.fail);
  }, 'spray');

  /* products */
  C.route('/products', function (main) {
    var draw = function () {
      C.load(['products'], true).then(function (c) {
        var html = '<h1 class="pg">Products and inventory<span class="sp"></span><button class="btn sm" id="add">+ Product</button></h1>';
        Object.keys(TYPES).forEach(function (ty) {
          var list = c.products.filter(function (p) { return p.type === ty; }); if (!list.length) return;
          html += '<h2 class="sec">' + TYPES[ty] + '</h2><div class="card list">' + list.map(function (p) {
            var low = p.reorder_at && p.on_hand <= p.reorder_at;
            return '<div class="item" data-id="' + p.id + '"><div class="grow"><div class="t">' + esc(p.name) + (p.restricted ? ' <span class="pill r">RUP</span>' : '') + '</div><div class="s">' + esc(p.active_ing || '') + (p.moa_code ? ' · group ' + esc(p.moa_code) : '') + (p.epa_reg ? ' · EPA ' + esc(p.epa_reg) : ' · <span style="color:#8A5A0B">add EPA reg. no.</span>') + '</div></div>' +
              '<div style="text-align:right"><b' + (low ? ' style="color:#9A2A23"' : '') + '>' + C.num(p.on_hand, 1) + ' ' + esc(p.unit) + '</b><div class="tiny muted">' + (p.committed ? C.num(p.committed, 1) + ' planned · ' : '') + C.money(p.unit_cost * p.on_hand) + '</div></div></div>';
          }).join('') + '</div>';
        });
        main.innerHTML = html;
        $('#add').onclick = function () { productSheet(null, draw); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { productSheet(c.products.find(function (p) { return p.id === +el.dataset.id; }), draw); }; });
      }).catch(C.fail);
    };
    draw();
  }, 'spray');

  function productSheet(p, after) {
    p = p || { type: 'fungicide', unit: 'fl oz', rate_basis: 'k' };
    var f = function (k, label, type, ph) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="' + type + '" step="any"' : '') + ' value="' + esc(p[k] == null ? '' : p[k]) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></label>'; };
    var html = (p.id ? '<div class="btns" style="margin-bottom:12px"><button class="btn sm brass" id="recv">Receive stock</button><button class="btn sm ghost" id="cnt">Physical count</button><button class="btn sm ghost" id="hist">History</button></div>' : '') +
      f('name', 'Product name') + '<div class="grid2"><label class="f"><span>Type</span><select name="type">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '"' + (k === p.type ? ' selected' : '') + '>' + TYPES[k] + '</option>'; }).join('') + '</select></label>' + f('maker', 'Manufacturer') + '</div>' +
      '<div class="grid2">' + f('epa_reg', 'EPA Reg. No.', null, 'From the label') + f('active_ing', 'Active ingredient') + '</div>' +
      '<div class="grid3">' + f('moa_code', 'FRAC/HRAC/IRAC group') + f('rei_hours', 'REI (hours)', 'number') + f('signal_word', 'Signal word', null, 'Caution') + '</div>' +
      '<label class="chk"><input type="checkbox" name="restricted"' + (p.restricted ? ' checked' : '') + '> Restricted use pesticide</label><br>' +
      '<div class="grid3"><label class="f"><span>Unit</span><select name="unit">' + ['fl oz', 'oz', 'lb', 'gal', 'qt', 'ton'].map(function (u) { return '<option' + (u === p.unit ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></label>' + f('unit_cost', 'Cost per unit $', 'number') + (p.id ? '' : f('on_hand', 'On hand now', 'number')) + '</div>' +
      '<div class="grid3">' + f('rate_low', 'Label rate low', 'number') + f('rate_high', 'Label rate high', 'number') + '<label class="f"><span>Per</span><select name="rate_basis"><option value="k"' + (p.rate_basis !== 'acre' ? ' selected' : '') + '>1,000 ft²</option><option value="acre"' + (p.rate_basis === 'acre' ? ' selected' : '') + '>acre</option></select></label></div>' +
      '<div class="grid3">' + f('n_pct', 'N %', 'number') + f('p_pct', 'P₂O₅ %', 'number') + f('k_pct', 'K₂O %', 'number') + '</div>' +
      '<div class="grid3">' + f('fe_pct', 'Fe %', 'number') + f('lbs_per_gal', 'Lb per gal (liquids)', 'number') + f('gdd_interval', 'PGR GDD interval', 'number') + '</div>' +
      '<div class="grid2">' + f('reorder_at', 'Reorder when at', 'number') + f('vendor', 'Vendor') + '</div>' +
      '<label class="f"><span>' + t('Notes') + '</span><textarea name="notes">' + esc(p.notes || '') + '</textarea></label>' +
      (p.id ? '<label class="chk"><input type="checkbox" name="active" checked> Active</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>';
    C.sheet(p.id ? p.name : 'New product', html, function (r, close) {
      $('#sv', r).onclick = function () { (p.id ? C.api('/api/products/' + p.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/products', { body: C.formData(r) })).then(function () { close(); C.bust('products'); after(); }).catch(C.fail); };
      var stock = function (reason) {
        var q = prompt(reason === 'count' ? 'How many ' + p.unit + ' are on the shelf right now?' : 'How many ' + p.unit + ' received?'); if (q == null || q === '') return;
        var cost = reason === 'count' ? '' : prompt('Cost per ' + p.unit + ' on this invoice (leave blank to keep ' + C.money(p.unit_cost) + ')', '');
        C.api('/api/products/' + p.id + '/stock', { body: { qty: +q, reason: reason, unit_cost: cost ? +cost : 0 } }).then(function () { close(); C.bust('products'); after(); C.toast(t('Saved')); }).catch(C.fail);
      };
      if ($('#recv', r)) $('#recv', r).onclick = function () { stock('received'); };
      if ($('#cnt', r)) $('#cnt', r).onclick = function () { stock('count'); };
      if ($('#hist', r)) $('#hist', r).onclick = function () {
        C.api('/api/products/' + p.id + '/history').then(function (j) {
          C.sheet('History · ' + p.name, '<table class="t"><tr><th>When</th><th>What</th><th class="n">Qty</th></tr>' + j.tx.map(function (x) { return '<tr><td>' + esc(C.when(x.at)) + '</td><td>' + esc(x.reason) + (x.ref ? ' <span class="tiny muted">' + esc(x.ref) + '</span>' : '') + '</td><td class="n">' + C.num(x.qty, 2) + '</td></tr>'; }).join('') + '</table>');
        });
      };
    });
  }
})(CIQ);
