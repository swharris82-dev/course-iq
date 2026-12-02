// One-tap course import from OpenStreetMap. Most golf courses have their greens,
// tees, fairways, bunkers, water and holes traced by volunteers. This pulls them
// in, files each shape under the right area, measures acres, and sets the hole
// pins, tee points, par and green size. Everything stays editable afterward.
const { db, getSetting, setSetting } = require('./db');
const { acresOf } = require('./map');

const UA = 'CourseIQ/1.0 (golf course maintenance app)';
async function get(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctl.signal });
    if (!r.ok) throw new Error(`OpenStreetMap answered ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

// Find the golf course outline. Search by name first, then fall back to the
// golf course that contains the club's coordinates.
async function findCourse() {
  const name = getSetting('club_name', 'Country Club of Little Rock'), city = (getSetting('club_city', '') || '').split(',')[0];
  const lat0 = +getSetting('lat', '0'), lng0 = +getSetting('lng', '0');
  for (const q of [name, `${name} ${city}`, name.replace(/^the /i, '')]) {
    let j = [];
    try { j = JSON.parse(await get(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=8`)); } catch (e) { continue; }
    const golf = j.filter(x => x.type === 'golf_course')
      .sort((a, b) => Math.hypot(a.lat - lat0, a.lon - lng0) - Math.hypot(b.lat - lat0, b.lon - lng0));
    const c = golf[0];
    // Ignore a same-named course in another state.
    if (c && (!lat0 || Math.hypot(c.lat - lat0, c.lon - lng0) < 0.2)) {
      const bb = c.boundingbox.map(Number); // [south, north, west, east]
      return { osmId: c.osm_type === 'way' ? c.osm_id : null, lat: +c.lat, lng: +c.lon, bbox: [bb[0], bb[2], bb[1], bb[3]] };
    }
  }
  if (!lat0) throw new Error('Set the club latitude and longitude in Settings first.');
  // Fallback: whatever golf course outline holds the club's point.
  const d = 0.012;
  const ways = parse(await get(`https://api.openstreetmap.org/api/0.6/map?bbox=${lng0 - d},${lat0 - d},${lng0 + d},${lat0 + d}`));
  const c = ways.find(w => w.tags.leisure === 'golf_course' && w.closed && inside([lng0, lat0], w.pts));
  if (!c) throw new Error('OpenStreetMap has no golf course at the club coordinates. Trace it by hand with the pencil tool.');
  const lats = c.pts.map(p => p[1]), lngs = c.pts.map(p => p[0]);
  const ctr = centroid(c.pts);
  return { osmId: c.id, lat: ctr[1], lng: ctr[0], bbox: [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)] };
}

function parse(xml) {
  const nodes = new Map();
  for (const m of xml.matchAll(/<node id="(\d+)"[^>]*?lat="([-\d.]+)" lon="([-\d.]+)"/g)) nodes.set(m[1], [+m[3], +m[2]]);
  const ways = [];
  for (const m of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
    const refs = [...m[2].matchAll(/<nd ref="(\d+)"/g)].map(x => x[1]);
    const tags = Object.fromEntries([...m[2].matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)].map(x => [x[1], x[2]]));
    const pts = refs.map(r => nodes.get(r)).filter(Boolean);
    if (pts.length === refs.length && pts.length >= 2) ways.push({ id: m[1], tags, pts, closed: refs[0] === refs[refs.length - 1] });
  }
  return ways;
}

const centroid = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) c = !c;
  }
  return c;
}
const meters = (a, b) => { const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * k), y = (b[1] - a[1]) * k; return Math.sqrt(x * x + y * y) * 6371000; };

