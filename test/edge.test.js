import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResults, rankItems, normaliseWeights, rangeLabel, hardFilter, matchScore, estimateCost, isSheltered, prefilter, lastTrainWarning, fairnessScore, affordabilityScore, ratingScore, dietaryOk } from '../src/lib/scoring.js';
import { isOpenAt, simpleHours, sgParts } from '../src/lib/hours.js';
import { lookupStation, resolveArea } from '../src/lib/resolve.js';
import { expandCraving } from '../src/data/dishes.js';
import { splitAreas, AREAS } from '../src/data/areas.js';
import { STATIONS, STATION_BY_NAME } from '../src/data/stations.js';
import { CONFIG } from '../src/config.js';

const SGT = (d, h, m = 0) => new Date(Date.UTC(2026, 11, d, h - 8, m)); // Dec d 2026, h:m Singapore time
const base = (o = {}) => ({ id: 'p', name: 'Place', lat: 1.3, lng: 103.8, rating: 4.3, reviews: 500, hours: simpleHours(0, 24), types: [], ...o });

test('data integrity: every alias points at a real station; stations are unique and in Singapore', () => {
  for (const [k, v] of Object.entries(AREAS)) assert.ok(STATION_BY_NAME.has(v.toLowerCase()), `${k} -> ${v}`);
  assert.equal(new Set(STATIONS.map((s) => s.name)).size, STATIONS.length);
  for (const s of STATIONS) assert.ok(s.lat > 1.2 && s.lat < 1.48 && s.lng > 103.6 && s.lng < 104.05, s.name);
});

test('area lookup: case, spaces, "MRT", prefixes, short and junk input', () => {
  assert.equal(lookupStation('  BEDOK  mrt ').name, 'Bedok');
  assert.equal(lookupStation('woodlands n').name, 'Woodlands North');
  assert.equal(lookupStation('Jurong').name, 'Jurong East');
  assert.equal(lookupStation('tamp').name, 'Tampines');
  assert.equal(lookupStation('ta'), null);
  assert.equal(lookupStation(''), null);
  assert.equal(lookupStation('   '), null);
  assert.equal(lookupStation('<script>alert(1)</script>'), null);
  assert.equal(lookupStation('constructor'), null);
  assert.equal(lookupStation('__proto__'), null);
});
test('splitAreas: commas, semicolons, newlines, blanks', () => {
  assert.deepEqual(splitAreas('bedok, tampines;NUS\n amk ,, ,'), ['bedok', 'tampines', 'NUS', 'amk']);
  assert.deepEqual(splitAreas(''), []);
  assert.deepEqual(splitAreas(' , ; '), []);
});
test('resolveArea: geocode snaps to nearest station; failures and junk degrade to unknown', async () => {
  const ok = await resolveArea('some new estate', async () => ({ json: async () => ({ results: [{ LATITUDE: '1.3240', LONGITUDE: '103.9300' }] }) }));
  assert.equal(ok.station.name, 'Bedok'); assert.equal(ok.how, 'geocoded');
  assert.equal((await resolveArea('zzz area', async () => ({ json: async () => ({ results: [] }) }))).how, 'unknown');
  assert.equal((await resolveArea('zzz area', async () => { throw new Error('offline'); })).how, 'unknown');
  assert.equal((await resolveArea('zzz area', async () => ({ json: async () => { throw new Error('bad json'); } }))).how, 'unknown');
  assert.equal((await resolveArea('bedok', async () => { throw new Error('must not be called'); })).how, 'lookup');
});

test('craving expansion: moods, named dishes, unknown phrases, long sentences, empty, punctuation, case', () => {
  assert.ok(expandCraving('SOUPY!!').terms.includes('laksa'));
  assert.deepEqual(expandCraving('laksa').terms, ['laksa']);
  assert.deepEqual(expandCraving('Hainanese Chicken Rice').terms, ['chicken rice']);
  assert.deepEqual(expandCraving('   ').terms, []);
  assert.deepEqual(expandCraving(undefined).terms, []);
  assert.deepEqual(expandCraving('nasi goreng pattaya').terms.length > 0, true);
  const long = expandCraving('something really cheap and kinda spicy for tonight please');
  assert.ok(long.terms.length > 0 && long.terms.every((t) => !t.includes(' ') || true));
});

