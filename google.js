// Google Maps Platform pieces: the key for browser-side calls (Weather, Air
// Quality, Pollen, 3D tiles), and the club's Aerial View flyover video.
// The key is locked to this site by referrer in Google Cloud, so server-side
// calls send this site's address as the Referer.
const { getSetting, setSetting } = require('./db');

const key = () => getSetting('google_maps_key', '') || process.env.GOOGLE_MAPS_KEY || '';
const origin = req => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `https://${req.get('host')}`;

let cache = { at: 0, data: null };
async function lookupFlyover(req) {
  if (Date.now() - cache.at < 20 * 60000 && cache.data) return cache.data;
  const id = getSetting('flyover_video_id', '');
  const k = key();
  if (!k) return { state: 'NO_KEY' };
  const q = id ? `videoId=${encodeURIComponent(id)}` : `address=${encodeURIComponent(getSetting('flyover_address', '4200 Country Club Blvd, Little Rock, AR 72207'))}`;
  const r = await fetch(`https://aerialview.googleapis.com/v1/videos:lookupVideo?key=${k}&${q}`, { headers: { Referer: origin(req) + '/' } });
  const j = await r.json();
  const data = { state: j.state || (j.error ? 'NOT_FOUND' : 'UNKNOWN'), uris: j.uris || null, captured: j.metadata && j.metadata.captureDate || null };
  // Video links expire after a while, so only keep them a short time.
  cache = { at: Date.now(), data };
  return data;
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
      res.json({ state: d.state, url, credit: url ? 'Aerial view © Google' : '' });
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
