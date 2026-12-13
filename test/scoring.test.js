import test from 'node:test';
import assert from 'node:assert/strict';
import { fairnessScore, weightedRating, ratingScore, estimateCost, affordabilityScore, matchScore, normaliseWeights, buildResults, rankItems } from '../src/lib/scoring.js';
import { isOpenAt, simpleHours } from '../src/lib/hours.js';
import { lookupStation } from '../src/lib/resolve.js';
import { CONFIG } from '../src/config.js';
import { expandCraving } from '../src/data/dishes.js';

test('fairness: 1 at <=15 min, 0 at >=60 min, linear between', () => {
  assert.ok(fairnessScore([10, 15]) > 0.95);
  assert.ok(fairnessScore([60, 20]) < 0.1);
  const mid = fairnessScore([37.5, 37.5]);
  assert.ok(mid > 0.4 && mid < 0.6, `mid=${mid}`);
});
test('fairness: worse longest trip scores lower even if total is the same', () => {
  assert.ok(fairnessScore([30, 30]) > fairnessScore([55, 5]));
});
test('weighted rating pulls few-review places toward 4.1', () => {
  assert.ok(Math.abs(weightedRating(5, 2) - 4.109) < 0.01);
  assert.ok(weightedRating(4.5, 5000) > 4.45);
  assert.ok(ratingScore({ rating: 5, reviews: 2 }) < ratingScore({ rating: 4.6, reviews: 3000 }));
});
test('cost: priceRange midpoint, priceLevel est, type est, unknown', () => {
  assert.deepEqual(estimateCost({ priceRange: { min: 10, max: 20 } }), { sgd: 15, est: false });
  assert.deepEqual(estimateCost({ priceLevel: 'PRICE_LEVEL_MODERATE' }), { sgd: 20, est: true });
  assert.equal(estimateCost({ name: 'Maxwell Food Centre hawker' }).sgd, 6);
  assert.equal(estimateCost({ name: 'Mystery' }).sgd, null);
  assert.equal(affordabilityScore({ sgd: null }, 20), 0.5);
  assert.equal(affordabilityScore({ sgd: 10 }, 20), 0.5);
});
test('match: both=1, one=0.5, none=0, favourite bonus capped', () => {
  const prefs = { craving: 'soupy', cuisines: ['Chinese'] };
  assert.equal(matchScore({ name: 'Bak Kut Teh House', types: ['chinese_restaurant'] }, prefs, false), 1);
  assert.equal(matchScore({ name: 'Ramen Bar', types: ['japanese_restaurant'] }, prefs, false), 0.5);
  assert.equal(matchScore({ name: 'Burger Joint', types: [] }, prefs, false), 0);
  assert.equal(matchScore({ name: 'Bak Kut Teh House', types: ['chinese_restaurant'] }, prefs, true), 1);
});
test('opening hours incl. past midnight', () => {
  const p = simpleHours(18, 27); // 18:00 to 03:00
  // Singapore times (UTC+8), written as UTC instants so the test does not depend on the machine's time zone.
  const sat2330 = new Date(Date.UTC(2026, 11, 12, 15, 30)); // Sat 23:30 SGT
  const sun0130 = new Date(Date.UTC(2026, 11, 12, 17, 30)); // Sun 01:30 SGT
  const sun0400 = new Date(Date.UTC(2026, 11, 12, 20, 0));  // Sun 04:00 SGT
  assert.equal(isOpenAt(p, sat2330), true);
  assert.equal(isOpenAt(p, sun0130), true);
  assert.equal(isOpenAt(p, sun0400), false);
  assert.equal(isOpenAt(null, sat2330), null);
});
test('area lookup', () => {
  assert.equal(lookupStation('NUS').name, 'Kent Ridge');
  assert.equal(lookupStation('AMK').name, 'Ang Mo Kio');
  assert.equal(lookupStation('Tampines MRT').name, 'Tampines');
  assert.equal(lookupStation('zzzz'), null);
});
test('presets sum to 1; normaliseWeights', () => {
  for (const w of Object.values(CONFIG.presets)) assert.ok(Math.abs(w.F + w.R + w.M + w.A - 1) < 1e-9);
  const n = normaliseWeights({ F: 1, R: 1, M: 1, A: 1 });
  assert.equal(n.F, 0.25);
});
test('buildResults filters closed + budget, ranks fairer place first under Fair preset', () => {
  const meetAt = new Date(Date.UTC(2026, 11, 14, 11, 0)); // Mon 19:00 SGT
  const people = [{ name: 'A', station: lookupStation('bedok') }, { name: 'B', station: lookupStation('nus') }];
  const mk = (id, over) => ({ id, name: id, lat: 1.3, lng: 103.8, rating: 4.4, reviews: 800, hours: simpleHours(10, 23), types: [], ...over });
  const places = [mk('near-both'), mk('far-for-one'), mk('closed', { hours: simpleHours(10, 12) }), mk('pricey', { priceRange: { min: 90, max: 110 } })];
  const travel = new Map([['near-both', [30, 30]], ['far-for-one', [10, 58]], ['closed', [5, 5]], ['pricey', [5, 5]]]);
  const prefs = { meetAt, craving: '', cuisines: [], budget: 30, groupSize: 2 };
  const { items, dropped } = buildResults({ places, travel, people, prefs, ctx: {} });
  assert.deepEqual(items.map((i) => i.place.id).sort(), ['far-for-one', 'near-both']);
  assert.equal(dropped.closed, 1); assert.equal(dropped.budget, 1);
  const ranked = rankItems(items, CONFIG.presets['Fair for everyone'], prefs);
  assert.equal(ranked[0].place.id, 'near-both');
  assert.equal(ranked[0].longestWho !== '', true);
});

test('craving: a named dish searches that dish, not its odd words', () => {
  const r = expandCraving('bak kut teh');
  assert.ok(r.terms.includes('bak kut teh'));
  assert.ok(!r.terms.includes('teh'));
  assert.ok(expandCraving('laksa').terms.includes('laksa'));
  assert.deepEqual(expandCraving('chilli padi').terms, ['chilli padi']); // unknown short phrase kept whole
  assert.ok(expandCraving('soupy').terms.includes('ramen'));
});
