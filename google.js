// Google Maps Platform pieces: the key for browser-side calls (Weather, Air
// Quality, Pollen, 3D tiles), and the club's Aerial View flyover video.
// The key is locked to this site by referrer in Google Cloud, so server-side
// calls send this site's address as the Referer.
const { getSetting, setSetting } = require('./db');

const key = () => getSetting('google_maps_key', '') || process.env.GOOGLE_MAPS_KEY || '';
const origin = req => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `https://${req.get('host')}`;

const CLUB_ADDRESS = '4200 Country Club Blvd, Little Rock, AR 72207';
const AERIAL = 'https://aerialview.googleapis.com/v1/videos:';
let cache = { at: 0, data: null };
let inFlight = null;

// One call to Google's Aerial View API. Never throws; says what went wrong.
async function aerial(req, method, qs, body) {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`${AERIAL}${method}?key=${key()}${qs ? '&' + qs : ''}`, {
      method: body ? 'POST' : 'GET', signal: ctl.signal,
      headers: Object.assign({ Referer: origin(req) + '/' }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    clearTimeout(t);
    const j = await r.json().catch(() => ({}));
    if (j.error || !r.ok) {
      const e = j.error || {};
      const reason = ((e.details || []).find(d => d.reason) || {}).reason || e.status || `HTTP_${r.status}`;
      return { ok: false, missing: r.status === 404, reason, message: e.message || '' };
    }
    return { ok: true, j };
  } catch (e) { return { ok: false, missing: false, reason: 'UNREACHABLE', message: e.message }; }
}

// The club's flyover. Google can retire a video ID when it refreshes a video,
// so: try the saved ID, then the address, and if Google has neither, ask for a
// new one (at most once a day). A key or billing problem is reported as ERROR
// with Google's reason instead of looking like a missing video.
async function findFlyover(req) {
  if (!key()) return { state: 'NO_KEY' };
  const address = getSetting('flyover_address', '') || CLUB_ADDRESS, id = getSetting('flyover_video_id', '');
  const tries = [id && `videoId=${encodeURIComponent(id)}`, `address=${encodeURIComponent(address)}`].filter(Boolean);
  for (const qs of tries) {
    const r = await aerial(req, 'lookupVideo', qs);
    if (r.ok) {
      const m = r.j.metadata || {};
      if (m.videoId && m.videoId !== id) setSetting('flyover_video_id', m.videoId);
      return { state: r.j.state || 'UNKNOWN', uris: r.j.uris || null, captured: m.captureDate || null };
    }
    if (!r.missing) { console.log(`  Flyover lookup failed: ${r.reason} ${r.message}`); return { state: 'ERROR', reason: r.reason }; }
  }
  const last = +getSetting('flyover_requested_at', '0') || 0;
  if (Date.now() - last < 24 * 3600e3) return { state: 'NOT_FOUND', reason: getSetting('flyover_request_result', '') || 'REQUESTED' };
  setSetting('flyover_requested_at', String(Date.now()));
  const r = await aerial(req, 'renderVideo', '', { address });
  const nid = r.ok && r.j.metadata && r.j.metadata.videoId;
  if (nid) setSetting('flyover_video_id', nid);
  setSetting('flyover_request_result', r.ok ? (r.j.state || 'REQUESTED') : r.reason);
  console.log('  Flyover missing at Google. Asked for a new one: ' + (r.ok ? (r.j.state || 'ok') : r.reason + ' ' + r.message));
  return { state: r.ok ? (r.j.state || 'PROCESSING') : 'ERROR', reason: r.ok ? '' : r.reason };
}
const linkEnds = uris => {
  const t = (JSON.stringify(uris || {}).match(/[?&]expire=(\d+)/g) || []).map(x => +x.split('=')[1] * 1000);
  return t.length ? Math.min(...t) : cache.at + 5 * 60000;
};
async function lookupFlyover(req) {
  // Google's links die at expire=<unix seconds>, about 10 minutes after they are
  // issued. Hand one out only while it has 4+ minutes left. Keep a bad answer 2 minutes.
  if (cache.data && (cache.data.state === 'ACTIVE' ? linkEnds(cache.data.uris) - Date.now() > 4 * 60000 && Date.now() - cache.at < 20 * 60000
    : Date.now() - cache.at < 2 * 60000)) return cache.data;
  if (!inFlight) inFlight = findFlyover(req).then(d => { cache = { at: Date.now(), data: d }; return d; }).finally(() => { inFlight = null; });
  return inFlight;
}

function pick(uris, portrait) {
  if (!uris) return null;
  const order = ['MP4_HIGH', 'MP4_MEDIUM', 'MP4_LOW'];
  for (const f of order) if (uris[f]) return portrait ? (uris[f].portraitUri || uris[f].landscapeUri) : (uris[f].landscapeUri || uris[f].portraitUri);
  return null;
}

function mount(app, { auth, manager }) {
  app.get('/api/google', auth, (req, res) => res.json({ key: key(), lat: +getSetting('lat', '34.775'), lng: +getSetting('lng', '-92.3215') }));

  app.get('/api/public/flyover', async (req, res) => {
    try {
      const d = await lookupFlyover(req);
      const url = d.state === 'ACTIVE' ? pick(d.uris, req.query.o === 'portrait') : null;
      res.json({ state: d.state, reason: d.reason || undefined, url, credit: url ? 'Aerial view © Google' : '' });
    } catch (e) { res.json({ state: 'ERROR', url: null }); }
  });

  app.get('/api/flyover', auth, async (req, res) => {
    try { const d = await lookupFlyover(req); res.json(Object.assign({ video_id: getSetting('flyover_video_id', '') }, d, { landscape: pick(d.uris, false), portrait: pick(d.uris, true) })); }
    catch (e) { res.status(502).json({ error: e.message }); }
  });

  // Ask Google to make the flyover. It takes hours to a few days; US addresses only.
  app.post('/api/flyover/render', auth, manager, async (req, res) => {
    const address = (req.body || {}).address || getSetting('flyover_address', '4200 Country Club Blvd, Little Rock, AR 72207');
    try {
      const r = await fetch(`https://aerialview.googleapis.com/v1/videos:renderVideo?key=${key()}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Referer: origin(req) + '/' }, body: JSON.stringify({ address })
      });
      const j = await r.json();
      if (j.metadata && j.metadata.videoId) { setSetting('flyover_video_id', j.metadata.videoId); setSetting('flyover_address', address); }
      cache = { at: 0, data: null };
      res.json({ state: j.state || null, video_id: j.metadata && j.metadata.videoId, error: j.error && j.error.message });
    } catch (e) { res.status(502).json({ error: e.message }); }
  });
}

module.exports = { mount, key };
