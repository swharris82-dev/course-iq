// Agronomy: product library, inventory, spray and fertilizer applications with
// rate and tank math, nutrient totals, PGR timing by growing degree days,
// mode-of-action rotation checks, re-entry intervals and daily readings.
const { db, today, clubTime, clubToDate, getSetting } = require('./db');
const wx = require('./weather');

const SQFT_PER_ACRE = 43560;

// Pounds of product, for nutrient math.
function productLbs(p, amount) {
  switch (p.unit) {
    case 'lb': return amount;
    case 'oz': return amount / 16;
    case 'ton': return amount * 2000;
    case 'gal': return amount * (p.lbs_per_gal || 0);
    case 'fl oz': return amount / 128 * (p.lbs_per_gal || 0);
    case 'qt': return amount / 4 * (p.lbs_per_gal || 0);
    default: return 0;
  }
}

function calcLine(p, rate, basis, acres) {
  const amount = rate * (basis === 'acre' ? acres : acres * SQFT_PER_ACRE / 1000);
  const lbs = productLbs(p, amount);
  const warn = [];
  if (p.rate_high && basis === p.rate_basis && rate > p.rate_high * 1.0001) warn.push(`Rate is above the high label rate you entered (${p.rate_high} ${p.unit}/${p.rate_basis === 'k' ? '1,000 sq ft' : 'acre'}). Check the label.`);
  return {
    amount: +amount.toFixed(3), cost: +(amount * (p.unit_cost || 0)).toFixed(2),
    n_lbs: +(lbs * (p.n_pct || 0) / 100).toFixed(3), k_lbs: +(lbs * (p.k_pct || 0) / 100).toFixed(3), p_lbs: +(lbs * (p.p_pct || 0) / 100).toFixed(3),
    warn
  };
}

function appFull(id) {
  const a = db.prepare(`SELECT ap.*, s.name applicator, s.license_no applicator_license, e.tag eq_tag, e.name eq_name
    FROM applications ap LEFT JOIN staff s ON s.id=ap.applicator_id LEFT JOIN equipment e ON e.id=ap.equipment_id WHERE ap.id=?`).get(id);
  if (!a) return null;
  a.areas = db.prepare('SELECT aa.area_id, aa.acres, ar.name, ar.kind FROM application_areas aa JOIN areas ar ON ar.id=aa.area_id WHERE aa.application_id=?').all(id);
  a.acres = +a.areas.reduce((s, x) => s + x.acres, 0).toFixed(3);
  a.products = db.prepare(`SELECT ap.*, p.name, p.type, p.unit, p.epa_reg, p.active_ing, p.moa_code, p.rei_hours, p.restricted, p.signal_word, p.unit_cost, p.n_pct, p.k_pct, p.p_pct, p.lbs_per_gal
    FROM application_products ap JOIN products p ON p.id=ap.product_id WHERE ap.application_id=? ORDER BY ap.id`).all(id);
  // A finished record shows each product as it was that day, whatever has been edited since.
  a.products.forEach(l => { if (l.label_snap && a.status !== 'planned') { try { Object.assign(l, JSON.parse(l.label_snap)); } catch (e) {} } delete l.label_snap; });
  a.products.forEach(l => Object.assign(l, calcLine(l, l.rate, l.rate_basis, a.acres), { amount: l.amount, cost: l.cost }));
  a.cost = +a.products.reduce((s, l) => s + l.cost, 0).toFixed(2);
  a.n_per_k = a.acres ? +(a.products.reduce((s, l) => s + l.n_lbs, 0) / (a.acres * 43.56)).toFixed(3) : 0;
  const water = (a.carrier_gpa || 0) * a.acres;
  a.water_gal = +water.toFixed(1);
  a.tanks = a.tank_size ? +(water / a.tank_size).toFixed(2) : null;
  if (a.tanks) a.products.forEach(l => { l.per_tank = +(l.amount / a.tanks).toFixed(3); });
  a.rei_hours = Math.max(0, ...a.products.map(l => l.rei_hours || 0));
  a.warnings = rotationWarnings(a).concat(...a.products.map(l => l.warn), reiGaps(a.products));
  a.changes = db.prepare('SELECT action, by, at FROM record_log WHERE application_id=? ORDER BY id').all(id);
  return a;
}

