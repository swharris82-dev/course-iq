/* Fleet: machines, hour meters, service due, breakdowns, reel work, QR tags, parts room, AI repair help. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;
  var KINDS = { greens_mower: 'Greens mower', tee_mower: 'Tee mower', fairway_mower: 'Fairway mower', rough_mower: 'Rough mower', sprayer: 'Sprayer', utility: 'Utility vehicle', bunker_rake: 'Bunker rake',
    aerifier: 'Aerifier', topdresser: 'Topdresser', blower: 'Blower', tractor: 'Tractor', roller: 'Roller', trimmer: 'Trimmer / small engine', cart: 'Golf cart', other: 'Other' };
  var STC = { ready: 'g', down: 'r', limited: 'a', retired: '' };
  var PRC = { down: 'r', high: 'a', normal: 'b', low: '' };
  var stName = function (s) { return t({ ready: 'Ready', down: 'Down', limited: 'Limited', retired: 'Retired' }[s] || s); };
  var filter = 'all';

  C.route('/fleet', function (main) {
    Promise.all([C.api('/api/equipment'), C.api('/api/equipment/summary')]).then(function (r) {
      var list = r[0].equipment, s = r[1];
      C.S.cache.equipment = list;
      var shown = list.filter(function (e) {
        if (filter === 'all') return e.status !== 'retired';
        if (filter === 'down') return e.status === 'down' || e.status === 'limited';
        if (filter === 'due') return e.pm_due || e.pm_soon;
        if (filter === 'retired') return e.status === 'retired';
        return e.kind === filter;
      });
      var html = '<h1 class="pg">' + t('Fleet') + '<span class="sp"></span>' + (C.isShop() ? '<button class="btn sm" id="add">+ Machine</button>' : '') + '</h1>' +
        '<div class="kpis"><div class="kpi good"><b>' + (s.total - s.down - s.limited) + '</b><span>' + t('Ready') + '</span></div><div class="kpi ' + (s.down ? 'bad' : '') + '"><b>' + s.down + '</b><span>' + t('Down') + '</span></div>' +
        '<div class="kpi ' + (s.pm_due ? 'warn' : '') + '"><b>' + s.pm_due + '</b><span>' + t('Service due') + ' · ' + s.pm_soon + ' soon</span></div><div class="kpi tap" data-go="/repairs"><b>' + s.open_repairs.length + '</b><span>' + t('Open repairs') + '</span></div></div>' +
        '<div class="btns" style="margin-bottom:12px"><button class="btn sm brass" id="rp">' + t('Report a problem') + '</button><button class="btn sm ghost" id="hr">' + t('Enter hours') + '</button><a class="btn sm ghost" href="#/repairs">Repairs</a>' + (C.isShop() ? '<a class="btn sm ghost" href="#/parts">Parts room</a><a class="btn sm ghost" href="#/fleet-due">Service list</a>' : '') + '</div>' +
        (s.low_parts.length && C.isShop() ? '<div class="warnbox"><b>Parts to order:</b> ' + s.low_parts.map(function (p) { return esc(p.name) + ' (' + p.on_hand + ')'; }).join(', ') + '</div>' : '') +
        '<div class="seg">' + [['all', 'All'], ['down', 'Down'], ['due', 'Service due']].concat(Object.keys(KINDS).filter(function (k) { return list.some(function (e) { return e.kind === k; }); }).map(function (k) { return [k, KINDS[k]]; })).map(function (x) {
          return '<button data-f="' + x[0] + '" class="' + (x[0] === filter ? 'on' : '') + '">' + esc(x[1]) + '</button>';
        }).join('') + '</div>' +
        (shown.length ? '<div class="card list">' + shown.map(function (e) {
          return '<div class="item" data-id="' + e.id + '"><div style="min-width:58px"><b>' + esc(e.tag) + '</b></div><div class="grow"><div class="t">' + esc(e.name) + '</div><div class="s">' + esc([e.make, e.model].filter(Boolean).join(' ')) + ' · ' + C.num(e.hours, 1) + ' hrs' + (e.status_note ? ' · ' + esc(e.status_note) : '') + '</div></div>' +
            '<div style="text-align:right"><span class="pill ' + STC[e.status] + '">' + stName(e.status) + '</span><div class="tiny" style="margin-top:4px">' + (e.pm_due ? '<span style="color:#8A5A0B;font-weight:700">' + e.pm_due + ' due</span> ' : '') + (e.open_repairs ? e.open_repairs + ' repair' : '') + '</div></div></div>';
        }).join('') + '</div>' : '<div class="empty">No machines here yet.' + (C.isShop() ? ' Tap <b>+ Machine</b>.' : '') + '</div>');
      main.innerHTML = html;
      $$('[data-f]', main).forEach(function (b) { b.onclick = function () { filter = b.dataset.f; C.render(); }; });
      $$('[data-id]', main).forEach(function (el) { el.onclick = function () { C.go('/fleet/' + el.dataset.id); }; });
      $$('[data-go]', main).forEach(function (el) { el.onclick = function () { C.go(el.dataset.go); }; });
      if ($('#add')) $('#add').onclick = function () { machineSheet(null, function (id) { C.go('/fleet/' + id); }); };
      $('#rp').onclick = function () { C.reportProblem(); };
      $('#hr').onclick = function () { C.hoursSheet(); };
    }).catch(C.fail);
  }, 'fleet');

  C.route('/fleet-due', function (main) {
    C.api('/api/equipment/summary').then(function (s) {
      main.innerHTML = '<h1 class="pg">Service list</h1>' + (s.due.length ? '<div class="card list">' + s.due.map(function (p) {
        return '<div class="item" data-go="/fleet/' + p.equipment_id + '"><span class="pill ' + (p.state === 'due' ? 'r' : 'a') + '">' + p.pct + '%</span><div class="grow"><div class="t">' + esc(p.tag) + ' · ' + esc(p.title) + '</div><div class="s">' + esc(p.eq_name) + ' · ' + esc(p.left) + ' left · parts: ' + esc(p.parts || '—') + '</div></div>›</div>';
      }).join('') + '</div>' : '<div class="empty">Nothing due or coming due.</div>');
      $$('[data-go]', main).forEach(function (el) { el.onclick = function () { C.go(el.dataset.go); }; });
    }).catch(C.fail);
  }, 'fleet');

  // QR and NFC tags point at /#/e/TAG
  C.route('/e/:tag', function (main, tag) {
    C.api('/api/equipment/tag/' + encodeURIComponent(tag)).then(function (j) { location.replace('#/fleet/' + j.equipment.id); }).catch(C.fail);
  }, 'fleet');

  C.route('/fleet/:id', function (main, id) {
    C.api('/api/equipment/' + id).then(function (j) {
      var e = j.equipment, shop = C.isShop();
      var html = '<h1 class="pg">' + esc(e.tag) + ' · ' + esc(e.name) + '<span class="sp"></span><span class="pill ' + STC[e.status] + '">' + stName(e.status) + '</span></h1>' +
        '<div class="card"><div class="grid3 small"><div><span class="muted">Make / model</span><br><b>' + esc([e.make, e.model].filter(Boolean).join(' ') || '—') + '</b></div><div><span class="muted">' + t('Hour meter') + '</span><br><b>' + C.num(e.hours, 1) + '</b></div><div><span class="muted">Year · serial</span><br><b>' + esc(e.year || '—') + '</b> ' + esc(e.serial || '') + '</div>' +
        (e.reels ? '<div><span class="muted">Height of cut</span><br><b>' + esc(e.hoc || '—') + '</b></div><div><span class="muted">Reels</span><br><b>' + e.reels + '</b></div>' : '') + '<div><span class="muted">Cost this year</span><br><b>' + C.money(e.cost_ytd) + '</b></div></div>' +
        (e.status_note ? '<div class="warnbox" style="margin:10px 0 0">' + esc(e.status_note) + '</div>' : '') +
        '<div class="btns" style="margin-top:12px"><button class="btn sm" id="hrs">' + t('Enter hours') + '</button><button class="btn sm brass" id="rp">' + t('Report a problem') + '</button>' +
        (shop ? '<button class="btn sm ghost" id="st">' + t('Status') + '</button><button class="btn sm ghost" id="ed">' + t('Edit') + '</button>' + (e.reels ? '<button class="btn sm ghost" id="gr">' + t('Grind / backlap') + '</button>' : '') : '') + '<button class="btn sm ghost" id="qr">QR tag</button></div></div>';
      html += '<h2 class="sec">Preventive maintenance' + (shop ? ' <a href="#" id="addpm" class="small" style="text-transform:none;letter-spacing:0">+ add</a>' : '') + '</h2><div class="card">' + (e.pm.length ? e.pm.map(function (p) {
        return '<div class="row" style="padding:8px 0;border-bottom:1px solid var(--edge)"><div class="grow"><b>' + esc(p.title) + '</b><div class="tiny muted">Every ' + [p.every_hours ? p.every_hours + ' hrs' : '', p.every_days ? p.every_days + ' days' : ''].filter(Boolean).join(' or ') + ' · ' + esc(p.left) + ' left' + (p.parts ? ' · ' + esc(p.parts) : '') + '</div>' +
          '<div class="bar ' + (p.state === 'due' ? 'r' : p.state === 'soon' ? 'a' : '') + '" style="margin-top:4px"><i style="width:' + Math.min(100, p.pct) + '%"></i></div></div>' + (shop ? '<button class="btn sm ' + (p.state === 'ok' ? 'ghost' : '') + '" data-pm="' + p.id + '">' + t('Done') + '</button><button class="btn sm ghost" data-pme="' + p.id + '">✎</button>' : '') + '</div>';
      }).join('') : '<div class="small muted">No service items yet.</div>') + '</div>';
      html += '<h2 class="sec">' + t('Repairs') + '</h2>' + (e.repairs.length ? '<div class="card list">' + e.repairs.map(repairRow).join('') + '</div>' : '<div class="card small muted">No repairs on record.</div>');
      if (e.reels) html += '<h2 class="sec">Reel and bedknife log</h2><div class="card">' + (e.grinds.length ? '<table class="t"><tr><th>Date</th><th>Work</th><th>Reel</th><th>HOC</th><th>Hrs</th></tr>' + e.grinds.map(function (g) { return '<tr><td>' + esc(C.dayName(g.day)) + '</td><td>' + esc(g.kind) + (g.notes ? '<div class="tiny muted">' + esc(g.notes) + '</div>' : '') + '</td><td>' + esc(g.reel) + '</td><td>' + esc(g.hoc) + '</td><td>' + C.num(g.hours_meter, 0) + '</td></tr>'; }).join('') + '</table>' : '<div class="small muted">No reel work logged.</div>') + '</div>';
      html += '<h2 class="sec">' + t('Service history') + '</h2><div class="card">' + (e.history.length ? '<table class="t"><tr><th>Date</th><th>Work</th><th class="n">Hrs</th><th class="n">Parts</th></tr>' + e.history.map(function (h) { return '<tr><td>' + esc(h.day) + '</td><td>' + esc(h.title) + '<div class="tiny muted">' + esc(h.by) + (h.notes ? ' · ' + esc(h.notes) : '') + '</div></td><td class="n">' + C.num(h.hours_meter, 0) + '</td><td class="n">' + C.money(h.parts_cost) + '</td></tr>'; }).join('') + '</table>' : '<div class="small muted">Nothing logged yet.</div>') + '</div>';
      main.innerHTML = html;
      var reload = function () { C.render(); };
      $('#hrs').onclick = function () { C.hoursSheet(e, reload); };
      $('#rp').onclick = function () { C.reportProblem({ equipment_id: e.id }, reload); };
      $('#qr').onclick = function () { qrSheet(e); };
      $$('[data-rep]', main).forEach(function (el) { el.onclick = function () { repairSheet(e.repairs.find(function (r) { return r.id === +el.dataset.rep; }), reload); }; });
      if (!shop) return;
      $('#ed').onclick = function () { machineSheet(e, reload); };
      $('#st').onclick = function () {
        C.sheet(t('Status'), '<div class="grid2">' + ['ready', 'limited', 'down', 'retired'].map(function (s) { return '<button class="btn ' + (s === e.status ? '' : 'ghost') + '" data-s="' + s + '">' + stName(s) + '</button>'; }).join('') + '</div><label class="f" style="margin-top:12px"><span>' + t('Notes') + '</span><input id="sn" value="' + esc(e.status_note || '') + '"></label>', function (r, close) {
          $$('[data-s]', r).forEach(function (b) { b.onclick = function () { C.api('/api/equipment/' + e.id + '/status', { body: { status: b.dataset.s, note: $('#sn', r).value } }).then(function () { close(); reload(); }).catch(C.fail); }; });
        });
      };
      if ($('#gr')) $('#gr').onclick = function () {
        C.sheet(t('Grind / backlap'), '<div class="grid2"><label class="f"><span>Work</span><select name="kind"><option value="backlap">Backlap</option><option value="spin">Spin grind</option><option value="relief">Relief grind</option><option value="bedknife">New bedknife</option><option value="check">Cut check / adjust</option></select></label>' +
          '<label class="f"><span>Reel</span><select name="reel"><option>all</option>' + Array.from({ length: e.reels }, function (_, i) { return '<option>' + (i + 1) + '</option>'; }).join('') + '</select></label></div>' +
          '<label class="f"><span>Height of cut set</span><input name="hoc" value="' + esc(e.hoc || '') + '"></label><label class="f"><span>' + t('Notes') + '</span><input name="notes" placeholder="Paper test, quality of cut"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
          $('#sv', r).onclick = function () { C.api('/api/equipment/' + e.id + '/grind', { body: C.formData(r) }).then(function () { close(); reload(); }).catch(C.fail); };
        });
      };
      $$('[data-pm]', main).forEach(function (b) {
        b.onclick = function () {
          var p = e.pm.find(function (x) { return x.id === +b.dataset.pm; });
          C.sheet('Done: ' + p.title, '<div class="grid2"><label class="f"><span>' + t('Hour meter') + '</span><input type="number" step="0.1" name="hours_meter" value="' + e.hours + '"></label><label class="f"><span>Labor hours</span><input type="number" step="0.25" name="labor_hours"></label></div>' +
            '<div class="grid2"><label class="f"><span>Parts used</span><input name="parts" value="' + esc(p.parts || '') + '"></label><label class="f"><span>Parts cost $</span><input type="number" name="parts_cost"></label></div><label class="f"><span>' + t('Notes') + '</span><input name="notes"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
            $('#sv', r).onclick = function () { C.api('/api/pm/' + p.id + '/done', { body: C.formData(r) }).then(function () { close(); reload(); }).catch(C.fail); };
          });
        };
      });
      var pmEdit = function (p) {
        p = p || {};
        C.sheet(p.id ? 'Edit service item' : 'New service item', '<label class="f"><span>' + t('Title') + '</span><input name="title" value="' + esc(p.title || '') + '"></label><div class="grid2"><label class="f"><span>Every (hours)</span><input type="number" name="every_hours" value="' + (p.every_hours || '') + '"></label><label class="f"><span>Or every (days)</span><input type="number" name="every_days" value="' + (p.every_days || '') + '"></label></div>' +
          '<div class="grid2"><label class="f"><span>Last done at (hours)</span><input type="number" name="last_hours" value="' + (p.last_hours != null ? p.last_hours : e.hours) + '"></label><label class="f"><span>Last done on</span><input type="date" name="last_day" value="' + esc(p.last_day || C.today()) + '"></label></div>' +
          '<label class="f"><span>Parts</span><input name="parts" value="' + esc(p.parts || '') + '"></label>' + (p.id ? '<label class="chk"><input type="checkbox" name="active" checked> Active</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
          $('#sv', r).onclick = function () { (p.id ? C.api('/api/pm/' + p.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/equipment/' + e.id + '/pm', { body: C.formData(r) })).then(function () { close(); reload(); }).catch(C.fail); };
        });
      };
      $('#addpm').onclick = function (ev) { ev.preventDefault(); pmEdit(); };
      $$('[data-pme]', main).forEach(function (b) { b.onclick = function () { pmEdit(e.pm.find(function (x) { return x.id === +b.dataset.pme; })); }; });
    }).catch(C.fail);
  }, 'fleet');

  function repairRow(r) {
    return '<div class="item" data-rep="' + r.id + '"><span class="pill ' + PRC[r.priority] + '">' + esc(r.priority) + '</span><div class="grow"><div class="t">' + (r.tag ? esc(r.tag) + ' · ' : '') + esc(r.title) + '</div><div class="s">' + esc(r.reported_by) + ' · ' + esc(C.when(r.created_at)) + (r.assigned_to ? ' · ' + esc(r.assigned_to) : '') + '</div></div>' +
      '<span class="pill ' + (r.status === 'done' ? 'g' : r.status === 'parts' ? 'a' : 'b') + '">' + esc(r.status === 'parts' ? 'waiting parts' : r.status) + '</span></div>';
  }

  C.route('/repairs', function (main) {
    var st = 'open';
    var draw = function () {
      C.api('/api/repairs?status=' + st).then(function (j) {
        main.innerHTML = '<h1 class="pg">' + t('Repairs') + '<span class="sp"></span><button class="btn sm brass" id="rp">' + t('Report a problem') + '</button></h1><div class="seg">' + [['open', 'Open'], ['parts', 'Waiting parts'], ['done', 'Done'], ['all', 'All']].map(function (x) { return '<button data-s="' + x[0] + '" class="' + (x[0] === st ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          (j.repairs.length ? '<div class="card list">' + j.repairs.map(repairRow).join('') + '</div>' : '<div class="empty">None.</div>');
        $$('[data-s]', main).forEach(function (b) { b.onclick = function () { st = b.dataset.s; draw(); }; });
        $$('[data-rep]', main).forEach(function (el) { el.onclick = function () { repairSheet(j.repairs.find(function (r) { return r.id === +el.dataset.rep; }), draw); }; });
        $('#rp').onclick = function () { C.reportProblem({}, draw); };
      }).catch(C.fail);
    };
    draw();
  }, 'fleet');

  function repairSheet(r, after) {
    var shop = C.isShop();
    var html = '<p><b>' + esc(r.title) + '</b><br><span class="small muted">' + esc(r.reported_by) + ' · ' + esc(C.when(r.created_at)) + '</span></p>' + (r.description ? '<p class="small">' + esc(r.description) + '</p>' : '') +
      (r.ai_json ? '' : '') + (shop ? '<div class="grid2"><label class="f"><span>' + t('Status') + '</span><select name="status">' + [['open', 'Open'], ['working', 'Working on it'], ['parts', 'Waiting on parts'], ['done', 'Fixed']].map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === r.status ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>' + t('Priority') + '</span><select name="priority">' + ['down', 'high', 'normal', 'low'].map(function (s) { return '<option' + (s === r.priority ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f"><span>Assigned to</span><input name="assigned_to" value="' + esc(r.assigned_to || '') + '"></label><label class="f"><span>What was done</span><textarea name="fix">' + esc(r.fix || '') + '</textarea></label>' +
      '<div class="grid3"><label class="f"><span>Labor hrs</span><input type="number" step="0.25" name="labor_hours" value="' + (r.labor_hours || '') + '"></label><label class="f"><span>Parts $</span><input type="number" name="parts_cost" value="' + (r.parts_cost || '') + '"></label><label class="f"><span>Vendor $</span><input type="number" name="vendor_cost" value="' + (r.vendor_cost || '') + '"></label></div>' +
      '<label class="f"><span>Parts used</span><input name="parts" value="' + esc(r.parts || '') + '"></label><div class="btns"><button class="btn" id="sv">' + t('Save') + '</button><button class="btn ghost" id="ai">✦ Diagnose</button></div><div id="aiout"></div>' : '<span class="pill">' + esc(r.status) + '</span>');
    C.sheet(t('Repairs') + ' #' + r.id, html, function (root, close) {
      if (!shop) return;
      $('#sv', root).onclick = function () { C.api('/api/repairs/' + r.id, { method: 'PUT', body: C.formData(root) }).then(function () { close(); after && after(); }).catch(C.fail); };
      $('#ai', root).onclick = function () { aiRepair({ equipment_id: r.equipment_id, problem: r.title + '. ' + (r.description || '') }, $('#aiout', root)); };
    });
  }

  function aiRepair(body, out) {
    out.innerHTML = '<div class="card ai"><div class="muted">Working through it…</div></div>';
    C.api('/api/ai/repair', { body: body }).then(function (j) {
      var x = j.result;
      out.innerHTML = '<div class="card ai"><h3>✦ Likely causes</h3><p class="small">' + esc(x.summary || '') + '</p>' + (x.likely || []).map(function (l) { return '<p class="small"><b>' + esc(l.cause) + '</b><br>' + esc(l.why) + (l.check ? '<br><i>Check: ' + esc(l.check) + '</i>' : '') + '</p>'; }).join('') +
        (x.steps && x.steps.length ? '<b>Steps</b><ol class="small">' + x.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' : '') +
        (x.parts && x.parts.length ? '<p class="small"><b>Parts:</b> ' + x.parts.map(esc).join(', ') + '</p>' : '') + (x.quality_of_cut ? '<p class="small"><b>Cut quality:</b> ' + esc(x.quality_of_cut) + '</p>' : '') +
        (x.safety ? '<div class="warnbox small">' + esc(x.safety) + '</div>' : '') + '</div>';
    }).catch(function (e) { out.innerHTML = '<div class="warnbox">' + esc(e.message) + '</div>'; });
  }

  C.reportProblem = function (o, after) {
    o = o || {};
    C.load(['equipment']).then(function (c) {
      var photo = null;
      C.sheet(t('Report a problem'), '<label class="f"><span>' + t('Machine') + '</span><select name="equipment_id">' + C.opts(c.equipment.filter(function (e) { return e.status !== 'retired'; }), o.equipment_id, function (e) { return e.tag + ' · ' + e.name; }, null, t('Pick a machine')) + '</select></label>' +
        '<label class="f"><span>' + t('What is wrong?') + '</span><input name="title" placeholder="Leaking hydraulic oil, cutting uneven, won\'t start"></label><label class="f"><span>' + t('Details') + '</span><textarea name="description"></textarea></label>' +
        '<label class="f"><span>' + t('Priority') + '</span><select name="priority"><option value="normal">' + t('Normal') + '</option><option value="high">' + t('High') + '</option><option value="down">' + t('Down, cannot use') + '</option><option value="low">' + t('Low') + '</option></select></label>' +
        '<div class="btns"><button class="btn ghost" id="ph">📷 ' + t('Photo') + '</button>' + (C.S.config.ai ? '<button class="btn ghost" id="ai">✦ ' + t('Diagnose with AI') + '</button>' : '') + '</div><div id="pv"></div><div id="aiout"></div><br><button class="btn block brass" id="sv">' + t('Send') + '</button>', function (r, close) {
        $('#ph', r).onclick = function () { C.pickPhoto(function (d) { photo = d; $('#pv', r).innerHTML = '<img class="photo-prev" src="' + d + '">'; }); };
        if ($('#ai', r)) $('#ai', r).onclick = function () { var b = C.formData(r); aiRepair({ equipment_id: b.equipment_id, problem: b.title + '. ' + b.description, photo: photo }, $('#aiout', r)); };
        $('#sv', r).onclick = function () {
          var b = C.formData(r); b.photo = photo;
          C.api('/api/repairs', { body: b }).then(function () { close(); C.bust('equipment'); C.toast(t('Problem reported')); after && after(); }).catch(C.fail);
        };
      });
    });
  };

  C.hoursSheet = function (e, after) {
    C.load(['equipment']).then(function (c) {
      C.sheet(t('Enter hours'), '<label class="f"><span>' + t('Machine') + '</span><select name="id">' + C.opts(c.equipment.filter(function (x) { return x.status !== 'retired'; }), e && e.id, function (x) { return x.tag + ' · ' + x.name + ' (' + x.hours + ')'; }, null, t('Pick a machine')) + '</select></label>' +
        '<label class="f"><span>' + t('Hour meter') + '</span><input type="number" step="0.1" name="hours" inputmode="decimal" value="' + (e ? e.hours : '') + '"></label><button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
        $('#sv', r).onclick = function () { var b = C.formData(r); C.api('/api/equipment/' + b.id + '/hours', { body: { hours: b.hours } }).then(function () { close(); C.bust('equipment'); C.toast(t('Saved')); after && after(); }).catch(C.fail); };
      });
    });
  };

  function machineSheet(e, after) {
    e = e || { kind: 'greens_mower', status: 'ready' };
    var f = function (k, label, type) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="' + type + '" step="any"' : '') + ' value="' + esc(e[k] == null ? '' : e[k]) + '"></label>'; };
    C.sheet(e.id ? 'Edit machine' : 'New machine', '<div class="grid2">' + f('tag', 'Tag (GM-1, FM-2)') + f('name', 'Name') + '</div><label class="f"><span>Type</span><select name="kind">' + Object.keys(KINDS).map(function (k) { return '<option value="' + k + '"' + (k === e.kind ? ' selected' : '') + '>' + KINDS[k] + '</option>'; }).join('') + '</select></label>' +
      '<div class="grid2">' + f('make', 'Make') + f('model', 'Model') + '</div><div class="grid3">' + f('year', 'Year') + f('serial', 'Serial') + f('engine', 'Engine') + '</div>' +
      '<div class="grid3">' + (e.id ? '' : f('hours', 'Hour meter now', 'number')) + f('reels', 'Reels (0 if none)', 'number') + f('hoc', 'Height of cut') + '</div><div class="grid2">' + f('purchase_date', 'Purchased', 'date') + f('purchase_cost', 'Purchase cost $', 'number') + '</div>' +
      '<label class="f"><span>' + t('Notes') + '</span><textarea name="notes">' + esc(e.notes || '') + '</textarea></label>' + (e.id ? '' : '<p class="tiny muted">New machines start with oil, air filter, hydraulic, grease and backlap service items. Edit them after.</p>') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
      $('#sv', r).onclick = function () { (e.id ? C.api('/api/equipment/' + e.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/equipment', { body: C.formData(r) })).then(function (j) { close(); C.bust('equipment'); after(j.id || e.id); }).catch(C.fail); };
    });
  }

  // Printable QR tag. Point a phone camera at it, or write the same link to an NFC sticker.
  function qrSheet(e) {
    var url = location.origin + '/#/e/' + encodeURIComponent(e.tag);
    var draw = function () {
      var q = window.qrcode(0, 'M'); q.addData(url); q.make();
      C.sheet('QR tag · ' + e.tag, '<div style="text-align:center;background:#fff;padding:16px;border-radius:12px" id="tag"><div style="font-family:var(--serif);font-size:22px;font-weight:700">' + esc(e.tag) + '</div><div class="small">' + esc(e.name) + '</div>' + q.createSvgTag(6, 8) + '<div class="tiny muted">Scan for service, hours and problems</div></div>' +
        '<p class="small muted">For an NFC sticker, write this link to the tag with any NFC writer app: <br><code>' + esc(url) + '</code></p><button class="btn block" onclick="var w=open();w.document.write(document.getElementById(\'tag\').outerHTML);w.print()">Print tag</button>');
    };
    if (window.qrcode) return draw();
    var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js'; s.onload = draw; document.head.appendChild(s);
  }

  /* parts room */
  C.route('/parts', function (main) {
    var draw = function () {
      C.api('/api/parts').then(function (j) {
        main.innerHTML = '<h1 class="pg">Parts room<span class="sp"></span><button class="btn sm" id="add">+ Part</button></h1>' + (j.parts.length ? '<div class="card list">' + j.parts.map(function (p) {
          var low = p.reorder_at && p.on_hand <= p.reorder_at;
          return '<div class="item" data-id="' + p.id + '"><div class="grow"><div class="t">' + esc(p.name) + '</div><div class="s">' + esc([p.part_no, p.fits, p.vendor, p.bin && 'bin ' + p.bin].filter(Boolean).join(' · ')) + '</div></div><b' + (low ? ' style="color:#9A2A23"' : '') + '>' + C.num(p.on_hand, 0) + '</b></div>';
        }).join('') + '</div>' : '<div class="empty">No parts yet.</div>');
        var edit = function (p) {
          p = p || {};
          var f = function (k, label, type) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="number" step="any"' : '') + ' value="' + esc(p[k] == null ? '' : p[k]) + '"></label>'; };
          C.sheet(p.id ? p.name : 'New part', f('name', 'Part') + '<div class="grid2">' + f('part_no', 'Part number') + f('fits', 'Fits') + '</div><div class="grid2">' + f('vendor', 'Vendor') + f('bin', 'Bin / shelf') + '</div><div class="grid3">' + f('on_hand', 'On hand', 1) + f('reorder_at', 'Reorder at', 1) + f('unit_cost', 'Cost $', 1) + '</div>' +
            '<div class="btns"><button class="btn" id="sv">' + t('Save') + '</button>' + (p.id ? '<button class="btn red" id="dl">' + t('Delete') + '</button>' : '') + '</div>', function (r, close) {
            $('#sv', r).onclick = function () { (p.id ? C.api('/api/parts/' + p.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/parts', { body: C.formData(r) })).then(function () { close(); draw(); }).catch(C.fail); };
            if ($('#dl', r)) $('#dl', r).onclick = function () { C.api('/api/parts/' + p.id, { method: 'DELETE' }).then(function () { close(); draw(); }); };
          });
        };
        $('#add').onclick = function () { edit(); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { edit(j.parts.find(function (p) { return p.id === +el.dataset.id; })); }; });
      }).catch(C.fail);
    };
    draw();
  }, 'fleet');
})(CIQ);
