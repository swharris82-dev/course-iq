// Lidar slope map. Pulls ground elevation from the USGS 3D Elevation Program
// (1 m lidar for most of the US, free, no key) on a grid over the course,
// works out slope for every cell, finds low spots where water collects, and
// measures every green on a finer grid: average and steepest slope, and how
// much of the green is flat enough for a hole location (under 3%).
const fs = require('fs');
const path = require('path');
const { db, getSetting } = require('./db');

const FILE = () => path.join(process.env.DATA_DIR || __dirname, 'slope.json');
const USGS = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples';
let job = { running: false, done: 0, total: 0, error: null, started: null };

async function sample(points) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 90000);
      const r = await fetch(USGS, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'geometryType=esriGeometryMultipoint&returnFirstValueOnly=true&interpolation=RSP_BilinearInterpolation&f=json&geometry=' +
          encodeURIComponent(JSON.stringify({ points, spatialReference: { wkid: 4326 } })) });
      clearTimeout(t);
      const j = await r.json();
      const out = new Array(points.length).fill(null);
      (j.samples || []).forEach(s => { const v = parseFloat(s.value); if (isFinite(v) && v > -500) out[s.locationId] = v; });
      return out;
    } catch (e) { if (attempt === 2) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
}
// Run batches a few at a time so USGS answers quickly.
async function sampleAll(points, onProgress) {
  const size = 450, batches = [];
  for (let i = 0; i < points.length; i += size) batches.push([i, points.slice(i, i + size)]);
  const out = new Array(points.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const [start, pts] = batches[next++];
      const z = await sample(pts);
      z.forEach((v, k) => { out[start + k] = v; });
      onProgress(pts.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) c = !c;
  }
  return c;
}

function slopeGrid(z, nx, ny, dx, dy) {
  const s = new Array(nx * ny).fill(null);
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? null : z[j * nx + i];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = at(i, j); if (c == null) continue;
    const l = at(i - 1, j), r = at(i + 1, j), d = at(i, j - 1), u = at(i, j + 1);
    const gx = (r != null && l != null) ? (r - l) / (2 * dx) : (r != null ? (r - c) / dx : (l != null ? (c - l) / dx : 0));
    const gy = (u != null && d != null) ? (u - d) / (2 * dy) : (u != null ? (u - c) / dy : (d != null ? (c - d) / dy : 0));
    s[j * nx + i] = +(100 * Math.hypot(gx, gy)).toFixed(1);
  }
  return s;
}

