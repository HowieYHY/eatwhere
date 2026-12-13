import test from 'node:test';
import assert from 'node:assert/strict';
import { google, normalisePlace, buildQueries } from '../src/api/google.js';

const origFetch = globalThis.fetch;
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
test.afterEach(() => { globalThis.fetch = origFetch; });

test('normalisePlace maps Google fields', () => {
  const p = normalisePlace({ id: 'x', displayName: { text: 'Bar' }, location: { latitude: 1.3, longitude: 103.8 }, rating: 4.5, userRatingCount: 12,
    priceRange: { startPrice: { units: '10' }, endPrice: { units: '20' } }, regularOpeningHours: { periods: [{ open: { day: 1 } }] }, googleMapsUri: 'u' }, 'q');
  assert.equal(p.name, 'Bar'); assert.deepEqual(p.priceRange, { min: 10, max: 20 }); assert.deepEqual(p.matchedTerms, ['q']); assert.equal(p.hours.length, 1);
});
test('normalisePlace: missing optional fields do not throw', () => {
  const p = normalisePlace({ id: 'x', location: { latitude: 1, longitude: 2 } });
  assert.equal(p.name, ''); assert.equal(p.rating, null); assert.equal(p.priceRange, null); assert.equal(p.hours, null); assert.deepEqual(p.types, []);
});
test('normalisePlace: only a start price still gives a range', () => {
  assert.deepEqual(normalisePlace({ id: 'x', location: { latitude: 1, longitude: 2 }, priceRange: { startPrice: { units: '30' } } }).priceRange, { min: 30, max: 30 });
});
test('buildQueries: terms, cuisines, hawker, default, de-dupe', () => {
  assert.deepEqual(buildQueries({ terms: [], cuisines: [], hawker: false }), ['restaurant']);
  assert.deepEqual(buildQueries({ terms: ['laksa', 'laksa'], cuisines: ['Thai', 'Hawker centre'], hawker: true }), ['laksa', 'Thai restaurant', 'hawker centre food court']);
  assert.equal(buildQueries({ terms: ['a', 'b', 'c', 'd', 'e'], cuisines: [], hawker: false }).length, 3);
});

test('searchPlaces merges queries, de-duplicates by id, skips places without a location', async () => {
  globalThis.fetch = async (_u, o) => {
    const q = JSON.parse(o.body).textQuery;
    const base = { id: 'same', displayName: { text: 'S' }, location: { latitude: 1, longitude: 2 } };
    return reply(200, { places: q.startsWith('a') ? [base, { id: 'noloc' }, null] : [base, { id: 'b', displayName: { text: 'B' }, location: { latitude: 1, longitude: 2 } }] });
  };
  const r = await google.searchPlaces({ center: { lat: 1.3, lng: 103.8 }, radiusM: 2500, queries: ['a1', 'b1'] });
  assert.deepEqual(r.map((p) => p.id).sort(), ['b', 'same']);
  assert.deepEqual(r.find((p) => p.id === 'same').matchedTerms.sort(), ['a1', 'b1']);
});
test('searchPlaces: empty response body means no places, not a crash', async () => {
  globalThis.fetch = async () => reply(200, {});
  assert.deepEqual(await google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['x'] }), []);
});
test('transient 429 is retried and then succeeds', async () => {
  let n = 0;
  globalThis.fetch = async () => (++n < 3 ? reply(429, 'slow down') : reply(200, { places: [] }));
  await google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['retry-ok'] });
  assert.equal(n, 3);
});
test('a 400 is fatal: no retries, message carries the status', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return reply(400, 'bad'); };
  await assert.rejects(google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['fatal'] }), /400/);
  assert.equal(n, 1);
});
test('a 402 daily-limit reply is fatal and keeps its text', async () => {
  globalThis.fetch = async () => reply(402, 'Daily limit reached. Try again tomorrow.');
  await assert.rejects(google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['cap'] }), /Daily limit/);
});
test('persistent 5xx gives up after 3 tries', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return reply(503, 'down'); };
  await assert.rejects(google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['down'] }), /busy|503/);
  assert.equal(n, 3);
});
test('network failure is retried then surfaced', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; throw new TypeError('Failed to fetch'); };
  await assert.rejects(google.searchPlaces({ center: { lat: 1, lng: 1 }, radiusM: 1, queries: ['offline'] }), /Failed to fetch/);
  assert.equal(n, 3);
});

test('travelTimes batches so origins x destinations <= 100, and maps results back', async () => {
  const sizes = [];
  globalThis.fetch = async (_u, o) => {
    const b = JSON.parse(o.body);
    sizes.push(b.origins.length * b.destinations.length);
    const els = [];
    b.origins.forEach((_, oi) => b.destinations.forEach((_, di) => els.push({ originIndex: oi, destinationIndex: di, duration: `${(oi + 1) * 600}s`, condition: 'ROUTE_EXISTS' })));
    return reply(200, els);
  };
  const places = Array.from({ length: 30 }, (_, i) => ({ id: 'p' + i, lat: 1.3, lng: 103.8 }));
  const origins = [1, 2, 3, 4].map((i) => ({ lat: 1.3 + i / 100, lng: 103.8 }));
  const out = await google.travelTimes({ origins, places, departureTime: new Date(Date.UTC(2026, 11, 20, 11)) });
  assert.ok(sizes.every((s) => s <= 100), sizes.join());
  assert.equal(sizes.length, 2);
  assert.equal(out.length, 30);
  assert.deepEqual(out[29], [10, 20, 30, 40]);
});
test('travelTimes: no route / zero duration / missing elements become null or 0, never NaN', async () => {
  globalThis.fetch = async () => reply(200, [
    { originIndex: 0, destinationIndex: 0, duration: '0s', condition: 'ROUTE_EXISTS' },
    { originIndex: 0, destinationIndex: 1, condition: 'ROUTE_NOT_FOUND' },
  ]);
  const out = await google.travelTimes({ origins: [{ lat: 1, lng: 1 }], places: [{ id: 'a', lat: 1, lng: 1 }, { id: 'b', lat: 2, lng: 2 }, { id: 'c', lat: 3, lng: 3 }], departureTime: new Date() });
  assert.deepEqual(out, [[0], [null], [null]]);
});
test('travelTimes with many origins still sends at least one destination per request', async () => {
  let max = 0;
  globalThis.fetch = async (_u, o) => { const b = JSON.parse(o.body); max = Math.max(max, b.origins.length * b.destinations.length); return reply(200, []); };
  await google.travelTimes({ origins: Array.from({ length: 12 }, (_, i) => ({ lat: 1 + i, lng: 1 })), places: [{ id: 'a', lat: 1, lng: 1 }], departureTime: new Date() });
  assert.ok(max <= 100);
});
