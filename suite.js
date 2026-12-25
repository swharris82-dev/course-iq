// Link with Clubhouse IQ. The two apps stay separate (own code, data, server)
// and share one secret, SUITE_SECRET. Clubhouse IQ signs a one-minute, one-use
// pass for the person already signed in there; this trades it for a Course IQ
// session. It also serves a small read-only summary for the Clubhouse IQ home.
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('./db');

const secret = () => { const s = process.env.SUITE_SECRET || ''; return s.length >= 24 ? s : ''; };
// Used only when the person has no Course IQ login yet. An existing login keeps its own role.
const ROLE = { admin: 'admin', manager: 'assistant', tech: 'mechanic' };
const used = new Map();

function read(token, aud) {
  if (!secret()) return null;
  try { return jwt.verify(String(token || ''), secret(), { algorithms: ['HS256'], audience: aud, issuer: 'clubhouse-iq', maxAge: '90s' }); } catch (e) { return null; }
}

function mount(app, { sign, publicUser }) {
  app.post('/api/suite/session', (req, res) => {
    const p = read((req.body || {}).pass, 'course-iq-session');
    if (!p || !p.jti || !p.email || !ROLE[p.role]) return res.status(401).json({ error: 'Open Course IQ again from Clubhouse IQ' });
    const now = Date.now(); for (const [k, t] of used) if (now - t > 180000) used.delete(k);
    if (used.has(p.jti)) return res.status(401).json({ error: 'Open Course IQ again from Clubhouse IQ' });
    used.set(p.jti, now);
    const email = String(p.email).toLowerCase();
    let u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!u) {
      db.prepare('INSERT INTO users (email,name,password_hash,role,active) VALUES (?,?,?,?,1)').run(email, String(p.name || email).slice(0, 80), bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), ROLE[p.role]);
      u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    }
    if (!u.active) return res.status(403).json({ error: 'Your Course IQ login is turned off. Ask the superintendent.' });
    db.prepare(`UPDATE users SET last_login=datetime('now') WHERE id=?`).run(u.id);
    res.json({ token: sign(u), user: publicUser(u) });
  });
  app.get('/api/suite/summary', (req, res) => {
    if (!read((req.headers.authorization || '').replace(/^Bearer /, ''), 'course-iq-summary')) return res.status(401).json({ error: 'Not linked' });
    const d = require('./course').dashboard(), w = (d.spray_windows || [])[0] || null;
    res.json({ course: d.conditions ? { state: d.conditions.course, carts: d.conditions.carts, message: d.conditions.message } : null,
      jobs: d.jobs, fleet: d.fleet, water: d.water, spray: w && { day: w.day, rating: w.rating },
      risks: (d.risks || []).filter(r => r.level !== 'low').map(r => ({ name: r.name, level: r.level })) });
  });
}
module.exports = { mount };
