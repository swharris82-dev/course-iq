// Crew and labor: task list, daily job boards, start and finish times,
// the shop TV board, the PIN kiosk, and labor cost reports.
const crypto = require('crypto');
const { db, today, getSetting, setSetting } = require('./db');

function boardKey() {
  let k = getSetting('board_key', '');
  if (!k) { k = crypto.randomBytes(12).toString('hex'); setSetting('board_key', k); }
  return k;
}

const ASG_SELECT = `
  SELECT a.*, s.name staff_name, s.lang staff_lang, s.position staff_position,
         t.name task_name, t.name_es task_name_es, t.color task_color,
         ar.name area_name, e.tag eq_tag, e.name eq_name, e.status eq_status
  FROM assignments a
  LEFT JOIN staff s ON s.id=a.staff_id
  LEFT JOIN task_types t ON t.id=a.task_id
  LEFT JOIN areas ar ON ar.id=a.area_id
  LEFT JOIN equipment e ON e.id=a.equipment_id`;

function boardsFor(day) {
  const boards = db.prepare('SELECT * FROM boards WHERE day=? ORDER BY id').all(day);
  boards.forEach(b => { b.jobs = db.prepare(ASG_SELECT + ' WHERE a.board_id=? ORDER BY a.sort, a.id').all(b.id); });
  return boards;
}

function minutesBetween(a, b) {
  return Math.max(0, Math.round((new Date(b.replace(' ', 'T') + 'Z') - new Date(a.replace(' ', 'T') + 'Z')) / 60000));
}

const LONG_MIN = 12 * 60;
// Wages are for managers only: never on the shop TV, the kiosk or a crew login.
const noWage = x => { if (Array.isArray(x)) x.forEach(noWage); else if (x) { delete x.wage; if (x.jobs) noWage(x.jobs); } return x; };

function startJob(id) {
  const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(id);
  if (!a) return null;
  // One job at a time: starting a new one finishes whatever that person had running.
  if (a.staff_id) {
    db.prepare("SELECT id FROM assignments WHERE staff_id=? AND status='working' AND id<>?").all(a.staff_id, a.id).forEach(r => stopJob(r.id));
  }
  const wage = a.staff_id ? (db.prepare('SELECT wage FROM staff WHERE id=?').get(a.staff_id) || {}).wage || 0 : 0;
  db.prepare("UPDATE assignments SET status='working', started_at=datetime('now'), ended_at=NULL, wage=? WHERE id=?").run(wage, id);
  return db.prepare(ASG_SELECT + ' WHERE a.id=?').get(id);
}
function stopJob(id, status = 'done') {
  const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(id);
  if (!a) return null;
  const now = db.prepare("SELECT datetime('now') n").get().n;
  // Time only counts while the job was running. Restarting a job adds to its total.
  let add = a.status === 'working' && a.started_at ? minutesBetween(a.started_at, now) : 0, flag = a.flag || '';
  // A timer left running all night is not labor. Count the job's usual time and ask a manager to look.
  if (add > LONG_MIN) { add = (db.prepare('SELECT minutes FROM task_types WHERE id=?').get(a.task_id || 0) || {}).minutes || 60; flag = 'long'; }
  db.prepare('UPDATE assignments SET status=?, ended_at=?, minutes=?, flag=? WHERE id=?').run(status, now, (a.minutes || 0) + add, flag, id);
  return db.prepare(ASG_SELECT + ' WHERE a.id=?').get(id);
}