const PEST = ['fungicide', 'herbicide', 'insecticide'];
const reiGaps = lines => lines.filter(l => PEST.includes(l.type) && !(l.rei_hours > 0))
  .map(l => `${l.name}: no re-entry time entered. Check the label. Many turf labels say to stay off until the spray has dried.`);

const SNAP = ['name', 'type', 'unit', 'epa_reg', 'active_ing', 'moa_code', 'rei_hours', 'restricted', 'signal_word', 'n_pct', 'p_pct', 'k_pct', 'lbs_per_gal'];
function snapLabels(appId) {
  db.prepare('SELECT x.id xid, p.* FROM application_products x JOIN products p ON p.id=x.product_id WHERE x.application_id=? AND x.label_snap IS NULL').all(appId)
    .forEach(p => db.prepare('UPDATE application_products SET label_snap=? WHERE id=?').run(JSON.stringify(Object.fromEntries(SNAP.map(k => [k, p[k]]))), p.xid));
}
function logChange(appId, action, user) {
  db.prepare('INSERT INTO record_log (application_id,action,before,by) VALUES (?,?,?,?)').run(appId, action, JSON.stringify(appFull(appId)), user || '');
}
// When the spraying ended, in club time. With no finish time, use the latest it could have been, never the earliest.
function sprayEnd(a) {
  const now = clubTime();
  return a.end_time ? `${a.day}T${a.end_time}` : a.day === now.slice(0, 10) ? now : `${a.day}T23:59`;
}

// Same fungicide or herbicide group back to back on the same ground.
function rotationWarnings(a) {
  const out = [];
  const areaIds = a.areas.map(x => x.area_id);
  if (!areaIds.length) return out;
  a.products.filter(l => l.moa_code && ['fungicide', 'herbicide', 'insecticide'].includes(l.type)).forEach(l => {
    const prev = db.prepare(`SELECT DISTINCT ap.id, ap.day, p.moa_code FROM applications ap
      JOIN application_products x ON x.application_id=ap.id JOIN products p ON p.id=x.product_id
      JOIN application_areas aa ON aa.application_id=ap.id
      WHERE ap.status='done' AND ap.id<>? AND p.type=? AND aa.area_id IN (${areaIds.map(() => '?').join(',')})
      ORDER BY ap.day DESC, ap.id DESC LIMIT 2`).all(a.id || 0, l.type, ...areaIds);
    const groups = c => String(c || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean), mine = groups(l.moa_code);
    if (prev.length === 2 && prev.every(r => groups(r.moa_code).some(g => mine.includes(g))))
      out.push(`${l.name} (group ${l.moa_code}): the last two ${l.type} sprays on this ground were also group ${l.moa_code}. Rotate to slow resistance.`);
  });
  return out;
}

