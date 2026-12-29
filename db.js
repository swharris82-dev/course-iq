// Course IQ database. One SQLite file, kept on the host's persistent disk.
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || __dirname;
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, process.env.DB_NAME || 'courseiq.db');
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
/* ---------- people ---------- */
-- App logins. Roles: admin, super (superintendent), assistant, mechanic, crew.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'crew',
  active        INTEGER NOT NULL DEFAULT 1,
  staff_id      INTEGER,
  last_login    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The crew. Not everyone needs a login: the board and the shop kiosk work by name.
CREATE TABLE IF NOT EXISTS staff (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  position    TEXT DEFAULT 'Crew',
  wage        REAL DEFAULT 0,
  lang        TEXT DEFAULT 'en',
  phone       TEXT DEFAULT '',
  license_no  TEXT DEFAULT '',      -- pesticide applicator license
  license_exp TEXT DEFAULT '',
  pin         TEXT DEFAULT '',      -- 4 digit kiosk PIN for clock in/out
  active      INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

/* ---------- the course ---------- */
-- kind: greens, tees, fairways, rough, bunkers, practice, grounds, tennis, other
CREATE TABLE IF NOT EXISTS areas (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT NOT NULL,
  kind   TEXT NOT NULL DEFAULT 'other',
  acres  REAL DEFAULT 0,
  grass  TEXT DEFAULT '',
  hoc    TEXT DEFAULT '',          -- height of cut, as the crew says it
  active INTEGER NOT NULL DEFAULT 1,
  sort   INTEGER DEFAULT 0
);

/* ---------- crew and labor ---------- */
CREATE TABLE IF NOT EXISTS task_types (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  name_es   TEXT DEFAULT '',
  area_kind TEXT DEFAULT '',
  minutes   INTEGER DEFAULT 60,
  color     TEXT DEFAULT '#2E6B4A',
  active    INTEGER NOT NULL DEFAULT 1,
  sort      INTEGER DEFAULT 0
);

-- One board per day (more for frost or rain plans).
CREATE TABLE IF NOT EXISTS boards (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  day        TEXT NOT NULL,
  title      TEXT DEFAULT 'Morning',
  notes      TEXT DEFAULT '',
  notes_es   TEXT DEFAULT '',
  hole_loc   TEXT DEFAULT '',     -- today's hole location set (front, middle, back, or a set number)
  tee_loc    TEXT DEFAULT '',
  mow_pattern TEXT DEFAULT '',
  live       INTEGER NOT NULL DEFAULT 1,
  created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_board_day ON boards(day);

-- A job on the board. Starting and finishing it is the labor record.
CREATE TABLE IF NOT EXISTS assignments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id     INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  staff_id     INTEGER REFERENCES staff(id),
  task_id      INTEGER REFERENCES task_types(id),
  task_text    TEXT DEFAULT '',
  area_id      INTEGER REFERENCES areas(id),
  equipment_id INTEGER,
  notes        TEXT DEFAULT '',
  sort         INTEGER DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'assigned',   -- assigned, working, done, skipped
  started_at   TEXT,
  ended_at     TEXT,
  minutes      REAL DEFAULT 0,
  wage         REAL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_asg_board ON assignments(board_id);
CREATE INDEX IF NOT EXISTS idx_asg_staff ON assignments(staff_id);

-- Shift punches from the shop kiosk.
CREATE TABLE IF NOT EXISTS punches (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id  INTEGER NOT NULL REFERENCES staff(id),
  day       TEXT NOT NULL,
  in_at     TEXT NOT NULL,
  out_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_punch_staff ON punches(staff_id, day);

/* ---------- agronomy ---------- */
-- type: fungicide, herbicide, insecticide, pgr, fertilizer, wetting_agent, adjuvant, other
CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'other',
  maker         TEXT DEFAULT '',
  epa_reg       TEXT DEFAULT '',
  active_ing    TEXT DEFAULT '',
  moa_code      TEXT DEFAULT '',     -- FRAC, HRAC or IRAC group
  unit          TEXT NOT NULL DEFAULT 'fl oz',   -- fl oz, oz, lb, gal
  unit_cost     REAL DEFAULT 0,
  lbs_per_gal   REAL DEFAULT 0,      -- liquid fertilizers, for N math
  n_pct REAL DEFAULT 0, p_pct REAL DEFAULT 0, k_pct REAL DEFAULT 0, fe_pct REAL DEFAULT 0,
  rate_low      REAL DEFAULT 0,
  rate_high     REAL DEFAULT 0,
  rate_basis    TEXT DEFAULT 'k',    -- k = per 1,000 sq ft, acre = per acre
  rei_hours     REAL DEFAULT 0,
  restricted    INTEGER DEFAULT 0,   -- restricted use pesticide
  signal_word   TEXT DEFAULT '',
  gdd_interval  REAL DEFAULT 0,      -- PGR reapply interval in growing degree days (base 0 C)
  on_hand       REAL DEFAULT 0,
  reorder_at    REAL DEFAULT 0,
  vendor        TEXT DEFAULT '',
  notes         TEXT DEFAULT '',
  active        INTEGER NOT NULL DEFAULT 1
);

-- One spray or spread. status: planned, done
CREATE TABLE IF NOT EXISTS applications (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  day           TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'planned',
  title         TEXT DEFAULT '',
  target        TEXT DEFAULT '',     -- pest or purpose
  applicator_id INTEGER REFERENCES staff(id),
  supervisor    TEXT DEFAULT '',
  equipment_id  INTEGER,
  carrier_gpa   REAL DEFAULT 0,      -- water, gallons per acre
  tank_size     REAL DEFAULT 0,
  start_time    TEXT DEFAULT '',
  end_time      TEXT DEFAULT '',
  temp_f        REAL,
  wind_mph      REAL,
  wind_dir      TEXT DEFAULT '',
  humidity      REAL,
  sky           TEXT DEFAULT '',
  rei_until     TEXT,
  notes         TEXT DEFAULT '',
  created_by    TEXT DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_app_day ON applications(day);

CREATE TABLE IF NOT EXISTS application_areas (
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  area_id        INTEGER NOT NULL REFERENCES areas(id),
  acres          REAL NOT NULL,
  PRIMARY KEY (application_id, area_id)
);

CREATE TABLE IF NOT EXISTS application_products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  product_id     INTEGER NOT NULL REFERENCES products(id),
  rate           REAL NOT NULL,
  rate_basis     TEXT NOT NULL DEFAULT 'k',
  amount         REAL NOT NULL DEFAULT 0,   -- total product used, in the product's unit
  cost           REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory_tx (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL,
  reason     TEXT DEFAULT '',          -- received, used, adjust
  ref        TEXT DEFAULT '',
  unit_cost  REAL DEFAULT 0,
  by         TEXT DEFAULT '',
  at         TEXT NOT NULL DEFAULT (datetime('now'))
);

/* ---------- daily course data ---------- */
-- kind: green_speed (ft), moisture (%VWC), clippings (L), firmness, soil_temp (F), other
CREATE TABLE IF NOT EXISTS readings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  day      TEXT NOT NULL,
  area_id  INTEGER REFERENCES areas(id),
  spot     TEXT DEFAULT '',
  kind     TEXT NOT NULL,
  value    REAL NOT NULL,
  notes    TEXT DEFAULT '',
  by       TEXT DEFAULT '',
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_read_day ON readings(day, kind);

CREATE TABLE IF NOT EXISTS weather_days (
  day     TEXT PRIMARY KEY,
  hi_f    REAL, lo_f REAL, rain_in REAL, et_in REAL,
  rh_mean REAL, rh_max REAL, wind_mph REAL,
  forecast INTEGER DEFAULT 0,
  source  TEXT DEFAULT 'open-meteo'
);

-- Holes, with GPS points for the map and hole locations.
CREATE TABLE IF NOT EXISTS holes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  number    INTEGER NOT NULL UNIQUE,
  par       INTEGER DEFAULT 4,
  yards     INTEGER DEFAULT 0,
  green_sqft REAL DEFAULT 0,
  green_lat REAL, green_lng REAL,
  tee_lat   REAL, tee_lng REAL,
  notes     TEXT DEFAULT ''
);

-- Anything a sensor, weather station or another system posts in:
-- soil moisture probes, on-site station, pump station, mower telematics.
CREATE TABLE IF NOT EXISTS sensor_readings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  source   TEXT NOT NULL,         -- e.g. pogo, spectrum, davis, toro-intelli360, pump
  device   TEXT DEFAULT '',
  area_id  INTEGER,
  hole     TEXT DEFAULT '',
  metric   TEXT NOT NULL,         -- moisture, soil_temp, ec, air_temp, rain, psi, gpm, hours
  value    REAL NOT NULL,
  unit     TEXT DEFAULT '',
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sensor ON sensor_readings(metric, at);

-- Yearly budget by line. Actuals come from labor, products and fleet records.
CREATE TABLE IF NOT EXISTS budget_lines (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  year     INTEGER NOT NULL,
  category TEXT NOT NULL,         -- labor, chemicals, fertilizer, fleet_parts, fleet_vendor, irrigation, other
  amount   REAL NOT NULL DEFAULT 0,
  UNIQUE(year, category)
);

-- Notes pinned to a spot on the course: disease, wet spot, broken head.
CREATE TABLE IF NOT EXISTS geonotes (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  lat      REAL, lng REAL,
  area_id  INTEGER REFERENCES areas(id),
  hole     TEXT DEFAULT '',
  kind     TEXT DEFAULT 'note',     -- disease, insect, weed, wet, dry, irrigation, damage, note
  title    TEXT NOT NULL,
  body     TEXT DEFAULT '',
  photo    TEXT,
  ai_json  TEXT,
  status   TEXT DEFAULT 'open',
  by       TEXT DEFAULT '',
  at       TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT
);

-- What members see: carts, delays, closures. One row per update.
CREATE TABLE IF NOT EXISTS conditions (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  course    TEXT DEFAULT 'open',      -- open, delayed, closed
  carts     TEXT DEFAULT 'full',      -- full, ninety, path_only, no_carts
  range     TEXT DEFAULT 'open',
  message   TEXT DEFAULT '',
  by        TEXT DEFAULT '',
  at        TEXT NOT NULL DEFAULT (datetime('now'))
);

/* ---------- fleet ---------- */
-- kind: greens_mower, tee_mower, fairway_mower, rough_mower, sprayer, utility, bunker_rake,
--       aerifier, topdresser, blower, tractor, roller, trimmer, cart, other
CREATE TABLE IF NOT EXISTS equipment (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tag         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'other',
  make        TEXT DEFAULT '',
  model       TEXT DEFAULT '',
  serial      TEXT DEFAULT '',
  year        TEXT DEFAULT '',
  engine      TEXT DEFAULT '',
  hours       REAL DEFAULT 0,
  reels       INTEGER DEFAULT 0,
  hoc         TEXT DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'ready',   -- ready, down, limited, retired
  status_note TEXT DEFAULT '',
  purchase_date TEXT DEFAULT '',
  purchase_cost REAL DEFAULT 0,
  notes       TEXT DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hour_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  hours        REAL NOT NULL,
  by           TEXT DEFAULT '',
  at           TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Service that comes due by hours, by days, or whichever is first.
CREATE TABLE IF NOT EXISTS pm_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id  INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  every_hours   REAL DEFAULT 0,
  every_days    INTEGER DEFAULT 0,
  last_hours    REAL DEFAULT 0,
  last_day      TEXT,
  parts         TEXT DEFAULT '',
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS service_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  pm_id        INTEGER,
  repair_id    INTEGER,
  kind         TEXT DEFAULT 'service',   -- service, repair, grind, note
  title        TEXT NOT NULL,
  hours_meter  REAL,
  labor_hours  REAL DEFAULT 0,
  parts        TEXT DEFAULT '',
  parts_cost   REAL DEFAULT 0,
  notes        TEXT DEFAULT '',
  by           TEXT DEFAULT '',
  day          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_svc_eq ON service_log(equipment_id);

-- Breakdowns. status: open, working, parts, done
CREATE TABLE IF NOT EXISTS repairs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT DEFAULT '',
  priority     TEXT DEFAULT 'normal',    -- low, normal, high, down
  status       TEXT NOT NULL DEFAULT 'open',
  photo        TEXT,
  reported_by  TEXT DEFAULT '',
  assigned_to  TEXT DEFAULT '',
  fix          TEXT DEFAULT '',
  labor_hours  REAL DEFAULT 0,
  parts        TEXT DEFAULT '',
  parts_cost   REAL DEFAULT 0,
  vendor_cost  REAL DEFAULT 0,
  ai_json      TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_rep_eq ON repairs(equipment_id, status);

-- Reel and bedknife work. kind: spin, relief, backlap, bedknife, check
CREATE TABLE IF NOT EXISTS grinds (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  reel         TEXT DEFAULT 'all',
  kind         TEXT NOT NULL DEFAULT 'backlap',
  hoc          TEXT DEFAULT '',
  hours_meter  REAL,
  notes        TEXT DEFAULT '',
  by           TEXT DEFAULT '',
  day          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  part_no    TEXT DEFAULT '',
  fits       TEXT DEFAULT '',
  vendor     TEXT DEFAULT '',
  bin        TEXT DEFAULT '',
  on_hand    REAL DEFAULT 0,
  reorder_at REAL DEFAULT 0,
  unit_cost  REAL DEFAULT 0
);

/* ---------- irrigation ---------- */
CREATE TABLE IF NOT EXISTS irrigation (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  kind      TEXT NOT NULL DEFAULT 'repair',  -- repair, pump_log, audit
  hole      TEXT DEFAULT '',
  head      TEXT DEFAULT '',
  title     TEXT NOT NULL,
  notes     TEXT DEFAULT '',
  psi       REAL,
  gpm       REAL,
  gallons   REAL,
  status    TEXT DEFAULT 'open',
  by        TEXT DEFAULT '',
  day       TEXT NOT NULL,
  closed_at TEXT
);
`);

// Columns added after the first release. Safe to run on every boot.
function addColumn(table, col, ddl) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}
addColumn('areas', 'geo', `geo TEXT`);                // GeoJSON MultiPolygon coordinates drawn on the map
addColumn('areas', 'color', `color TEXT DEFAULT ''`);
addColumn('irrigation', 'lat', 'lat REAL');
addColumn('irrigation', 'lng', 'lng REAL');
addColumn('assignments', 'lat', 'lat REAL');          // where the job was started, if the phone shared it
addColumn('assignments', 'lng', 'lng REAL');
addColumn('readings', 'lat', 'lat REAL');
addColumn('holes', 'tee_elev', 'tee_elev REAL');      // ellipsoid height in meters, for 3D camera placement
addColumn('holes', 'green_elev', 'green_elev REAL');
addColumn('readings', 'lng', 'lng REAL');
addColumn('assignments', 'flag', `flag TEXT DEFAULT ''`);                  // 'long' = timer left running, needs a look
addColumn('application_products', 'label_snap', 'label_snap TEXT');         // the product as it was when it was applied
addColumn('applications', 'void_note', `void_note TEXT DEFAULT ''`);       // who voided a finished record, when and why
db.exec(`
-- Every change to a finished spray record, with the record as it stood before.
CREATE TABLE IF NOT EXISTS record_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, application_id INTEGER NOT NULL, action TEXT NOT NULL,
  before TEXT, by TEXT DEFAULT '', at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_reclog ON record_log(application_id);
CREATE TABLE IF NOT EXISTS weather_hours (
  at TEXT PRIMARY KEY,                 -- club wall clock, YYYY-MM-DDTHH:00
  temp_f REAL, dew_f REAL, rain_in REAL, rain_pct REAL, wind_mph REAL, gust_mph REAL, wind_dir REAL, cloud REAL, is_day INTEGER, et_in REAL);
-- When play starts each day. The Dawn Plan works back from this.
CREATE TABLE IF NOT EXISTS play_days (day TEXT PRIMARY KEY, first_tee TEXT NOT NULL, start TEXT NOT NULL DEFAULT 'one', crew_start TEXT);
-- Where people gather or live near the course: pool, patio, homes.
CREATE TABLE IF NOT EXISTS people_places (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1);
-- What really happened, by hole. kind frost: minutes after midnight it lifted. kind cart: 0 anywhere, 1 90 degree, 2 path only.
CREATE TABLE IF NOT EXISTS hole_calls (day TEXT NOT NULL, hole INTEGER NOT NULL, kind TEXT NOT NULL, predicted REAL, actual REAL NOT NULL, by TEXT DEFAULT '', PRIMARY KEY(day,hole,kind));
-- Check strips: a small untreated patch beside a treatment, scored against it.
CREATE TABLE IF NOT EXISTS strips (
  id INTEGER PRIMARY KEY AUTOINCREMENT, application_id INTEGER, product TEXT NOT NULL, target TEXT DEFAULT '', place TEXT NOT NULL,
  lat REAL, lng REAL, day TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', by TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS strip_looks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, strip_id INTEGER NOT NULL REFERENCES strips(id) ON DELETE CASCADE, day TEXT NOT NULL,
  treated REAL NOT NULL, untreated REAL NOT NULL, notes TEXT DEFAULT '', by TEXT DEFAULT '');
`);

const tz = () => process.env.TZ_NAME || 'America/Chicago';
// Today in the club's time zone, as YYYY-MM-DD.
function today(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
// Club wall-clock time as YYYY-MM-DDTHH:MM, and back to a real moment (handles daylight saving).
function clubTime(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz(), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function clubToDate(s) {
  const want = Date.parse(s + 'Z'); let t = want;
  for (let i = 0; i < 2; i++) t += want - Date.parse(clubTime(new Date(t)) + 'Z');
  return new Date(t);
}
function getSetting(key, dflt = '') {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : dflt;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}

module.exports = { db, DB_FILE, today, clubTime, clubToDate, getSetting, setSetting, tz };
