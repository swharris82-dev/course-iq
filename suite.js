// Link with Clubhouse IQ. The two apps stay separate (own code, data, server).
// Clubhouse IQ signs a one-minute, one-use pass for the person already signed
// in there; this trades it for a 12-hour Course IQ session. It also serves a
// small read-only summary for the Clubhouse IQ home. Passes are checked with
// Clubhouse IQ's public key, read from its server over HTTPS, so there is no
// shared password. CLUBHOUSE_IQ_URL=off turns the link off.
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('./db');

const HOME = (process.env.CLUBHOUSE_IQ_URL || 'https://clubhouse-iq.onrender.com').replace(/\/$/, '');
let key = { pem: '', at: 0 };
async function publicKey(fresh) {
  if (HOME === 'off') return '';
  if (key.pem && !fresh && Date.now() - key.at < 3600000) return key.pem;
  if (fresh && Date.now() - key.at < 30000) return key.pem; // don't hammer it on bad passes
  key.at = Date.now();
  try {
    const r = await fetch(HOME + '/api/public/suite-key', { signal: AbortSignal.timeout(8000), redirect: 'error' });
    const t = r.ok ? await r.text() : '';
    if (/^-----BEGIN PUBLIC KEY-----/.test(t) && t.length < 1000) key.pem = t;
  } catch (e) { /* keep the last good key */ }
  return key.pem;
}
// Used only when the person has no Course IQ login yet. An existing login keeps its own role.
const ROLE = { admin: 'admin', manager: 'assistant', tech: 'mechanic' };
const used = new Map();

async function read(token, aud) {
  const check = pem => { try { return pem ? jwt.verify(String(token || ''), pem, { algorithms: ['ES256'], audience: aud, issuer: 'clubhouse-iq', maxAge: '90s' }) : null; } catch (e) { return null; } };
  return check(await publicKey()) || check(await publicKey(true)); // second try covers a new key
}

function mount(app, { sign, publicUser }) {
  app.post('/api/suite/session', async (req, res) => {
    const p = await read((req.body || {}).pass, 'course-iq-session');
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
    // A Clubhouse IQ manager can add accounts there, so that alone never opens an admin's login here.
    if (u.role === 'admin' && p.role !== 'admin') return res.status(403).json({ error: 'Sign in to Course IQ directly for this account' });
    db.prepare(`UPDATE users SET last_login=datetime('now') WHERE id=?`).run(u.id);
    res.json({ token: sign(u, '12h'), user: publicUser(u) });
  });
  app.get('/api/suite/summary', async (req, res) => {
    if (!await read((req.headers.authorization || '').replace(/^Bearer /, ''), 'course-iq-summary')) return res.status(401).json({ error: 'Not linked' });
    const d = require('./course').dashboard(), w = (d.spray_windows || [])[0] || null;
    res.json({ course: d.conditions ? { state: d.conditions.course, carts: d.conditions.carts, message: d.conditions.message } : null,
      jobs: d.jobs, fleet: d.fleet, water: d.water, spray: w && { day: w.day, rating: w.rating },
      risks: (d.risks || []).filter(r => r.level !== 'low').map(r => ({ name: r.name, level: r.level })) });
  });
}
module.exports = { mount };