async function build() {
  if (job.running) return;
  job = { running: true, done: 0, total: 0, error: null, started: new Date().toISOString() };
  try {
    let b = getSetting('map_bounds', '');
    b = b ? JSON.parse(b) : null;
    if (!b) { const lat = +getSetting('lat'), lng = +getSetting('lng'); b = [[lat - 0.006, lng - 0.007], [lat + 0.006, lng + 0.007]]; }
    const [[s, w], [n, e]] = b;
    const midLat = (s + n) / 2, mLat = 111320, mLng = 111320 * Math.cos(midLat * Math.PI / 180);
    const spacing = 10; // meters
    const nx = Math.min(180, Math.ceil((e - w) * mLng / spacing) + 1), ny = Math.min(180, Math.ceil((n - s) * mLat / spacing) + 1);
    const dLng = (e - w) / (nx - 1), dLat = (n - s) / (ny - 1);
    const pts = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push([+(w + i * dLng).toFixed(7), +(s + j * dLat).toFixed(7)]);

    // Greens on a 2 m grid.
    const greens = db.prepare("SELECT geo FROM areas WHERE kind='greens' AND geo IS NOT NULL").all()
      .flatMap(a => { try { return JSON.parse(a.geo); } catch (x) { return []; } });
    const holes = db.prepare('SELECT number, green_lat, green_lng FROM holes WHERE green_lat IS NOT NULL').all();
    const greenPts = greens.map(g => {
      const lngs = g.map(p => p[0]), lats = g.map(p => p[1]);
      const gw = Math.min(...lngs), ge = Math.max(...lngs), gs = Math.min(...lats), gn = Math.max(...lats), st = 2;
      const gx = Math.max(3, Math.ceil((ge - gw) * mLng / st) + 1), gy = Math.max(3, Math.ceil((gn - gs) * mLat / st) + 1);
      const list = [];
      for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) list.push([gw + i * (ge - gw) / (gx - 1), gs + j * (gn - gs) / (gy - 1)]);
      return { poly: g, gx, gy, list, dx: (ge - gw) * mLng / (gx - 1), dy: (gn - gs) * mLat / (gy - 1) };
    });
    const flat = greenPts.flatMap(g => g.list);
    job.total = pts.length + flat.length;
    const prog = k => { job.done += k; };
    const z = await sampleAll(pts, prog);
    const zg = flat.length ? await sampleAll(flat, prog) : [];

    const dx = dLng * mLng, dy = dLat * mLat;
    const slope = slopeGrid(z, nx, ny, dx, dy);
    // Low spots: a cell at least 15 cm below every neighbor holds water.
    const low = [];
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = z[j * nx + i]; if (c == null) continue;
      let min = Infinity;
      for (let a = -1; a <= 1; a++) for (let bb = -1; bb <= 1; bb++) { if (!a && !bb) continue; const v = z[(j + a) * nx + i + bb]; if (v != null && v < min) min = v; }
      if (min - c >= 0.15) low.push({ lat: +(s + j * dLat).toFixed(6), lng: +(w + i * dLng).toFixed(6), depth_cm: Math.round((min - c) * 100) });
    }
    // Per green: slope stats on its own fine grid, matched to the nearest hole.
    let off = 0;
    const greenStats = greenPts.map(g => {
      const zz = zg.slice(off, off + g.list.length); off += g.list.length;
      const sl = slopeGrid(zz, g.gx, g.gy, g.dx, g.dy).filter((v, k) => v != null && inside(g.list[k], g.poly));
      const elevIn = zz.filter((v, k) => v != null && inside(g.list[k], g.poly));
      const c = [g.poly.reduce((a, p) => a + p[0], 0) / g.poly.length, g.poly.reduce((a, p) => a + p[1], 0) / g.poly.length];
      let hole = null, best = 1e9;
      holes.forEach(h => { const d = Math.hypot((h.green_lng - c[0]) * mLng, (h.green_lat - c[1]) * mLat); if (d < best) { best = d; hole = h.number; } });
      if (!sl.length) return null;
      return { hole: best < 60 ? hole : null, lat: c[1], lng: c[0], avg: +(sl.reduce((a, v) => a + v, 0) / sl.length).toFixed(1), max: Math.max(...sl),
        pinnable_pct: Math.round(100 * sl.filter(v => v < 3).length / sl.length), relief_in: elevIn.length ? Math.round((Math.max(...elevIn) - Math.min(...elevIn)) * 39.37) : null };
    }).filter(Boolean);
    // Per area: average and steep share from the course grid.
    const areas = db.prepare('SELECT id, name, geo FROM areas WHERE geo IS NOT NULL').all().map(a => {
      let polys = []; try { polys = JSON.parse(a.geo); } catch (x) {}
      const vals = [];
      pts.forEach((p, k) => { if (slope[k] != null && polys.some(poly => inside(p, poly))) vals.push(slope[k]); });
      if (!vals.length) return null;
      return { id: a.id, name: a.name, avg: +(vals.reduce((x, v) => x + v, 0) / vals.length).toFixed(1), max: Math.max(...vals), steep_pct: Math.round(100 * vals.filter(v => v >= 15).length / vals.length) };
    }).filter(Boolean);
    const valid = z.filter(v => v != null);
    const out = { built: new Date().toISOString(), source: 'USGS 3DEP lidar', spacing_m: spacing, bounds: [[s, w], [n, e]], nx, ny,
      elev_min: Math.min(...valid), elev_max: Math.max(...valid), slope, elev: z.map(v => v == null ? null : +v.toFixed(2)), low: low.slice(0, 300), greens: greenStats, areas };
    fs.writeFileSync(FILE(), JSON.stringify(out));
    job.running = false;
  } catch (e) { job.running = false; job.error = e.message; console.log('  Slope map failed: ' + e.message); }
}

function load() { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch (e) { return null; } }

function mount(app, { auth, manager }) {
  app.get('/api/map/slope', auth, (req, res) => {
    const d = load();
    res.json({ job, data: d });
  });
  app.post('/api/map/slope/build', auth, manager, (req, res) => {
    build();
    res.json({ job });
  });
}

module.exports = { mount, build, load };
