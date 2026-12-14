import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearch } from '../src/api/index.js';
import { findMall, extractMalls, inMall, mallOfPlace, MALL_NAMES } from '../src/lib/malls.js';
import { MALLS } from '../src/data/malls.js';
import { buildResults, rankItems, total } from '../src/lib/scoring.js';
import { normalisePlace } from '../src/api/google.js';
import { lookupStation } from '../src/lib/resolve.js';
import { simpleHours } from '../src/lib/hours.js';
import { CONFIG } from '../src/config.js';

const NOW = Date.UTC(2026, 11, 13, 4, 0);
const mk = (id, over = {}) => ({ id, name: id, lat: 1.30, lng: 103.85, rating: 4.4, reviews: 900, hours: simpleHours(0, 24), types: [], primaryType: 'restaurant', ...over });
const prefs = (over = {}) => ({ meetAt: new Date(NOW + 7 * 3600e3), craving: '', cuisines: [], budget: null, groupSize: 2, ...over });
const person = (name, area) => ({ name, station: lookupStation(area) });

test('malls: data is sane and lookups work', () => {
  assert.ok(MALLS.length > 80);
  MALLS.forEach((m) => { assert.ok(m.lat > 1.15 && m.lat < 1.48 && m.lng > 103.6 && m.lng < 104.1, m.name); });
  assert.equal(new Set(MALL_NAMES).size, MALL_NAMES.length);
  assert.equal(findMall('jp').name, 'Jurong Point');
  assert.equal(findMall('tampines mal').name, 'Tampines Mall');
  assert.equal(findMall('zzz'), null);
});
test('extractMalls: pulls a mall out of a craving, keeps the rest, ignores ambiguous short names', () => {
  const a = extractMalls('ramen at Tampines Mall');
  assert.deepEqual([a.malls.map((m) => m.name), a.rest], [['Tampines Mall'], 'ramen']);
  assert.equal(extractMalls('bak kut teh at ion').malls[0].name, 'ION Orchard');
  assert.equal(extractMalls('ion fish and chips').malls.length, 0);
  assert.equal(extractMalls('spicy and cheap').malls.length, 0);
});
test('inMall needs a postal code or unit number, not just being close', () => {
  const m = findMall('tampines mall');
  const near = { lat: m.lat + 0.0003, lng: m.lng, address: 'Tampines Central 5, Singapore' };
  assert.equal(inMall(near, m), false);
  assert.equal(inMall({ ...near, address: '4 Tampines Central 5, #02-14, Singapore 529509' }, m), true);
  assert.equal(inMall({ lat: 1.40, lng: 103.9, address: '#02-14 Somewhere 529509' }, m), false);
  assert.equal(mallOfPlace({ ...near, address: '#03-01 Tampines Central 5' }), 'Tampines Mall');
  assert.equal(mallOfPlace({ ...near, address: 'Tampines Central 5' }), null);
});

test('no start points: fairness is null and the other scores still rank', () => {
  const places = [mk('a', { rating: 4.9, reviews: 5000 }), mk('b', { rating: 3.6, reviews: 5000 })];
  const { items } = buildResults({ places, travel: new Map(), people: [], prefs: prefs(), ctx: {} });
  assert.equal(items.length, 2);
  assert.equal(items[0].sub.F, null);
  const w = CONFIG.presets['Fair for everyone'];
  const ranked = rankItems(items, w, prefs());
  assert.equal(ranked[0].place.id, 'a');
  assert.ok(ranked[0].score > 0 && ranked[0].score <= 1.0001, `score ${ranked[0].score}`);
  assert.ok(!Number.isNaN(total(items[0], w, prefs())));
});

function fake(batches, name = 'google') {
  const calls = { search: [], matrix: [] };
  return { calls, provider: {
    name,
    async searchPlaces(a) { calls.search.push(a); return typeof batches === 'function' ? batches(a) : batches; },
    async travelTimes(a) { calls.matrix.push(a); return a.places.map(() => a.origins.map(() => 30)); },
  } };
}

