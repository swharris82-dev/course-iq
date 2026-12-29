// Weather, growing degree days, disease risk models and spray windows.
// Daily data comes from Open-Meteo (free, no key) for the club's coordinates,
// and an on-site station can post readings to /api/ingest instead.
const { db, getSetting, today } = require('./db');

const fToC = f => (f - 32) * 5 / 9;

const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,relative_humidity_2m_mean,relative_humidity_2m_max,wind_speed_10m_max';
const UNITS = '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=' + encodeURIComponent(process.env.TZ_NAME || 'America/Chicago');

async function getJson(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

function store(j) {
  const d = j.daily || {};
  const etUnit = (j.daily_units || {}).et0_fao_evapotranspiration || 'mm';
  const toIn = v => v == null ? null : (etUnit.includes('mm') ? v / 25.4 : v);
  const t0 = today();
  const up = db.prepare(`INSERT INTO weather_days (day,hi_f,lo_f,rain_in,et_in,rh_mean,rh_max,wind_mph,forecast,source)
    VALUES (?,?,?,?,?,?,?,?,?,'open-meteo')
    ON CONFLICT(day) DO UPDATE SET hi_f=excluded.hi_f,lo_f=excluded.lo_f,rain_in=excluded.rain_in,et_in=excluded.et_in,
      rh_mean=excluded.rh_mean,rh_max=excluded.rh_max,wind_mph=excluded.wind_mph,forecast=excluded.forecast
    WHERE weather_days.source='open-meteo'`);
  let n = 0;
  db.transaction(() => (d.time || []).forEach((day, i) => {
    if (d.temperature_2m_max[i] == null) return;
    up.run(day, d.temperature_2m_max[i], d.temperature_2m_min[i], d.precipitation_sum[i], toIn(d.et0_fao_evapotranspiration[i]),
      d.relative_humidity_2m_mean ? d.relative_humidity_2m_mean[i] : null, d.relative_humidity_2m_max ? d.relative_humidity_2m_max[i] : null,
      d.wind_speed_10m_max ? d.wind_speed_10m_max[i] : null, day > t0 ? 1 : 0);
    n++;
  }))();
  return n;
}

// Recent 3 months and the 7-day forecast every refresh. The rest of the year,
// back to January 1, comes once from the archive so year-to-date GDD is right.
async function refresh() {
  const lat = getSetting('lat', '34.7750'), lng = getSetting('lng', '-92.3215');
  let n = store(await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=${DAILY}${UNITS}&past_days=92&forecast_days=7`));
  const jan1 = today().slice(0, 4) + '-01-01';
  const have = db.prepare('SELECT COUNT(*) c FROM weather_days WHERE day>=? AND day<? AND forecast=0').get(jan1, require('./seed').shift(today(), -85)).c;
  const need = Math.round((new Date(require('./seed').shift(today(), -85)) - new Date(jan1)) / 86400000);
  if (need > 0 && have < need - 2) {
    try { n += store(await getJson(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&start_date=${jan1}&end_date=${require('./seed').shift(today(), -80)}&daily=${DAILY}${UNITS}`)); }
    catch (e) { console.log('  Weather archive skipped: ' + e.message); }
  }
  return n;
}