function labor(from, to) {
  const where = `FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.day BETWEEN ? AND ? AND a.minutes>0`;
  const sum = `SUM(a.minutes)/60.0 hours, SUM(a.minutes/60.0*a.wage) cost`;
  return {
    from, to,
    total: db.prepare(`SELECT ${sum} ${where}`).get(from, to),
    byArea: db.prepare(`SELECT COALESCE(ar.name,'Unassigned') name, ${sum} ${where.replace('WHERE', 'LEFT JOIN areas ar ON ar.id=a.area_id WHERE')} GROUP BY 1 ORDER BY cost DESC`).all(from, to),
    byTask: db.prepare(`SELECT COALESCE(t.name,a.task_text,'Other') name, ${sum} ${where.replace('WHERE', 'LEFT JOIN task_types t ON t.id=a.task_id WHERE')} GROUP BY 1 ORDER BY hours DESC`).all(from, to),
    byStaff: db.prepare(`SELECT COALESCE(s.name,'Unassigned') name, ${sum} ${where.replace('WHERE', 'LEFT JOIN staff s ON s.id=a.staff_id WHERE')} GROUP BY 1 ORDER BY hours DESC`).all(from, to),
    byDay: db.prepare(`SELECT b.day name, ${sum} ${where} GROUP BY b.day ORDER BY b.day`).all(from, to)
  };
}