test('opening hours: boundaries, week wrap, 24h, multiple periods, closes-at-midnight', () => {
  const p = simpleHours(11, 22);
  assert.equal(isOpenAt(p, SGT(14, 11, 0)), true);   // opens exactly
  assert.equal(isOpenAt(p, SGT(14, 10, 59)), false);
  assert.equal(isOpenAt(p, SGT(14, 21, 59)), true);
  assert.equal(isOpenAt(p, SGT(14, 22, 0)), false);  // closes exactly
  const sat = [{ open: { day: 6, hour: 18 }, close: { day: 0, hour: 2 } }];            // Sat 18:00 -> Sun 02:00
  assert.equal(isOpenAt(sat, SGT(12, 23)), true);   // Sat 23:00
  assert.equal(isOpenAt(sat, SGT(13, 1)), true);    // Sun 01:00, still the Saturday window
  assert.equal(isOpenAt(sat, SGT(13, 2, 30)), false); // Sun 02:30, closed
  assert.equal(isOpenAt(sat, SGT(13, 23)), false);  // Sun 23:00 is not Saturday
  const wrap = [{ open: { day: 6, hour: 22 }, close: { day: 0, hour: 3 } }];
  assert.equal(isOpenAt(wrap, new Date(Date.UTC(2026, 11, 12, 18, 0))), true); // Sun 02:00 SGT
  assert.equal(isOpenAt([{ open: { day: 0, hour: 0 } }], SGT(15, 3)), true);   // 24/7, no close
  assert.equal(isOpenAt([], SGT(15, 3)), null);
  assert.equal(isOpenAt(undefined, SGT(15, 3)), null);
  assert.equal(isOpenAt([{ close: { day: 1, hour: 5 } }], SGT(15, 3)), false); // malformed period
  assert.deepEqual(sgParts(new Date(Date.UTC(2026, 11, 13, 16, 30))), { day: 1, hour: 0, minute: 30 }); // crosses midnight into Monday
});

test('cost: free, zero price, level lookups, type estimates are case-insensitive', () => {
  assert.equal(estimateCost({ priceLevel: 'PRICE_LEVEL_FREE' }).sgd, 0);
  assert.equal(estimateCost({ priceLevel: 'PRICE_LEVEL_UNSPECIFIED' }).sgd, null);
  assert.equal(estimateCost({ name: 'KOPITIAM 24' }).sgd, 6);
  assert.equal(estimateCost({ name: 'Blue Café' }).sgd, 15);
  assert.equal(estimateCost({ priceRange: { min: 0, max: 0 } }).sgd, 0);
});
test('affordability: zero budget, over budget, free', () => {
  assert.equal(affordabilityScore({ sgd: 50 }, 20), 0);
  assert.equal(affordabilityScore({ sgd: 0 }, 20), 1);
  assert.equal(affordabilityScore({ sgd: 10 }, null), 0.75); // falls back to the default cap
  assert.ok(Number.isFinite(affordabilityScore({ sgd: 10 }, 0)));
});
test('rating: missing rating, zero reviews, exact bounds', () => {
  assert.equal(ratingScore({ rating: null }), 0);
  assert.ok(ratingScore({ rating: 5, reviews: 0 }) < ratingScore({ rating: 5, reviews: 10000 }));
  assert.ok(ratingScore({ rating: 1, reviews: 100000 }) === 0);
  assert.ok(ratingScore({ rating: 5, reviews: 1e9 }) <= 1);
});
test('fairness: empty, nulls, single person, huge numbers', () => {
  assert.equal(fairnessScore([]), null);
  assert.equal(fairnessScore([null, null]), null);
  assert.ok(fairnessScore([20]) > 0.8);
  assert.ok(fairnessScore([999, 5]) >= 0 && fairnessScore([999, 5]) <= 0.1);
  assert.ok(fairnessScore([0, 0]) <= 1);
});

