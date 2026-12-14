import { PROXY_URL, CONFIG } from '../config.js';
import { demo } from './demo.js';
import { google, buildQueries } from './google.js';
import { expandCraving } from '../data/dishes.js';
import { midpoint, haversineKm } from '../lib/geo.js';
import { inMall } from '../lib/malls.js';
import { prefilter, buildResults, hardFilter } from '../lib/scoring.js';

export const provider = PROXY_URL ? google : demo;
export const isDemo = provider === demo;

// What to look for inside a mall when the user gave no craving.
const MALL_GENERIC = ['restaurant', 'cafe', 'food court', 'dessert'];

// One search over time. first() finds places and routes the best batch; more() routes the next batch (widening the search
// when the pool runs dry), so the list can keep going down from best to least favourable. Re-ranking makes no calls.
// `provider` and `now` can be injected so the whole flow is testable without a network.
export function createSearch({ people, malls = [], prefs, ctx, onStatus = () => {}, provider: prov = provider, now = Date.now() }) {
  const pts = people.map((p) => ({ lat: p.station.lat, lng: p.station.lng }));
  const inMallMode = malls.length > 0;
  const mid = inMallMode ? { lat: malls[0].lat, lng: malls[0].lng } : midpoint(pts);
  const cr = expandCraving(prefs.craving);
  const cuisines = [...new Set(prefs.cuisines || [])];
  const queries = buildQueries({ terms: cr.terms, cuisines, hawker: cuisines.includes('Hawker centre') });
  const generic = !cr.terms.length && !cuisines.length;
  // Favourites join an area search by name (a favourite outside the search area still isn't forced in).
  const favQ = new Set();
  if (prov.name === 'google' && !inMallMode) {
    Object.values((ctx && ctx.favourites) || {}).slice(0, 4).forEach((f) => {
      const q = String(f.name || '').replace(/^Sample · /, '').trim();
      if (q && !queries.includes(q)) { queries.push(q); favQ.add(q); }
    });
  }

  const seen = new Map(); // every place found so far
  let queue = []; // eligible places not yet routed, best pre-score first
  const items = [];
  const dropped = {};
  let level = -1; // index of the last search level used
  let exhausted = false;
  const levels = inMallMode ? 1 : CONFIG.radii.length;

  const ingest = (found) => {
    const fresh = found.filter((p) => !seen.has(p.id));
    fresh.forEach((p) => {
      seen.set(p.id, p);
      if (p.matchedTerms) p.matchedTerms = p.matchedTerms.filter((t) => !favQ.has(t)); // a favourite found by name is not a craving match
      const why = hardFilter(p, prefs, ctx);
      if (why) dropped[why] = (dropped[why] || 0) + 1;
    });
    const pool = [...queue, ...fresh];
    queue = prefilter(pool, prefs, mid, ctx, 1e6);
  };

  async function discover() {
    level += 1;
    if (level >= levels) { exhausted = true; return 0; }
    const before = seen.size;
    if (inMallMode) {
      onStatus(malls.length > 1 ? `Looking inside ${malls.length} malls` : `Looking inside ${malls[0].name}`);
      for (const mall of malls) {
        const found = await prov.searchPlaces({ center: mall, radiusM: 350, queries: generic ? MALL_GENERIC : [...queries, 'restaurant'], where: mall.name, pages: generic ? 3 : 1, mall });
        const inside = found.filter((p) => (prov.name === 'demo' ? true : inMall(p, mall)));
        inside.forEach((p) => { p.mall = mall.name; });
        ingest(inside);
      }
    } else {
      onStatus(level === 0 ? 'Finding places near the middle' : 'Searching wider for more');
      ingest(await prov.searchPlaces({ center: mid, radiusM: CONFIG.radii[level], queries }));
    }
    return seen.size - before;
  }

  async function route() {
    const batch = queue.slice(0, CONFIG.candidatesToMatrix);
    queue = queue.slice(batch.length);
    if (!batch.length) return 0;
    let travel = new Map();
    if (pts.length) {
      onStatus(`Checking transit for ${batch.length} places`);
      // People who start at the same station share one matrix row: fewer elements, fewer calls.
      const keys = [...new Set(pts.map((o) => `${o.lat},${o.lng}`))];
      const origins = keys.map((k) => { const [lat, lng] = k.split(',').map(Number); return { lat, lng }; });
      const col = pts.map((o) => keys.indexOf(`${o.lat},${o.lng}`));
      // Transit routing rejects a departure in the past: use "about now" if the meetup is earlier than that.
      const departureTime = new Date(Math.max(prefs.meetAt.getTime(), now + 120000));
      const matrix = await prov.travelTimes({ origins, places: batch, departureTime });
      travel = new Map(batch.map((p, i) => [p.id, col.map((c) => (matrix[i] ? matrix[i][c] ?? null : null))]));
    }
    const built = buildResults({ places: batch, travel, people, prefs, ctx });
    for (const [k, v] of Object.entries(built.dropped)) dropped[k] = (dropped[k] || 0) + v;
    items.push(...built.items);
    return built.items.length;
  }

  const snapshot = () => ({ items: [...items], dropped: { ...dropped }, mid, searched: seen.size, demo: prov === demo, exhausted: exhausted && !queue.length, malls });

  return {
    async first() {
      await discover();
      // Area search: too few places widens the radius, stops once enough.
      while (!inMallMode && queue.length < CONFIG.minCandidates && level + 1 < levels) await discover();
      await route();
      return snapshot();
    },
    // Route the next batch; widen the search first if fewer than a batch are waiting. Returns how many new places were added.
    async more() {
      while (queue.length < CONFIG.candidatesToMatrix && level + 1 < levels && !exhausted) await discover();
      const added = await route();
      if (!queue.length && level + 1 >= levels) exhausted = true;
      return { ...snapshot(), added };
    },
  };
}

// One-shot search (first page only), kept for callers and tests that don't scroll.
export async function runSearch(args) {
  const { malls, ...rest } = args;
  return createSearch({ ...rest, malls }).first();
}

export { haversineKm };
