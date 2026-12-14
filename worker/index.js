// Cloudflare Worker: holds the Google API key, allows only two Google endpoints (plus place photos) and one origin, caches for an hour.
// Secrets: wrangler secret put GOOGLE_API_KEY. Var ALLOWED_ORIGIN in wrangler.toml.
const ROUTES = {
  '/places:searchText': 'https://places.googleapis.com/v1/places:searchText',
  '/distanceMatrix/v2:computeRouteMatrix': 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
};

// Place photos: POST /photo {name, w} -> {photoUri}. Only a well-formed Places photo name is accepted, so it can't be used to fetch anything else.
const PHOTO_NAME = /^places\/[\w-]+\/photos\/[\w-]+$/;

// Daily cap on upstream Google calls (cache misses only). Google won't let Places daily quotas be lowered,
// so this is the spend guard. Counts in Workers KV (binding "CAP"): the Cache API does nothing on *.workers.dev,
// so without the KV binding the cap and the edge cache are both inactive. The client still caches for an hour.
async function underDailyCap(env) {
  if (!env.CAP) return true;
  const cap = Number(env.DAILY_CAP) || 300;
  const key = `calls:${new Date().toISOString().slice(0, 10)}`;
  const n = Number(await env.CAP.get(key)) || 0;
  if (n >= cap) return false;
  await env.CAP.put(key, String(n + 1), { expirationTtl: 172800 });
  return true;
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('origin') || '';
    const allowed = env.ALLOWED_ORIGIN || '';
    const cors = {
      'access-control-allow-origin': origin === allowed || (allowed === '*' ) ? origin || '*' : allowed,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, x-goog-fieldmask',
      vary: 'origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (allowed !== '*' && origin !== allowed) return new Response('Forbidden origin', { status: 403, headers: cors });
    const url = new URL(req.url);
    const isPhoto = url.pathname === '/photo';
    const target = isPhoto ? 'photo' : ROUTES[url.pathname];
    if (req.method !== 'POST' || !target) return new Response('Not found', { status: 404, headers: cors });

    const body = await req.text();
    if (body.length > 20000) return new Response('Too large', { status: 413, headers: cors });
    const mask = req.headers.get('x-goog-fieldmask') || '*';

    // Edge cache keyed by path + mask + body, one hour.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.pathname + mask + body));
    const key = new Request(`https://cache.invalid/${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
    const cache = caches.default;
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, { status: hit.status, headers: { ...Object.fromEntries(hit.headers), ...cors, 'x-cache': 'HIT' } });

    if (!(await underDailyCap(env))) return new Response('Daily limit reached. Try again tomorrow.', { status: 402, headers: cors });

    let res;
    if (isPhoto) {
      let q = null;
      try { q = JSON.parse(body); } catch { /* falls through to 400 */ }
      if (!q || !PHOTO_NAME.test(String(q.name))) return new Response('Bad photo name', { status: 400, headers: cors });
      const w = Math.min(800, Math.max(80, Math.round(Number(q.w)) || 240));
      res = await fetch(`https://places.googleapis.com/v1/${q.name}/media?maxWidthPx=${w}&skipHttpRedirect=true`, { headers: { 'x-goog-api-key': env.GOOGLE_API_KEY } });
    } else {
      res = await fetch(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GOOGLE_API_KEY, 'x-goog-fieldmask': mask },
        body,
      });
    }
    const out = new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', ...cors, 'cache-control': 'public, max-age=3600' } });
    if (res.ok) ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  },
};
