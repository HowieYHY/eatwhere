import test from 'node:test';
import assert from 'node:assert/strict';

// Fake the Cloudflare runtime: edge cache, KV, upstream fetch.
const store = new Map();
globalThis.caches = { default: {
  async match(req) { const v = store.get(req.url); return v ? new Response(v.body, { status: v.status, headers: v.headers }) : undefined; },
  async put(req, res) { store.set(req.url, { body: await res.text(), status: res.status, headers: [...res.headers] }); },
} };
let upstream = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => { upstream.push({ url, init }); return new Response(JSON.stringify({ places: [{ id: 'x' }] }), { status: upstreamStatus, headers: { 'content-type': 'application/json' } }); };
let upstreamStatus = 200;
const { default: worker } = await import('../worker/index.js');
test.after(() => { globalThis.fetch = realFetch; });

const ORIGIN = 'https://howieyhy.github.io';
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const call = (path, { method = 'POST', origin = ORIGIN, body = '{"a":1}', env = {}, mask = 'places.id' } = {}) => {
  const waits = [];
  const req = new Request('https://w.example' + path, { method, body: method === 'POST' ? body : undefined, headers: { ...(origin ? { origin } : {}), 'x-goog-fieldmask': mask } });
  return worker.fetch(req, { ALLOWED_ORIGIN: ORIGIN, GOOGLE_API_KEY: 'SECRET-KEY', ...env }, { waitUntil: (p) => waits.push(p) }).then(async (r) => { await Promise.all(waits); return r; });
};
const reset = () => { store.clear(); upstream = []; upstreamStatus = 200; };

test('preflight answers 204 with the allowed origin only', async () => {
  reset();
  const r = await call('/places:searchText', { method: 'OPTIONS' });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
});
test('wrong or missing origin is refused and never reaches Google', async () => {
  reset();
  assert.equal((await call('/places:searchText', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('/places:searchText', { origin: '' })).status, 403);
  assert.equal(upstream.length, 0);
});
test('only the two Google routes exist, POST only', async () => {
  reset();
  assert.equal((await call('/other')).status, 404);
  assert.equal((await call('/places:searchText', { method: 'GET' })).status, 404);
  assert.equal((await call('/places%3AsearchText/../x')).status, 404);
  assert.equal(upstream.length, 0);
});
test('oversized body is rejected', async () => {
  reset();
  assert.equal((await call('/places:searchText', { body: 'x'.repeat(20001) })).status, 413);
});
test('the key goes upstream as a header, the field mask is forwarded, the key is never in the reply', async () => {
  reset();
  const r = await call('/places:searchText');
  assert.equal(r.status, 200);
  assert.equal(upstream[0].url, 'https://places.googleapis.com/v1/places:searchText');
  assert.equal(upstream[0].init.headers['x-goog-api-key'], 'SECRET-KEY');
  assert.equal(upstream[0].init.headers['x-goog-fieldmask'], 'places.id');
  assert.ok(!(await r.text()).includes('SECRET-KEY'));
  assert.ok(![...r.headers.values()].some((v) => v.includes('SECRET-KEY')));
});
test('routes endpoint maps to the Routes API', async () => {
  reset();
  await call('/distanceMatrix/v2:computeRouteMatrix');
  assert.equal(upstream[0].url, 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix');
});
test('identical requests are served from the edge cache (one upstream call)', async () => {
  reset();
  await call('/places:searchText'); const r2 = await call('/places:searchText');
  assert.equal(upstream.length, 1);
  assert.equal(r2.headers.get('x-cache'), 'HIT');
  await call('/places:searchText', { body: '{"a":2}' });
  assert.equal(upstream.length, 2);
});
test('upstream errors are passed through and not cached', async () => {
  reset(); upstreamStatus = 500;
  assert.equal((await call('/places:searchText')).status, 500);
  upstreamStatus = 200;
  assert.equal((await call('/places:searchText')).status, 200);
  assert.equal(upstream.length, 2);
});
test('daily cap: calls past DAILY_CAP get 402 and do not reach Google', async () => {
  reset();
  const CAP = kv();
  const env = { CAP, DAILY_CAP: '2' };
  assert.equal((await call('/places:searchText', { body: '{"n":1}', env })).status, 200);
  assert.equal((await call('/places:searchText', { body: '{"n":2}', env })).status, 200);
  const r = await call('/places:searchText', { body: '{"n":3}', env });
  assert.equal(r.status, 402);
  assert.match(await r.text(), /Daily limit/);
  assert.equal(upstream.length, 2);
});
test('cached repeats do not use up the daily cap', async () => {
  reset();
  const env = { CAP: kv(), DAILY_CAP: '1' };
  for (let i = 0; i < 4; i++) assert.equal((await call('/places:searchText', { env })).status, 200);
  assert.equal(upstream.length, 1);
});
test('without the KV binding the cap is simply inactive (no crash)', async () => {
  reset();
  assert.equal((await call('/places:searchText')).status, 200);
});
test('a garbage DAILY_CAP falls back to 300', async () => {
  reset();
  const CAP = kv(); CAP.m.set(`calls:${new Date().toISOString().slice(0, 10)}`, '299');
  assert.equal((await call('/places:searchText', { env: { CAP, DAILY_CAP: 'abc' } })).status, 200);
  assert.equal((await call('/places:searchText', { body: '{"z":1}', env: { CAP, DAILY_CAP: 'abc' } })).status, 402);
});

test('photo route: only a well-formed Places photo name goes upstream, as a GET with the key in a header', async () => {
  reset();
  const bad = await call('/photo', { body: JSON.stringify({ name: 'places/x/photos/../../secret' }) });
  assert.equal(bad.status, 400);
  assert.equal((await call('/photo', { body: 'not json' })).status, 400);
  assert.equal(upstream.length, 0);
  const ok = await call('/photo', { body: JSON.stringify({ name: 'places/ChIJabc/photos/AUc_d-1', w: 5000 }) });
  assert.equal(ok.status, 200);
  assert.equal(upstream[0].url, 'https://places.googleapis.com/v1/places/ChIJabc/photos/AUc_d-1/media?maxWidthPx=800&skipHttpRedirect=true');
  assert.equal(upstream[0].init.headers['x-goog-api-key'], 'SECRET-KEY');
  assert.ok(!upstream[0].url.includes('SECRET-KEY'));
});
test('photo route is cached and counts toward the daily cap', async () => {
  reset();
  const env = { CAP: kv(), DAILY_CAP: '1' };
  const body = JSON.stringify({ name: 'places/a/photos/b' });
  assert.equal((await call('/photo', { body, env })).status, 200);
  assert.equal((await call('/photo', { body, env })).headers.get('x-cache'), 'HIT');
  assert.equal((await call('/photo', { body: JSON.stringify({ name: 'places/a/photos/c' }), env })).status, 402);
});
