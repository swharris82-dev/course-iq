// The course map: drawn area boundaries with measured acres, and every live
// layer that has a place on the course (sprays, PGR, moisture, notes,
// irrigation, crew, holes) in one call.
const { db, today, getSetting, setSetting } = require('./db');

const R = 6378137;
const rad = d => d * Math.PI / 180;
// Area of a lng/lat ring on the earth, in square meters (Chamberlain and Duquette).
function ringArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [l1, p1] = ring[i], [l2, p2] = ring[(i + 1) % ring.length];
    s += rad(l2 - l1) * (2 + Math.sin(rad(p1)) + Math.sin(rad(p2)));
  }
  return Math.abs(s * R * R / 2);
}
const acresOf = polys => (polys || []).reduce((s, p) => s + ringArea(p), 0) / 4046.8564224;

function daysSince(day) { return Math.round((new Date(today() + 'T12:00:00Z') - new Date(day + 'T12:00:00Z')) / 86400000); }

function mapData() {
  const pgr = require('./agronomy').pgrTracker();
  const year = today().slice(0, 4);
  const nutrients = require('./agronomy').nutrientsYtd(+year);
  const areas = db.prepare('SELECT * FROM areas WHERE active=1 ORDER BY sort').all().map(a => {
    let geo = null; try { geo = a.geo ? JSON.parse(a.geo) : null; } catch (e) {}
    const last = db.prepare(`SELECT ap.id, ap.day, GROUP_CONCAT(p.name, ' + ') products FROM applications ap
      JOIN application_areas aa ON aa.application_id=ap.id JOIN application_products x ON x.application_id=ap.id JOIN products p ON p.id=x.product_id
      WHERE ap.status='done' AND aa.area_id=? GROUP BY ap.id ORDER BY ap.day DESC, ap.id DESC LIMIT 1`).get(a.id);
    const next = db.prepare(`SELECT ap.id, ap.day, ap.title FROM applications ap JOIN application_areas aa ON aa.application_id=ap.id
      WHERE ap.status='planned' AND aa.area_id=? ORDER BY ap.day LIMIT 1`).get(a.id);
    const p = pgr.filter(x => x.area_id === a.id).sort((x, y) => y.pct - x.pct)[0];
    const n = nutrients.find(x => x.area_id === a.id);
    const labor = db.prepare(`SELECT SUM(a.minutes)/60.0 h, SUM(a.minutes/60.0*a.wage) c FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.area_id=? AND b.day>=?`).get(a.id, year + '-01-01');
    return {
      id: a.id, name: a.name, kind: a.kind, acres: a.acres, grass: a.grass, hoc: a.hoc, color: a.color, geo,
      measured: geo ? +acresOf(geo).toFixed(3) : null,
      last_spray: last ? { id: last.id, day: last.day, days: daysSince(last.day), products: last.products } : null,
      next_spray: next || null,
      pgr: p ? { product: p.product, pct: p.pct, gdd: p.gdd, target: p.target, next_day: p.next_day } : null,
      n_ytd: n ? n.n : 0,
      labor_hours: +(labor.h || 0).toFixed(1), labor_cost: Math.round(labor.c || 0),
      cost_per_acre: a.acres ? Math.round((labor.c || 0) / a.acres) : null
    };
  });
  const holes = db.prepare('SELECT * FROM holes ORDER BY number').all();
  // Moisture by green: a reading's own GPS point, or the green's pin when the spot says "Green 7".
  const moist = db.prepare(`SELECT r.* FROM readings r JOIN (SELECT spot, MAX(id) mid FROM readings WHERE kind='moisture' AND day>=? GROUP BY spot) l ON l.mid=r.id`)
    .all(require('./seed').shift(today(), -3)).map(r => {
      let lat = r.lat, lng = r.lng;
      const m = /(\d{1,2})/.exec(r.spot || '');
      if ((lat == null) && m) { const h = holes.find(x => x.number === +m[1]); if (h && h.green_lat != null) { lat = h.green_lat; lng = h.green_lng; } }
      return lat == null ? null : { lat, lng, value: r.value, spot: r.spot, day: r.day, by: r.by };
    }).filter(Boolean);
  const speed = db.prepare(`SELECT r.* FROM readings r JOIN (SELECT spot, MAX(id) mid FROM readings WHERE kind='green_speed' AND day>=? GROUP BY spot) l ON l.mid=r.id`)
    .all(require('./seed').shift(today(), -3));
  return {
    center: [+getSetting('lat', '34.7736'), +getSetting('lng', '-92.3311')],
    bounds: getSetting('map_bounds', '') ? JSON.parse(getSetting('map_bounds')) : null,
    areas, holes, moisture: moist, speed,
    notes: db.prepare(`SELECT id,lat,lng,kind,title,hole,by,at,status,(photo IS NOT NULL) has_photo FROM geonotes WHERE status='open' AND lat IS NOT NULL`).all(),
    irrigation: db.prepare(`SELECT id,lat,lng,hole,head,title,by,day FROM irrigation WHERE kind='repair' AND status='open' AND lat IS NOT NULL`).all(),
    crew: db.prepare(`SELECT a.id, a.lat, a.lng, a.status, a.started_at, s.name, t.name task, t.color, e.tag FROM assignments a JOIN boards b ON b.id=a.board_id
      LEFT JOIN staff s ON s.id=a.staff_id LEFT JOIN task_types t ON t.id=a.task_id LEFT JOIN equipment e ON e.id=a.equipment_id
      WHERE b.day=? AND a.lat IS NOT NULL AND a.status IN ('working','done') ORDER BY a.started_at DESC`).all(today()),
    places: db.prepare('SELECT id,name,lat,lng FROM people_places WHERE active=1').all(),
    risks: require('./weather').risks(today()) || [],
    has3d: !!(getSetting('google_maps_key', '') || process.env.GOOGLE_MAPS_KEY || ''),
    drone: getSetting('drone_tiles_url', '') ? { url: getSetting('drone_tiles_url'), opacity: +getSetting('drone_opacity', '1') || 1, date: getSetting('drone_date', '') } : null
  };
}

