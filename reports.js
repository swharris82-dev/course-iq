// Reports: monthly operations report, budget vs actual, and printable
// pesticide application records with the club crest.
const { db, today, getSetting } = require('./db');
const { labor } = require('./crew');
const { appFull, nutrientsYtd } = require('./agronomy');

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = n => '$' + (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const num = (n, d = 1) => (+n || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const monthEnd = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

function actuals(from, to) {
  const lab = labor(from, to).total;
  const chem = db.prepare(`SELECT p.type, SUM(x.cost) c FROM application_products x JOIN applications a ON a.id=x.application_id JOIN products p ON p.id=x.product_id
    WHERE a.status='done' AND a.day BETWEEN ? AND ? GROUP BY p.type`).all(from, to);
  const sum = types => chem.filter(c => types.includes(c.type)).reduce((s, c) => s + c.c, 0);
  const parts = db.prepare('SELECT COALESCE(SUM(parts_cost),0) c FROM service_log WHERE day BETWEEN ? AND ?').get(from, to).c;
  const vendor = db.prepare('SELECT COALESCE(SUM(vendor_cost),0) c FROM repairs WHERE date(created_at) BETWEEN ? AND ?').get(from, to).c;
  return {
    labor: lab.cost || 0,
    chemicals: sum(['fungicide', 'herbicide', 'insecticide', 'pgr', 'wetting_agent', 'adjuvant', 'other']),
    fertilizer: sum(['fertilizer']),
    fleet_parts: parts, fleet_vendor: vendor, irrigation: 0, other: 0
  };
}

function monthly(month) {
  const from = month + '-01', to = monthEnd(month);
  const apps = db.prepare("SELECT id FROM applications WHERE status='done' AND day BETWEEN ? AND ? ORDER BY day").all(from, to).map(r => appFull(r.id));
  return {
    month, from, to,
    labor: labor(from, to),
    applications: apps,
    spray_cost: apps.reduce((s, a) => s + a.cost, 0),
    repairs: db.prepare(`SELECT r.*, e.tag FROM repairs r JOIN equipment e ON e.id=r.equipment_id WHERE date(r.created_at) BETWEEN ? AND ? ORDER BY r.id`).all(from, to),
    services: db.prepare(`SELECT s.*, e.tag FROM service_log s JOIN equipment e ON e.id=s.equipment_id WHERE s.day BETWEEN ? AND ? ORDER BY s.day`).all(from, to),
    irrigation: db.prepare(`SELECT * FROM irrigation WHERE kind='repair' AND day BETWEEN ? AND ?`).all(from, to),
    readings: db.prepare(`SELECT kind, ROUND(AVG(value),2) avg, ROUND(MIN(value),2) min, ROUND(MAX(value),2) max, COUNT(*) n FROM readings WHERE day BETWEEN ? AND ? GROUP BY kind`).all(from, to),
    weather: db.prepare(`SELECT ROUND(MAX(hi_f)) hi, ROUND(MIN(lo_f)) lo, ROUND(SUM(rain_in),2) rain, ROUND(SUM(et_in),2) et FROM weather_days WHERE forecast=0 AND day BETWEEN ? AND ?`).get(from, to),
    actuals: actuals(from, to),
    nutrients: nutrientsYtd(+month.slice(0, 4))
  };
}

const CATS = ['labor', 'chemicals', 'fertilizer', 'fleet_parts', 'fleet_vendor', 'irrigation', 'other'];
const CAT_NAMES = { labor: 'Labor', chemicals: 'Chemicals and PGR', fertilizer: 'Fertilizer', fleet_parts: 'Fleet parts', fleet_vendor: 'Fleet vendor repairs', irrigation: 'Irrigation', other: 'Other' };

function page(title, body) {
  const club = esc(getSetting('club_name'));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
body{font-family:Georgia,'Times New Roman',serif;color:#16241B;margin:28px;font-size:12.5px}
.hd{display:flex;align-items:center;gap:16px;border-bottom:3px double #1E4D36;padding-bottom:10px;margin-bottom:16px}
.hd img{height:64px}.hd h1{margin:0;font-size:22px;color:#1E4D36}.hd .s{color:#5c6b60;font-size:12px}
h2{font-size:15px;color:#1E4D36;border-bottom:1px solid #c9d3cb;padding-bottom:3px;margin:18px 0 8px}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #c9d3cb;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#EEF3EF;font-size:11px;text-transform:uppercase;letter-spacing:.3px}td.n{text-align:right}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.k{border:1px solid #c9d3cb;padding:8px;border-radius:6px}.k b{display:block;font-size:18px;color:#1E4D36}
.sig{margin-top:28px;display:flex;gap:40px}.sig div{flex:1;border-top:1px solid #333;padding-top:4px}
.btn{position:fixed;top:12px;right:12px;background:#1E4D36;color:#fff;border:0;padding:8px 14px;border-radius:6px;font:inherit;cursor:pointer}
@media print{.btn{display:none}body{margin:12mm}}
</style></head><body><button class="btn" onclick="print()">Print / Save PDF</button>
<div class="hd"><img src="/crest.png" alt=""><div><h1>${esc(title)}</h1><div class="s">${club} · Golf Course Maintenance · Course IQ</div></div></div>${body}</body></html>`;
}

function appRows(a) {
  return a.products.map(l => `<tr><td>${esc(a.day)}</td><td>${esc(a.applicator || '')}<br><small>${esc(a.applicator_license || '')}</small></td>
    <td>${esc(a.areas.map(x => x.name).join(', '))}<br><small>${num(a.acres, 2)} ac</small></td><td>${esc(a.target)}</td>
    <td>${esc(l.name)}${l.restricted ? ' <b>(RUP)</b>' : ''}</td><td>${esc(l.epa_reg || '—')}</td><td>${esc(l.active_ing)}</td>
    <td class="n">${num(l.rate, 3)} ${esc(l.unit)}/${l.rate_basis === 'k' ? '1,000 ft²' : 'ac'}</td><td class="n">${num(l.amount, 2)} ${esc(l.unit)}</td>
    <td>${a.temp_f != null ? num(a.temp_f, 0) + '°F ' : ''}${a.wind_mph != null ? num(a.wind_mph, 0) + ' mph ' + esc(a.wind_dir) : ''}<br><small>${esc(a.start_time)}${a.end_time ? '–' + esc(a.end_time) : ''}</small></td></tr>`).join('');
}
const APP_HEAD = '<tr><th>Date</th><th>Applicator / License</th><th>Site</th><th>Target</th><th>Product</th><th>EPA Reg. No.</th><th>Active ingredient</th><th>Rate</th><th>Total used</th><th>Weather / Time</th></tr>';

function mount(app, { auth, manager }) {
  app.get('/api/reports/monthly', auth, manager, (req, res) => res.json(monthly(req.query.month || today().slice(0, 7))));

  app.get('/api/budget', auth, manager, (req, res) => {
    const year = +(req.query.year || today().slice(0, 4));
    const lines = db.prepare('SELECT * FROM budget_lines WHERE year=?').all(year);
    const act = actuals(`${year}-01-01`, `${year}-12-31`);
    const monthIdx = year < +today().slice(0, 4) ? 12 : +today().slice(5, 7);
    res.json({ year, months_elapsed: monthIdx, lines: CATS.map(c => {
      const budget = (lines.find(l => l.category === c) || {}).amount || 0;
      return { category: c, name: CAT_NAMES[c], budget, actual: +act[c].toFixed(2), pace: +(budget * monthIdx / 12).toFixed(2) };
    }) });
  });
  app.put('/api/budget', auth, manager, (req, res) => {
    const { year, lines } = req.body || {};
    const up = db.prepare('INSERT INTO budget_lines (year,category,amount) VALUES (?,?,?) ON CONFLICT(year,category) DO UPDATE SET amount=excluded.amount');
    db.transaction(() => (lines || []).forEach(l => { if (CATS.includes(l.category)) up.run(+year, l.category, +l.amount || 0); }))();
    res.json({ ok: true });
  });

  /* printable pages. The token rides in ?t= so the phone can open them in a new tab. */
  app.get('/print/application/:id', auth, (req, res) => {
    const a = appFull(req.params.id);
    if (!a) return res.status(404).send('Not found');
    const lines = a.products.map(l => `<tr><td>${esc(l.name)}${l.restricted ? ' (RUP)' : ''}</td><td>${esc(l.epa_reg || '—')}</td><td>${esc(l.active_ing)} ${l.moa_code ? '<small>(grp ' + esc(l.moa_code) + ')</small>' : ''}</td>
      <td class="n">${num(l.rate, 3)} ${esc(l.unit)}/${l.rate_basis === 'k' ? '1,000 ft²' : 'ac'}</td><td class="n">${l.per_tank != null ? num(l.per_tank, 2) + ' ' + esc(l.unit) : '—'}</td>
      <td class="n">${num(l.amount, 2)} ${esc(l.unit)}</td><td class="n">${money(l.cost)}</td><td class="n">${l.rei_hours || 0} h</td></tr>`).join('');
    res.send(page(`Application record #${a.id}`, `
      <div class="grid"><div class="k">Date<b>${esc(a.day)}</b></div><div class="k">Status<b>${a.status === 'done' ? 'Applied' : a.status === 'void' ? 'VOIDED' : 'Planned'}</b></div>
      <div class="k">Area treated<b>${num(a.acres, 2)} ac</b>${num(a.acres * 43.56, 1)}k ft²</div><div class="k">Cost<b>${money(a.cost)}</b></div></div>
      <h2>Site and purpose</h2><table><tr><th>Areas</th><td>${esc(a.areas.map(x => `${x.name} (${num(x.acres, 2)} ac)`).join(', '))}</td></tr>
      <tr><th>Target pest / purpose</th><td>${esc(a.target)}</td></tr><tr><th>Applicator</th><td>${esc(a.applicator || '')} ${a.applicator_license ? '· License ' + esc(a.applicator_license) : ''}</td></tr>
      <tr><th>Supervisor</th><td>${esc(a.supervisor || getSetting('super_name'))} ${getSetting('super_license') ? '· License ' + esc(getSetting('super_license')) : ''}</td></tr>
      <tr><th>Equipment</th><td>${esc(a.eq_tag ? a.eq_tag + ' ' + a.eq_name : '')}</td></tr></table>
      <h2>Tank mix</h2><table><tr><th>Product</th><th>EPA Reg.</th><th>Active ingredient</th><th>Rate</th><th>Per tank</th><th>Total</th><th>Cost</th><th>REI</th></tr>${lines}</table>
      <table><tr><th>Carrier</th><td>${num(a.carrier_gpa, 1)} gal/ac · ${num(a.water_gal, 1)} gal water</td><th>Tanks</th><td>${a.tanks ? num(a.tanks, 2) + ' × ' + num(a.tank_size, 0) + ' gal' : '—'}</td></tr>
      <tr><th>Nitrogen</th><td>${num(a.n_per_k, 3)} lb N / 1,000 ft²</td><th>Re-entry until</th><td>${esc(a.rei_until || '—')}</td></tr></table>
      <h2>Conditions at application</h2><table><tr><th>Start</th><td>${esc(a.start_time)}</td><th>End</th><td>${esc(a.end_time)}</td><th>Temp</th><td>${a.temp_f ?? ''}°F</td></tr>
      <tr><th>Wind</th><td>${a.wind_mph ?? ''} mph ${esc(a.wind_dir)}</td><th>Humidity</th><td>${a.humidity ?? ''}%</td><th>Sky</th><td>${esc(a.sky)}</td></tr></table>
      ${a.void_note ? `<h2>Voided</h2><p>${esc(a.void_note)}</p>` : ''}
      ${a.changes.length ? `<h2>Changes since it was first logged</h2><p>${a.changes.map(c => `${esc(c.at)} UTC: ${esc(c.action)} by ${esc(c.by)}`).join('<br>')}</p>` : ''}
      ${a.notes ? `<h2>Notes</h2><p>${esc(a.notes)}</p>` : ''}
      <div class="sig"><div>Applicator signature</div><div>Superintendent signature</div></div>`));
  });

  app.get('/print/spray-log', auth, (req, res) => {
    const to = req.query.to || today(), from = req.query.from || today().slice(0, 4) + '-01-01';
    const apps = db.prepare("SELECT id FROM applications WHERE status='done' AND day BETWEEN ? AND ? ORDER BY day, id").all(from, to).map(r => appFull(r.id));
    res.send(page(`Pesticide & fertilizer application records`, `<p>${esc(from)} through ${esc(to)} · ${apps.length} applications · State: ${esc(getSetting('state', 'AR'))}.
      Keep these records as your state requires for commercial applicators.</p><table>${APP_HEAD}${apps.map(appRows).join('')}</table>`));
  });

  app.get('/print/monthly', auth, manager, (req, res) => {
    const m = monthly(req.query.month || today().slice(0, 7));
    const L = m.labor, label = new Date(m.from + 'T12:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const rows = (list, f) => list.map(f).join('') || '<tr><td colspan="9">None</td></tr>';
    res.send(page(`Course maintenance report · ${label}`, `
      <div class="grid"><div class="k">Labor hours<b>${num(L.total.hours, 0)}</b></div><div class="k">Labor cost<b>${money(L.total.cost)}</b></div>
      <div class="k">Applications<b>${m.applications.length}</b>${money(m.spray_cost)} product</div><div class="k">Rain / ET<b>${m.weather.rain ?? 0}" / ${m.weather.et ?? 0}"</b>hi ${m.weather.hi ?? '—'}°F, lo ${m.weather.lo ?? '—'}°F</div></div>
      <h2>Labor by area</h2><table><tr><th>Area</th><th>Hours</th><th>Cost</th><th>Share</th></tr>${rows(L.byArea, r => `<tr><td>${esc(r.name)}</td><td class="n">${num(r.hours)}</td><td class="n">${money(r.cost)}</td><td class="n">${num((r.cost / (L.total.cost || 1)) * 100, 0)}%</td></tr>`)}</table>
      <h2>Labor by job</h2><table><tr><th>Job</th><th>Hours</th><th>Cost</th></tr>${rows(L.byTask, r => `<tr><td>${esc(r.name)}</td><td class="n">${num(r.hours)}</td><td class="n">${money(r.cost)}</td></tr>`)}</table>
      <h2>Applications</h2><table>${APP_HEAD}${m.applications.map(appRows).join('') || '<tr><td colspan="10">None this month</td></tr>'}</table>
      <h2>Nutrients year to date (lb per 1,000 ft²)</h2><table><tr><th>Area</th><th>N</th><th>P₂O₅</th><th>K₂O</th></tr>${rows(m.nutrients, r => `<tr><td>${esc(r.name)}</td><td class="n">${r.n}</td><td class="n">${r.p}</td><td class="n">${r.k}</td></tr>`)}</table>
      <h2>Course readings</h2><table><tr><th>Reading</th><th>Average</th><th>Low</th><th>High</th><th>Count</th></tr>${rows(m.readings, r => `<tr><td>${esc(r.kind.replace('_', ' '))}</td><td class="n">${r.avg}</td><td class="n">${r.min}</td><td class="n">${r.max}</td><td class="n">${r.n}</td></tr>`)}</table>
      <h2>Fleet</h2><table><tr><th>Date</th><th>Machine</th><th>Work</th><th>Parts</th><th>Labor</th></tr>${rows(m.services, s => `<tr><td>${esc(s.day)}</td><td>${esc(s.tag)}</td><td>${esc(s.title)}</td><td class="n">${money(s.parts_cost)}</td><td class="n">${num(s.labor_hours)} h</td></tr>`)}</table>
      <h2>Spend this month</h2><table><tr><th>Category</th><th>Actual</th></tr>${CATS.map(c => `<tr><td>${CAT_NAMES[c]}</td><td class="n">${money(m.actuals[c])}</td></tr>`).join('')}</table>`));
  });
}

module.exports = { mount, monthly, actuals };
