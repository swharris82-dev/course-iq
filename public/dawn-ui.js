/* The Dawn Plan and check strips. The screens show suggestions; every call is
   the superintendent's, and the label and the applicator decide on spraying. */
(function (C) {
  var esc = C.esc, $ = C.$, $$ = C.$$, hm = C.hm;
  var CART = { full: ['Anywhere', 'g'], ninety: ['90°', 'a'], path_only: ['Path', 'r'] };
  var FROST = { likely: ['Frost likely', 'r'], possible: ['Freeze possible', 'a'], watch: ['Close to freezing', 'b'], none: ['No frost expected', 'g'] };
  var day = null;
  var compass = function (d) { return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((d || 0) / 45) % 8]; };
  var list = function (a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; };

  function playCard(p) {
    var START = { one: 'off hole 1', two: 'off 1 and 10', shotgun: 'shotgun' };
    return '<div class="card"><div class="row"><div class="grow"><h3>' + (p.first_tee ? 'First tee time ' + hm(p.first_tee) + ', ' + START[p.start] : 'When does play start?') + '</h3><div class="small muted">' +
      (p.first_tee ? (p.crew_start ? 'Crew starts ' + hm(p.crew_start) + '. ' : '') + (p.set ? '' : 'Copied from an earlier day. Check it.') : 'Enter the first tee time and the plan works back from it.') + '</div></div>' +
      (C.isMgr() ? '<button class="btn sm' + (p.set ? ' ghost' : '') + '" id="play">' + (p.set ? 'Change' : 'Set') + '</button>' : '') + '</div></div>';
  }
  function aheadCard(d) {
    var h = '<h2 class="sec">Ahead of play</h2>';
    if (!d.play.first_tee) return h + '<div class="card small muted">Needs a first tee time.</div>';
    if (!d.ahead.length) return h + '<div class="card small muted">' + (d.has_board ? 'No course jobs left to run.' : 'No job board for this day yet. <a href="#/crew">Make one on Crew</a>.') + '</div>';
    var bad = d.ahead.filter(function (j) { return j.state === 'caught'; }).length;
    return h + '<div class="card"><p class="small" style="margin-top:0"><b>' + (bad ? bad + ' job' + (bad > 1 ? 's get' : ' gets') + ' caught by the first group.' : 'Every job stays ahead of the first group.') + '</b></p>' + (d.frost && /likely|possible/.test(d.frost.level) ? '<div class="warnbox">Frost may keep the crew off the turf ' + (d.frost.all_clear ? 'until about ' + hm(d.frost.all_clear) : 'all morning') + '. These start times don’t count that, so check with the pro shop about a delay.</div>' : '') + d.ahead.map(function (j) {
      var pill = j.state === 'caught' ? '<span class="pill r">caught on ' + j.caught_hole + '</span>' : j.state === 'tight' ? '<span class="pill a">' + j.margin + ' min to spare</span>' : '<span class="pill g">' + j.margin + ' min ahead</span>';
      return '<div class="row" style="padding:8px 0;border-top:1px solid var(--edge)"><div class="grow"><b>' + esc(LANG === 'es' && j.job_es ? j.job_es : j.job) + '</b> · ' + esc(j.who) + '<div class="tiny muted">' + (j.holes === 'all 18' ? 'All 18 holes' : 'Holes ' + esc(j.holes)) + ', ' + hm(j.start) + ' to ' + hm(j.finish) + '. ' +
        (j.learned ? 'Time learned from ' + j.learned + ' past jobs.' : 'Uses the usual time from the job list.') + '</div>' +
        (j.state !== 'ok' && j.status !== 'working' ? '<div class="small">Start by <b>' + hm(j.start_by) + '</b>' + (j.split ? ', or split it between ' + j.split + ' people.' : ' to stay ahead.') + '</div>' : '') + '</div>' + pill + '</div>';
    }).join('') + '</div>';
  }
  function windCard(d) {
    var h = '<h2 class="sec">Wind lanes for spraying greens</h2>', w = d.wind;
    if (!d.mapped) return h + '<div class="card small muted">Put the greens on the map first: Map, then Import course.</div>';
    if (!w) return h + '<div class="card small muted">No hourly weather for this morning yet. It loads every 3 hours, up to 2 days ahead.</div>';
    var why = {}; w.hold.forEach(function (g) { (why[g.why] = why[g.why] || []).push(g.hole); });
    var go = w.order.filter(function (x) { return x.greens.length; });
    return h + '<div class="card">' + (d.places.length ? '' : '<div class="infobox">Mark the pool, patio and nearby homes so the plan can keep drift away from them: Map, tap ＋, then People place.</div>') +
      (go.length ? go.map(function (x) { return '<div class="row" style="padding:7px 0;border-bottom:1px solid var(--edge)"><b style="min-width:74px">' + hm(x.at) + '</b><div class="grow">Greens <b>' + list(x.greens) + '</b><div class="tiny muted">Wind from the ' + compass(x.dir) + ' ' + x.wind + ' mph, gusts ' + x.gust + '</div></div></div>'; }).join('') : '<p class="small" style="margin-top:0"><b>No good hour to spray greens this morning.</b></p>') +
      (w.hold.length ? '<p class="small"><b>Hold:</b> ' + Object.keys(why).map(function (k) { return list(why[k]) + ' (' + esc(k) + ')'; }).join('; ') + '</p>' : '') +
      '<p class="tiny muted">Holds over ' + d.settings.wind + ' mph wind or ' + d.settings.gust + ' mph gusts, when wind blows toward people within ' + d.settings.yards + ' yards, until frost lifts, and where golfers would be. Forecast wind can be wrong: measure it at the green. The label and the licensed applicator decide.</p></div>';
  }
  function frostCard(d) {
    var h = '<h2 class="sec">Frost, green by green</h2>', f = d.frost;
    if (!f) return h + '<div class="card small muted">No hourly weather for this night yet.</div>';
    var x = FROST[f.level], bad = f.greens.filter(function (g) { return g.level === 'likely' || g.level === 'possible'; }).sort(function (a, b) { return (a.lift || '99') < (b.lift || '99') ? -1 : 1; });
    var nine = f.front && f.back && f.front !== f.back ? (f.front < f.back ? 'The front nine should clear first, about ' + hm(f.front) + '.' : 'The back nine should clear first, about ' + hm(f.back) + '.') : '';
    return h + '<div class="card"><div class="row"><h3 class="grow">' + (bad.length && f.all_clear ? 'All greens clear about ' + hm(f.all_clear) : bad.length ? 'It may not lift this morning' : 'Coldest turf about ' + Math.min.apply(null, f.greens.map(function (g) { return g.low; }).concat([99])) + '°F') + '</h3><span class="pill ' + x[1] + '">' + x[0] + '</span></div>' +
      (nine ? '<p class="small">' + nine + '</p>' : '') + (bad.length ? '<div class="chips">' + bad.map(function (g) { return '<span class="pill">' + g.hole + ': ' + (g.lift ? hm(g.lift) : '?') + '</span>'; }).join('') + '</div>' : '') +
      '<p class="tiny muted">An estimate from air temperature, clouds, wind and how low each green sits. It does not see tree shade yet. Look before anyone walks on the turf.</p>' +
      (C.isMgr() && bad.length ? '<button class="btn sm ghost" id="lifted">Log when it lifted</button>' : '') + '</div>';
  }
  function cartCard(d) {
    var h = '<h2 class="sec">Carts, hole by hole</h2>', c = d.carts;
    if (!c) return h + '<div class="card small muted">No hourly weather for this day yet.</div>';
    var said = {}; d.calls.forEach(function (x) { if (x.kind === 'cart') said[x.hole] = ['full', 'ninety', 'path_only'][x.actual]; });
    return h + '<div class="card"><p class="small" style="margin-top:0">Rain, last 3 days: <b>' + C.num(c.rain_72h, 2) + '"</b>. ' + (C.isMgr() ? 'Tap a hole to change the call.' : '') + '</p><div class="chips" id="carts">' + c.holes.map(function (x) {
      var v = said[x.hole] || x.call; return '<button class="pill ' + CART[v][1] + '" data-h="' + x.hole + '" data-v="' + v + '" style="cursor:pointer">' + x.hole + ' · ' + CART[v][0] + '</button>';
    }).join('') + '</div><p class="tiny muted">Worked out from rain, drying and low spots on the slope map. Your calls teach it which holes stay wet.</p>' +
      (C.isMgr() ? '<div class="btns"><button class="btn sm" id="csave">Save my calls</button><button class="btn sm ghost" id="cpost">Put on the member page</button></div>' : '') + '</div>';
  }
  C.dawnHtml = function (d) {
    return '<h1 class="pg">Dawn Plan</h1><div class="row" style="margin-bottom:12px"><button class="btn sm ghost" id="dp">‹</button><b class="grow" style="text-align:center">' + esc(C.dayName(d.day, true)) + '</b><button class="btn sm ghost" id="dn">›</button></div>' +
      playCard(d.play) + aheadCard(d) + windCard(d) + frostCard(d) + cartCard(d) + (C.isMgr() ? '<button class="btn ghost block" id="tune">Adjust the plan’s numbers</button>' : '');
  };

  C.route('/dawn', function (main) {
    // After noon, tomorrow is the morning that matters.
    if (!day) day = new Date().getHours() >= 12 ? C.shift(C.today(), 1) : C.today();
    var draw = function () {
      C.api('/api/dawn?day=' + day).then(function (d) { main.innerHTML = C.dawnHtml(d); bind(d); }).catch(C.fail);
    };
    var bind = function (d) {
      $('#dp').onclick = function () { day = C.shift(day, -1); draw(); };
      $('#dn').onclick = function () { day = C.shift(day, 1); draw(); };
      if ($('#play')) $('#play').onclick = function () {
        var p = d.play;
        C.sheet('Start of play', '<div class="grid2"><label class="f"><span>First tee time</span><input type="time" name="first_tee" value="' + esc(p.first_tee || '08:00') + '"></label><label class="f"><span>Crew starts</span><input type="time" name="crew_start" value="' + esc(p.crew_start || '05:30') + '"></label></div>' +
          '<label class="f"><span>Groups go off</span><select name="start"><option value="one">Hole 1</option><option value="two"' + (p.start === 'two' ? ' selected' : '') + '>Holes 1 and 10</option><option value="shotgun"' + (p.start === 'shotgun' ? ' selected' : '') + '>Shotgun, every hole</option></select></label><button class="btn block" id="sv">Save</button>', function (r, close) {
          $('#sv', r).onclick = function () { C.api('/api/dawn/play', { method: 'PUT', body: Object.assign(C.formData(r), { day: d.day }) }).then(function () { close(); draw(); }).catch(C.fail); };
        });
      };
      if ($('#tune')) $('#tune').onclick = function () {
        var o = d.settings, f = function (k, label, v) { return '<label class="f"><span>' + label + '</span><input type="number" name="' + k + '" value="' + v + '"></label>'; };
        C.sheet('Adjust the plan’s numbers', f('pace_min', 'Minutes per hole for the first group', o.pace) + f('greens_per_hour', 'Greens you can spray in an hour', o.perHour) + f('wind_hold', 'Hold sprays above this wind (mph)', o.wind) + f('gust_hold', 'Hold sprays above this gust (mph)', o.gust) + f('drift_yards', 'Keep drift from people within (yards)', o.yards) +
          '<p class="tiny muted">If a label sets a lower wind limit, the label wins.</p><button class="btn block" id="sv">Save</button>', function (r, close) {
          if (!C.isSuper()) { $('#sv', r).disabled = true; $('#sv', r).textContent = 'Only the superintendent can change these'; }
          $('#sv', r).onclick = function () { C.api('/api/settings', { method: 'PUT', body: C.formData(r) }).then(function () { close(); draw(); }).catch(C.fail); };
        });
      };
      if ($('#lifted')) $('#lifted').onclick = function () {
        C.sheet('When did frost lift?', '<p class="small muted">Fill in the greens you saw. Each one makes the next estimate for that green better.</p>' + d.frost.greens.map(function (g) { return '<div class="row" style="margin-bottom:6px"><b class="grow">Green ' + g.hole + '</b><input type="time" data-g="' + g.hole + '" style="width:150px"></div>'; }).join('') + '<button class="btn block" id="sv">Save</button>', function (r, close) {
          $('#sv', r).onclick = function () {
            var calls = $$('[data-g]', r).filter(function (x) { return x.value; }).map(function (x) { return { hole: +x.dataset.g, actual: x.value }; });
            if (!calls.length) return C.toast('Enter at least one time', true);
            C.api('/api/dawn/calls', { body: { day: d.day, kind: 'frost', calls: calls } }).then(function () { close(); C.toast('Saved'); draw(); }).catch(C.fail);
          };
        });
      };
      var chips = $$('#carts [data-h]');
      var calls = function (k) { return chips.map(function (b) { var o = { hole: +b.dataset.h }; o[k] = b.dataset.v; return o; }); };
      if (C.isMgr()) chips.forEach(function (b) {
        b.onclick = function () { var o = ['full', 'ninety', 'path_only'], v = o[(o.indexOf(b.dataset.v) + 1) % 3]; b.dataset.v = v; b.className = 'pill ' + CART[v][1]; b.textContent = b.dataset.h + ' · ' + CART[v][0]; };
      });
      if ($('#csave')) $('#csave').onclick = function () { C.api('/api/dawn/calls', { body: { day: d.day, kind: 'cart', calls: calls('actual') } }).then(function () { C.toast('Saved'); draw(); }).catch(C.fail); };
      if ($('#cpost')) $('#cpost').onclick = function () {
        if (d.day !== C.today()) return C.toast('The member page shows today. Post this in the morning.', true);
        if (!confirm('Put these cart calls on the member page now? They replace the message there.')) return;
        C.api('/api/dawn/carts/post', { body: { calls: calls('call') } }).then(function (w) { C.toast('Posted. ' + (w.message || '')); }).catch(C.fail);
      };
    };
    draw();
  }, 'crew');

  /* ---------- check strips ---------- */
  C.stripSheet = function (o, after) {
    o = o || {}; var lat = null, lng = null;
    var f = function (k, label, v, ph, type) { return '<label class="f"><span>' + label + '</span><input name="' + k + '"' + (type ? ' type="' + type + '"' : '') + ' value="' + esc(v || '') + '" placeholder="' + esc(ph || '') + '"></label>'; };
    C.sheet('New check strip', '<p class="small muted">Lay a sheet of plywood on the turf before you spray, then paint small dots at its corners. That patch shows what the turf does without the product.</p>' + f('product', 'Product sprayed around it', o.product) + f('target', 'Aimed at', o.target, 'Dollar spot') + f('place', 'Where the strip is', o.place, '12 green, back left') + f('day', 'Sprayed on', o.day || C.today(), '', 'date') +
      '<button class="btn sm ghost" id="gps">Use my location</button><div style="height:10px"></div><button class="btn block" id="sv">Save</button>', function (r, close) {
      $('#gps', r).onclick = function () { navigator.geolocation.getCurrentPosition(function (p) { lat = p.coords.latitude; lng = p.coords.longitude; C.toast('Location added'); }, function (e) { C.toast(e.message, true); }, { enableHighAccuracy: true, timeout: 15000 }); };
      $('#sv', r).onclick = function () { C.api('/api/strips', { body: Object.assign(C.formData(r), { application_id: o.application_id, lat: lat, lng: lng }) }).then(function () { close(); C.toast('Saved. First look in 7 days.'); after && after(); }).catch(C.fail); };
    });
  };
  C.stripsHtml = function (d) {
    return '<h1 class="pg">Check strips<span class="sp"></span>' + (C.isMgr() ? '<button class="btn sm" id="add">+ Strip</button>' : '') + '</h1>' +
      '<h2 class="sec">Worth it here?</h2><div class="card">' + (d.proven.length ? d.proven.map(function (p) {
        return '<div style="padding:8px 0;border-bottom:1px solid var(--edge)"><b>' + esc(p.product) + '</b>' + (p.target ? ' on ' + esc(p.target) : '') + '<div class="small">Damaged turf: <b>' + p.treated + '%</b> sprayed, <b>' + p.untreated + '%</b> not sprayed</div><div class="tiny muted">' + p.strips + ' strip' + (p.strips > 1 ? 's' : '') + ', ' + p.looks + ' look' + (p.looks > 1 ? 's' : '') + '.' + (p.enough ? '' : ' Too few to judge. Aim for 3 strips.') + '</div></div>';
      }).join('') : '<p class="small muted">Leave a small unsprayed strip next to a treatment and score both. After a few, this shows which products earn their cost on your turf.</p>') + '</div>' +
      '<h2 class="sec">Strips</h2><div class="card list">' + (d.strips.map(function (s) {
        return '<div class="item" data-s="' + s.id + '"><div class="grow"><div class="t">' + esc(s.place) + '</div><div class="s">' + esc(s.product) + ' · sprayed ' + esc(C.dayName(s.day)) + ' · ' + s.looks.length + ' look' + (s.looks.length === 1 ? '' : 's') + '</div></div>' + (s.due ? '<span class="pill a">look now</span>' : s.next ? '<span class="pill">look ' + esc(C.dayName(s.next)) + '</span>' : '<span class="pill g">done</span>') + '</div>';
      }).join('') || '<div class="empty small">No strips yet.</div>') + '</div>';
  };
  C.route('/strips', function (main) {
    var draw = function () {
      C.api('/api/strips').then(function (d) {
        main.innerHTML = C.stripsHtml(d);
        if ($('#add')) $('#add').onclick = function () { C.stripSheet({}, draw); };
        $$('[data-s]', main).forEach(function (el) { el.onclick = function () {
          var s = d.strips.find(function (x) { return x.id === +el.dataset.s; });
          C.sheet(s.place, s.looks.map(function (l) { return '<p class="small"><b>' + esc(C.dayName(l.day)) + ':</b> ' + l.treated + '% sprayed, ' + l.untreated + '% not. ' + esc(l.notes) + ' <span class="muted">' + esc(l.by) + '</span></p>'; }).join('') +
            (s.status === 'open' ? '<div class="grid2"><label class="f"><span>% damaged, sprayed side</span><input type="number" min="0" max="100" name="treated"></label><label class="f"><span>% damaged, strip</span><input type="number" min="0" max="100" name="untreated"></label></div><label class="f"><span>Notes</span><input name="notes"></label><button class="btn block" id="sv">Save this look</button>' : ''), function (r, close) {
            if ($('#sv', r)) $('#sv', r).onclick = function () { C.api('/api/strips/' + s.id + '/look', { body: C.formData(r) }).then(function () { close(); draw(); }).catch(C.fail); };
          });
        }; });
      }).catch(C.fail);
    };
    draw();
  }, 'spray');
})(CIQ);
