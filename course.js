// Course data: weather and disease risk, GPS notes, member conditions,
// irrigation, sensor and station feeds, the home dashboard, and AI help.
const { db, today, getSetting } = require('./db');
const wx = require('./weather');

let lastWx = 0;
async function refreshWeather(force) {
  if (!force && Date.now() - lastWx < 3 * 3600000) return;
  lastWx = Date.now();
  try { const n = await wx.refresh(); console.log(`  Weather updated (${n} days).`); }
  catch (e) { console.log('  Weather update failed: ' + e.message); lastWx = Date.now() - 2.4 * 3600000; } // try again in about half an hour, not three
  try { await wx.refreshHours(); } catch (e) { console.log('  Hourly weather update failed: ' + e.message); }
}
function startWeatherLoop() {
  refreshWeather(true);
  setInterval(() => refreshWeather(false), 30 * 60000).unref();
}

const SPANISH = req => String(req.get('x-lang') || '').toLowerCase().startsWith('es');
const LANG_NOTE = '\n\nWrite all human-readable text in clear Latin American Spanish for a golf maintenance crew. Keep JSON keys, product names, FRAC/HRAC codes and numbers as they are.';

function courseContext() {
  const areas = db.prepare('SELECT name,kind,acres,grass,hoc FROM areas WHERE active=1').all();
  const w = db.prepare('SELECT * FROM weather_days WHERE day<=? ORDER BY day DESC LIMIT 7').all(today());
  const apps = db.prepare(`SELECT a.day, GROUP_CONCAT(p.name || ' @ ' || x.rate || ' ' || p.unit || '/' || x.rate_basis, '; ') products, a.target
    FROM applications a JOIN application_products x ON x.application_id=a.id JOIN products p ON p.id=x.product_id
    WHERE a.status='done' GROUP BY a.id ORDER BY a.day DESC LIMIT 8`).all();
  return `Club: ${getSetting('club_name')} in ${getSetting('club_city')} (transition zone).
Areas: ${areas.map(a => `${a.name} (${a.kind}${a.grass ? ', ' + a.grass : ''}${a.hoc ? ', HOC ' + a.hoc : ''})`).join('; ')}.
Last 7 days weather (hi/lo F, rain in, mean RH): ${w.map(d => `${d.day}: ${Math.round(d.hi_f)}/${Math.round(d.lo_f)}, ${d.rain_in ?? 0}", ${d.rh_mean ?? '?'}%`).join('; ')}.
Recent sprays: ${apps.map(a => `${a.day}: ${a.products}${a.target ? ' for ' + a.target : ''}`).join(' | ') || 'none logged'}.`;
}

function dashboard() {
  const t = today();
  const boards = db.prepare('SELECT id FROM boards WHERE day=?').all(t).map(b => b.id);
  const jobs = boards.length ? db.prepare(`SELECT status, COUNT(*) c FROM assignments WHERE board_id IN (${boards.join(',')}) GROUP BY status`).all() : [];
  const jc = k => (jobs.find(j => j.status === k) || {}).c || 0;
  const fleet = require('./fleet').summary();
  return {
    day: t,
    weather: db.prepare('SELECT * FROM weather_days WHERE day=?').get(t) || null,
    forecast: db.prepare('SELECT * FROM weather_days WHERE day>? ORDER BY day LIMIT 6').all(t),
    risks: wx.risks(t) || [],
    spray_windows: wx.sprayWindows(),
    water: wx.waterBalance(7),
    jobs: { total: jobs.reduce((s, j) => s + j.c, 0), working: jc('working'), done: jc('done'), assigned: jc('assigned') },
    conditions: db.prepare('SELECT * FROM conditions ORDER BY id DESC LIMIT 1').get() || null,
    fleet: { down: fleet.down, pm_due: fleet.pm_due, open_repairs: fleet.open_repairs.length },
    pgr: require('./agronomy').pgrTracker().filter(p => p.pct >= 80),
    planned_sprays: db.prepare("SELECT id, day, title FROM applications WHERE status='planned' AND day<=? ORDER BY day LIMIT 5").all(require('./seed').shift(t, 3)),
    strips_due: require('./strips').all().filter(s => s.due).length,
    long_jobs: db.prepare("SELECT COUNT(*) c FROM assignments WHERE flag='long'").get().c,
    open_notes: db.prepare("SELECT COUNT(*) c FROM geonotes WHERE status='open'").get().c,
    open_irrigation: db.prepare("SELECT COUNT(*) c FROM irrigation WHERE kind='repair' AND status='open'").get().c,
    readings: db.prepare(`SELECT kind, ROUND(AVG(value),2) v FROM readings WHERE day=? GROUP BY kind`).all(t),
    expiring_licenses: db.prepare(`SELECT name, license_exp FROM staff WHERE active=1 AND license_exp<>'' AND license_exp<=?`).all(require('./seed').shift(t, 60)),
    areas_estimated: getSetting('areas_estimated', '0') === '1'
  };
}

function mount(app, { auth, manager, MANAGERS, ai }) {
  app.get('/api/dashboard', auth, (req, res) => res.json(dashboard()));

  /* weather */
  app.get('/api/weather', auth, (req, res) => {
    const days = Math.min(365, +req.query.days || 30);
    res.json({
      days: db.prepare('SELECT * FROM weather_days WHERE day>=? ORDER BY day').all(require('./seed').shift(today(), -days)),
      risks: wx.risks(today()) || [], spray_windows: wx.sprayWindows(), water: wx.waterBalance(7),
      dollar_spot: db.prepare('SELECT day FROM weather_days WHERE day>=? AND day<=? ORDER BY day').all(require('./seed').shift(today(), -21), require('./seed').shift(today(), 6))
        .map(r => Object.assign({ day: r.day }, wx.dollarSpot(r.day) || {}))
    });
  });
  app.post('/api/weather/refresh', auth, manager, async (req, res) => {
    try { const n = await wx.refresh(); await wx.refreshHours(); res.json({ ok: true, days: n }); }
    catch (e) { res.status(502).json({ error: 'Could not reach the weather service: ' + e.message }); }
  });
  app.get('/api/gdd', auth, (req, res) => {
    const from = req.query.from || today().slice(0, 4) + '-01-01';
    res.json({ from, gdd: Math.round(wx.gddSince(from)) });
  });

  /* GPS notes */
  app.get('/api/notes', auth, (req, res) => {
    const st = req.query.status || 'open';
    res.json({ notes: db.prepare(`SELECT n.id,n.lat,n.lng,n.area_id,n.hole,n.kind,n.title,n.body,n.status,n.by,n.at,n.ai_json, (n.photo IS NOT NULL) has_photo, a.name area
      FROM geonotes n LEFT JOIN areas a ON a.id=n.area_id ${st === 'all' ? '' : 'WHERE n.status=?'} ORDER BY n.id DESC LIMIT 500`).all(...(st === 'all' ? [] : [st])) });
  });
  app.get('/api/notes/:id/photo', auth, (req, res) => {
    const n = db.prepare('SELECT photo FROM geonotes WHERE id=?').get(req.params.id);
    if (!n || !n.photo) return res.status(404).end();
    const m = /^data:(image\/(?:jpeg|png|webp|gif|heic));base64,(.*)$/.exec(n.photo);
    if (!m) return res.status(404).end();
    res.type(m[1]).send(Buffer.from(m[2], 'base64'));
  });
  app.post('/api/notes', auth, (req, res) => {
    const b = req.body || {};
    if (!b.title) return res.status(400).json({ error: 'Give the note a title' });
    if (b.photo && !/^data:image\/(jpeg|png|webp|gif|heic);base64,/.test(b.photo)) return res.status(400).json({ error: 'That file is not a photo' });
    const id = db.prepare('INSERT INTO geonotes (lat,lng,area_id,hole,kind,title,body,photo,ai_json,by) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(b.lat ?? null, b.lng ?? null, b.area_id || null, b.hole || '', b.kind || 'note', b.title, b.body || '', b.photo || null, b.ai ? JSON.stringify(b.ai) : null, req.user.name).lastInsertRowid;
    res.json({ id });
  });
  app.put('/api/notes/:id', auth, (req, res) => {
    const n = db.prepare('SELECT * FROM geonotes WHERE id=?').get(req.params.id);
    if (!n) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, n, req.body || {});
    db.prepare('UPDATE geonotes SET kind=?,title=?,body=?,hole=?,status=?,closed_at=? WHERE id=?')
      .run(b.kind, b.title, b.body, b.hole, b.status, b.status === 'closed' ? (n.closed_at || new Date().toISOString()) : null, n.id);
    res.json({ ok: true });
  });

  /* member-facing course conditions */
  app.get('/api/public/conditions', (req, res) => {
    res.json({ club: getSetting('club_name'), conditions: db.prepare('SELECT course,carts,range,message,at FROM conditions ORDER BY id DESC LIMIT 1').get() || null,
      weather: db.prepare('SELECT hi_f,lo_f,rain_in,wind_mph FROM weather_days WHERE day=?').get(today()) || null,
      board: (db.prepare('SELECT hole_loc, tee_loc FROM boards WHERE day=? ORDER BY id LIMIT 1').get(today()) || null) });
  });
  app.post('/api/conditions', auth, manager, (req, res) => {
    const b = req.body || {};
    db.prepare('INSERT INTO conditions (course,carts,range,message,by) VALUES (?,?,?,?,?)').run(b.course || 'open', b.carts || 'full', b.range || 'open', b.message || '', req.user.name);
    res.json({ ok: true });
  });
  app.get('/api/conditions/history', auth, (req, res) => res.json({ history: db.prepare('SELECT * FROM conditions ORDER BY id DESC LIMIT 60').all() }));

  /* irrigation */
  app.get('/api/irrigation', auth, (req, res) => {
    const st = req.query.status || 'all';
    res.json({ items: db.prepare(`SELECT * FROM irrigation ${st === 'all' ? '' : 'WHERE status=?'} ORDER BY day DESC, id DESC LIMIT 300`).all(...(st === 'all' ? [] : [st])),
      pump: db.prepare("SELECT * FROM irrigation WHERE kind='pump_log' ORDER BY day DESC, id DESC LIMIT 60").all() });
  });
  app.post('/api/irrigation', auth, (req, res) => {
    const b = req.body || {};
    if (!b.title) return res.status(400).json({ error: 'Say what was found or done' });
    const id = db.prepare('INSERT INTO irrigation (kind,hole,head,title,notes,psi,gpm,gallons,status,by,day,lat,lng) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(b.kind || 'repair', b.hole || '', b.head || '', b.title, b.notes || '', b.psi ?? null, b.gpm ?? null, b.gallons ?? null,
        b.kind === 'pump_log' ? 'done' : (b.status || 'open'), req.user.name, b.day || today(), b.lat ?? null, b.lng ?? null).lastInsertRowid;
    res.json({ id });
  });
  app.put('/api/irrigation/:id', auth, (req, res) => {
    const r = db.prepare('SELECT * FROM irrigation WHERE id=?').get(req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, r, req.body || {});
    db.prepare('UPDATE irrigation SET title=?,notes=?,status=?,hole=?,head=?,closed_at=? WHERE id=?')
      .run(b.title, b.notes, b.status, b.hole, b.head, b.status === 'done' ? (r.closed_at || today()) : null, r.id);
    res.json({ ok: true });
  });

  /* sensors, stations and other systems post here with the ingest key */
  app.post('/api/ingest', (req, res) => {
    const key = req.get('x-ingest-key') || (req.body || {}).key;
    if (!key || key !== getSetting('ingest_key', '')) return res.status(403).json({ error: 'Bad ingest key' });
    const list = Array.isArray((req.body || {}).readings) ? req.body.readings : [req.body];
    const ins = db.prepare('INSERT INTO sensor_readings (source,device,area_id,hole,metric,value,unit,at) VALUES (?,?,?,?,?,?,?,COALESCE(?,datetime(\'now\')))');
    let n = 0;
    db.transaction(() => list.forEach(r => {
      if (!r || !r.metric || isNaN(+r.value)) return;
      ins.run(r.source || 'unknown', r.device || '', r.area_id || null, r.hole || '', r.metric, +r.value, r.unit || '', r.at || null); n++;
      // Equipment telematics can update hour meters directly.
      if (r.metric === 'hours' && r.device) {
        const e = db.prepare('SELECT id,hours FROM equipment WHERE upper(tag)=upper(?)').get(r.device);
        if (e && +r.value > e.hours) db.prepare('UPDATE equipment SET hours=? WHERE id=?').run(+r.value, e.id);
      }
    }))();
    res.json({ saved: n });
  });
  app.get('/api/sensors', auth, (req, res) => {
    const hours = Math.min(24 * 90, +req.query.hours || 72);
    res.json({
      latest: db.prepare(`SELECT s.* FROM sensor_readings s JOIN (SELECT source,device,metric,MAX(id) mid FROM sensor_readings GROUP BY source,device,metric) l ON l.mid=s.id ORDER BY s.source,s.device`).all(),
      series: db.prepare(`SELECT * FROM sensor_readings WHERE at>=datetime('now', ?) ${req.query.metric ? 'AND metric=?' : ''} ORDER BY at`).all(...[`-${hours} hours`].concat(req.query.metric ? [req.query.metric] : []))
    });
  });

  /* AI */
  const aiFail = (res, e) => res.status(e.kind === 'nokey' ? 503 : 502).json({ error: e.message });
  const strip = s => String(s || '').replace(/^data:.+?;base64,/, '');
  const mime = s => (/^data:(.+?);base64,/.exec(s || '') || [])[1] || 'image/jpeg';

  app.post('/api/ai/turf', auth, async (req, res) => {
    const b = req.body || {};
    const prompt = `You are a senior golf course agronomist helping a superintendent diagnose a turf problem.
${courseContext()}
Area: ${b.area || 'not given'}. Grass: ${b.grass || 'not given'}. What they see: ${b.notes || 'see photo'}.
Answer as JSON: {"likely":[{"name":"","confidence":"high|medium|low","why":""}],"confirm":["field checks or lab test to confirm"],
"cultural":["cultural steps: water, mowing, rolling, airflow, traffic"],"chemical":[{"option":"active ingredient or product class","group":"FRAC/HRAC/IRAC code","note":"timing or rotation note"}],
"urgency":"today|this week|monitor","summary":"two sentences"}
Name active ingredients, not just brands. Remind them the label is the law and to rotate modes of action. If the photo is not turf or is unclear, say so in summary.${SPANISH(req) ? LANG_NOTE : ''}`;
    try { res.json({ result: await ai.askJson({ prompt, image: b.photo ? strip(b.photo) : null, mediaType: mime(b.photo), maxTokens: 1800 }) }); }
    catch (e) { aiFail(res, e); }
  });

  app.post('/api/ai/repair', auth, async (req, res) => {
    const b = req.body || {};
    const e = b.equipment_id ? require('./fleet').eqFull(b.equipment_id) : null;
    const prompt = `You are a golf course equipment manager with 25 years on Toro, John Deere and Jacobsen turf equipment.
Machine: ${e ? `${e.make} ${e.model} (${e.kind}), ${e.year || 'year unknown'}, ${e.hours} hours, engine ${e.engine || 'unknown'}` : 'not given'}.
Recent service: ${e ? e.history.slice(0, 8).map(h => `${h.day} ${h.title}`).join('; ') || 'none' : 'n/a'}.
Problem: ${b.problem || 'see photo'}.
Answer as JSON: {"likely":[{"cause":"","why":"","check":"how to confirm"}],"steps":["ordered troubleshooting steps"],"parts":["likely parts"],"safety":"lockout or safety note","quality_of_cut":"if a reel unit, what to check for cut quality, else empty","summary":"two sentences"}${SPANISH(req) ? LANG_NOTE : ''}`;
    try { res.json({ result: await ai.askJson({ prompt, image: b.photo ? strip(b.photo) : null, mediaType: mime(b.photo), maxTokens: 1600 }) }); }
    catch (err) { aiFail(res, err); }
  });

  // Morning briefing: everything that matters today, in a few lines.
  app.get('/api/ai/brief', auth, manager, async (req, res) => {
    const d = dashboard();
    const prompt = `Write a short morning briefing for a golf course superintendent. Plain language, 6 bullet points max, most urgent first.
Data: ${JSON.stringify({ weather: d.weather, forecast: d.forecast.slice(0, 3), risks: d.risks, spray_windows: d.spray_windows.slice(0, 3), water: d.water,
  fleet: d.fleet, pgr_due: d.pgr, planned_sprays: d.planned_sprays, open_irrigation: d.open_irrigation, notes: d.open_notes })}
Return JSON {"bullets":["..."]}.${SPANISH(req) ? LANG_NOTE : ''}`;
    try { res.json({ result: await ai.askJson({ prompt, maxTokens: 900 }) }); }
    catch (e) { aiFail(res, e); }
  });

  app.post('/api/ai/ask', auth, async (req, res) => {
    const q = String((req.body || {}).question || '').slice(0, 2000);
    if (!q) return res.status(400).json({ error: 'Ask a question' });
    const prompt = `You are Course IQ, an expert assistant for golf course maintenance: agronomy, irrigation, equipment and crew management.
${courseContext()}
Question: ${q}
Answer directly in under 200 words. If it involves a pesticide, give the active ingredient and mode-of-action group and say to follow the label.${SPANISH(req) ? LANG_NOTE : ''}`;
    try { res.json({ answer: await ai.ask({ prompt, maxTokens: 900 }) }); }
    catch (e) { aiFail(res, e); }
  });
}

module.exports = { mount, startWeatherLoop, dashboard, refreshWeather };
