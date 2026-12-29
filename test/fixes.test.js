// Runs the real server on a throwaway database. No network calls. npm test
const os = require('os'), fs = require('fs'), path = require('path'), test = require('node:test'), assert = require('node:assert/strict');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ciq-'));
process.env.JWT_SECRET = 'test-only-secret-not-used-anywhere-else';
process.env.CLUBHOUSE_IQ_URL = 'off';
process.env.TZ = 'UTC'; // the way the host runs
const app = require('../server');
const { db, today, clubTime, clubToDate, setSetting } = require('../db');
const { shift } = require('../seed');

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
