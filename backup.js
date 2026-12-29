// Nightly copy of the database on the server's data disk. Keeps the last 7.
// This guards against a bad edit or a damaged file. It does not guard against
// losing the disk, so the Download backup button still matters.
const fs = require('fs');
const path = require('path');
const { db, DB_FILE, today } = require('./db');

const DIR = path.join(path.dirname(DB_FILE), 'backups'), KEEP = 7;
const list = () => { try { return fs.readdirSync(DIR).filter(f => /^course-iq-\d{4}-\d\d-\d\d\.db$/.test(f)).sort(); } catch (e) { return []; } };

async function nightly() {
  const file = `course-iq-${today()}.db`;
  if (list().includes(file)) return false;
  fs.mkdirSync(DIR, { recursive: true });
  const size = fs.statSync(DB_FILE).size, disk = fs.statfsSync(DIR);
  // Never fill the disk: drop the oldest copies first, and skip if there still is no room.
  const free = () => { const d = fs.statfsSync(DIR); return d.bavail * d.bsize; };
  while (list().length > 1 && free() < size * 2 + disk.blocks * disk.bsize * 0.05) fs.unlinkSync(path.join(DIR, list()[0]));
  if (free() < size * 2) { console.log('  Nightly backup skipped: the disk is nearly full.'); return false; }
  const tmp = path.join(DIR, 'part.tmp');
  await db.backup(tmp);
  fs.renameSync(tmp, path.join(DIR, file));
  list().slice(0, -KEEP).forEach(f => fs.unlinkSync(path.join(DIR, f)));
  console.log(`  Nightly backup saved (${list().length} kept).`);
  return true;
}
function start() {
  const go = () => nightly().catch(e => console.log('  Nightly backup failed: ' + e.message));
  setTimeout(go, 60000).unref();
  setInterval(go, 3600000).unref();
}
module.exports = { nightly, start, list };