test('createSearch: more() routes the next batch and the list keeps growing until exhausted', async () => {
  const f = fake(Array.from({ length: 45 }, (_, i) => mk('p' + i, { lat: 1.30 + i * 0.0001 })));
  const s = createSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  const first = await s.first();
  assert.equal(first.items.length, CONFIG.candidatesToMatrix);
  const second = await s.more();
  assert.equal(second.items.length, CONFIG.candidatesToMatrix * 2);
  assert.equal(second.exhausted, false);
  const third = await s.more();
  assert.equal(third.items.length, 45);
  assert.equal(third.exhausted, true);
  assert.equal(new Set(third.items.map((i) => i.place.id)).size, 45); // no duplicates across batches
  assert.equal(f.calls.matrix.length, 3);
});

test('createSearch: an empty pool widens the radius on more()', async () => {
  const f = fake((a) => (a.radiusM < 5000 ? Array.from({ length: 14 }, (_, i) => mk('n' + i)) : Array.from({ length: 30 }, (_, i) => mk('w' + i))));
  const s = createSearch({ people: [person('A', 'bedok')], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  await s.first();
  const r = await s.more();
  assert.ok(f.calls.search.some((c) => c.radiusM === 5000));
  assert.ok(r.items.length > 14);
});

test('createSearch: mall mode searches inside the mall, keeps only places inside, and needs no transit call without people', async () => {
  const mall = findMall('tampines mall');
  const inside = (id) => mk(id, { lat: mall.lat + 0.0002, lng: mall.lng, address: `4 Tampines Central 5, #02-${id}, Singapore ${mall.postal}` });
  const outside = mk('out', { lat: mall.lat + 0.003, lng: mall.lng, address: '10 Some Road, Singapore 520000' });
  const f = fake([inside('11'), inside('12'), outside]);
  const s = createSearch({ people: [], malls: [mall], prefs: prefs(), ctx: {}, provider: f.provider, now: NOW });
  const r = await s.first();
  assert.deepEqual(r.items.map((i) => i.place.id).sort(), ['11', '12']);
  assert.equal(r.items[0].place.mall, 'Tampines Mall');
  assert.equal(f.calls.matrix.length, 0);
  assert.equal(f.calls.search[0].where, 'Tampines Mall');
  assert.ok(f.calls.search[0].queries.includes('cafe')); // no craving: looks at everything to eat in the mall
});

test('createSearch: mall + people routes the people to the mall places', async () => {
  const mall = findMall('jem');
  const p = mk('x', { lat: mall.lat, lng: mall.lng, address: `#01-01 JEM ${mall.postal}` });
  const f = fake([p]);
  const r = await createSearch({ people: [person('A', 'bedok'), person('B', 'amk')], malls: [mall], prefs: prefs({ craving: 'ramen' }), ctx: {}, provider: f.provider, now: NOW }).first();
  assert.equal(r.items[0].times.length, 2);
  assert.ok(f.calls.search[0].queries.includes('ramen'));
});

test('normalisePlace keeps a photo name, website, summary and short review snippets', () => {
  const p = normalisePlace({
    id: 'x', displayName: { text: 'Bar' }, location: { latitude: 1.3, longitude: 103.8 }, websiteUri: 'https://bar.example',
    editorialSummary: { text: 'Cosy.' }, photos: [{ name: 'places/x/photos/abc', authorAttributions: [{ displayName: 'Sam' }] }],
    reviews: [{ rating: 5, text: { text: 'Great '.repeat(60) }, authorAttribution: { displayName: 'Jo' }, relativePublishTimeDescription: 'a week ago' }, { rating: 1 }],
  });
  assert.equal(p.photo, 'places/x/photos/abc');
  assert.equal(p.photoBy, 'Sam');
  assert.equal(p.website, 'https://bar.example');
  assert.equal(p.reviewSnippets.length, 1); // the review with no text is dropped
  assert.ok(p.reviewSnippets[0].text.length <= 220);
});