function saveApp(id, b, user) {
  const fields = [b.day || today(), b.title || '', b.target || '', b.applicator_id || null, b.supervisor || '', b.equipment_id || null,
    +b.carrier_gpa || 0, +b.tank_size || 0, b.start_time || '', b.end_time || '', b.temp_f ?? null, b.wind_mph ?? null, b.wind_dir || '',
    b.humidity ?? null, b.sky || '', b.notes || ''];
  return db.transaction(() => {
    if (id) {
      db.prepare(`UPDATE applications SET day=?,title=?,target=?,applicator_id=?,supervisor=?,equipment_id=?,carrier_gpa=?,tank_size=?,
        start_time=?,end_time=?,temp_f=?,wind_mph=?,wind_dir=?,humidity=?,sky=?,notes=? WHERE id=?`).run(...fields, id);
    } else {
      id = db.prepare(`INSERT INTO applications (day,title,target,applicator_id,supervisor,equipment_id,carrier_gpa,tank_size,
        start_time,end_time,temp_f,wind_mph,wind_dir,humidity,sky,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...fields, user).lastInsertRowid;
    }
    if (Array.isArray(b.areas)) {
      db.prepare('DELETE FROM application_areas WHERE application_id=?').run(id);
      const ins = db.prepare('INSERT INTO application_areas (application_id,area_id,acres) VALUES (?,?,?)');
      b.areas.forEach(x => {
        const ar = db.prepare('SELECT acres FROM areas WHERE id=?').get(x.area_id);
        if (ar) ins.run(id, x.area_id, x.acres != null && x.acres !== '' ? +x.acres : ar.acres);
      });
    }
    if (Array.isArray(b.products)) {
      const acres = db.prepare('SELECT SUM(acres) a FROM application_areas WHERE application_id=?').get(id).a || 0;
      // Fixing a rate or a note on a finished record must not swap in today's label details.
      const kept = new Map(db.prepare("SELECT x.product_id, x.label_snap FROM application_products x JOIN applications a ON a.id=x.application_id WHERE x.application_id=? AND a.status='done'").all(id).map(x => [x.product_id, x.label_snap]));
      db.prepare('DELETE FROM application_products WHERE application_id=?').run(id);
      const ins = db.prepare('INSERT INTO application_products (application_id,product_id,rate,rate_basis,amount,cost,label_snap) VALUES (?,?,?,?,?,?,?)');
      b.products.forEach(l => {
        const p = db.prepare('SELECT * FROM products WHERE id=?').get(l.product_id);
        if (!p || !(+l.rate > 0)) return;
        const basis = l.rate_basis || p.rate_basis || 'k';
        const c = calcLine(p, +l.rate, basis, acres);
        ins.run(id, p.id, +l.rate, basis, c.amount, c.cost, kept.get(p.id) || null);
      });
    }
    return id;
  })();
}

// Marking a spray done takes the product out of inventory. Undoing puts it back.
function setDone(id, done, user) {
  const a = appFull(id);
  if (!a) return null;
  db.transaction(() => {
    const prior = db.prepare("SELECT product_id, qty FROM inventory_tx WHERE reason='used' AND ref=?").all('app:' + id);
    prior.forEach(t => db.prepare('UPDATE products SET on_hand=on_hand-? WHERE id=?').run(t.qty, t.product_id));
    db.prepare("DELETE FROM inventory_tx WHERE reason='used' AND ref=?").run('app:' + id);
    if (done) {
      a.products.forEach(l => {
        db.prepare("INSERT INTO inventory_tx (product_id,qty,reason,ref,by) VALUES (?,?,'used',?,?)").run(l.product_id, -l.amount, 'app:' + id, user);
        db.prepare('UPDATE products SET on_hand=on_hand-? WHERE id=?').run(l.amount, l.product_id);
      });
      snapLabels(id);
      const rei = a.rei_hours ? clubTime(new Date(clubToDate(sprayEnd(a)).getTime() + a.rei_hours * 3600000)) : null;
      db.prepare("UPDATE applications SET status='done', rei_until=? WHERE id=?").run(rei, id);
    } else {
      db.prepare("UPDATE applications SET status='planned', rei_until=NULL WHERE id=?").run(id);
    }
  })();
  return appFull(id);
}

function pgrTracker() {
  const dflt = +getSetting('pgr_gdd_default', '200') || 200;
  const rows = db.prepare(`SELECT aa.area_id, ar.name area, p.id product_id, p.name product, p.gdd_interval, MAX(ap.day) last_day
    FROM applications ap JOIN application_products x ON x.application_id=ap.id JOIN products p ON p.id=x.product_id
    JOIN application_areas aa ON aa.application_id=ap.id JOIN areas ar ON ar.id=aa.area_id
    WHERE ap.status='done' AND p.type='pgr' GROUP BY aa.area_id, p.id ORDER BY ar.sort`).all();
  return rows.map(r => {
    const target = r.gdd_interval || dflt;
    const acc = wx.gddSince(r.last_day);
    const hit = wx.gddForecastHit(r.last_day, target);
    return Object.assign(r, { target, gdd: Math.round(acc), pct: Math.min(100, Math.round(acc / target * 100)), next_day: hit ? hit.day : null });
  });
}

function nutrientsYtd(year) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const areas = db.prepare('SELECT id,name,kind,acres FROM areas WHERE active=1 ORDER BY sort').all();
  const apps = db.prepare("SELECT id FROM applications WHERE status='done' AND day BETWEEN ? AND ?").all(from, to).map(r => appFull(r.id));
  return areas.map(ar => {
    let n = 0, k = 0, p = 0;
    apps.forEach(a => {
      const hit = a.areas.find(x => x.area_id === ar.id);
      if (!hit || !a.acres) return;
      const kTotal = a.acres * 43.56;
      a.products.forEach(l => { n += l.n_lbs / kTotal; k += l.k_lbs / kTotal; p += l.p_lbs / kTotal; });
    });
    return { area_id: ar.id, name: ar.name, kind: ar.kind, n: +n.toFixed(2), p: +p.toFixed(2), k: +k.toFixed(2) };
  });
}

function mount(app, { auth, manager, MANAGERS }) {
  const canSpray = (req, res, next) => (MANAGERS.includes(req.user.role) || db.prepare('SELECT license_no FROM staff WHERE id=?').get(req.user.staff_id || 0)?.license_no)
    ? next() : res.status(403).json({ error: 'Only managers and licensed applicators can change spray records' });

  /* products and inventory */
  app.get('/api/products', auth, (req, res) => {
    const rows = db.prepare('SELECT * FROM products WHERE active=1 ORDER BY type, name').all();
    const committed = db.prepare(`SELECT x.product_id, SUM(x.amount) amt FROM application_products x JOIN applications a ON a.id=x.application_id WHERE a.status='planned' GROUP BY x.product_id`).all();
    rows.forEach(r => { r.committed = +((committed.find(c => c.product_id === r.id) || {}).amt || 0).toFixed(2); });
    res.json({ products: rows });
  });
  const PCOLS = ['name', 'type', 'maker', 'epa_reg', 'active_ing', 'moa_code', 'unit', 'unit_cost', 'lbs_per_gal', 'n_pct', 'p_pct', 'k_pct', 'fe_pct',
    'rate_low', 'rate_high', 'rate_basis', 'rei_hours', 'restricted', 'signal_word', 'gdd_interval', 'reorder_at', 'vendor', 'notes'];
  const NUM = new Set(['unit_cost', 'lbs_per_gal', 'n_pct', 'p_pct', 'k_pct', 'fe_pct', 'rate_low', 'rate_high', 'rei_hours', 'restricted', 'gdd_interval', 'reorder_at']);
  const pval = (k, v) => NUM.has(k) ? (+v || 0) : (v == null ? '' : String(v));
  app.post('/api/products', auth, manager, (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ error: 'Product name is required' });
    const info = db.prepare(`INSERT INTO products (${PCOLS.join(',')},on_hand) VALUES (${PCOLS.map(() => '?').join(',')},?)`)
      .run(...PCOLS.map(k => pval(k, b[k] ?? (k === 'unit' ? 'fl oz' : k === 'type' ? 'other' : k === 'rate_basis' ? 'k' : ''))), +b.on_hand || 0);
    if (+b.on_hand) db.prepare("INSERT INTO inventory_tx (product_id,qty,reason,by) VALUES (?,?,'starting count',?)").run(info.lastInsertRowid, +b.on_hand, req.user.name);
    res.json({ id: info.lastInsertRowid });
  });
  app.put('/api/products/:id', auth, manager, (req, res) => {
    const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const b = Object.assign({}, p, req.body || {});
    db.prepare(`UPDATE products SET ${PCOLS.map(k => k + '=?').join(',')}, active=? WHERE id=?`).run(...PCOLS.map(k => pval(k, b[k])), b.active ? 1 : 0, p.id);
    res.json({ ok: true });
  });
  app.post('/api/products/:id/stock', auth, manager, (req, res) => {
    const { qty, reason, unit_cost } = req.body || {};
    const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
    if (!p || isNaN(+qty)) return res.status(400).json({ error: 'Enter a quantity' });
    const r = reason === 'count' ? 'count' : 'received';
    const delta = r === 'count' ? (+qty - p.on_hand) : +qty;
    db.prepare('INSERT INTO inventory_tx (product_id,qty,reason,unit_cost,by) VALUES (?,?,?,?,?)').run(p.id, delta, r, +unit_cost || 0, req.user.name);
    db.prepare('UPDATE products SET on_hand=on_hand+?' + (+unit_cost ? ', unit_cost=?' : '') + ' WHERE id=?').run(...(+unit_cost ? [delta, +unit_cost, p.id] : [delta, p.id]));
    res.json({ ok: true });
  });
  app.get('/api/products/:id/history', auth, (req, res) => {
    res.json({ tx: db.prepare('SELECT * FROM inventory_tx WHERE product_id=? ORDER BY id DESC LIMIT 200').all(req.params.id) });
  });

  /* applications */
  app.get('/api/applications', auth, (req, res) => {
    const to = req.query.to || '9999-12-31', from = req.query.from || '0000-01-01';
    const st = req.query.status;
    const ids = db.prepare(`SELECT id FROM applications WHERE day BETWEEN ? AND ? ${st ? 'AND status=?' : ''} ORDER BY day DESC, id DESC LIMIT 500`)
      .all(...[from, to].concat(st ? [st] : []));
    res.json({ applications: ids.map(r => appFull(r.id)) });
  });
  app.get('/api/applications/:id', auth, (req, res) => {
    const a = appFull(req.params.id);
    a ? res.json({ application: a }) : res.status(404).json({ error: 'Not found' });
  });
  // Preview the math without saving.
  app.post('/api/applications/calc', auth, (req, res) => {
    const b = req.body || {};
    const acres = (b.areas || []).reduce((s, x) => {
      const ar = db.prepare('SELECT acres FROM areas WHERE id=?').get(x.area_id);
      return s + (x.acres != null && x.acres !== '' ? +x.acres : (ar ? ar.acres : 0));
    }, 0);
    const water = (+b.carrier_gpa || 0) * acres;
    const tanks = +b.tank_size ? water / +b.tank_size : null;
    const lines = (b.products || []).map(l => {
      const p = db.prepare('SELECT * FROM products WHERE id=?').get(l.product_id);
      if (!p) return null;
      const c = calcLine(p, +l.rate || 0, l.rate_basis || p.rate_basis, acres);
      // An application already marked applied has taken its product out; count it as available again.
      const mine = b.id ? -(db.prepare("SELECT COALESCE(SUM(qty),0) q FROM inventory_tx WHERE reason='used' AND ref=? AND product_id=?").get('app:' + b.id, p.id).q) : 0;
      const avail = +(p.on_hand + mine).toFixed(3);
      return Object.assign({ product_id: p.id, name: p.name, unit: p.unit, on_hand: avail, short: c.amount > avail + 1e-6 }, c, tanks ? { per_tank: +(c.amount / tanks).toFixed(3) } : {});
    }).filter(Boolean);
    const fake = { id: b.id || 0, areas: (b.areas || []).map(x => ({ area_id: +x.area_id })), products: lines.map(l => Object.assign({}, l, db.prepare('SELECT type, moa_code FROM products WHERE id=?').get(l.product_id))) };
    res.json({ acres: +acres.toFixed(3), sqft: Math.round(acres * SQFT_PER_ACRE), water_gal: +water.toFixed(1), tanks: tanks ? +tanks.toFixed(2) : null,
      lines, cost: +lines.reduce((s, l) => s + l.cost, 0).toFixed(2), n_per_k: acres ? +(lines.reduce((s, l) => s + l.n_lbs, 0) / (acres * 43.56)).toFixed(3) : 0,
      warnings: rotationWarnings(fake).concat(...lines.map(l => l.warn), reiGaps(lines.map(l => db.prepare('SELECT name, type, rei_hours FROM products WHERE id=?').get(l.product_id)))) });
  });
  app.post('/api/applications', auth, canSpray, (req, res) => {
    const id = saveApp(null, req.body || {}, req.user.name);
    if ((req.body || {}).status === 'done') setDone(id, true, req.user.name);
    res.json({ application: appFull(id) });
  });
  app.put('/api/applications/:id', auth, canSpray, (req, res) => {
    const a = db.prepare('SELECT * FROM applications WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    if (a.status === 'void') return res.status(400).json({ error: 'This record was voided. Copy it as a new one instead.' });
    if (a.status === 'done') logChange(a.id, 'edited', req.user.name);
    saveApp(a.id, Object.assign({}, a, req.body || {}), req.user.name);
    if (a.status === 'done') setDone(a.id, true, req.user.name); // re-post inventory with the new numbers
    res.json({ application: appFull(a.id) });
  });
  app.post('/api/applications/:id/done', auth, canSpray, (req, res) => {
    const b = req.body || {}, was = db.prepare('SELECT status FROM applications WHERE id=?').get(req.params.id);
    if (!was) return res.status(404).json({ error: 'Not found' });
    if (was.status === 'void') return res.status(400).json({ error: 'This record was voided. Copy it as a new one instead.' });
    if (was.status === 'done') logChange(req.params.id, b.done === false ? 'marked not applied' : 'edited', req.user.name);
    if (b.done === false) db.prepare('UPDATE application_products SET label_snap=NULL WHERE application_id=?').run(req.params.id);
    if (b.weather) db.prepare('UPDATE applications SET temp_f=?,wind_mph=?,wind_dir=?,humidity=?,sky=?,start_time=?,end_time=? WHERE id=?')
      .run(b.weather.temp_f ?? null, b.weather.wind_mph ?? null, b.weather.wind_dir || '', b.weather.humidity ?? null, b.weather.sky || '', b.weather.start_time || '', b.weather.end_time || '', req.params.id);
    res.json({ application: setDone(req.params.id, b.done !== false, req.user.name) });
  });
  app.delete('/api/applications/:id', auth, canSpray, (req, res) => {
    const a = db.prepare('SELECT * FROM applications WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    if (a.status === 'void') return res.json({ ok: true, voided: true });
    // A plan can be deleted. A finished record, or one that ever was, is voided and kept: the state can ask to see it.
    if (a.status === 'planned' && !db.prepare('SELECT 1 FROM record_log WHERE application_id=?').get(a.id)) {
      db.prepare('DELETE FROM applications WHERE id=?').run(a.id);
      return res.json({ ok: true });
    }
    logChange(a.id, 'voided', req.user.name);
    snapLabels(a.id);
    if (a.status === 'done') setDone(a.id, false, req.user.name); // puts the product back in stock
    db.prepare("UPDATE applications SET status='void', rei_until=?, void_note=? WHERE id=?").run(a.rei_until, `Voided by ${req.user.name} on ${clubTime().replace('T', ' ')}. ${String((req.body || {}).reason || '').slice(0, 300)}`.trim(), a.id);
    res.json({ ok: true, voided: true });
  });

  /* readings */
  app.get('/api/readings', auth, (req, res) => {
    const days = Math.min(400, +req.query.days || 30);
    const from = require('./seed').shift(today(), -days);
    const rows = db.prepare(`SELECT r.*, a.name area FROM readings r LEFT JOIN areas a ON a.id=r.area_id WHERE r.day>=? ${req.query.kind ? 'AND r.kind=?' : ''} ORDER BY r.day DESC, r.id DESC`)
      .all(...[from].concat(req.query.kind ? [req.query.kind] : []));
    res.json({ readings: rows });
  });
  app.post('/api/readings', auth, (req, res) => {
    const list = Array.isArray(req.body) ? req.body : [req.body || {}];
    const ins = db.prepare('INSERT INTO readings (day,area_id,spot,kind,value,notes,by,lat,lng) VALUES (?,?,?,?,?,?,?,?,?)');
    let n = 0;
    db.transaction(() => list.forEach(r => { if (r.kind && r.value !== '' && !isNaN(+r.value)) { ins.run(r.day || today(), r.area_id || null, r.spot || '', r.kind, +r.value, r.notes || '', req.user.name, r.lat ?? null, r.lng ?? null); n++; } }))();
    res.json({ saved: n });
  });
  app.delete('/api/readings/:id', auth, manager, (req, res) => { db.prepare('DELETE FROM readings WHERE id=?').run(req.params.id); res.json({ ok: true }); });

  /* agronomy dashboard */
  app.get('/api/agronomy', auth, (req, res) => {
    const year = +(req.query.year || today().slice(0, 4));
    res.json({
      pgr: pgrTracker(),
      nutrients: nutrientsYtd(year),
      planned: db.prepare("SELECT id FROM applications WHERE status='planned' ORDER BY day LIMIT 20").all().map(r => appFull(r.id)),
      rei: db.prepare("SELECT a.id, a.title, a.rei_until FROM applications a WHERE a.status='done' AND a.rei_until > ? ORDER BY a.rei_until").all(clubTime()),
      low: db.prepare('SELECT id,name,on_hand,reorder_at,unit FROM products WHERE active=1 AND reorder_at>0 AND on_hand<=reorder_at ORDER BY name').all(),
      spend: db.prepare(`SELECT p.type, SUM(x.cost) cost FROM application_products x JOIN applications a ON a.id=x.application_id JOIN products p ON p.id=x.product_id
        WHERE a.status='done' AND a.day BETWEEN ? AND ? GROUP BY p.type ORDER BY cost DESC`).all(`${year}-01-01`, `${year}-12-31`)
    });
  });
}

// Finished records from before version 3 get today's product details, the best there is.
db.prepare("SELECT DISTINCT a.id FROM applications a JOIN application_products x ON x.application_id=a.id WHERE a.status='done' AND x.label_snap IS NULL").all().forEach(r => snapLabels(r.id));

module.exports = { mount, appFull, saveApp, setDone, pgrTracker, nutrientsYtd, calcLine };
