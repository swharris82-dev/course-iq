// Course IQ: golf course operations for the Country Club of Little Rock.
// Crew and labor, agronomy, fleet, irrigation, course data and reports in one app.
require('./secret'); // before anything reads JWT_SECRET
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { db, DB_FILE, getSetting, setSetting, today } = require('./db');
const ai = require('./ai');

const app = express();
// Browser rules: only Clubhouse IQ may show this app inside its own page.
app.disable('x-powered-by');
const FRAME = process.env.CLUBHOUSE_IQ_URL === 'off' ? '' : ' ' + (process.env.CLUBHOUSE_IQ_URL || 'https://clubhouse-iq.onrender.com').replace(/\/$/, '');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': `object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'${FRAME}` });
  if (process.env.RENDER) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// Slows password guessing: 8 wrong tries for one account from one address, or
// 40 for an account or an address, in 15 minutes.
const WINDOW = 15 * 60000, tries = new Map();
const recent = k => (tries.get(k) || []).filter(t => Date.now() - t < WINDOW);
const guessKeys = (req, email) => { const ip = (process.env.RENDER && req.get('cf-connecting-ip')) || req.ip; return [[`p:${email}|${ip}`, 8], [`e:${email}`, 40], [`i:${ip}`, 40]]; };
const locked = (req, email) => guessKeys(req, email).some(([k, n]) => recent(k).length >= n);
const wrong = (req, email) => guessKeys(req, email).forEach(([k]) => tries.set(k, recent(k).concat(Date.now())));
setInterval(() => { for (const k of tries.keys()) if (!recent(k).length) tries.delete(k); }, WINDOW).unref();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const JWT_SECRET = process.env.JWT_SECRET;
const ALLOW_SIGNUP = process.env.ALLOW_SIGNUP !== 'false';
const DEMO_MODE = process.env.DEMO_MODE === 'true';

require('./seed').defaults();
if (DEMO_MODE) {
  try { const n = require('./seed').demo(); if (n) console.log(`  Demo data loaded (${n} records).`); }
  catch (e) { console.log('  Could not load demo data: ' + e.message); }
}

/* ================= AUTH ================= */
const ROLES = ['admin', 'super', 'assistant', 'mechanic', 'crew'];
const MANAGERS = ['admin', 'super', 'assistant'];
const sign = (u, life) => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: life || '30d' });
const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, staff_id: u.staff_id || null });
const DEMO_USER = { id: 0, email: 'demo@courseiq.app', name: 'Demo Superintendent', role: 'super', active: 1, staff_id: null };

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.t || null);
  let payload = null;
  if (token) { try { payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }); } catch (e) {} }
  if (!payload) {
    if (DEMO_MODE) { req.user = Object.assign({}, DEMO_USER); return next(); }
    return res.status(401).json({ error: token ? 'Session expired, sign in again' : 'Not signed in' });
  }
  const u = db.prepare('SELECT id,email,name,role,active,staff_id FROM users WHERE id=?').get(payload.id);
  if (!u) return res.status(401).json({ error: 'Account not found, sign in again' });
  if (!u.active) return res.status(401).json({ error: 'This account is turned off. Ask the superintendent.' });
  req.user = u;
  next();
}
// role('super','mechanic') lets those roles plus admin through.
const role = (...allowed) => (req, res, next) =>
  (req.user.role === 'admin' || allowed.includes(req.user.role)) ? next()
    : res.status(403).json({ error: 'Your role cannot do that. Ask the superintendent.' });
const manager = role(...MANAGERS);

app.get('/api/config', (req, res) => {
  res.json({
    demo: DEMO_MODE, allowSignup: ALLOW_SIGNUP,
    club: getSetting('club_name', 'Country Club of Little Rock'),
    city: getSetting('club_city', 'Little Rock, AR'),
    ai: ai.ready(), version: require('./package.json').version
  });
});

app.post('/api/signup', (req, res) => {
  if (!ALLOW_SIGNUP) return res.status(403).json({ error: 'Signups are closed. Ask the superintendent for an account.' });
  const { email, password, name } = req.body || {};
  if (!email || !password || !name) return res.status(400).json({ error: 'Name, email and password are required' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase())) return res.status(400).json({ error: 'That email already has an account' });
  const first = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  const info = db.prepare('INSERT INTO users (email,name,password_hash,role,active) VALUES (?,?,?,?,?)')
    .run(email.toLowerCase(), name.trim(), bcrypt.hashSync(password, 10), first ? 'admin' : 'crew', first ? 1 : 0);
  if (!first) return res.json({ pending: true, message: 'Account created. The superintendent needs to turn it on before you can sign in.' });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
  res.json({ token: sign(u), user: publicUser(u) });
});

app.post('/api/login', (req, res) => {
  const email = String((req.body || {}).email || '').toLowerCase().slice(0, 120), password = String((req.body || {}).password || '');
  if (locked(req, email)) return res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes, or ask the superintendent to reset your password.' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(password, u.password_hash)) { wrong(req, email); return res.status(401).json({ error: 'Wrong email or password' }); }
  if (!u.active) return res.status(403).json({ error: u.last_login ? 'This account is turned off.' : 'Your account is waiting for the superintendent to approve it.' });
  db.prepare(`UPDATE users SET last_login=datetime('now') WHERE id=?`).run(u.id);
  res.json({ token: sign(u), user: publicUser(u) });
});

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.post('/api/me/password', auth, (req, res) => {
  const { current, next: nw } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!u || !bcrypt.compareSync(current || '', u.password_hash)) return res.status(400).json({ error: 'Current password is wrong' });
  if (!nw || nw.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(nw, 10), u.id);
  res.json({ ok: true });
});

/* ================= ACCOUNTS ================= */
app.get('/api/users', auth, role('super'), (req, res) => {
  res.json({ users: db.prepare('SELECT id,email,name,role,active,staff_id,last_login,created_at FROM users ORDER BY active DESC, name').all(), roles: ROLES });
});
app.post('/api/users', auth, role('super'), (req, res) => {
  const b = req.body || {};
  if (!b.email || !b.name || !b.password) return res.status(400).json({ error: 'Name, email and a starting password are required' });
  if (!ROLES.includes(b.role)) return res.status(400).json({ error: 'Pick a role' });
  if (b.role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only an admin can make another admin' });
  try {
    db.prepare('INSERT INTO users (email,name,password_hash,role,active,staff_id) VALUES (?,?,?,?,1,?)')
      .run(b.email.toLowerCase(), b.name, bcrypt.hashSync(b.password, 10), b.role, b.staff_id || null);
  } catch (e) { return res.status(400).json({ error: 'That email already has an account' }); }
  res.json({ ok: true });
});
app.put('/api/users/:id', auth, role('super'), (req, res) => {
  const b = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  if ((u.role === 'admin' || b.role === 'admin') && req.user.role !== 'admin') return res.status(403).json({ error: 'Only an admin can change an admin' });
  if (b.role && !ROLES.includes(b.role)) return res.status(400).json({ error: 'Unknown role' });
  db.prepare('UPDATE users SET role=COALESCE(?,role), active=COALESCE(?,active), staff_id=?, name=COALESCE(?,name) WHERE id=?')
    .run(b.role || null, b.active === undefined ? null : (b.active ? 1 : 0), b.staff_id === undefined ? u.staff_id : (b.staff_id || null), b.name || null, u.id);
  if (b.password) {
    if (b.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(b.password, 10), u.id);
  }
  res.json({ ok: true });
});

/* ================= SETTINGS ================= */
const SETTING_KEYS = ['club_name', 'club_city', 'lat', 'lng', 'gdd_base', 'state', 'super_name', 'super_license',
  'members_message', 'areas_estimated', 'google_maps_key', 'drone_tiles_url', 'drone_opacity', 'drone_date', 'kiosk_pin_required', 'ingest_key', 'pgr_gdd_default', 'dollar_spot_threshold', 'fiscal_start_month',
  'pace_min', 'greens_per_hour', 'wind_hold', 'gust_hold', 'drift_yards'];
app.get('/api/settings', auth, (req, res) => {
  const out = {};
  SETTING_KEYS.forEach(k => { out[k] = getSetting(k, ''); });
  if (!MANAGERS.includes(req.user.role)) delete out.ingest_key;
  res.json({ settings: out });
});
app.put('/api/settings', auth, role('super'), (req, res) => {
  const b = req.body || {};
  SETTING_KEYS.forEach(k => { if (b[k] !== undefined) setSetting(k, b[k]); });
  res.json({ ok: true });
});

/* ================= STAFF ================= */
app.get('/api/staff', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM staff ORDER BY active DESC, sort, name').all();
  if (!MANAGERS.includes(req.user.role)) rows.forEach(r => { delete r.wage; delete r.pin; });
  res.json({ staff: rows });
});
app.post('/api/staff', auth, manager, (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Name is required' });
  const info = db.prepare(`INSERT INTO staff (name,position,wage,lang,phone,license_no,license_exp,pin,active,sort) VALUES (?,?,?,?,?,?,?,?,1,?)`)
    .run(b.name.trim(), b.position || 'Crew', +b.wage || 0, b.lang || 'en', b.phone || '', b.license_no || '', b.license_exp || '', b.pin || '', +b.sort || 0);
  res.json({ id: info.lastInsertRowid });
});
app.put('/api/staff/:id', auth, manager, (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const b = Object.assign({}, s, req.body || {});
  db.prepare(`UPDATE staff SET name=?,position=?,wage=?,lang=?,phone=?,license_no=?,license_exp=?,pin=?,active=?,sort=? WHERE id=?`)
    .run(b.name, b.position, +b.wage || 0, b.lang, b.phone, b.license_no, b.license_exp, b.pin, b.active ? 1 : 0, +b.sort || 0, s.id);
  res.json({ ok: true });
});

/* ================= AREAS AND HOLES ================= */
app.get('/api/areas', auth, (req, res) => res.json({ areas: db.prepare('SELECT * FROM areas WHERE active=1 ORDER BY sort, name').all() }));
app.post('/api/areas', auth, manager, (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Name is required' });
  const info = db.prepare('INSERT INTO areas (name,kind,acres,grass,hoc,sort) VALUES (?,?,?,?,?,?)')
    .run(b.name, b.kind || 'other', +b.acres || 0, b.grass || '', b.hoc || '', +b.sort || 0);
  res.json({ id: info.lastInsertRowid });
});
app.put('/api/areas/:id', auth, manager, (req, res) => {
  const a = db.prepare('SELECT * FROM areas WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Not found' });
  const b = Object.assign({}, a, req.body || {});
  db.prepare('UPDATE areas SET name=?,kind=?,acres=?,grass=?,hoc=?,sort=?,active=? WHERE id=?')
    .run(b.name, b.kind, +b.acres || 0, b.grass, b.hoc, +b.sort || 0, b.active ? 1 : 0, a.id);
  res.json({ ok: true });
});
app.get('/api/holes', auth, (req, res) => res.json({ holes: db.prepare('SELECT * FROM holes ORDER BY number').all() }));
app.put('/api/holes/:number', auth, manager, (req, res) => {
  const b = req.body || {};
  db.prepare(`INSERT INTO holes (number,par,yards,green_sqft,green_lat,green_lng,tee_lat,tee_lng,notes) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(number) DO UPDATE SET par=excluded.par,yards=excluded.yards,green_sqft=excluded.green_sqft,
    green_lat=excluded.green_lat,green_lng=excluded.green_lng,tee_lat=excluded.tee_lat,tee_lng=excluded.tee_lng,notes=excluded.notes,green_elev=NULL,tee_elev=NULL`)
    .run(+req.params.number, +b.par || 4, +b.yards || 0, +b.green_sqft || 0, b.green_lat ?? null, b.green_lng ?? null, b.tee_lat ?? null, b.tee_lng ?? null, b.notes || '');
  res.json({ ok: true });
});

/* ================= MODULES ================= */
const ctx = { auth, role, manager, MANAGERS, ai, DEMO_MODE };
require('./crew').mount(app, ctx);
require('./agronomy').mount(app, ctx);
require('./fleet').mount(app, ctx);
require('./course').mount(app, ctx);
require('./reports').mount(app, ctx);
require('./map').mount(app, ctx);
require('./osm').mount(app, ctx);
require('./google').mount(app, ctx);
require('./suite').mount(app, { sign, publicUser });
require('./slope').mount(app, ctx);
require('./dawn').mount(app, ctx);
require('./strips').mount(app, ctx);

/* ================= BACKUP AND RESTORE ================= */
app.get('/api/admin/backup', auth, role('super'), async (req, res) => {
  const tmp = path.join(os.tmpdir(), `courseiq-${Date.now()}.db`);
  try {
    await db.backup(tmp);
    res.download(tmp, `course-iq-backup-${today()}.db`, () => fs.unlink(tmp, () => {}));
  } catch (e) { res.status(500).json({ error: 'Backup failed: ' + e.message }); }
});
app.post('/api/admin/restore', auth, role('admin'), express.raw({ type: 'application/octet-stream', limit: '300mb' }), (req, res) => {
  if (DEMO_MODE) return res.status(400).json({ error: 'Restore is off in demo mode' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.slice(0, 15).toString() !== 'SQLite format 3') return res.status(400).json({ error: 'That is not a Course IQ backup file' });
  const incoming = DB_FILE + '.incoming';
  fs.writeFileSync(incoming, buf);
  const Database = require('better-sqlite3');
  const t = new Database(incoming, { readonly: true });
  const ok = t.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name IN ('users','boards','applications','equipment')").get().c === 4;
  t.close();
  if (!ok) { fs.unlinkSync(incoming); return res.status(400).json({ error: 'That database is not a Course IQ backup' }); }
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch (e) {}
  db.close();
  try { fs.copyFileSync(DB_FILE, DB_FILE + '.before-restore'); } catch (e) {}
  ['-wal', '-shm'].forEach(x => { try { fs.unlinkSync(DB_FILE + x); } catch (e) {} });
  fs.renameSync(incoming, DB_FILE);
  res.json({ ok: true });
  setTimeout(() => process.exit(0), 800);
});

app.get('/api/ai/status', auth, manager, async (req, res) => res.json(await ai.status()));

// Unknown API routes answer in JSON, everything else falls back to the app.
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`\n  Course IQ running on http://localhost:${PORT}\n`));
  require('./course').startWeatherLoop();
  if (!DEMO_MODE) require('./backup').start();
  // Demo installs trace the course from OpenStreetMap on first boot so the map is full.
  if (DEMO_MODE && !getSetting('osm_imported', '')) {
    require('./osm').importCourse().then(r => { console.log(`  Course imported from OpenStreetMap: ${r.holes} holes.`); require('./seed').demoMap(); })
      .catch(e => console.log('  Course import skipped: ' + e.message));
  }
}
module.exports = app;