function mount(app, { auth, manager, MANAGERS }) {
  const isMgr = req => MANAGERS.includes(req.user.role);
  const ownsJob = (req, id) => {
    if (isMgr(req) || req.user.role === 'mechanic') return true;
    const a = db.prepare('SELECT staff_id FROM assignments WHERE id=?').get(id);
    return a && req.user.staff_id && a.staff_id === req.user.staff_id;
  };

  /* task types */
  app.get('/api/tasks', auth, (req, res) => res.json({ tasks: db.prepare('SELECT * FROM task_types WHERE active=1 ORDER BY sort, name').all() }));
  app.post('/api/tasks', auth, manager, (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ error: 'Name is required' });
    const sort = (db.prepare('SELECT MAX(sort) m FROM task_types').get().m || 0) + 1;
    const info = db.prepare('INSERT INTO task_types (name,name_es,area_kind,minutes,color,sort) VALUES (?,?,?,?,?,?)')
      .run(b.name, b.name_es || '', b.area_kind || '', +b.minutes || 60, b.color || '#2E6B4A', sort);
    res.json({ id: info.lastInsertRowid });
  });
  app.put('/api/tasks/:id', auth, manager, (req, res) => {
    const t = db.prepare('SELECT * FROM task_types WHERE id=?').get(req.params.id);
    if (!t) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, t, req.body || {});
    db.prepare('UPDATE task_types SET name=?,name_es=?,area_kind=?,minutes=?,color=?,active=?,sort=? WHERE id=?')
      .run(b.name, b.name_es, b.area_kind, +b.minutes || 60, b.color, b.active ? 1 : 0, +b.sort || 0, t.id);
    res.json({ ok: true });
  });

  /* boards */
  app.get('/api/boards', auth, (req, res) => {
    const day = req.query.day || today();
    res.json({ day, boards: isMgr(req) ? boardsFor(day) : noWage(boardsFor(day)), board_key: isMgr(req) ? boardKey() : undefined });
  });
  app.post('/api/boards', auth, manager, (req, res) => {
    const b = req.body || {};
    const day = b.day || today();
    const id = db.prepare('INSERT INTO boards (day,title,notes,notes_es,hole_loc,tee_loc,mow_pattern,created_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(day, b.title || 'Morning', b.notes || '', b.notes_es || '', b.hole_loc || '', b.tee_loc || '', b.mow_pattern || '', req.user.name).lastInsertRowid;
    // Copy the jobs from another day's board, so a normal day takes one tap.
    if (b.copy_from) {
      const src = db.prepare('SELECT id FROM boards WHERE id=?').get(b.copy_from);
      if (src) db.prepare(`INSERT INTO assignments (board_id,staff_id,task_id,task_text,area_id,equipment_id,notes,sort)
        SELECT ?,staff_id,task_id,task_text,area_id,equipment_id,notes,sort FROM assignments WHERE board_id=?`).run(id, src.id);
    }
    res.json({ id });
  });
  app.put('/api/boards/:id', auth, manager, (req, res) => {
    const bd = db.prepare('SELECT * FROM boards WHERE id=?').get(req.params.id);
    if (!bd) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, bd, req.body || {});
    db.prepare('UPDATE boards SET title=?,notes=?,notes_es=?,hole_loc=?,tee_loc=?,mow_pattern=?,live=? WHERE id=?')
      .run(b.title, b.notes, b.notes_es, b.hole_loc, b.tee_loc, b.mow_pattern, b.live ? 1 : 0, bd.id);
    res.json({ ok: true });
  });
  app.delete('/api/boards/:id', auth, manager, (req, res) => {
    db.prepare('DELETE FROM boards WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });

  /* assignments */
  app.post('/api/assignments', auth, manager, (req, res) => {
    const b = req.body || {};
    if (!b.board_id) return res.status(400).json({ error: 'Pick a board' });
    if (!b.task_id && !b.task_text) return res.status(400).json({ error: 'Pick a job' });
    const sort = (db.prepare('SELECT MAX(sort) m FROM assignments WHERE board_id=?').get(b.board_id).m || 0) + 1;
    const id = db.prepare('INSERT INTO assignments (board_id,staff_id,task_id,task_text,area_id,equipment_id,notes,sort) VALUES (?,?,?,?,?,?,?,?)')
      .run(b.board_id, b.staff_id || null, b.task_id || null, b.task_text || '', b.area_id || null, b.equipment_id || null, b.notes || '', sort).lastInsertRowid;
    res.json({ job: db.prepare(ASG_SELECT + ' WHERE a.id=?').get(id) });
  });
  app.put('/api/assignments/:id', auth, manager, (req, res) => {
    const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, a, req.body || {});
    db.prepare("UPDATE assignments SET staff_id=?,task_id=?,task_text=?,area_id=?,equipment_id=?,notes=?,sort=?,minutes=?,status=?,flag='' WHERE id=?")
      .run(b.staff_id || null, b.task_id || null, b.task_text || '', b.area_id || null, b.equipment_id || null, b.notes || '', +b.sort || 0, +b.minutes || 0, b.status, a.id);
    res.json({ job: db.prepare(ASG_SELECT + ' WHERE a.id=?').get(a.id) });
  });
  app.delete('/api/assignments/:id', auth, manager, (req, res) => {
    db.prepare('DELETE FROM assignments WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });
  app.post('/api/assignments/reorder', auth, manager, (req, res) => {
    const ids = (req.body || {}).ids || [];
    const up = db.prepare('UPDATE assignments SET sort=? WHERE id=?');
    db.transaction(() => ids.forEach((id, i) => up.run(i, id)))();
    res.json({ ok: true });
  });
  app.post('/api/assignments/:id/start', auth, (req, res) => {
    if (!ownsJob(req, req.params.id)) return res.status(403).json({ error: 'That job is not on your list' });
    const { lat, lng } = req.body || {};
    if (lat != null && lng != null) db.prepare('UPDATE assignments SET lat=?, lng=? WHERE id=?').run(+lat, +lng, req.params.id);
    res.json({ job: noWage(startJob(req.params.id)) });
  });
  app.post('/api/assignments/:id/stop', auth, (req, res) => {
    if (!ownsJob(req, req.params.id)) return res.status(403).json({ error: 'That job is not on your list' });
    res.json({ job: noWage(stopJob(req.params.id, (req.body || {}).status === 'skipped' ? 'skipped' : 'done')) });
  });

  app.get('/api/my-jobs', auth, (req, res) => {
    if (!req.user.staff_id) return res.json({ jobs: [], linked: false });
    const jobs = db.prepare(ASG_SELECT + ' JOIN boards b ON b.id=a.board_id WHERE b.day=? AND a.staff_id=? ORDER BY a.sort').all(today(), req.user.staff_id);
    res.json({ jobs: noWage(jobs), linked: true });
  });

  /* shop TV board and kiosk: no login, protected by the board key */
  const keyOk = req => (req.query.k || (req.body || {}).k) === boardKey();
  // PINs are short, so 20 wrong ones from one address in 15 minutes pauses the kiosk there.
  const misses = new Map(), WIN = 15 * 60000;
  const addr = req => (process.env.RENDER && req.get('cf-connecting-ip')) || req.ip;
  const recent = req => (misses.get(addr(req)) || []).filter(t => Date.now() - t < WIN);
  const byPin = (req, res) => {
    if (!keyOk(req)) { res.status(403).json({ error: 'Kiosk link is not valid' }); return null; }
    if (recent(req).length >= 20) { res.status(429).json({ error: 'Too many wrong PINs. Wait 15 minutes. / Demasiados intentos. Espera 15 minutos.' }); return null; }
    const pin = String((req.body || {}).pin || '').trim();
    const s = pin && db.prepare('SELECT * FROM staff WHERE pin=? AND active=1').get(pin);
    if (!s) { if (misses.size > 500) misses.clear(); misses.set(addr(req), recent(req).concat(Date.now())); res.status(404).json({ error: 'PIN not found' }); return null; }
    return s;
  };
  app.get('/api/public/board', (req, res) => {
    if (!keyOk(req)) return res.status(403).json({ error: 'Board link is not valid. Get a new one from Crew > TV board.' });
    const { getSetting: gs } = require('./db');
    const wx = db.prepare('SELECT * FROM weather_days WHERE day=?').get(today()) || null;
    const cond = db.prepare('SELECT * FROM conditions ORDER BY id DESC LIMIT 1').get() || null;
    res.json({ day: today(), club: gs('club_name', ''), boards: noWage(boardsFor(today()).filter(b => b.live)), weather: wx, conditions: cond,
      down: db.prepare("SELECT tag,name,status_note FROM equipment WHERE status='down'").all() });
  });
  app.post('/api/kiosk/punch', (req, res) => {
    const s = byPin(req, res); if (!s) return;
    const open = db.prepare('SELECT * FROM punches WHERE staff_id=? AND out_at IS NULL ORDER BY id DESC').get(s.id);
    if (open) {
      db.prepare("UPDATE punches SET out_at=datetime('now') WHERE id=?").run(open.id);
      db.prepare("SELECT id FROM assignments WHERE staff_id=? AND status='working'").all(s.id).forEach(r => stopJob(r.id));
      return res.json({ name: s.name, lang: s.lang, action: 'out' });
    }
    db.prepare("INSERT INTO punches (staff_id,day,in_at) VALUES (?,?,datetime('now'))").run(s.id, today());
    const jobs = db.prepare(ASG_SELECT + ' JOIN boards b ON b.id=a.board_id WHERE b.day=? AND a.staff_id=? ORDER BY a.sort').all(today(), s.id);
    res.json({ name: s.name, lang: s.lang, action: 'in', jobs: noWage(jobs) });
  });
  app.post('/api/kiosk/jobs', (req, res) => {
    const s = byPin(req, res); if (!s) return;
    res.json({ name: s.name, lang: s.lang, jobs: noWage(db.prepare(ASG_SELECT + ' JOIN boards b ON b.id=a.board_id WHERE b.day=? AND a.staff_id=? ORDER BY a.sort').all(today(), s.id)) });
  });
  app.post('/api/kiosk/job', (req, res) => {
    const s = byPin(req, res); if (!s) return;
    const { id, action } = req.body || {};
    const a = db.prepare('SELECT * FROM assignments WHERE id=? AND staff_id=?').get(id, s.id);
    if (!a) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: noWage(action === 'start' ? startJob(a.id) : stopJob(a.id)) });
  });

  app.get('/api/punches', auth, manager, (req, res) => {
    const from = req.query.from || today(), to = req.query.to || from;
    res.json({ punches: db.prepare(`SELECT p.*, s.name FROM punches p JOIN staff s ON s.id=p.staff_id WHERE p.day BETWEEN ? AND ? ORDER BY p.day DESC, p.in_at`).all(from, to) });
  });

  app.get('/api/labor', auth, manager, (req, res) => {
    const to = req.query.to || today();
    const from = req.query.from || require('./seed').shift(to, -29);
    res.json(labor(from, to));
  });
}

module.exports = { mount, labor, boardsFor, boardKey };
