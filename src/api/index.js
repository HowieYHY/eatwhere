import { PROXY_URL } from '../config.js';
import { demo } from './demo.js';
import { google, buildQueries } from './google.js';
import { expandCraving } from '../data/dishes.js';
import { CONFIG } from '../config.js';
import { midpoint } from '../lib/geo.js';
import { prefilter, buildResults, hardFilter } from '../lib/scoring.js';

export const provider = PROXY_URL ? google : demo;
export const isDemo = provider === demo;

// One search run: places -> prefilter -> transit matrix. Re-ranking afterwards makes no calls.
// `provider` and `now` can be injected so the whole flow is testable without a network.
export async function runSearch({ people, prefs, ctx, onStatus = () => {}, provider: prov = provider, now = Date.now() }) {
  const pts = people.map((p) => ({ lat: p.station.lat, lng: p.station.lng }));
  const mid = midpoint(pts);
  const cr = expandCraving(prefs.craving);
  const cuisines = [...new Set(prefs.cuisines || [])];
  const queries = buildQueries({ terms: cr.terms, cuisines, hawker: cuisines.includes('Hawker centre') });
  // Favourites join the search by name (a favourite outside the search area still isn't forced in).
  const favQ = new Set();
  if (prov.name === 'google') {
    Object.values((ctx && ctx.favourites) || {}).slice(0, 4).forEach((f) => {
      const q = String(f.name || '').replace(/^Sample · /, '').trim();
      if (q && !queries.includes(q)) { queries.push(q); favQ.add(q); }
    });
  }

  let places = [];
  for (const radiusM of CONFIG.radii) { // radius grows if too few results
    onStatus(radiusM === CONFIG.radii[0] ? 'Finding places near the middle' : 'Too few places, searching wider');
    places = await prov.searchPlaces({ center: mid, radiusM, queries });
    if (prefilter(places, prefs, mid, ctx, 999).length >= CONFIG.minCandidates) break;
  }
  // A place found only through a favourite's name is not a craving match.
  places.forEach((p) => { if (p.matchedTerms) p.matchedTerms = p.matchedTerms.filter((t) => !favQ.has(t)); });

  const picks = prefilter(places, prefs, mid, ctx);
  onStatus(`Checking transit for ${picks.length} places`);
  let travel = new Map();
  if (picks.length) {
    // People who start at the same station share one matrix row: fewer elements, fewer calls.
    const keys = [...new Set(pts.map((o) => `${o.lat},${o.lng}`))];
    const origins = keys.map((k) => { const [lat, lng] = k.split(',').map(Number); return { lat, lng }; });
    const col = pts.map((o) => keys.indexOf(`${o.lat},${o.lng}`));
    // Transit routing rejects a departure in the past: use "about now" if the meetup is earlier than that.
    const departureTime = new Date(Math.max(prefs.meetAt.getTime(), now + 120000));
    const matrix = await prov.travelTimes({ origins, places: picks, departureTime });
    travel = new Map(picks.map((p, i) => [p.id, col.map((c) => (matrix[i] ? matrix[i][c] ?? null : null))]));
  }
  const built = buildResults({ places: picks, travel, people, prefs, ctx });
  // Places removed before routing still need to be counted, so an empty result can say why.
  for (const p of places) {
    const why = hardFilter(p, prefs, ctx);
    if (why) built.dropped[why] = (built.dropped[why] || 0) + 1;
  }
  return { ...built, mid, searched: places.length, demo: prov === demo };
}