// Ground heights for the 3D camera. USGS 3DEP lidar gives ground elevation
// (NAVD88, 1 m resolution in most of the US); NOAA's GEOID18 converts it to the
// ellipsoid height Google's 3D tiles use. Fetched once, then kept on each hole.
async function postForm(url, body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function lidarHeights(points) { // points: [[lng,lat],...] -> meters NAVD88
  const out = [];
  for (let i = 0; i < points.length; i += 500) {
    const chunk = points.slice(i, i + 500);
    const j = await postForm('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples',
      'geometryType=esriGeometryMultipoint&returnFirstValueOnly=true&interpolation=RSP_BilinearInterpolation&f=json&geometry=' +
      encodeURIComponent(JSON.stringify({ points: chunk, spatialReference: { wkid: 4326 } })));
    const vals = new Array(chunk.length).fill(null);
    (j.samples || []).forEach(sm => { const v = parseFloat(sm.value); if (isFinite(v) && v > -500) vals[sm.locationId] = v; });
    out.push(...vals);
  }
  return out;
}
async function geoidN() {
  let n = getSetting('geoid_n', '');
  if (n !== '') return +n;
  const r = await fetch(`https://geodesy.noaa.gov/api/geoid/ght?lat=${getSetting('lat')}&lon=${getSetting('lng')}`);
  n = (await r.json()).geoidHeight;
  if (!isFinite(+n)) throw new Error('no geoid');
  setSetting('geoid_n', String(n));
  return +n;
}
async function ensureHoleHeights() {
  const holes = db.prepare('SELECT * FROM holes WHERE green_lat IS NOT NULL AND (green_elev IS NULL OR (tee_lat IS NOT NULL AND tee_elev IS NULL))').all();
  const needGround = getSetting('ground_elev', '') === '';
  if (!holes.length && !needGround) return;
  const N = await geoidN();
  const pts = [[+getSetting('lng'), +getSetting('lat')]];
  holes.forEach(h => { pts.push([h.green_lng, h.green_lat]); pts.push(h.tee_lat != null ? [h.tee_lng, h.tee_lat] : [h.green_lng, h.green_lat]); });
  const z = await lidarHeights(pts);
  if (z[0] != null) setSetting('ground_elev', (z[0] + N).toFixed(1));
  const up = db.prepare('UPDATE holes SET green_elev=?, tee_elev=? WHERE id=?');
  holes.forEach((h, i) => up.run(z[1 + i * 2] != null ? +(z[1 + i * 2] + N).toFixed(1) : null, z[2 + i * 2] != null ? +(z[2 + i * 2] + N).toFixed(1) : null, h.id));
}

function mount(app, { auth, manager, MANAGERS }) {
  app.get('/api/map', auth, (req, res) => {
    const d = mapData();
    if (!MANAGERS.includes(req.user.role)) d.areas.forEach(a => { a.labor_cost = a.labor_hours = 0; a.cost_per_acre = null; });
    res.json(d);
  });

  // Save the shapes traced for an area. Acres update from the drawing unless told not to.
  app.put('/api/areas/:id/geo', auth, manager, (req, res) => {
    const a = db.prepare('SELECT * FROM areas WHERE id=?').get(req.params.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    const polys = ((req.body || {}).polygons || []).filter(p => Array.isArray(p) && p.length >= 3)
      .map(p => p.map(pt => [+(+pt[0]).toFixed(7), +(+pt[1]).toFixed(7)]));
    const acres = +acresOf(polys).toFixed(3);
    db.prepare('UPDATE areas SET geo=? WHERE id=?').run(polys.length ? JSON.stringify(polys) : null, a.id);
    if ((req.body || {}).set_acres !== false && polys.length) {
      db.prepare('UPDATE areas SET acres=? WHERE id=?').run(acres, a.id);
      // Once anything is measured, stop warning that acres are placeholders.
      setSetting('areas_estimated', '0');
    }
    res.json({ acres, polygons: polys.length });
  });

  // The 3D view needs the Google key in the browser; Google limits it to this site by referrer.
  app.get('/api/map3d', auth, async (req, res) => {
    try { await ensureHoleHeights(); } catch (e) { console.log('  3D heights: ' + e.message); }
    const d = mapData();
    d.holes = db.prepare('SELECT * FROM holes ORDER BY number').all();
    res.json({ ground: +getSetting('ground_elev', '') || null, key: (getSetting('google_maps_key', '') || process.env.GOOGLE_MAPS_KEY || ''), center: d.center, bounds: d.bounds, holes: d.holes,
      areas: d.areas.filter(a => a.geo).map(a => ({ id: a.id, name: a.name, kind: a.kind, geo: a.geo })) });
  });

  app.put('/api/map/view', auth, manager, (req, res) => {
    const b = (req.body || {}).bounds;
    if (Array.isArray(b) && b.length === 2) setSetting('map_bounds', JSON.stringify(b));
    res.json({ ok: true });
  });
}

module.exports = { mount, acresOf, mapData };