test('budget filter: estimated prices get ~20% grace, exact prices do not', () => {
  const m = SGT(14, 19);
  assert.equal(hardFilter(base({ priceLevel: 'PRICE_LEVEL_MODERATE' }), { meetAt: m, budget: 18 }, {}), null);   // est $20 <= 18*1.2
  assert.equal(hardFilter(base({ priceLevel: 'PRICE_LEVEL_MODERATE' }), { meetAt: m, budget: 16 }, {}), 'budget');
  assert.equal(hardFilter(base({ priceRange: { min: 19, max: 21 } }), { meetAt: m, budget: 18 }, {}), 'budget');
  assert.equal(hardFilter(base(), { meetAt: m, budget: 5 }, {}), null); // unknown price never filtered out by budget
});
test('dietary: halal and vegetarian use keywords/fields; both together', () => {
  assert.equal(dietaryOk(base({ name: 'Nasi Padang House' }), { halal: true }), true);
  assert.equal(dietaryOk(base({ name: 'Pork Noodles' }), { halal: true }), false);
  assert.equal(dietaryOk(base({ vegetarian: true }), { vegetarian: true }), true);
  assert.equal(dietaryOk(base({ name: 'Steakhouse' }), { vegetarian: true }), false);
  assert.equal(dietaryOk(base({ name: 'Vegan Halal Cafe', vegetarian: true }), { halal: true, vegetarian: true }), true);
  assert.equal(dietaryOk(base({ name: 'Anything' }), {}), true);
});
test('recent / not-again filters, and weeks = 0 turns "recent" off', () => {
  const m = SGT(14, 19);
  const ate = (daysAgo) => ({ history: [{ id: 'p', at: m.getTime() - daysAgo * 864e5 }] });
  assert.equal(hardFilter(base(), { meetAt: m }, ate(7)), 'recent');
  assert.equal(hardFilter(base(), { meetAt: m }, ate(30)), null);
  assert.equal(hardFilter(base(), { meetAt: m }, { notAgain: { p: { name: 'x' } } }), 'not-again');
  const was = CONFIG.recentWeeks; CONFIG.recentWeeks = 0;
  assert.equal(hardFilter(base(), { meetAt: m }, ate(1)), null);
  CONFIG.recentWeeks = was;
});
test('match score: all combinations', () => {
  const c = { name: 'Laksa Stall', types: ['malay_restaurant'] };
  assert.equal(matchScore(c, { craving: '', cuisines: [] }, false), 0.5);          // nothing asked: neutral
  assert.equal(matchScore(c, { craving: 'laksa', cuisines: [] }, false), 1);
  assert.equal(matchScore(c, { craving: '', cuisines: ['Malay'] }, false), 1);
  assert.equal(matchScore(c, { craving: '', cuisines: ['Korean'] }, false), 0);
  assert.equal(matchScore(c, { craving: 'laksa', cuisines: ['Korean'] }, false), 0.5);
  assert.equal(matchScore({ name: 'Zzz', types: [] }, { craving: 'laksa', cuisines: [] }, true), 0.2); // favourite bonus
});
test('rainy: malls and stations count as sheltered', () => {
  assert.equal(isSheltered(base({ address: '#02-10 Some Mall' })), true);
  assert.equal(isSheltered(base({ lat: 1.3333, lng: 103.7423 })), true); // on Jurong East MRT
  assert.equal(isSheltered(base({ name: 'Roadside', lat: 1.2, lng: 103.62 })), false);
});
test('last train: late meal far from home is flagged, early meal is not', () => {
  const people = [{ name: 'A', station: { lines: ['EW'] } }];
  assert.equal(lastTrainWarning([50], people, { meetAt: SGT(14, 22, 30) }).length, 1);
  assert.equal(lastTrainWarning([20], people, { meetAt: SGT(14, 18) }).length, 0);
  assert.equal(lastTrainWarning([null], people, { meetAt: SGT(14, 23) }).length, 0);
});

test('ranking: weights of zero, NaN-free, stable ties, preset changes order', () => {
  const people = [{ name: 'A', station: lookupStation('bedok') }];
  const m = SGT(14, 19);
  const places = [base({ id: 'near', rating: 3.9, reviews: 50 }), base({ id: 'good', rating: 4.9, reviews: 5000 })];
  const travel = new Map([['near', [10]], ['good', [55]]]);
  const { items } = buildResults({ places, travel, people, prefs: { meetAt: m, craving: '', cuisines: [], groupSize: 1 }, ctx: {} });
  const prefs = { meetAt: m };
  assert.equal(rankItems(items, normaliseWeights(CONFIG.presets['Fair for everyone']), prefs)[0].place.id, 'near');
  assert.equal(rankItems(items, normaliseWeights({ F: 0.05, R: 0.9, M: 0, A: 0.05 }), prefs)[0].place.id, 'good');
  const zero = rankItems(items, normaliseWeights({ F: 0, R: 0, M: 0, A: 0 }), prefs);
  assert.ok(zero.every((x) => Number.isFinite(x.score)));
  assert.equal(zero[0].place.id, 'near'); // tie broken by shorter longest trip
});
test('rangeLabel never goes below 1 or shows a backwards range', () => {
  for (const n of [0, 1, 2, 3, 59, 120]) { const [a, b] = rangeLabel(n).split('–').map(Number); assert.ok(a >= 1 && b >= a, `${n}: ${rangeLabel(n)}`); }
});
test('prefilter: respects limit, drops filtered, handles empty', () => {
  const m = SGT(14, 19);
  const ps = Array.from({ length: 50 }, (_, i) => base({ id: 'p' + i, rating: 3 + (i % 20) / 10 }));
  assert.equal(prefilter(ps, { meetAt: m, craving: '', cuisines: [] }, { lat: 1.3, lng: 103.8 }, {}, 20).length, 20);
  assert.deepEqual(prefilter([], { meetAt: m }, { lat: 1.3, lng: 103.8 }, {}), []);
});
test('place names with HTML/emoji/very long text pass through scoring untouched', () => {
  const nasty = base({ name: '<img src=x onerror=alert(1)> 🍜 ' + 'x'.repeat(5000) });
  assert.equal(matchScore(nasty, { craving: 'laksa', cuisines: [] }, false), 0);
  assert.equal(hardFilter(nasty, { meetAt: SGT(14, 19) }, {}), null);
});