// Hour by hour for the Dawn Plan: three days back for wet ground, two and a half ahead.
const HOURLY = 'temperature_2m,dew_point_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,is_day,et0_fao_evapotranspiration';
function storeHours(j) {
  const h = j.hourly || {}, v = (k, i) => (h[k] || [])[i] ?? null;
  const mm = String((j.hourly_units || {}).et0_fao_evapotranspiration || 'mm').includes('mm');
  const up = db.prepare('INSERT OR REPLACE INTO weather_hours (at,temp_f,dew_f,rain_in,rain_pct,wind_mph,gust_mph,wind_dir,cloud,is_day,et_in) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  let n = 0;
  db.transaction(() => (h.time || []).forEach((at, i) => {
    if (v('temperature_2m', i) == null) return;
    const et = v('et0_fao_evapotranspiration', i);
    up.run(at.slice(0, 16), v('temperature_2m', i), v('dew_point_2m', i), v('precipitation', i), v('precipitation_probability', i), v('wind_speed_10m', i), v('wind_gusts_10m', i),
      v('wind_direction_10m', i), v('cloud_cover', i), v('is_day', i), et == null ? null : mm ? et / 25.4 : et);
    n++;
  }))();
  db.prepare('DELETE FROM weather_hours WHERE at<?').run(require('./seed').shift(today(), -45));
  return n;
}
async function refreshHours() {
  const lat = getSetting('lat', '34.7750'), lng = getSetting('lng', '-92.3215');
  return storeHours(await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=${HOURLY}${UNITS}&past_days=3&forecast_days=3`));
}

// GDD in Celsius from a date to today. Base comes from settings (0 C for PGR models).
function gddSince(fromDay, toDay = today()) {
  const base = +getSetting('gdd_base', '0') || 0;
  const rows = db.prepare('SELECT hi_f,lo_f FROM weather_days WHERE day>? AND day<=? AND forecast=0').all(fromDay, toDay);
  return rows.reduce((s, r) => s + Math.max(0, fToC((r.hi_f + r.lo_f) / 2) - base), 0);
}
// Days out until a GDD target is reached, using the forecast.
function gddForecastHit(fromDay, target) {
  let acc = gddSince(fromDay);
  if (acc >= target) return { day: today(), acc };
  const base = +getSetting('gdd_base', '0') || 0;
  const fc = db.prepare('SELECT day,hi_f,lo_f FROM weather_days WHERE day>? ORDER BY day').all(today());
  for (const r of fc) { acc += Math.max(0, fToC((r.hi_f + r.lo_f) / 2) - base); if (acc >= target) return { day: r.day, acc }; }
  return null;
}

// Smith-Kerns dollar spot model (5-day moving averages of mean air temperature
// in C and mean relative humidity). Valid between 10 and 35 C.
function dollarSpot(day) {
  const rows = db.prepare('SELECT hi_f,lo_f,rh_mean FROM weather_days WHERE day<=? AND rh_mean IS NOT NULL ORDER BY day DESC LIMIT 5').all(day);
  if (rows.length < 5) return null;
  const t = rows.reduce((s, r) => s + fToC((r.hi_f + r.lo_f) / 2), 0) / 5;
  const rh = rows.reduce((s, r) => s + r.rh_mean, 0) / 5;
  if (t < 10 || t > 35) return { pct: 0, note: 'Outside model range' };
  const logit = -11.4041 + 0.0894 * rh + 0.1932 * t;
  return { pct: Math.round(100 * Math.exp(logit) / (1 + Math.exp(logit))), t: +t.toFixed(1), rh: Math.round(rh) };
}

function risks(day) {
  const w = db.prepare('SELECT * FROM weather_days WHERE day=?').get(day);
  if (!w) return null;
  const ds = dollarSpot(day);
  const th = +getSetting('dollar_spot_threshold', '20') || 20;
  const out = [];
  if (ds) out.push({ key: 'dollar_spot', name: 'Dollar spot', level: ds.pct >= th ? 'high' : ds.pct >= th / 2 ? 'moderate' : 'low', value: ds.pct + '%', detail: `Smith-Kerns model, threshold ${th}%` });
  const bp = w.lo_f >= 68 && (w.rh_mean || 0) >= 80 ? 'high' : (w.lo_f >= 60 && (w.rh_max || 0) >= 95 ? 'moderate' : 'low');
  out.push({ key: 'brown_patch', name: 'Brown patch / large patch', level: bp, value: `low ${Math.round(w.lo_f)}°F`, detail: 'Warm humid nights drive it' });
  const py = w.hi_f >= 90 && w.lo_f >= 68 && (w.rh_mean || 0) >= 80 ? 'high' : (w.hi_f >= 85 && w.lo_f >= 65 ? 'moderate' : 'low');
  out.push({ key: 'pythium', name: 'Pythium blight', level: py, value: `${Math.round(w.hi_f)}/${Math.round(w.lo_f)}°F`, detail: 'Hot days, hot humid nights' });
  out.push({ key: 'heat', name: 'Heat stress (bentgrass)', level: w.hi_f >= 93 ? 'high' : w.hi_f >= 88 ? 'moderate' : 'low', value: `${Math.round(w.hi_f)}°F`, detail: 'Syringe and watch wilt' });
  out.push({ key: 'frost', name: 'Frost delay', level: w.lo_f <= 32 ? 'high' : w.lo_f <= 36 ? 'moderate' : 'low', value: `${Math.round(w.lo_f)}°F`, detail: 'Hold traffic until frost lifts' });
  return out;
}

// Rough spray window rating per forecast day.
function sprayWindows() {
  return db.prepare('SELECT * FROM weather_days WHERE day>=? ORDER BY day LIMIT 7').all(today()).map(w => {
    const why = [];
    if ((w.wind_mph || 0) > 12) why.push('wind');
    if ((w.rain_in || 0) >= 0.15) why.push('rain');
    if (w.hi_f >= 90) why.push('heat');
    if (w.lo_f <= 35) why.push('cold');
    return { day: w.day, rating: why.length === 0 ? 'good' : why.length === 1 && why[0] !== 'rain' ? 'fair' : 'poor', why, hi: w.hi_f, lo: w.lo_f, rain: w.rain_in, wind: w.wind_mph };
  });
}

function waterBalance(days = 7) {
  const r = db.prepare('SELECT SUM(et_in) et, SUM(rain_in) rain FROM weather_days WHERE forecast=0 AND day>? AND day<=?').get(require('./seed').shift(today(), -days), today());
  return { days, et: +(r.et || 0).toFixed(2), rain: +(r.rain || 0).toFixed(2), deficit: +((r.et || 0) - (r.rain || 0)).toFixed(2) };
}

module.exports = { refresh, refreshHours, storeHours, gddSince, gddForecastHit, dollarSpot, risks, sprayWindows, waterBalance, fToC };
