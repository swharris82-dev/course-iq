// Runs the real server on a throwaway database. No network calls. npm test
const os = require('os'), fs = require('fs'), path = require('path'), test = require('node:test'), assert = require('node:assert/strict');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ciq-'));
process.env.JWT_SECRET = 'test-only-secret-not-used-anywhere-else';
process.env.CLUBHOUSE_IQ_URL = 'off';
process.env.TZ = 'UTC'; // the way the host runs
const app = require('../server');
const { db, today, clubTime, clubToDate, setSetting } = require('../db');
const { shift } = require('../seed'), dawn = require('../dawn'), wx = require('../weather');

let base, server, boss, crew;
const call = async (p, o = {}) => {
  const r = await fetch(base + p, { method: o.method || (o.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(o.as ? { Authorization: 'Bearer ' + o.as } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; }
  return { status: r.status, j, type: r.headers.get('content-type') };
};
const mk = (sql, ...a) => db.prepare(sql).run(...a).lastInsertRowid;
let greens, daconil, jose, luis, mow;

test.before(async () => {
  await new Promise(ok => { server = app.listen(0, ok); });
  base = 'http://127.0.0.1:' + server.address().port;
  boss = (await call('/api/signup', { body: { name: 'Boss', email: 'boss@example.com', password: 'longenough1' } })).j.token;
  jose = mk("INSERT INTO staff (name,wage,pin) VALUES ('Jose',18.5,'1001')"); luis = mk("INSERT INTO staff (name,wage,pin) VALUES ('Luis',15,'1002')");
  await call('/api/users', { as: boss, body: { name: 'Crew', email: 'crew@example.com', password: 'longenough2', role: 'crew', staff_id: jose } });
  crew = (await call('/api/login', { body: { email: 'crew@example.com', password: 'longenough2' } })).j.token;
  greens = db.prepare("SELECT id FROM areas WHERE name='Greens'").get().id;
  mow = db.prepare("SELECT id FROM task_types WHERE name='Mow greens'").get().id;
  daconil = (await call('/api/products', { as: boss, body: { name: 'Fungicide A', type: 'fungicide', epa_reg: '111-1', moa_code: 'M5', rei_hours: 12, rate_basis: 'k', on_hand: 1000 } })).j.id;
});
test.after(() => server.close());
const spray = (o = {}) => call('/api/applications', { as: boss, body: { day: today(), title: 'T', areas: [{ area_id: greens }], products: [{ product_id: daconil, rate: 3, rate_basis: 'k' }], status: 'done', ...o } }).then(r => r.j.application);

test('club time survives daylight saving both ways', () => {
  for (const s of ['2026-12-29T07:40', '2026-07-04T07:40', '2026-03-08T03:30', '2026-11-01T05:00']) assert.equal(clubTime(clubToDate(s)), s);
  assert.equal((clubToDate('2026-03-08T06:00') - clubToDate('2026-03-07T18:00')) / 3600e3, 11); // spring forward night is short an hour
});
test('re-entry banner stays up until the label time, and comes down after', async () => {
  const at = h => clubTime(new Date(Date.now() - h * 3600e3));
  const on = await spray({ title: 'seven hours ago', day: at(7).slice(0, 10), end_time: at(7).slice(11) });
  const off = await spray({ title: 'thirteen hours ago', day: at(13).slice(0, 10), end_time: at(13).slice(11) });
  assert.equal(on.rei_until, clubTime(new Date(clubToDate(at(7)).getTime() + 12 * 3600e3)));
  const up = (await call('/api/agronomy', { as: boss })).j.rei.map(x => x.id);
  assert.ok(up.includes(on.id)); assert.ok(!up.includes(off.id));
});
test('no finish time counts from the latest it could have ended', async () => {
  const a = await spray({}); assert.ok(clubToDate(a.rei_until) - Date.now() > 11.9 * 3600e3);
  const y = await spray({ day: shift(today(), -1) }); assert.equal(y.rei_until, today() + 'T11:59');
});
test('a pesticide with no re-entry time says so', async () => {
  const p = (await call('/api/products', { as: boss, body: { name: 'Blank', type: 'herbicide' } })).j.id;
  const k = (await call('/api/applications/calc', { as: boss, body: { areas: [{ area_id: greens }], products: [{ product_id: p, rate: 1 }] } })).j;
  assert.ok(k.warnings.some(w => /no re-entry time/.test(w)));
});
test('finished records keep their label details, history and existence', async () => {
  const a = await spray({}), stock = () => db.prepare('SELECT on_hand h FROM products WHERE id=?').get(daconil).h, before = stock();
  await call('/api/products/' + daconil, { as: boss, method: 'PUT', body: { name: 'Renamed', epa_reg: '999-9' } });
  const get = async () => (await call('/api/applications/' + a.id, { as: boss })).j.application;
  assert.equal((await get()).products[0].epa_reg, '111-1');
  await call('/api/applications/' + a.id, { as: boss, method: 'PUT', body: { notes: 'typo fixed' } });
  assert.equal((await get()).products[0].epa_reg, '111-1');
  assert.equal((await call('/api/applications/' + a.id, { as: boss, method: 'DELETE', body: { reason: 'entered twice' } })).j.voided, true);
  const v = await get();
  assert.equal(v.status, 'void'); assert.match(v.void_note, /entered twice/); assert.equal(v.products[0].name, 'Fungicide A');
  assert.deepEqual(v.changes.map(c => c.action), ['edited', 'voided']);
  assert.ok(Math.abs(stock() - before - v.products[0].amount) < 0.01);
  assert.equal((await call('/api/applications/' + a.id, { as: boss, method: 'PUT', body: { notes: 'x' } })).status, 400);
  const plan = await spray({ status: 'planned' });
  await call('/api/applications/' + plan.id, { as: boss, method: 'DELETE' });
  assert.equal((await call('/api/applications/' + plan.id, { as: boss })).status, 404);
  await call('/api/products/' + daconil, { as: boss, method: 'PUT', body: { name: 'Fungicide A', epa_reg: '111-1' } });
});
test('un-applying a record and deleting it still leaves a trace', async () => {
  const a = await spray({});
  await call(`/api/applications/${a.id}/done`, { as: boss, body: { done: false } });
  await call('/api/applications/' + a.id, { as: boss, method: 'DELETE' });
  assert.equal((await call('/api/applications/' + a.id, { as: boss })).j.application.status, 'void');
});
test('a premix still trips the rotation warning', async () => {
  const mix = (await call('/api/products', { as: boss, body: { name: 'Mix', type: 'fungicide', moa_code: '3, 11', rei_hours: 4 } })).j.id, solo = (await call('/api/products', { as: boss, body: { name: 'Solo', type: 'fungicide', moa_code: '11', rei_hours: 4 } })).j.id;
  const tees = db.prepare("SELECT id FROM areas WHERE name='Tees'").get().id, go = p => spray({ areas: [{ area_id: tees }], products: [{ product_id: p, rate: 1 }] });
  await go(mix); await go(solo); const third = await go(solo);
  assert.ok(third.warnings.some(w => /Rotate/.test(w)));
});
test('wages never leave for the TV, the kiosk or a crew login', async () => {
  const b = (await call('/api/boards', { as: boss, body: { day: today(), title: 'Morning' } })).j.id;
  const j = (await call('/api/assignments', { as: boss, body: { board_id: b, staff_id: jose, task_id: mow, area_id: greens } })).j.job.id;
  const k = (await call('/api/boards', { as: boss })).j.board_key;
  const seen = [await call(`/api/assignments/${j}/start`, { as: crew, body: {} }), await call('/api/public/board?k=' + k), await call('/api/boards', { as: crew }), await call('/api/my-jobs', { as: crew }),
    await call('/api/kiosk/jobs', { body: { k, pin: '1001' } }), await call('/api/kiosk/punch', { body: { k, pin: '1001' } })];
  seen.forEach(r => { assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.j).includes('"wage"')); });
  assert.ok((await call('/api/map', { as: crew })).j.areas.every(a => a.cost_per_acre === null && a.labor_cost === 0));
  assert.equal((await call('/api/boards', { as: boss })).j.boards[0].jobs[0].wage, 18.5);
});
test('a forgotten timer counts the usual time and asks for a look', async () => {
  const id = db.prepare("SELECT id FROM assignments WHERE status='working'").get().id;
  db.prepare("UPDATE assignments SET started_at=datetime('now','-22 hours') WHERE id=?").run(id);
  await call(`/api/assignments/${id}/stop`, { as: crew, body: {} });
  const a = db.prepare('SELECT * FROM assignments WHERE id=?').get(id);
  assert.equal(a.minutes, 150); assert.equal(a.flag, 'long');
  await call('/api/assignments/' + id, { as: boss, method: 'PUT', body: { minutes: 95 } });
  assert.equal(db.prepare('SELECT flag FROM assignments WHERE id=?').get(id).flag, '');
});
test('kiosk stops PIN guessing', async () => {
  const k = db.prepare("SELECT value v FROM settings WHERE key='board_key'").get().v; let last;
  for (let i = 0; i < 21; i++) last = await call('/api/kiosk/jobs', { body: { k, pin: '9' + i } });
  assert.equal(last.status, 429);
});
test('only photos can be saved or served as photos', async () => {
  assert.equal((await call('/api/notes', { as: crew, body: { title: 'x', photo: 'data:text/html;base64,PGI+' } })).status, 400);
  const id = mk("INSERT INTO geonotes (title,photo) VALUES ('old','data:text/html;base64,PGI+')");
  assert.equal((await call(`/api/notes/${id}/photo`, { as: crew })).status, 404);
});
test('nightly backup makes one good copy a day', async () => {
  const bk = require('../backup'); assert.equal(await bk.nightly(), true); assert.equal(await bk.nightly(), false);
  assert.equal(bk.list().length, 1);
  assert.equal(fs.readFileSync(path.join(process.env.DATA_DIR, 'backups', bk.list()[0])).subarray(0, 15).toString(), 'SQLite format 3');
});

/* ---------- the Dawn Plan ---------- */
test('reads which holes a job covers, and not mow patterns', () => {
  const j = (notes, id = 1) => ({ id, notes, task_id: 1, area_id: 1, status: 'assigned' });
  assert.deepEqual(dawn.holesFor(j('Front 9, double cut'), []), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(dawn.holesFor(j('Hoyos 4 a 6'), []), [4, 5, 6]);
  assert.equal(dawn.holesFor(j('10 to 4 pattern'), [j('')]).length, 18);
  const pair = [j('', 1), j('', 2)]; assert.deepEqual([dawn.holesFor(pair[0], pair).length, dawn.holesFor(pair[1], pair)[0]], [9, 10]);
});
test('first group: one tee, two tees, shotgun', () => {
  const p = s => ({ first_tee: '08:00', start: s });
  assert.equal(dawn.arrival(p('one'), 10, 13), 480 + 117); assert.equal(dawn.arrival(p('two'), 10, 13), 480); assert.equal(dawn.arrival(p('shotgun'), 18, 13), 480);
});
test('ahead of play finds who gets caught, when to start, and when to split', async () => {
  const day = shift(today(), 1);
  await call('/api/dawn/play', { as: boss, method: 'PUT', body: { day, first_tee: '07:30', crew_start: '06:30', start: 'shotgun' } });
  const b = (await call('/api/boards', { as: boss, body: { day } })).j.id;
  await call('/api/assignments', { as: boss, body: { board_id: b, staff_id: jose, task_id: mow, area_id: greens } });
  const a = (await call('/api/dawn?day=' + day, { as: boss })).j.ahead[0];
  assert.equal(a.finish, '09:00'); assert.equal(a.state, 'caught');               // 150 min from 6:30, everyone tees off 7:30
  assert.equal(a.margin, Math.round(7.5 * 60 + 6.5 - 540)); assert.equal(a.caught_hole, 8); // green 7 done 7:28, green 8 done 7:37, golfers on greens 7:36
  assert.equal(a.start_by, '04:57'); assert.equal(a.split, 3);
  await call('/api/dawn/play', { as: boss, method: 'PUT', body: { day, first_tee: '09:30', crew_start: '06:30', start: 'one' } });
  assert.equal((await call('/api/dawn?day=' + day, { as: boss })).j.ahead[0].state, 'ok');
  assert.equal((await call('/api/dawn/play', { as: crew, method: 'PUT', body: { day, first_tee: '09:30' } })).status, 403);
});
test('job times are learned from finished jobs', async () => {
  for (let d = 2; d <= 5; d++) { const b = mk('INSERT INTO boards (day) VALUES (?)', shift(today(), -d)); mk("INSERT INTO assignments (board_id,staff_id,task_id,area_id,status,minutes) VALUES (?,?,?,?,'done',90)", b, luis, mow, greens); }
  const a = (await call('/api/dawn?day=' + shift(today(), 1), { as: boss })).j.ahead[0];
  assert.equal(a.minutes, 90); assert.equal(a.learned, 4);
});
const hr = (o = {}) => ({ at: '2027-01-05T07:00', temp_f: 60, dew_f: 50, rain_in: 0, rain_pct: 0, wind_mph: 6, gust_mph: 9, wind_dir: 270, cloud: 20, is_day: 1, et_in: 0, ...o });
const O = { wind: 10, gust: 15, range: 274, perHour: 6 };
test('wind lanes: holds only when the wind carries toward people', () => {
  const g = { lat: 34.775, lng: -92.33 }, pool = { name: 'the pool', lat: 34.775, lng: -92.328 }; // about 180 m east
  const why = o => dawn.windWhy(g, hr(o), [pool], O).map(x => x.k);
  assert.deepEqual(why({ wind_dir: 270 }), ['people']);      // west wind blows east, at the pool
  assert.deepEqual(why({ wind_dir: 90 }), []);               // east wind blows away from it
  assert.deepEqual(why({ wind_dir: 0 }), []);                // north wind blows south
  assert.deepEqual(why({ wind_dir: 90, wind_mph: 11 }), ['wind']);
  assert.deepEqual(why({ wind_dir: 90, gust_mph: 16 }), ['wind']);
  assert.deepEqual(why({ wind_dir: 90, wind_mph: 1, is_day: 0 }), ['calm', 'people']); // too calm to trust any direction
  assert.deepEqual(dawn.windWhy(g, hr({ wind_dir: 270 }), [{ ...pool, lng: -92.32 }], O), []); // half a mile off
});
test('wind lanes: greens with one good hour go in that hour, and golfers block a green', () => {
  const greens = [1, 2, 3].map(n => ({ number: n, green_lat: 34.775, green_lng: -92.33 - n * 0.01 }));
  const pool = [{ name: 'pool', lat: 34.775, lng: greens[0].green_lng + 0.002 }];
  const hours = [hr({ at: '2027-01-05T06:00', wind_dir: 90 }), hr({ at: '2027-01-05T07:00', wind_dir: 270 })];
  const r = dawn.windLanes(greens, hours, pool, { ...O, perHour: 1 }, null);
  assert.deepEqual(r.order[0].greens, [1]); assert.equal(r.order[1].greens.length, 1); assert.equal(r.hold.length, 1);
  assert.deepEqual(dawn.windLanes(greens, hours, [], O, () => 400).order.map(o => o.greens.length), [0, 0]);
  assert.deepEqual(dawn.windLanes(greens, hours, [], O, null, n => n === 1 ? 7 * 60 : n === 2 ? 1440 : null).order.map(o => o.greens), [[3], [1]]); // frost first, then spray
});
const night = (f, day = '2027-01-05') => Array.from({ length: 18 }, (_, i) => { const h = 18 + i, d = h >= 24 ? day : shift(day, -1); return hr({ at: `${d}T${String(h % 24).padStart(2, '0')}:00`, is_day: h % 24 >= 7 && h % 24 < 17 ? 1 : 0, ...f(h) }); });
test('frost: clear calm night near freezing, clears after sunrise, low greens later', () => {
  const cold = night(h => ({ temp_f: h < 30 ? 36 - (h - 18) * 0.25 : 33 + (h - 30) * 3, dew_f: 31, wind_mph: 1, cloud: 0 }));
  const f = dawn.frostAt(cold, '2027-01-05', 0), low = dawn.frostAt(cold, '2027-01-05', 3);
  assert.equal(f.level, 'likely'); assert.ok(f.lift >= 6 * 60 && f.lift <= 10 * 60, String(f.lift)); assert.ok(low.lift > f.lift);
  // Air already above freezing at first light: the sun still has to reach the grass, so never a time in the dark.
  const mild = dawn.frostAt(night(h => ({ temp_f: h < 30 ? 33 : 36 + (h - 30) * 2, dew_f: 30, wind_mph: 3, cloud: 5 })), '2027-01-05', 0);
  assert.equal(mild.level, 'likely'); assert.ok(mild.lift >= 7.5 * 60 && mild.lift <= 10 * 60, String(mild.lift));
  assert.equal(dawn.frostAt(night(() => ({ temp_f: 50, dew_f: 45 })), '2027-01-05', 0).level, 'none');
  assert.equal(dawn.frostAt(night(() => ({ temp_f: 36, dew_f: 31, wind_mph: 12, cloud: 100 })), '2027-01-05', 0).level, 'none'); // windy and overcast keeps the turf warmer
  assert.equal(dawn.frostAt(night(() => ({ temp_f: 20, dew_f: 15 })), '2027-01-05', 0).lift, null); // never thaws: no made-up time
});
test('carts: dry is open, a soaking is path only, drying helps', () => {
  const dry = Array(72).fill(hr()), soak = Array(72).fill(hr()).map((h, i) => i > 60 ? hr({ rain_in: 0.12 }) : h);
  assert.equal(Math.round(dawn.cartScale(dawn.wetness(dry))), 0); assert.equal(Math.round(dawn.cartScale(dawn.wetness(soak))), 2);
  assert.ok(dawn.wetness(soak.concat(Array(24).fill(hr({ et_in: 0.01 })))) < 0.2);
  assert.deepEqual(dawn.cartWords([1, 2, 3, 4, 5].map(hole => ({ hole, call: hole > 3 ? 'path_only' : 'ninety' }))), { carts: 'ninety', message: 'Cart path only on 4 and 5.' });
});
test('the whole plan runs on stored weather, and learns from cart calls', async () => {
  const day = shift(today(), 1), time = [], h = {};
  for (let d = -3; d <= 2; d++) for (let i = 0; i < 24; i++) time.push(`${shift(today(), d)}T${String(i).padStart(2, '0')}:00`);
  Object.entries({ temperature_2m: 55, dew_point_2m: 45, precipitation: 0, precipitation_probability: 0, wind_speed_10m: 6, wind_gusts_10m: 9, wind_direction_10m: 90, cloud_cover: 50, is_day: 1, et0_fao_evapotranspiration: 0.254 }).forEach(([k, v]) => { h[k] = time.map(() => v); });
  assert.equal(wx.storeHours({ hourly: { time, ...h }, hourly_units: { et0_fao_evapotranspiration: 'mm' } }), 144);
  assert.equal(db.prepare('SELECT et_in e FROM weather_hours LIMIT 1').get().e, 0.01);
  for (let n = 1; n <= 18; n++) await call('/api/holes/' + n, { as: boss, method: 'PUT', body: { par: 4, green_lat: 34.775 + n * 0.001, green_lng: -92.33, tee_lat: 34.774 + n * 0.001, tee_lng: -92.331 } });
  const p = (await call('/api/dawn?day=' + day, { as: boss })).j;
  assert.equal(p.wind.order.reduce((s, x) => s + x.greens.length, 0) + p.wind.hold.length, 18);
  assert.equal(p.frost.level, 'none'); assert.ok(p.carts.holes.every(x => x.call === 'full'));
  // Three days running the superintendent keeps carts off 7.
  for (let d = 0; d < 4; d++) mk("INSERT INTO hole_calls (day,hole,kind,predicted,actual) VALUES (?,7,'cart',0,2)", shift(today(), -d - 1));
  const again = (await call('/api/dawn?day=' + day, { as: boss })).j.carts.holes;
  assert.equal(again[6].call, 'ninety'); assert.equal(again[5].call, 'full');
  assert.equal((await call('/api/dawn/calls', { as: boss, body: { day, kind: 'cart', calls: [{ hole: 3, actual: 'path_only' }, { hole: 99, actual: 'full' }] } })).j.saved, 1);
  assert.equal((await call('/api/dawn/carts/post', { as: crew, body: { calls: [{ hole: 1, call: 'full' }] } })).status, 403);
  await call('/api/dawn/carts/post', { as: boss, body: { calls: [{ hole: 1, call: 'full' }, { hole: 2, call: 'full' }, { hole: 7, call: 'path_only' }] } });
  const pub = (await call('/api/public/conditions')).j.conditions; assert.equal(pub.carts, 'full'); assert.equal(pub.message, 'Cart path only on 7.');
});
test('check strips add up by product and target', async () => {
  for (const [t, u] of [[2, 20], [4, 24], [6, 22]]) {
    const id = (await call('/api/strips', { as: boss, body: { product: 'Fungicide A', target: 'Dollar spot', place: '12 green', day: shift(today(), -8) } })).j.id;
    assert.equal((await call(`/api/strips/${id}/look`, { as: crew, body: { treated: 120, untreated: 3 } })).status, 400);
    await call(`/api/strips/${id}/look`, { as: crew, body: { treated: t, untreated: u } });
  }
  const r = (await call('/api/strips', { as: boss })).j;
  assert.deepEqual([r.proven[0].treated, r.proven[0].untreated, r.proven[0].enough], [4, 22, true]);
});
test('the screens draw without errors, in every state', async () => {
  const vm = require('vm'), html = [], el = () => new Proxy(function () {}, { get: (t, k) => k === 'innerHTML' ? '' : k === Symbol.toPrimitive ? () => '' : k === 'querySelectorAll' ? () => [] : el(), set: () => true, apply: () => el() });
  const win = { document: el(), localStorage: { getItem: () => null, setItem() {} }, navigator: { language: 'en-US' }, location: { hash: '', origin: 'x' }, addEventListener() {}, fetch: () => new Promise(() => {}), setTimeout, console, innerWidth: 1, innerHeight: 2, Date, Math, JSON };
  win.window = win; vm.createContext(win);
  for (const f of ['i18n', 'app', 'dawn-ui']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f + '.js'), 'utf8'), win);
  win.CIQ.S.user = { role: 'super' };
  const day = shift(today(), 1), full = (await call('/api/dawn?day=' + day, { as: boss })).j;
  html.push(win.CIQ.dawnHtml(full), win.CIQ.dawnHtml({ ...full, play: { first_tee: '', start: 'one' }, ahead: [], wind: null, frost: null, carts: null, mapped: 0, has_board: false }),
    win.CIQ.dawnHtml({ ...full, frost: { level: 'likely', all_clear: '09:15', front: '08:45', back: '09:15', greens: [{ hole: 1, level: 'likely', low: 28, lift: '08:45' }, { hole: 12, level: 'likely', low: 27, lift: '09:15' }] } }),
    win.CIQ.stripsHtml((await call('/api/strips', { as: boss })).j), win.CIQ.stripsHtml({ strips: [], proven: [] }));
  html.forEach(h => { assert.ok(h.length > 200); assert.ok(!/undefined|NaN|\bnull\b|\[object/.test(h), (h.match(/.{60}(undefined|NaN|\bnull\b|\[object).{40}/) || [])[0]); });
  assert.match(html[2], /front nine should clear first, about 8:45 AM/);
  assert.equal(win.CIQ.wall('2020-01-05T17:14').slice(-7), '5:14 PM');
});
