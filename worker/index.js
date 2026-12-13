// Cloudflare Worker: holds the Google API key, allows only two Google endpoints and one origin, caches for an hour.
// Secrets: wrangler secret put GOOGLE_API_KEY. Var ALLOWED_ORIGIN in wrangler.toml.
const ROUTES = {
  '/places:searchText': 'https://places.googleapis.com/v1/places:searchText',
  '/distanceMatrix/v2:computeRouteMatrix': 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
};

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
    const target = ROUTES[url.pathname];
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

    const res = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GOOGLE_API_KEY, 'x-goog-fieldmask': mask },
      body,
    });
    const out = new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', ...cors, 'cache-control': 'public, max-age=3600' } });
    if (res.ok) ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  },
};
