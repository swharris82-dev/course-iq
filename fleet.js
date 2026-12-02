// Fleet: mowers, sprayers and utility vehicles. Hour meters, service that comes
// due by hours or days, breakdowns, reel and bedknife work, and the parts room.
const { db, today } = require('./db');

function daysSince(day) {
  if (!day) return null;
  return Math.floor((new Date(today() + 'T12:00:00Z') - new Date(day.slice(0, 10) + 'T12:00:00Z')) / 86400000);
}

function pmStatus(pm, eqHours) {
  const used = eqHours - (pm.last_hours || 0);
  const ds = daysSince(pm.last_day);
  let state = 'ok', pct = 0;
  if (pm.every_hours) pct = Math.max(pct, used / pm.every_hours);
  if (pm.every_days && ds != null) pct = Math.max(pct, ds / pm.every_days);
  if (pct >= 1) state = 'due'; else if (pct >= 0.9) state = 'soon';
  const left = [];
  if (pm.every_hours) left.push(`${Math.round(pm.every_hours - used)} hrs`);
  if (pm.every_days && ds != null) left.push(`${pm.every_days - ds} days`);
  return Object.assign({}, pm, { state, pct: Math.round(pct * 100), hours_used: +used.toFixed(1), days_since: ds, left: left.join(' / ') });
}

function eqFull(id) {
  const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(id);
  if (!e) return null;
  e.pm = db.prepare('SELECT * FROM pm_items WHERE equipment_id=? AND active=1 ORDER BY title').all(id).map(p => pmStatus(p, e.hours));
  e.repairs = db.prepare('SELECT * FROM repairs WHERE equipment_id=? ORDER BY (status=\'done\'), id DESC LIMIT 50').all(id);
  e.grinds = db.prepare('SELECT * FROM grinds WHERE equipment_id=? ORDER BY day DESC, id DESC LIMIT 30').all(id);
  e.history = db.prepare('SELECT * FROM service_log WHERE equipment_id=? ORDER BY day DESC, id DESC LIMIT 100').all(id);
  e.hour_log = db.prepare('SELECT * FROM hour_logs WHERE equipment_id=? ORDER BY id DESC LIMIT 30').all(id);
  e.cost_ytd = db.prepare(`SELECT COALESCE(SUM(parts_cost),0) c FROM service_log WHERE equipment_id=? AND day>=?`).get(id, today().slice(0, 4) + '-01-01').c
    + db.prepare(`SELECT COALESCE(SUM(vendor_cost),0) c FROM repairs WHERE equipment_id=? AND created_at>=?`).get(id, today().slice(0, 4) + '-01-01').c;
  return e;
}

function syncStatus(eqId) {
  const down = db.prepare("SELECT COUNT(*) c FROM repairs WHERE equipment_id=? AND status<>'done' AND priority='down'").get(eqId).c;
  const e = db.prepare('SELECT status FROM equipment WHERE id=?').get(eqId);
  if (!e || e.status === 'retired') return;
  if (down && e.status !== 'down') db.prepare("UPDATE equipment SET status='down' WHERE id=?").run(eqId);
  if (!down && e.status === 'down') db.prepare("UPDATE equipment SET status='ready', status_note='' WHERE id=?").run(eqId);
}

function summary() {
  const eq = db.prepare("SELECT * FROM equipment WHERE status<>'retired'").all();
  let due = 0, soon = 0;
  const dueList = [];
  eq.forEach(e => db.prepare('SELECT * FROM pm_items WHERE equipment_id=? AND active=1').all(e.id).forEach(p => {
    const s = pmStatus(p, e.hours);
    if (s.state === 'due') { due++; dueList.push(Object.assign(s, { tag: e.tag, eq_name: e.name, equipment_id: e.id })); }
    if (s.state === 'soon') { soon++; dueList.push(Object.assign(s, { tag: e.tag, eq_name: e.name, equipment_id: e.id })); }
  }));
  return {
    total: eq.length, down: eq.filter(e => e.status === 'down').length, limited: eq.filter(e => e.status === 'limited').length,
    pm_due: due, pm_soon: soon, due: dueList.sort((a, b) => b.pct - a.pct),
    open_repairs: db.prepare(`SELECT r.*, e.tag, e.name eq_name FROM repairs r JOIN equipment e ON e.id=r.equipment_id WHERE r.status<>'done'
      ORDER BY CASE r.priority WHEN 'down' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, r.id`).all(),
    low_parts: db.prepare('SELECT * FROM parts WHERE reorder_at>0 AND on_hand<=reorder_at ORDER BY vendor, name').all()
  };
}

