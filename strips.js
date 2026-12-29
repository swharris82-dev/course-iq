// Check strips. Cover a small patch before a spray, then score the treated turf
// against it. Over a season this shows what each product is worth on this course.
const { db, today } = require('./db');
const shift = (d, n) => require('./seed').shift(d, n);
const LOOKS = 3, EVERY = 7; // a look at 7, 14 and 21 days

function all() {
  return db.prepare('SELECT * FROM strips ORDER BY (status=\'closed\'), day DESC, id DESC LIMIT 200').all().map(s => {
    const looks = db.prepare('SELECT * FROM strip_looks WHERE strip_id=? ORDER BY day, id').all(s.id);
    const next = s.status === 'open' && looks.length < LOOKS ? shift(s.day, EVERY * (looks.length + 1)) : null;
    return Object.assign(s, { looks, next, due: !!next && next <= today() });
  });
}
// What each product did here, against each target.
function proven() {
  return db.prepare(`SELECT s.product, s.target, COUNT(DISTINCT s.id) strips, COUNT(*) looks, ROUND(AVG(l.treated),1) treated, ROUND(AVG(l.untreated),1) untreated
    FROM strips s JOIN strip_looks l ON l.strip_id=s.id GROUP BY s.product, s.target ORDER BY AVG(l.untreated)-AVG(l.treated) DESC`).all()
    .map(r => Object.assign(r, { gap: +(r.untreated - r.treated).toFixed(1), enough: r.strips >= 3 }));
}
function mount(app, { auth, manager }) {
  app.get('/api/strips', auth, (req, res) => res.json({ strips: all(), proven: proven() }));
  app.post('/api/strips', auth, manager, (req, res) => {
    const b = req.body || {};
    if (!b.product || !b.place) return res.status(400).json({ error: 'Say what was sprayed and where the strip is' });
    res.json({ id: db.prepare('INSERT INTO strips (application_id,product,target,place,lat,lng,day,by) VALUES (?,?,?,?,?,?,?,?)')
      .run(b.application_id || null, String(b.product).slice(0, 120), String(b.target || '').trim().slice(0, 80), String(b.place).slice(0, 120), b.lat ?? null, b.lng ?? null, b.day || today(), req.user.name).lastInsertRowid });
  });
  app.post('/api/strips/:id/look', auth, (req, res) => {
    const b = req.body || {}, s = db.prepare('SELECT id FROM strips WHERE id=?').get(req.params.id);
    const ok = v => v !== '' && v != null && +v >= 0 && +v <= 100;
    if (!s) return res.status(404).json({ error: 'Not found' });
    if (!ok(b.treated) || !ok(b.untreated)) return res.status(400).json({ error: 'Enter the percent damaged for both sides, 0 to 100' });
    db.prepare('INSERT INTO strip_looks (strip_id,day,treated,untreated,notes,by) VALUES (?,?,?,?,?,?)').run(s.id, b.day || today(), +b.treated, +b.untreated, String(b.notes || '').slice(0, 500), req.user.name);
    if (db.prepare('SELECT COUNT(*) c FROM strip_looks WHERE strip_id=?').get(s.id).c >= LOOKS) db.prepare("UPDATE strips SET status='closed' WHERE id=?").run(s.id);
    res.json({ ok: true });
  });
  app.put('/api/strips/:id', auth, manager, (req, res) => {
    db.prepare('UPDATE strips SET status=? WHERE id=?').run((req.body || {}).status === 'open' ? 'open' : 'closed', req.params.id); res.json({ ok: true });
  });
}
module.exports = { mount, all, proven };
