import test from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../src/api/index.js';
import { lookupStation } from '../src/lib/resolve.js';
import { simpleHours } from '../src/lib/hours.js';

const NOW = Date.UTC(2026, 11, 13, 4, 0); // Sun 12:00 SGT
const mk = (id, over = {}) => ({ id, name: id, lat: 1.30, lng: 103.85, rating: 4.4, reviews: 900, hours: simpleHours(0, 24), types: [], primaryType: 'restaurant', ...over });
const person = (name, area) => ({ name, station: lookupStation(area) });
const prefs = (over = {}) => ({ meetAt: new Date(NOW + 7 * 3600e3), craving: '', cuisines: [], budget: null, groupSize: 2, ...over });

function fake({ places = [], minutes = 30, name = 'google', byRadius } = {}) {
  const calls = { search: [], matrix: [] };
  return {
    calls,
    provider: {
      name,
      async searchPlaces(a) { calls.search.push(a); return byRadius ? byRadius(a.radiusM) : places; },
      async travelTimes(a) { calls.matrix.push(a); return a.places.map(() => a.origins.map(() => (typeof minutes === 'function' ? minutes() : minutes))); },
    },
  };
}

test('same-station people share one matrix origin, results still per person', async () => {
  const f = fake({ places: Array.from({ length: 15 }, (_, i) => mk('p' + i)) });
  const people = [person('A', 'bedok'), person('B', 'bedok'), person('C', 'amk')];
  const r = await runSearch({ people, prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.equal(f.calls.matrix[0].origins.length, 2);
  assert.equal(r.items[0].times.length, 3);
  assert.equal(r.items[0].times[0], r.items[0].times[1]);
});

test('a meetup time in the past is sent to transit as "about now"', async () => {
  const f = fake({ places: [mk('a')] });
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs({ meetAt: new Date(NOW - 86400e3) }), ctx: {}, provider: f.provider, now: NOW });
  assert.ok(f.calls.matrix[0].departureTime.getTime() >= NOW);
  assert.ok(f.calls.matrix[0].departureTime.getTime() <= NOW + 5 * 60e3);
});

test('a future meetup keeps its own departure time', async () => {
  const f = fake({ places: [mk('a')] });
  const meetAt = new Date(NOW + 3 * 86400e3);
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs({ meetAt }), ctx: {}, provider: f.provider, now: NOW });
  assert.equal(f.calls.matrix[0].departureTime.getTime(), meetAt.getTime());
});

test('too few places widens the radius, stops once enough', async () => {
  const f = fake({ byRadius: (r) => (r < 5000 ? [mk('x')] : Array.from({ length: 15 }, (_, i) => mk('q' + i))) });
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.deepEqual(f.calls.search.map((c) => c.radiusM), [2500, 5000]);
});

test('no places: empty result, and no transit call is made', async () => {
  const f = fake({ places: [] });
  const r = await runSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.equal(r.items.length, 0);
  assert.equal(f.calls.matrix.length, 0);
  assert.equal(f.calls.search.length, 3); // tried all three radii
});

test('at most ~20 candidates go to the matrix', async () => {
  const f = fake({ places: Array.from({ length: 60 }, (_, i) => mk('p' + i)) });
  await runSearch({ people: [person('A', 'bedok'), person('B', 'nus')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.equal(f.calls.matrix[0].places.length, 20);
});

test('craving "bak kut teh" queries that dish, not "teh"', async () => {
  const f = fake({ places: [mk('a')] });
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs({ craving: 'bak kut teh' }), ctx: {}, provider: f.provider, now: NOW });
  const q = f.calls.search[0].queries;
  assert.ok(q.includes('bak kut teh'));
  assert.ok(!q.includes('teh'));
  assert.ok(!q.includes('ramen'));
});

test('favourites are added as name queries (google only) and do not count as craving matches', async () => {
  const f = fake({ places: [mk('a', { matchedTerms: ['Leong Kee'] })] });
  const ctx = { favourites: { a: { name: 'Leong Kee' } } };
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs({ craving: 'laksa' }), ctx, provider: f.provider, now: NOW });
  assert.ok(f.calls.search[0].queries.includes('Leong Kee'));
  const f2 = fake({ places: [mk('a')], name: 'demo' });
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx, provider: f2.provider, now: NOW });
  assert.ok(!f2.calls.search[0].queries.includes('Leong Kee'));
});

test('someone with no transit route halves fairness and is flagged, never silently ignored', async () => {
  let k = 0;
  const f = fake({ places: [mk('a')], minutes: () => (k++ % 2 === 0 ? 20 : null) });
  const r = await runSearch({ people: [person('A', 'bedok'), person('B', 'nus')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.deepEqual(r.items[0].flags.noRoute, ['B']);
  assert.ok(r.items[0].sub.F < 0.6);
});

test('nobody has a route: place is dropped with a reason', async () => {
  const f = fake({ places: [mk('a')], minutes: () => null });
  const r = await runSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  assert.equal(r.items.length, 0);
  assert.equal(r.dropped.noroute, 1);
});

test('provider errors propagate (UI turns them into a friendly message)', async () => {
  const provider = { name: 'google', async searchPlaces() { throw new Error('Request failed (403): nope'); }, async travelTimes() { return []; } };
  await assert.rejects(runSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider, now: NOW }), /403/);
});

test('hard filters apply before transit: closed and recently eaten places are never sent to the matrix', async () => {
  const closed = mk('closed', { hours: simpleHours(1, 2) });
  const f = fake({ places: [mk('open'), closed, mk('ate')] });
  const meetAt = new Date(NOW + 7 * 3600e3);
  const ctx = { history: [{ id: 'ate', at: meetAt.getTime() - 86400e3 }], notAgain: {} };
  await runSearch({ people: [person('A', 'bedok')], prefs: prefs({ meetAt }), ctx, provider: f.provider, now: NOW });
  assert.deepEqual(f.calls.matrix[0].places.map((p) => p.id), ['open']);
});
