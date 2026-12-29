// The Dawn Plan. Works back from the first tee time to answer four questions
// before the crew goes out: who gets caught by golfers, which greens to spray
// in which hour so the wind carries away from people, when frost lifts on each
// green, and where carts can go hole by hole.
//
// Every answer is a suggestion. The superintendent makes the call, and the
// product label and the licensed applicator decide about spraying.
const { db, today, clubTime, getSetting } = require('./db');

const HOLES = Array.from({ length: 18 }, (_, i) => i + 1);
const PLAYED = ['greens', 'tees', 'fairways', 'bunkers', 'rough'];
const BUFFER = 10; // minutes to keep between a job and the first group
const num = (k, d) => { const v = +getSetting(k, ''); return getSetting(k, '') !== '' && isFinite(v) ? v : d; };
const toMin = s => { const m = /^(\d{1,2}):(\d\d)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const toClock = m => { if (m == null) return null; const r = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`; };
const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const shift = (d, n) => require('./seed').shift(d, n);

/* ---------- ahead of play ---------- */
// Minute of the day the first group reaches a hole.
function arrival(play, hole, pace) {
  const t = toMin(play.first_tee);
  if (play.start === 'shotgun') return t;
  if (play.start === 'two') return t + ((hole - 1) % 9) * pace;
  return t + (hole - 1) * pace;
}
// Which holes a job covers. Reads "Front 9", "Back nine", "Holes 4-7", "Hoyo 12".
// Otherwise the course is split evenly between everyone on the same job.
function holesFor(job, board) {
  const n = String(job.notes || '').toLowerCase();
  if (/\b(front|primeros)\s*(9|nine|nueve)\b/.test(n)) return HOLES.slice(0, 9);
  if (/\b(back|segundos|[uú]ltimos)\s*(9|nine|nueve)\b/.test(n)) return HOLES.slice(9);
  const m = /\b(?:holes?|hoyos?)\s*#?\s*(\d{1,2})(?:\s*(?:-|–|to|through|thru|a|al)\s*(\d{1,2}))?/.exec(n);
  if (m) { const a = +m[1], b = +(m[2] || m[1]); if (a >= 1 && b >= a && b <= 18) return HOLES.slice(a - 1, b); }
  const same = board.filter(x => x.status !== 'skipped' && (x.task_id || x.task_text) === (job.task_id || job.task_text) && x.area_id === job.area_id);
  const i = same.findIndex(x => x.id === job.id), k = same.length || 1;
  return HOLES.slice(Math.round(i * 18 / k), Math.round((i + 1) * 18 / k));
}
const JOBS = `SELECT a.*, s.name staff_name, t.name task_name, t.name_es task_name_es, t.minutes usual, ar.name area_name, ar.kind area_kind
  FROM assignments a LEFT JOIN staff s ON s.id=a.staff_id LEFT JOIN task_types t ON t.id=a.task_id LEFT JOIN areas ar ON ar.id=a.area_id WHERE a.board_id=? ORDER BY a.sort, a.id`;

// Minutes per hole for a job, learned from the timers. Needs 3 finished jobs;
// until then it uses the usual minutes set in the job list.
function learnedPerHole() {
  const out = {}, seen = {};
  db.prepare(`SELECT DISTINCT a.board_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.status='done' AND b.day<? AND b.day>=? ORDER BY b.day DESC LIMIT 60`).all(today(), shift(today(), -120)).forEach(r => {
    const jobs = db.prepare(JOBS).all(r.board_id);
    jobs.filter(j => j.status === 'done' && j.minutes >= 10 && !j.flag && j.task_id && PLAYED.includes(j.area_kind)).forEach(j => {
      const k = j.task_id + '|' + j.area_id, h = holesFor(j, jobs).length;
      if (h && (seen[k] = seen[k] || []).length < 15) seen[k].push(j.minutes / h);
    });
  });
  Object.keys(seen).forEach(k => { if (seen[k].length >= 3) out[k] = { per: median(seen[k]), n: seen[k].length }; });
  return out;
}

// One run through the holes against the first group. margins in minutes.
function race(start, per, holes, reach) {
  let worst = Infinity, caught = null;
  holes.forEach((h, i) => { const m = reach(h) - (start + per * (i + 1)); if (m < worst) worst = m; if (m < 0 && caught == null) caught = h; });
  return { worst, caught };
}

function aheadOfPlay(day, play, pace) {
  const boards = db.prepare('SELECT id FROM boards WHERE day=? ORDER BY id').all(day);
  const learned = learnedPerHole(), out = [], clock = {}, crewStart = toMin(play.crew_start) ?? toMin(play.first_tee) - 120;
  const nowMin = day === today() ? toMin(clubTime().slice(11)) : null;
  boards.forEach(b => {
    const jobs = db.prepare(JOBS).all(b.id);
    jobs.forEach(j => {
      if (j.status === 'skipped') return;
      const holes = PLAYED.includes(j.area_kind) ? holesFor(j, jobs) : [], L = learned[j.task_id + '|' + j.area_id];
      const dur = holes.length && L ? L.per * holes.length : (j.usual || 60);
      const who = j.staff_id || 'job' + j.id;
      let start = clock[who] ?? crewStart;
      if (j.started_at && j.status !== 'assigned') start = toMin(clubTime(new Date(j.started_at.replace(' ', 'T') + 'Z')).slice(11));
      else if (nowMin != null) start = Math.max(start, nowMin);
      const end = j.status === 'done' ? start + (j.minutes || 0) : start + dur;
      clock[who] = Math.max(end, nowMin != null && j.status === 'working' ? nowMin : 0);
      if (!holes.length || j.status === 'done') return;
      const per = dur / holes.length;
      // Golfers reach the green about halfway through their time on the hole.
      const reach = h => arrival(play, h, pace) + (j.area_kind === 'greens' ? pace / 2 : 0);
      const r = race(start, per, holes, reach), state = r.worst < 0 ? 'caught' : r.worst < BUFFER ? 'tight' : 'ok';
      let split = null;
      if (state === 'caught') for (let k = 2; k <= 4 && !split; k++) {
        if (Array.from({ length: k }, (_, i) => holes.slice(Math.round(i * holes.length / k), Math.round((i + 1) * holes.length / k)))
          .every(part => !part.length || race(start, per, part, reach).worst >= 0)) split = k;
      }
      out.push({ id: j.id, who: j.staff_name || 'Unassigned', job: j.task_name || j.task_text, job_es: j.task_name_es || '', area: j.area_name, status: j.status,
        holes: holes.length === 18 ? 'all 18' : `${holes[0]} to ${holes[holes.length - 1]}`, start: toClock(start), finish: toClock(start + dur), minutes: Math.round(dur),
        learned: holes.length && L ? L.n : 0, margin: Math.round(r.worst), state, caught_hole: r.caught, start_by: toClock(start + r.worst - BUFFER), split });
    });
  });
  return out.sort((a, b) => a.margin - b.margin);
}

/* ---------- wind lanes ---------- */
const rad = d => d * Math.PI / 180;
function offset(a, b) { // meters and compass bearing from a to b
  const x = (b.lng - a.lng) * 111320 * Math.cos(rad(a.lat)), y = (b.lat - a.lat) * 110574;
  return { m: Math.hypot(x, y), bearing: (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 };
}
const angle = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Why a green should wait this hour. An empty list means go.
function windWhy(green, h, places, o) {
  const why = [];
  if (h.wind_mph > o.wind || (h.gust_mph || 0) > o.gust) why.push({ k: 'wind', t: `wind ${Math.round(h.wind_mph)}, gusts ${Math.round(h.gust_mph || 0)} mph` });
  if ((h.rain_pct || 0) >= 40 || (h.rain_in || 0) >= 0.01) why.push({ k: 'rain', t: 'rain' });
  if (h.wind_mph < 3 && !h.is_day) why.push({ k: 'calm', t: 'calm before sunrise, spray can hang and drift' });
  const down = ((h.wind_dir || 0) + 180) % 360; // wind_dir is where it comes from
  places.forEach(p => {
    const d = offset(green, p);
    if (d.m <= o.range && (d.m <= 45 || h.wind_mph < 3 || angle(d.bearing, down) <= 45)) why.push({ k: 'people', t: h.wind_mph < 3 ? `too calm to know, ${p.name} is close` : `blows toward ${p.name}` });
  });
  return why;
}
// frosty(hole) = minutes after midnight when that green is clear of frost, or null when there is none.
function windLanes(greens, hours, places, o, golfers, frosty) {
  const grid = greens.map(g => ({ hole: g.number, by: hours.map(h => {
    const why = windWhy({ lat: g.green_lat, lng: g.green_lng }, h, places, o);
    if (golfers && golfers(g.number) < toMin(h.at.slice(11)) + 60) why.push({ k: 'golfers', t: 'golfers are there' });
    const clear = frosty ? frosty(g.number) : null;
    if (clear != null && toMin(h.at.slice(11)) < clear) why.push({ k: 'frost', t: 'frost' });
    return why;
  }) }));
  const left = new Set(grid), order = [];
  hours.forEach((h, i) => {
    // Greens with the fewest good hours left go first.
    const can = [...left].filter(g => !g.by[i].length).sort((a, b) => a.by.slice(i).filter(w => !w.length).length - b.by.slice(i).filter(w => !w.length).length || a.hole - b.hole).slice(0, o.perHour);
    can.forEach(g => left.delete(g));
    order.push({ at: h.at.slice(11), wind: Math.round(h.wind_mph), gust: Math.round(h.gust_mph || 0), dir: h.wind_dir, greens: can.map(g => g.hole).sort((a, b) => a - b) });
  });
  return { order, hold: [...left].map(g => {
    const c = {}; g.by.flat().forEach(w => { c[w.t.replace(/^wind .*/, 'too windy')] = (c[w.t.replace(/^wind .*/, 'too windy')] || 0) + 1; });
    return { hole: g.hole, why: Object.keys(c).sort((a, b) => c[b] - c[a])[0] || (o.perHour ? 'not enough good hours' : '') };
  }).sort((a, b) => a.hole - b.hole) };
}

/* ---------- learning from what really happened ---------- */
// Average miss for a hole, held back while there are only a few records.
function lesson(kind, hole) {
  const r = db.prepare('SELECT predicted, actual FROM hole_calls WHERE kind=? AND hole=? AND predicted IS NOT NULL ORDER BY day DESC LIMIT 12').all(kind, hole);
  return { n: r.length, shift: r.reduce((s, x) => s + x.actual - x.predicted, 0) / (r.length + 2) };
}

/* ---------- frost, green by green ---------- */
// Grass runs colder than the air on clear, calm nights and warmer once the sun has been on it a while.
// sun = hours since the first daylight hour. The switch takes three hours, so frost never lifts in the dark.
function turfTemp(h, sun) {
  const clear = 1 - 0.75 * (h.cloud ?? 50) / 100, up = sun == null ? 0 : Math.min(1, sun / 3);
  return h.temp_f + up * 3 * clear - (1 - up) * 6 * clear * Math.max(0, 1 - (h.wind_mph || 0) / 10);
}
// hours run from the evening before to late morning. colder = degrees below the course average.
function frostAt(hours, day, colder) {
  const dawnAt = hours.findIndex(h => h.at.slice(0, 10) === day && h.is_day);
  const turf = hours.map((h, i) => turfTemp(h, dawnAt >= 0 && i >= dawnAt ? i - dawnAt : null) - colder);
  let last = -1, low = Infinity, white = false, lift = null;
  hours.forEach((h, i) => { low = Math.min(low, turf[i]); if (turf[i] <= 32) { last = i; if (turf[i] <= h.dew_f + 1) white = true; } });
  if (last < 0 || hours[last].at < day + 'T03') return { level: low <= 35 ? 'watch' : 'none', low: Math.round(low), lift: null };
  // Clear once the turf is back to 34, counted from daylight on.
  for (let i = Math.max(1, dawnAt); dawnAt >= 0 && i < hours.length; i++) {
    if (i <= last || turf[i] < 34) continue;
    const a = turf[i - 1], b = turf[i], at = toMin(hours[i - 1].at.slice(11)) + 60 * Math.min(1, Math.max(0, (34 - a) / Math.max(0.1, b - a)));
    // White frost still has to melt. Half an hour errs on the late side until logged times correct it.
    lift = Math.max(at, toMin(hours[dawnAt].at.slice(11))) + (white ? 30 : 0);
    break;
  }
  return { level: white ? 'likely' : 'possible', low: Math.round(low), lift };
}
function frost(day, holes) {
  const hours = db.prepare('SELECT * FROM weather_hours WHERE at>=? AND at<=? ORDER BY at').all(shift(day, -1) + 'T18:00', day + 'T12:00');
  if (hours.length < 12) return null;
  const mid = median(holes.filter(h => h.green_elev != null).map(h => h.green_elev));
  const greens = holes.filter(h => h.green_lat != null).map(h => {
    // Cold air settles low: about 1 degree for every 10 feet under the middle green, 3 at most.
    const colder = mid == null || h.green_elev == null ? 0 : Math.max(-3, Math.min(3, (mid - h.green_elev) * 3.281 / 10));
    const f = frostAt(hours, day, colder), L = lesson('frost', h.number);
    return { hole: h.number, level: f.level, low: f.low, raw: f.lift, lift: f.lift == null ? null : toClock(Math.round((f.lift + L.shift) / 5) * 5), learned: L.n };
  });
  const bad = greens.filter(g => g.level === 'likely' || g.level === 'possible');
  const latest = a => a.length && a.every(g => g.lift) ? a.map(g => g.lift).sort().pop() : null;
  const nine = (from, to) => bad.length ? latest(bad.filter(g => g.hole >= from && g.hole <= to)) : null;
  return { level: bad.some(g => g.level === 'likely') ? 'likely' : bad.length ? 'possible' : greens.some(g => g.level === 'watch') ? 'watch' : 'none',
    all_clear: latest(bad), front: nine(1, 9), back: nine(10, 18), uncertain: bad.some(g => !g.lift), greens };
}

/* ---------- carts, hole by hole ---------- */
// Water left in the top of the ground, in inches: rain in, drainage and drying out.
function wetness(hours) { return hours.reduce((w, h) => Math.min(1.5, Math.max(0, w * 0.94 + (h.rain_in || 0) - (h.et_in || 0))), 0); }
const cartScale = w => w < 0.12 ? w / 0.12 * 0.5 : w < 0.35 ? 0.5 + (w - 0.12) / 0.23 : Math.min(2.4, 1.5 + (w - 0.35) / 0.4);
const CART = ['full', 'ninety', 'path_only'];
function nearLine(p, a, b) { // meters from a point to the tee-to-green line
  const k = 111320 * Math.cos(rad(a.lat)), bx = (b.lng - a.lng) * k, by = (b.lat - a.lat) * 110574, px = (p.lng - a.lng) * k, py = (p.lat - a.lat) * 110574;
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
  return Math.hypot(px - t * bx, py - t * by);
}
function carts(day, holes) {
  const hours = db.prepare('SELECT * FROM weather_hours WHERE at>=? AND at<=? ORDER BY at').all(shift(day, -3) + 'T00:00', day + 'T08:00');
  if (hours.length < 24) return null;
  const w = wetness(hours), slope = require('./slope').load(), low = (slope && slope.low) || [];
  return { wet_in: +w.toFixed(2), rain_72h: +hours.reduce((s, h) => s + (h.rain_in || 0), 0).toFixed(2), holes: holes.map(h => {
    const spots = h.green_lat != null && h.tee_lat != null ? low.filter(p => nearLine(p, { lat: h.tee_lat, lng: h.tee_lng }, { lat: h.green_lat, lng: h.green_lng }) <= 40).length : 0;
    const raw = cartScale(w * (1 + 0.15 * Math.min(4, spots))), L = lesson('cart', h.number);
    return { hole: h.number, low_spots: spots, raw: +raw.toFixed(2), call: CART[Math.max(0, Math.min(2, Math.round(raw + L.shift)))], learned: L.n };
  }) };
}
const listHoles = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
// Course-wide rule plus the holes that differ, in words a member can read.
function cartWords(calls) { // [{hole, call}]
  const count = c => calls.filter(x => x.call === c).length;
  const main = CART.slice().sort((a, b) => count(b) - count(a) || CART.indexOf(b) - CART.indexOf(a))[0];
  const say = { full: 'Carts may leave the path', ninety: '90 degree rule', path_only: 'Cart path only' };
  return { carts: main, message: CART.filter(c => c !== main && count(c)).reverse().map(c => `${say[c]} on ${listHoles(calls.filter(x => x.call === c).map(x => x.hole))}.`).join(' ') };
}

/* ---------- the plan ---------- */
function playFor(day) {
  const p = db.prepare('SELECT * FROM play_days WHERE day=?').get(day);
  if (p) return Object.assign(p, { set: true });
  // Same weekday last week is the best guess, then the most recent day entered.
  const g = db.prepare('SELECT * FROM play_days WHERE day=?').get(shift(day, -7)) || db.prepare('SELECT * FROM play_days WHERE day<? ORDER BY day DESC LIMIT 1').get(day);
  return g ? { day, first_tee: g.first_tee, start: g.start === 'shotgun' ? 'one' : g.start, crew_start: g.crew_start, set: false } : { day, first_tee: '', start: 'one', crew_start: '', set: false };
}
function plan(day) {
  const play = playFor(day), holes = db.prepare('SELECT * FROM holes ORDER BY number').all().filter(h => h.number <= 18);
  const o = { pace: num('pace_min', 13), perHour: num('greens_per_hour', 6), wind: num('wind_hold', 10), gust: num('gust_hold', 15), yards: num('drift_yards', 300) };
  o.range = o.yards * 0.9144;
  const places = db.prepare('SELECT * FROM people_places WHERE active=1 ORDER BY name').all();
  const from = toMin(play.crew_start) ?? (toMin(play.first_tee) != null ? toMin(play.first_tee) - 120 : 300), first = Math.floor(from / 60);
  const hours = db.prepare('SELECT * FROM weather_hours WHERE at>=? AND at<=? ORDER BY at').all(`${day}T${String(first).padStart(2, '0')}:00`, `${day}T${String(Math.min(23, first + 8)).padStart(2, '0')}:00`);
  const greens = holes.filter(h => h.green_lat != null);
  const hasPlay = !!play.first_tee, ice = frost(day, holes);
  // Nobody works a green until its frost is gone. No lift time means it may not clear this morning.
  const clear = n => { const g = ice && ice.greens.find(x => x.hole === n); return !g || !['likely', 'possible'].includes(g.level) ? null : toMin(g.lift) ?? 1440; };
  return {
    day, play, settings: o, places,
    ahead: hasPlay ? aheadOfPlay(day, play, o.pace) : [], has_board: !!db.prepare('SELECT 1 FROM boards WHERE day=?').get(day),
    wind: hours.length && greens.length ? windLanes(greens, hours, places, o, hasPlay ? h => arrival(play, h, o.pace) : null, clear) : null,
    frost: ice, carts: carts(day, holes),
    calls: db.prepare('SELECT hole, kind, actual FROM hole_calls WHERE day=?').all(day), mapped: greens.length
  };
}

function mount(app, { auth, manager }) {
  const okDay = d => /^\d{4}-\d\d-\d\d$/.test(d || '');
  app.get('/api/dawn', auth, (req, res) => res.json(plan(okDay(req.query.day) ? req.query.day : today())));
  app.put('/api/dawn/play', auth, manager, (req, res) => {
    const b = req.body || {}, t = toMin(b.first_tee);
    if (!okDay(b.day) || t == null || t >= 1440) return res.status(400).json({ error: 'Enter the first tee time' });
    if (b.crew_start && !(toMin(b.crew_start) < t)) return res.status(400).json({ error: 'The crew should start before the first tee time' });
    db.prepare('INSERT INTO play_days (day,first_tee,start,crew_start) VALUES (?,?,?,?) ON CONFLICT(day) DO UPDATE SET first_tee=excluded.first_tee,start=excluded.start,crew_start=excluded.crew_start')
      .run(b.day, toClock(t), ['one', 'two', 'shotgun'].includes(b.start) ? b.start : 'one', b.crew_start ? toClock(toMin(b.crew_start)) : null);
    res.json({ ok: true });
  });
  app.post('/api/places', auth, manager, (req, res) => {
    const b = req.body || {};
    if (!b.name || !isFinite(+b.lat) || !isFinite(+b.lng) || b.lat == null || b.lng == null) return res.status(400).json({ error: 'Give the place a name and a spot on the map' });
    res.json({ id: db.prepare('INSERT INTO people_places (name,lat,lng) VALUES (?,?,?)').run(String(b.name).slice(0, 60), +b.lat, +b.lng).lastInsertRowid });
  });
  app.delete('/api/places/:id', auth, manager, (req, res) => { db.prepare('UPDATE people_places SET active=0 WHERE id=?').run(req.params.id); res.json({ ok: true }); });
  // Log what really happened, so the next forecast for that hole is closer.
  app.post('/api/dawn/calls', auth, manager, (req, res) => {
    const b = req.body || {}, list = Array.isArray(b.calls) ? b.calls : [];
    if (!okDay(b.day) || !['frost', 'cart'].includes(b.kind) || !list.length) return res.status(400).json({ error: 'Nothing to save' });
    const p = plan(b.day), up = db.prepare('INSERT INTO hole_calls (day,hole,kind,predicted,actual,by) VALUES (?,?,?,?,?,?) ON CONFLICT(day,hole,kind) DO UPDATE SET actual=excluded.actual, by=excluded.by');
    let n = 0;
    db.transaction(() => list.forEach(c => {
      const actual = b.kind === 'frost' ? toMin(c.actual) : CART.indexOf(c.actual), src = b.kind === 'frost' ? p.frost && p.frost.greens : p.carts && p.carts.holes;
      if (!(c.hole >= 1 && c.hole <= 18) || actual == null || actual < 0) return;
      up.run(b.day, +c.hole, b.kind, ((src || []).find(x => x.hole === +c.hole) || {}).raw ?? null, actual, req.user.name); n++;
    }))();
    res.json({ saved: n });
  });
  // Put the superintendent's cart call on the member page. Only on their press.
  app.post('/api/dawn/carts/post', auth, manager, (req, res) => {
    const calls = ((req.body || {}).calls || []).filter(c => c.hole >= 1 && c.hole <= 18 && CART.includes(c.call)).map(c => ({ hole: +c.hole, call: c.call })).sort((a, b) => a.hole - b.hole);
    if (!calls.length) return res.status(400).json({ error: 'No cart calls to post' });
    const w = cartWords(calls), cur = db.prepare('SELECT course,range FROM conditions ORDER BY id DESC LIMIT 1').get() || { course: 'open', range: 'open' };
    db.prepare('INSERT INTO conditions (course,carts,range,message,by) VALUES (?,?,?,?,?)').run(cur.course, w.carts, cur.range, w.message, req.user.name);
    res.json(w);
  });
}

module.exports = { mount, plan, arrival, holesFor, race, windWhy, windLanes, frostAt, wetness, cartScale, cartWords, toMin, toClock };