async function importCourse({ replace = true } = {}) {
  const course = await findCourse();
  // Pad the box a little so features on the edge come in whole.
  const [s, w, n, e] = course.bbox, pad = 0.0015;
  const xml = await get(`https://api.openstreetmap.org/api/0.6/map?bbox=${w - pad},${s - pad},${e + pad},${n + pad}`);
  const ways = parse(xml);
  const outline = course.osmId ? ways.find(x => x.id === String(course.osmId)) : null;
  const onCourse = wy => !outline || inside(centroid(wy.pts), outline.pts);
  // Holes count if any point is on the course (the line can cross a road); shapes go by their middle.
  const golf = ways.filter(wy => wy.tags.golf && (wy.tags.golf === 'hole' ? (!outline || wy.pts.some(p => inside(p, outline.pts))) : onCourse(wy)));
  const water = ways.filter(wy => wy.closed && onCourse(wy) && (wy.tags.golf === 'water_hazard' || wy.tags.golf === 'lateral_water_hazard' || wy.tags.natural === 'water'));
  const polys = kind => golf.filter(wy => wy.closed && wy.tags.golf === kind).map(wy => wy.pts);

  // Holes run tee to green. Keep one line per hole number: the one ending closest to a green.
  const greens = polys('green');
  const greenCenters = greens.map(centroid);
  const holeWays = {};
  golf.filter(wy => wy.tags.golf === 'hole' && /^\d+$/.test(wy.tags.ref || '')).forEach(wy => {
    const end = wy.pts[wy.pts.length - 1];
    const d = Math.min(...greenCenters.map(c => meters(c, end)), 1e9);
    const k = +wy.tags.ref;
    if (!holeWays[k] || d < holeWays[k].d) holeWays[k] = { wy, d };
  });
  // Greens that hold a hole are course greens; the rest are practice greens.
  const holeGreen = {};
  Object.entries(holeWays).forEach(([k, { wy }]) => {
    const end = wy.pts[wy.pts.length - 1];
    let best = -1, bd = 1e9;
    greens.forEach((g, i) => { const d = inside(end, g) ? 0 : meters(centroid(g), end); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < 60) holeGreen[k] = best;
  });
  const used = new Set(Object.values(holeGreen));
  const sets = {
    greens: greens.filter((g, i) => used.has(i) || !Object.keys(holeWays).length),
    practice_green: greens.filter((g, i) => Object.keys(holeWays).length && !used.has(i)),
    tees: polys('tee'), fairways: polys('fairway'), bunkers: polys('bunker'), rough: polys('rough'),
    range: polys('driving_range'), water: water.map(wy => wy.pts)
  };

  const area = (name, kind) => {
    let a = db.prepare('SELECT * FROM areas WHERE name=?').get(name) || (kind !== 'other' ? db.prepare('SELECT * FROM areas WHERE kind=? AND active=1 ORDER BY sort LIMIT 1').get(kind) : null);
    if (!a) { const id = db.prepare('INSERT INTO areas (name,kind,sort) VALUES (?,?,?)').run(name, kind, 50).lastInsertRowid; a = { id, geo: null }; }
    return a;
  };
  const counts = {};
  const save = (name, kind, list) => {
    if (!list.length) return;
    const a = area(name, kind);
    let shapes = list;
    if (!replace && a.geo) { try { shapes = JSON.parse(a.geo).concat(list); } catch (e) {} }
    const acres = +acresOf(shapes).toFixed(3);
    db.prepare('UPDATE areas SET geo=?, acres=?, active=1 WHERE id=?').run(JSON.stringify(shapes), acres, a.id);
    counts[name] = { shapes: list.length, acres };
  };
  db.transaction(() => {
    save('Greens', 'greens', sets.greens);
    save('Practice Green', 'greens', sets.practice_green);
    save('Tees', 'tees', sets.tees);
    save('Fairways', 'fairways', sets.fairways);
    save('Bunkers', 'bunkers', sets.bunkers);
    save('Driving Range', 'practice', sets.range);
    save('Ponds & Water', 'other', sets.water);
    if (sets.rough.length) save('Rough', 'rough', sets.rough);
    // Rough is everything inside the course line that is not another surface, when nobody traced it.
    else if (outline) {
      const other = ['greens', 'practice_green', 'tees', 'fairways', 'bunkers', 'range', 'water'].reduce((s, k) => s + acresOf(sets[k]), 0);
      const total = acresOf([outline.pts]);
      const r = db.prepare("SELECT id FROM areas WHERE name='Rough'").get();
      if (r && total > other) { db.prepare('UPDATE areas SET acres=? WHERE id=?').run(+(total - other).toFixed(2), r.id); counts.Rough = { shapes: 0, acres: +(total - other).toFixed(2), note: 'course outline minus other surfaces' }; }
    }
    const up = db.prepare(`INSERT INTO holes (number,par,yards,green_sqft,green_lat,green_lng,tee_lat,tee_lng) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(number) DO UPDATE SET par=excluded.par, yards=CASE WHEN holes.yards>0 THEN holes.yards ELSE excluded.yards END,
      green_sqft=excluded.green_sqft, green_lat=excluded.green_lat, green_lng=excluded.green_lng, tee_lat=excluded.tee_lat, tee_lng=excluded.tee_lng, green_elev=NULL, tee_elev=NULL`);
    Object.entries(holeWays).forEach(([k, { wy }]) => {
      const tee = wy.pts[0], g = holeGreen[k] != null ? greens[holeGreen[k]] : null;
      const pin = g ? centroid(g) : wy.pts[wy.pts.length - 1];
      let yards = 0; for (let i = 1; i < wy.pts.length; i++) yards += meters(wy.pts[i - 1], wy.pts[i]) * 1.09361;
      up.run(+k, +(wy.tags.par || 4), Math.round(yards), g ? Math.round(acresOf([g]) * 43560) : 0, pin[1], pin[0], tee[1], tee[0]);
    });
    if (outline) {
      const lats = outline.pts.map(p => p[1]), lngs = outline.pts.map(p => p[0]);
      setSetting('map_bounds', JSON.stringify([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]]));
      setSetting('course_acres', acresOf([outline.pts]).toFixed(1));
    }
    setSetting('lat', String(course.lat)); setSetting('lng', String(course.lng)); setSetting('geoid_n', ''); setSetting('ground_elev', '');
    setSetting('areas_estimated', '0');
    setSetting('osm_imported', new Date().toISOString());
  })();
  return { holes: Object.keys(holeWays).length, areas: counts, course_acres: outline ? +acresOf([outline.pts]).toFixed(1) : null };
}

function mount(app, { auth, manager }) {
  app.post('/api/map/import-osm', auth, manager, async (req, res) => {
    try { res.json(await importCourse({ replace: (req.body || {}).replace !== false })); }
    catch (e) { res.status(502).json({ error: 'Could not import from OpenStreetMap: ' + e.message }); }
  });
}

module.exports = { mount, importCourse };
