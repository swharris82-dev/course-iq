/* Crew: the daily job board, job timers, labor reports, shop TV and kiosk links, job list. */
(function (C) {
  var esc = C.esc, t = window.t, $ = C.$, $$ = C.$$;
  var crewDay = C.today();

  C.jobCard = function (a, mine) {
    var task = (LANG === 'es' && a.task_name_es) ? a.task_name_es : (a.task_name || a.task_text);
    var st = a.status;
    var btn = '';
    if (mine || C.isMgr()) {
      if (st === 'assigned') btn = '<button class="btn sm" data-start="' + a.id + '">' + t('Start') + '</button>';
      else if (st === 'working') btn = '<button class="btn sm brass" data-stop="' + a.id + '">' + t('Finish') + '</button>';
      else if (st === 'done') btn = a.flag === 'long' && C.isMgr() ? '<span class="pill a">✓ ' + Math.round(a.minutes) + ' min · check time</span>' : '<span class="pill g">✓ ' + Math.round(a.minutes) + ' min</span>';
      else btn = '<span class="pill">' + t('Skipped') + '</span>';
    }
    return '<div class="job ' + st + '" style="border-left-color:' + esc(a.task_color || '#2E7D4F') + '" data-job="' + a.id + '">' +
      (C.isMgr() && !mine ? '<span class="handle" title="Drag to reorder">⋮⋮</span>' : '') +
      '<div class="grow"' + (C.isMgr() && !mine ? ' data-edit="' + a.id + '" style="cursor:pointer"' : '') + '>' +
      (!mine ? '<div class="who">' + esc(a.staff_name || 'Unassigned') + '</div>' : '') +
      '<div class="what">' + esc(task) + (a.area_name ? ' · <span class="mid">' + esc(a.area_name) + '</span>' : '') + '</div>' +
      '<div class="small muted">' + (a.eq_tag ? '<span class="pill' + (a.eq_status === 'down' ? ' r' : '') + '">' + esc(a.eq_tag) + (a.eq_status === 'down' ? ' DOWN' : '') + '</span> ' : '') + esc(a.notes || '') +
      (st === 'working' ? ' <span class="pill g">● ' + t('Working') + ' since ' + C.clock(a.started_at) + '</span>' : '') + '</div></div>' + btn + '</div>';
  };
  C.bindJobs = function (root, after) {
    $$('[data-start]', root).forEach(function (b) { b.onclick = function () { C.api('/api/assignments/' + b.dataset.start + '/start', { body: {} }).then(after).catch(C.fail); }; });
    $$('[data-stop]', root).forEach(function (b) { b.onclick = function () { C.api('/api/assignments/' + b.dataset.stop + '/stop', { body: {} }).then(after).catch(C.fail); }; });
  };

  function jobSheet(boardId, job, after) {
    C.load(['staff', 'tasks', 'areas', 'equipment']).then(function (c) {
      job = job || {};
      var staff = c.staff.filter(function (s) { return s.active; });
      var html = '<label class="f"><span>Who</span><select name="staff_id">' + C.opts(staff, job.staff_id, function (s) { return s.name + ' · ' + s.position; }, null, 'Unassigned') + '</select></label>' +
        '<label class="f"><span>' + t('Job') + '</span><select name="task_id">' + C.opts(c.tasks, job.task_id, function (x) { return x.name + (x.name_es ? ' / ' + x.name_es : ''); }, null, 'Pick a job') + '</select></label>' +
        '<label class="f"><span>' + t('Area') + '</span><select name="area_id">' + C.opts(c.areas, job.area_id, function (x) { return x.name; }, null, '—') + '</select></label>' +
        '<label class="f"><span>' + t('Machine') + '</span><select name="equipment_id">' + C.opts(c.equipment.filter(function (e) { return e.status !== 'retired'; }), job.equipment_id, function (e) { return e.tag + ' · ' + e.name + (e.status === 'down' ? ' (DOWN)' : ''); }, null, 'None') + '</select></label>' +
        '<label class="f"><span>' + t('Notes') + ' (holes, pattern, special instructions)</span><input name="notes" value="' + esc(job.notes || '') + '"></label>' +
        (job.flag === 'long' ? '<div class="warnbox">This timer ran more than 12 hours, so it was probably forgotten. The usual time for the job is filled in. Fix it if you know better, then Save.</div>' : '') +
        (job.id ? '<div class="grid2"><label class="f"><span>Minutes logged</span><input type="number" name="minutes" value="' + Math.round(job.minutes || 0) + '"></label><label class="f"><span>' + t('Status') + '</span><select name="status">' +
          ['assigned', 'working', 'done', 'skipped'].map(function (s) { return '<option' + (s === job.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label></div>' : '') +
        '<div class="btns"><button class="btn" id="sv">' + t('Save') + '</button>' + (job.id ? '<button class="btn ghost red" style="color:#fff" id="dl">' + t('Delete') + '</button>' : '<button class="btn ghost" id="svn">Save and add another</button>') + '</div>';
      C.sheet(job.id ? 'Edit job' : 'Add job', html, function (r, close) {
        // Picking a job fills in its usual area.
        $('[name=task_id]', r).onchange = function () {
          var tk = c.tasks.find(function (x) { return String(x.id) === this.value; }, this);
          if (tk && tk.area_kind && !$('[name=area_id]', r).value) { var ar = c.areas.find(function (a) { return a.kind === tk.area_kind; }); if (ar) $('[name=area_id]', r).value = ar.id; }
        };
        var save = function (again) {
          var b = C.formData(r); b.board_id = boardId;
          (job.id ? C.api('/api/assignments/' + job.id, { method: 'PUT', body: b }) : C.api('/api/assignments', { body: b })).then(function () {
            if (again) { $('[name=staff_id]', r).value = ''; $('[name=notes]', r).value = ''; C.toast(t('Saved')); after(); } else { close(); after(); }
          }).catch(C.fail);
        };
        $('#sv', r).onclick = function () { save(false); };
        if ($('#svn', r)) $('#svn', r).onclick = function () { save(true); };
        if ($('#dl', r)) $('#dl', r).onclick = function () { if (confirm('Delete this job?')) C.api('/api/assignments/' + job.id, { method: 'DELETE' }).then(function () { close(); after(); }).catch(C.fail); };
      });
    });
  }

  function boardSheet(board, after) {
    board = board || {};
    C.sheet(board.id ? 'Board details' : 'New board', '<label class="f"><span>' + t('Title') + '</span><input name="title" value="' + esc(board.title || (board.id ? '' : 'Morning')) + '" placeholder="Morning, Frost plan, Rain plan"></label>' +
      '<div class="grid2"><label class="f"><span>' + t('Hole locations') + '</span><input name="hole_loc" value="' + esc(board.hole_loc || '') + '" placeholder="Set 3, back"></label><label class="f"><span>' + t('Tee markers') + '</span><input name="tee_loc" value="' + esc(board.tee_loc || '') + '"></label></div>' +
      '<label class="f"><span>' + t('Mow pattern') + '</span><input name="mow_pattern" value="' + esc(board.mow_pattern || '') + '" placeholder="12 to 6, 10 to 4, 2 to 8"></label>' +
      '<label class="f"><span>Message to the crew (English)</span><textarea name="notes">' + esc(board.notes || '') + '</textarea></label>' +
      '<label class="f"><span>Mensaje al equipo (Español)</span><textarea name="notes_es">' + esc(board.notes_es || '') + '</textarea></label>' +
      (board.id ? '<label class="chk"><input type="checkbox" name="live"' + (board.live ? ' checked' : '') + '> Show on the shop TV</label><br>' : '<label class="f"><span>Start with the jobs from</span><select name="copy_from"><option value="">A blank board</option></select></label>') +
      '<div class="btns"><button class="btn" id="sv">' + t('Save') + '</button>' + (board.id ? '<button class="btn red" id="dl">Delete board</button>' : '') + '</div>', function (r, close) {
      if (!board.id) {
        // Offer the last week of boards to copy from.
        var days = []; for (var i = 1; i <= 7; i++) days.push(C.shift(crewDay, -i));
        Promise.all(days.map(function (d) { return C.api('/api/boards?day=' + d).then(function (j) { return j.boards; }); })).then(function (lists) {
          var sel = $('[name=copy_from]', r);
          lists.forEach(function (bs, i) { bs.forEach(function (b) { if (b.jobs.length) sel.insertAdjacentHTML('beforeend', '<option value="' + b.id + '">' + esc(C.dayName(days[i]) + ' · ' + b.title + ' (' + b.jobs.length + ' jobs)') + '</option>'); }); });
          if (sel.options.length > 1) sel.selectedIndex = 1;
        });
      }
      $('#sv', r).onclick = function () {
        var b = C.formData(r); b.day = crewDay;
        (board.id ? C.api('/api/boards/' + board.id, { method: 'PUT', body: b }) : C.api('/api/boards', { body: b })).then(function () { close(); after(); }).catch(C.fail);
      };
      if ($('#dl', r)) $('#dl', r).onclick = function () { if (confirm('Delete this board and its jobs?')) C.api('/api/boards/' + board.id, { method: 'DELETE' }).then(function () { close(); after(); }).catch(C.fail); };
    });
  }

  C.route('/crew', function (main) {
    var draw = function () {
      C.api('/api/boards?day=' + crewDay).then(function (j) {
        var html = '<h1 class="pg"><button class="btn sm ghost" id="prev">‹</button><span style="min-width:150px;text-align:center">' + esc(C.dayName(crewDay, true)) + '</span><button class="btn sm ghost" id="next">›</button><span class="sp"></span>' +
          (C.isMgr() ? '<button class="btn sm" id="nb">+ Board</button>' : '') + '</h1>';
        if (C.isMgr()) html += '<div class="btns" style="margin-bottom:12px"><a class="btn sm brass" href="#/dawn">Dawn Plan</a><a class="btn sm ghost" href="#/crew/labor">Labor & cost</a><a class="btn sm ghost" href="#/crew/tv">Shop TV & kiosk</a><a class="btn sm ghost" href="#/crew/time">Time clock</a></div>';
        if (!j.boards.length) html += '<div class="empty">No board for this day yet.' + (C.isMgr() ? ' Tap <b>+ Board</b> to start one, or copy yesterday\'s.' : '') + '</div>';
        j.boards.forEach(function (b) {
          var notes = LANG === 'es' && b.notes_es ? b.notes_es : b.notes;
          var done = b.jobs.filter(function (x) { return x.status === 'done'; }).length;
          html += '<div class="card"><div class="row"><h3 class="grow">' + esc(b.title) + ' <span class="small muted">' + done + '/' + b.jobs.length + ' done</span>' + (b.live ? '' : ' <span class="pill">hidden from TV</span>') + '</h3>' +
            (C.isMgr() ? '<button class="btn sm ghost" data-bedit="' + b.id + '">' + t('Edit') + '</button>' : '') + '</div>' +
            '<div class="boardinfo">' + (b.hole_loc ? '<span class="pill b">⛳ ' + esc(b.hole_loc) + '</span>' : '') + (b.tee_loc ? '<span class="pill b">Tees: ' + esc(b.tee_loc) + '</span>' : '') + (b.mow_pattern ? '<span class="pill g">Pattern: ' + esc(b.mow_pattern) + '</span>' : '') + '</div>' +
            (notes ? '<div class="infobox">' + esc(notes) + '</div>' : '') +
            '<div class="jobs" data-board="' + b.id + '">' + b.jobs.map(function (a) { return C.jobCard(a, false); }).join('') + '</div>' +
            (C.isMgr() ? '<button class="btn ghost block" data-add="' + b.id + '">+ Add job</button>' : '') + '</div>';
        });
        main.innerHTML = html;
        $('#prev').onclick = function () { crewDay = C.shift(crewDay, -1); draw(); };
        $('#next').onclick = function () { crewDay = C.shift(crewDay, 1); draw(); };
        if ($('#nb')) $('#nb').onclick = function () { boardSheet(null, draw); };
        $$('[data-add]', main).forEach(function (b) { b.onclick = function () { jobSheet(+b.dataset.add, null, draw); }; });
        $$('[data-bedit]', main).forEach(function (b) { b.onclick = function () { boardSheet(j.boards.find(function (x) { return x.id === +b.dataset.bedit; }), draw); }; });
        $$('[data-edit]', main).forEach(function (el) {
          el.onclick = function () {
            var job, bid; j.boards.forEach(function (b) { b.jobs.forEach(function (a) { if (a.id === +el.dataset.edit) { job = a; bid = b.id; } }); });
            jobSheet(bid, job, draw);
          };
        });
        C.bindJobs(main, draw);
        if (C.isMgr()) $$('.jobs', main).forEach(dragSort);
      }).catch(C.fail);
    };
    draw();
  }, 'crew');

  // Drag the ⋮⋮ handle to reorder jobs on a board.
  function dragSort(list) {
    var dragging = null;
    $$('.handle', list).forEach(function (h) {
      var row = h.closest('.job');
      h.addEventListener('pointerdown', function (e) { dragging = row; row.style.opacity = .5; h.setPointerCapture(e.pointerId); });
      h.addEventListener('pointermove', function (e) {
        if (dragging !== row) return;
        var over = document.elementFromPoint(e.clientX, e.clientY);
        var target = over && over.closest && over.closest('.job');
        if (target && target !== row && target.parentNode === list) {
          var r = target.getBoundingClientRect();
          list.insertBefore(row, e.clientY < r.top + r.height / 2 ? target : target.nextSibling);
        }
      });
      h.addEventListener('pointerup', function () {
        if (dragging !== row) return; row.style.opacity = 1; dragging = null;
        C.api('/api/assignments/reorder', { body: { ids: $$('.job', list).map(function (x) { return +x.dataset.job; }) } }).catch(C.fail);
      });
    });
  }

  /* labor */
  C.route('/crew/labor', function (main) {
    var range = 'month';
    var draw = function () {
      var to = C.today(), from = range === '7' ? C.shift(to, -6) : range === '30' ? C.shift(to, -29) : range === 'ytd' ? to.slice(0, 4) + '-01-01' : to.slice(0, 8) + '01';
      C.api('/api/labor?from=' + from + '&to=' + to).then(function (L) {
        var tot = L.total.cost || 0;
        var bars = function (list, key) {
          var max = Math.max.apply(null, list.map(function (x) { return x[key] || 0; }).concat([1]));
          return list.map(function (x) { return '<div style="margin:8px 0"><div class="row small"><b class="grow">' + esc(x.name) + '</b><span>' + C.num(x.hours) + ' h</span><span style="min-width:70px;text-align:right">' + C.money(x.cost) + '</span></div><div class="bar"><i style="width:' + (100 * (x[key] || 0) / max) + '%"></i></div></div>'; }).join('') || '<div class="empty small">No finished jobs in this range</div>';
        };
        main.innerHTML = '<h1 class="pg">Labor and cost</h1><div class="seg">' + [['7', '7 days'], ['30', '30 days'], ['month', 'This month'], ['ytd', 'Year to date']].map(function (x) { return '<button data-r="' + x[0] + '" class="' + (x[0] === range ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          '<div class="kpis"><div class="kpi"><b>' + C.num(L.total.hours, 0) + '</b><span>hours</span></div><div class="kpi"><b>' + C.money(tot) + '</b><span>labor cost</span></div><div class="kpi"><b>' + C.money(tot / Math.max(1, L.byDay.length)) + '</b><span>per working day</span></div></div>' +
          '<div class="card"><h3>Hours by day</h3>' + C.chart([{ name: 'Hours', color: '#2E7D4F', points: L.byDay.map(function (d) { return [C.dayName(d.name), +d.hours.toFixed(1)]; }) }], { min: 0 }) + '</div>' +
          '<div class="grid-desktop"><div class="card"><h3>By area</h3>' + bars(L.byArea, 'cost') + '</div><div class="card"><h3>By job</h3>' + bars(L.byTask, 'hours') + '</div></div>' +
          '<div class="card"><h3>By person</h3>' + bars(L.byStaff, 'hours') + '</div>';
        $$('[data-r]', main).forEach(function (b) { b.onclick = function () { range = b.dataset.r; draw(); }; });
      }).catch(C.fail);
    };
    draw();
  }, 'crew');

  /* time clock */
  C.route('/crew/time', function (main) {
    C.api('/api/punches?from=' + C.shift(C.today(), -13) + '&to=' + C.today()).then(function (j) {
      main.innerHTML = '<h1 class="pg">Time clock · 14 days</h1><div class="card scroll"><table class="t"><tr><th>Day</th><th>Name</th><th>In</th><th>Out</th><th class="n">Hours</th></tr>' +
        (j.punches.map(function (p) {
          var h = p.out_at ? (new Date(p.out_at.replace(' ', 'T') + 'Z') - new Date(p.in_at.replace(' ', 'T') + 'Z')) / 3600000 : null;
          return '<tr><td>' + esc(C.dayName(p.day)) + '</td><td>' + esc(p.name) + '</td><td>' + C.clock(p.in_at) + '</td><td>' + (p.out_at ? C.clock(p.out_at) : '<span class="pill g">on the clock</span>') + '</td><td class="n">' + (h != null ? C.num(h, 2) : '') + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="muted">No punches yet. Crew clock in on the shop kiosk with their PIN.</td></tr>') + '</table></div>';
    }).catch(C.fail);
  }, 'crew');

  /* shop TV and kiosk links */
  C.route('/crew/tv', function (main) {
    C.api('/api/boards?day=' + C.today()).then(function (j) {
      var base = location.origin;
      var tv = base + '/board.html?k=' + j.board_key, kiosk = base + '/board.html?k=' + j.board_key + '&mode=kiosk', cond = base + '/conditions.html';
      var box = function (title, url, desc) { return '<div class="card"><h3>' + title + '</h3><p class="small muted">' + desc + '</p><input readonly value="' + esc(url) + '" onclick="this.select()"><div class="btns" style="margin-top:8px"><a class="btn sm" target="_blank" href="' + esc(url) + '">Open</a><button class="btn sm ghost" data-copy="' + esc(url) + '">Copy link</button></div></div>'; };
      main.innerHTML = '<h1 class="pg">Shop TV and kiosk</h1>' +
        box('Shop TV job board', tv, 'Open this on the TV in the maintenance building. It shows today\'s jobs in English and Spanish, weather, hole locations and machines that are down, and refreshes itself every minute. No login needed, so keep the link inside the shop.') +
        box('Clock-in kiosk', kiosk, 'Put this on a tablet by the time clock. The crew types their 4-digit PIN to clock in, sees their jobs, and starts and finishes them. Set PINs in Crew roster.') +
        box('Member course conditions', cond, 'Public page for the pro shop, the club website or a QR code at the first tee. Shows course status, cart rules, today\'s hole locations and the superintendent\'s message.');
      $$('[data-copy]', main).forEach(function (b) { b.onclick = function () { navigator.clipboard.writeText(b.dataset.copy).then(function () { C.toast('Copied'); }); }; });
    }).catch(C.fail);
  }, 'crew');

  /* job list */
  C.route('/tasks', function (main) {
    var draw = function () {
      C.bust('tasks');
      C.load(['tasks']).then(function (c) {
        main.innerHTML = '<h1 class="pg">Job list<span class="sp"></span><button class="btn sm" id="add">+ Job</button></h1><div class="card list">' + c.tasks.map(function (x) {
          return '<div class="item" data-id="' + x.id + '"><i class="dot" style="background:' + esc(x.color) + '"></i><div class="grow"><div class="t">' + esc(x.name) + '</div><div class="s">' + esc(x.name_es || '—') + ' · ' + x.minutes + ' min' + (x.area_kind ? ' · ' + esc(x.area_kind) : '') + '</div></div>›</div>';
        }).join('') + '</div>';
        var edit = function (x) {
          x = x || { color: '#2E7D4F', minutes: 60 };
          C.sheet(x.id ? 'Edit job' : 'New job', '<label class="f"><span>Name (English)</span><input name="name" value="' + esc(x.name || '') + '"></label><label class="f"><span>Nombre (Español)</span><input name="name_es" value="' + esc(x.name_es || '') + '"></label>' +
            '<div class="grid3"><label class="f"><span>Usual minutes</span><input type="number" name="minutes" value="' + x.minutes + '"></label><label class="f"><span>Color</span><input type="color" name="color" value="' + esc(x.color) + '" style="height:46px;padding:4px"></label>' +
            '<label class="f"><span>Usual area</span><select name="area_kind">' + ['', 'greens', 'tees', 'fairways', 'rough', 'bunkers', 'practice', 'grounds', 'tennis'].map(function (k) { return '<option' + (k === (x.area_kind || '') ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label></div>' +
            (x.id ? '<label class="chk"><input type="checkbox" name="active" checked> Active</label><br>' : '') + '<button class="btn block" id="sv">' + t('Save') + '</button>', function (r, close) {
            $('#sv', r).onclick = function () { (x.id ? C.api('/api/tasks/' + x.id, { method: 'PUT', body: C.formData(r) }) : C.api('/api/tasks', { body: C.formData(r) })).then(function () { close(); draw(); }).catch(C.fail); };
          });
        };
        $('#add').onclick = function () { edit(); };
        $$('[data-id]', main).forEach(function (el) { el.onclick = function () { edit(c.tasks.find(function (x) { return x.id === +el.dataset.id; })); }; });
      });
    };
    draw();
  }, 'home');
})(CIQ);