function mount(app, { auth, role, MANAGERS }) {
  const shop = role('super', 'assistant', 'mechanic');

  app.get('/api/equipment', auth, (req, res) => {
    const rows = db.prepare("SELECT * FROM equipment ORDER BY status='retired', kind, tag").all();
    rows.forEach(e => {
      const pms = db.prepare('SELECT * FROM pm_items WHERE equipment_id=? AND active=1').all(e.id).map(p => pmStatus(p, e.hours));
      e.pm_due = pms.filter(p => p.state === 'due').length; e.pm_soon = pms.filter(p => p.state === 'soon').length;
      e.open_repairs = db.prepare("SELECT COUNT(*) c FROM repairs WHERE equipment_id=? AND status<>'done'").get(e.id).c;
    });
    res.json({ equipment: rows });
  });
  app.get('/api/equipment/summary', auth, (req, res) => res.json(summary()));
  app.get('/api/equipment/tag/:tag', auth, (req, res) => {
    const e = db.prepare('SELECT id FROM equipment WHERE upper(tag)=upper(?)').get(req.params.tag);
    e ? res.json({ equipment: eqFull(e.id) }) : res.status(404).json({ error: 'No equipment with that tag' });
  });
  app.get('/api/equipment/:id', auth, (req, res) => {
    const e = eqFull(req.params.id);
    e ? res.json({ equipment: e }) : res.status(404).json({ error: 'Not found' });
  });
  const ECOLS = ['tag', 'name', 'kind', 'make', 'model', 'serial', 'year', 'engine', 'reels', 'hoc', 'status', 'status_note', 'purchase_date', 'purchase_cost', 'notes'];
  app.post('/api/equipment', auth, shop, (req, res) => {
    const b = req.body || {};
    if (!b.tag || !b.name) return res.status(400).json({ error: 'Tag and name are required' });
    try {
      const id = db.prepare(`INSERT INTO equipment (${ECOLS.join(',')},hours) VALUES (${ECOLS.map(() => '?').join(',')},?)`)
        .run(...ECOLS.map(k => b[k] ?? (k === 'status' ? 'ready' : k === 'kind' ? 'other' : ['reels', 'purchase_cost'].includes(k) ? 0 : '')), +b.hours || 0).lastInsertRowid;
      // Every machine starts with the basics. Edit or add more on its page.
      if (b.standard_pm !== false) {
        const ins = db.prepare('INSERT INTO pm_items (equipment_id,title,every_hours,every_days,last_hours,last_day,parts) VALUES (?,?,?,?,?,?,?)');
        ins.run(id, 'Engine oil and filter', 100, 180, +b.hours || 0, today(), '');
        ins.run(id, 'Air filter', 200, 365, +b.hours || 0, today(), '');
        ins.run(id, 'Hydraulic oil and filter', 800, 730, +b.hours || 0, today(), '');
        ins.run(id, 'Grease all fittings', 50, 14, +b.hours || 0, today(), 'Grease');
        if (+b.reels) ins.run(id, 'Backlap and check quality of cut', 50, 14, +b.hours || 0, today(), 'Lapping compound');
      }
      res.json({ id });
    } catch (e) { res.status(400).json({ error: 'That tag is already in use' }); }
  });
  app.put('/api/equipment/:id', auth, shop, (req, res) => {
    const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
    if (!e) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, e, req.body || {});
    db.prepare(`UPDATE equipment SET ${ECOLS.map(k => k + '=?').join(',')} WHERE id=?`).run(...ECOLS.map(k => b[k]), e.id);
    res.json({ equipment: eqFull(e.id) });
  });
  // Anyone can post an hour meter reading: operators do it when they park.
  app.post('/api/equipment/:id/hours', auth, (req, res) => {
    const h = +((req.body || {}).hours);
    const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
    if (!e || isNaN(h)) return res.status(400).json({ error: 'Enter the hour meter reading' });
    if (h < e.hours && !MANAGERS.concat('mechanic').includes(req.user.role)) return res.status(400).json({ error: `That is lower than the last reading (${e.hours}). Ask the mechanic.` });
    db.prepare('UPDATE equipment SET hours=? WHERE id=?').run(h, e.id);
    db.prepare('INSERT INTO hour_logs (equipment_id,hours,by) VALUES (?,?,?)').run(e.id, h, req.user.name);
    res.json({ equipment: eqFull(e.id) });
  });
  app.post('/api/equipment/:id/status', auth, shop, (req, res) => {
    const { status, note } = req.body || {};
    if (!['ready', 'down', 'limited', 'retired'].includes(status)) return res.status(400).json({ error: 'Unknown status' });
    db.prepare('UPDATE equipment SET status=?, status_note=? WHERE id=?').run(status, note || '', req.params.id);
    res.json({ equipment: eqFull(req.params.id) });
  });

  /* preventive maintenance */
  app.post('/api/equipment/:id/pm', auth, shop, (req, res) => {
    const b = req.body || {};
    const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
    if (!e || !b.title) return res.status(400).json({ error: 'Title is required' });
    db.prepare('INSERT INTO pm_items (equipment_id,title,every_hours,every_days,last_hours,last_day,parts) VALUES (?,?,?,?,?,?,?)')
      .run(e.id, b.title, +b.every_hours || 0, +b.every_days || 0, b.last_hours != null && b.last_hours !== '' ? +b.last_hours : e.hours, b.last_day || today(), b.parts || '');
    res.json({ equipment: eqFull(e.id) });
  });
  app.put('/api/pm/:id', auth, shop, (req, res) => {
    const p = db.prepare('SELECT * FROM pm_items WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, p, req.body || {});
    db.prepare('UPDATE pm_items SET title=?,every_hours=?,every_days=?,last_hours=?,last_day=?,parts=?,active=? WHERE id=?')
      .run(b.title, +b.every_hours || 0, +b.every_days || 0, +b.last_hours || 0, b.last_day, b.parts, b.active ? 1 : 0, p.id);
    res.json({ equipment: eqFull(p.equipment_id) });
  });
  app.post('/api/pm/:id/done', auth, shop, (req, res) => {
    const p = db.prepare('SELECT * FROM pm_items WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(p.equipment_id);
    const b = req.body || {};
    const meter = b.hours_meter != null && b.hours_meter !== '' ? +b.hours_meter : e.hours;
    if (meter > e.hours) db.prepare('UPDATE equipment SET hours=? WHERE id=?').run(meter, e.id);
    db.prepare('UPDATE pm_items SET last_hours=?, last_day=? WHERE id=?').run(meter, b.day || today(), p.id);
    db.prepare(`INSERT INTO service_log (equipment_id,pm_id,kind,title,hours_meter,labor_hours,parts,parts_cost,notes,by,day) VALUES (?,?,'service',?,?,?,?,?,?,?,?)`)
      .run(e.id, p.id, p.title, meter, +b.labor_hours || 0, b.parts || p.parts || '', +b.parts_cost || 0, b.notes || '', req.user.name, b.day || today());
    useParts(b.used_parts, req.user.name);
    res.json({ equipment: eqFull(e.id) });
  });

  /* repairs */
  app.get('/api/repairs', auth, (req, res) => {
    const st = req.query.status || 'open';
    res.json({ repairs: db.prepare(`SELECT r.*, e.tag, e.name eq_name FROM repairs r JOIN equipment e ON e.id=r.equipment_id
      ${st === 'all' ? '' : st === 'open' ? "WHERE r.status<>'done'" : 'WHERE r.status=?'} ORDER BY r.id DESC LIMIT 300`).all(...(['all', 'open'].includes(st) ? [] : [st])) });
  });
  // Anyone on the crew can report a problem with a machine.
  app.post('/api/repairs', auth, (req, res) => {
    const b = req.body || {};
    if (!b.equipment_id || !b.title) return res.status(400).json({ error: 'Pick the machine and say what is wrong' });
    const id = db.prepare('INSERT INTO repairs (equipment_id,title,description,priority,photo,reported_by,assigned_to) VALUES (?,?,?,?,?,?,?)')
      .run(b.equipment_id, b.title, b.description || '', ['low', 'normal', 'high', 'down'].includes(b.priority) ? b.priority : 'normal', b.photo || null, req.user.name, b.assigned_to || '').lastInsertRowid;
    if (b.priority === 'down') db.prepare("UPDATE equipment SET status='down', status_note=? WHERE id=?").run(b.title, b.equipment_id);
    res.json({ id });
  });
  app.put('/api/repairs/:id', auth, shop, (req, res) => {
    const r = db.prepare('SELECT * FROM repairs WHERE id=?').get(req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, r, req.body || {});
    const closing = b.status === 'done' && r.status !== 'done';
    db.prepare(`UPDATE repairs SET title=?,description=?,priority=?,status=?,assigned_to=?,fix=?,labor_hours=?,parts=?,parts_cost=?,vendor_cost=?,closed_at=? WHERE id=?`)
      .run(b.title, b.description, b.priority, b.status, b.assigned_to, b.fix, +b.labor_hours || 0, b.parts, +b.parts_cost || 0, +b.vendor_cost || 0,
        b.status === 'done' ? (r.closed_at || db.prepare("SELECT datetime('now') n").get().n) : null, r.id);
    if (closing) {
      const e = db.prepare('SELECT hours FROM equipment WHERE id=?').get(r.equipment_id);
      db.prepare(`INSERT INTO service_log (equipment_id,repair_id,kind,title,hours_meter,labor_hours,parts,parts_cost,notes,by,day) VALUES (?,?,'repair',?,?,?,?,?,?,?,?)`)
        .run(r.equipment_id, r.id, b.title, e.hours, +b.labor_hours || 0, b.parts || '', +b.parts_cost || 0, b.fix || '', req.user.name, today());
      useParts(b.used_parts, req.user.name);
    }
    syncStatus(r.equipment_id);
    res.json({ ok: true });
  });

  /* reels */
  app.post('/api/equipment/:id/grind', auth, shop, (req, res) => {
    const b = req.body || {};
    const e = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
    if (!e) return res.status(404).json({ error: 'Not found' });
    db.prepare('INSERT INTO grinds (equipment_id,reel,kind,hoc,hours_meter,notes,by,day) VALUES (?,?,?,?,?,?,?,?)')
      .run(e.id, b.reel || 'all', b.kind || 'backlap', b.hoc || e.hoc || '', e.hours, b.notes || '', req.user.name, b.day || today());
    if (b.hoc) db.prepare('UPDATE equipment SET hoc=? WHERE id=?').run(b.hoc, e.id);
    res.json({ equipment: eqFull(e.id) });
  });

  /* parts room */
  function useParts(list, by) {
    (Array.isArray(list) ? list : []).forEach(u => {
      if (u.part_id && +u.qty) db.prepare('UPDATE parts SET on_hand=on_hand-? WHERE id=?').run(+u.qty, u.part_id);
    });
  }
  app.get('/api/parts', auth, (req, res) => res.json({ parts: db.prepare('SELECT * FROM parts ORDER BY vendor, name').all() }));
  const PARTCOLS = ['name', 'part_no', 'fits', 'vendor', 'bin', 'on_hand', 'reorder_at', 'unit_cost'];
  app.post('/api/parts', auth, shop, (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ error: 'Part name is required' });
    res.json({ id: db.prepare(`INSERT INTO parts (${PARTCOLS.join(',')}) VALUES (${PARTCOLS.map(() => '?').join(',')})`)
      .run(...PARTCOLS.map(k => ['on_hand', 'reorder_at', 'unit_cost'].includes(k) ? +b[k] || 0 : (b[k] || ''))).lastInsertRowid });
  });
  app.put('/api/parts/:id', auth, shop, (req, res) => {
    const p = db.prepare('SELECT * FROM parts WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, p, req.body || {});
    db.prepare(`UPDATE parts SET ${PARTCOLS.map(k => k + '=?').join(',')} WHERE id=?`).run(...PARTCOLS.map(k => b[k]), p.id);
    res.json({ ok: true });
  });
  app.delete('/api/parts/:id', auth, shop, (req, res) => { db.prepare('DELETE FROM parts WHERE id=?').run(req.params.id); res.json({ ok: true }); });
}

module.exports = { mount, eqFull, summary, pmStatus };
