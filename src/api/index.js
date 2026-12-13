import { PROXY_URL } from '../config.js';
import { demo } from './demo.js';
import { google, buildQueries } from './google.js';
import { expandCraving } from '../data/dishes.js';
import { CONFIG } from '../config.js';
import { midpoint } from '../lib/geo.js';
import { prefilter, buildResults } from '../lib/scoring.js';

export const provider = PROXY_URL ? google : demo;
export const isDemo = provider === demo;

// One search run: places -> prefilter -> transit matrix. Re-ranking afterwards makes no calls.
export async function runSearch({ people, prefs, ctx, onStatus = () => {} }) {
  const origins = people.map((p) => ({ lat: p.station.lat, lng: p.station.lng }));
  const mid = midpoint(origins);
  const cr = expandCraving(prefs.craving);
  const terms = cr.terms.length ? cr.terms : [];
  const cuisines = [...new Set([...(prefs.cuisines || [])])];
  const queries = buildQueries({ terms, cuisines, hawker: cuisines.includes('Hawker centre') });

  let places = [];
  for (const radiusM of CONFIG.radii) { // radius grows if too few results
    onStatus(radiusM === CONFIG.radii[0] ? 'Finding places near the middle' : 'Too few places, searching wider');
    places = await provider.searchPlaces({ center: mid, radiusM, queries });
    const usable = prefilter(places, prefs, mid, ctx, 999);
    if (usable.length >= CONFIG.minCandidates) break;
  }
  // Favourites within range are always candidates.
  const picks = prefilter(places, prefs, mid, ctx);
  onStatus(`Checking transit for ${picks.length} places`);
  const matrix = picks.length ? await provider.travelTimes({ origins, places: picks, departureTime: prefs.meetAt }) : [];
  const travel = new Map(picks.map((p, i) => [p.id, matrix[i]]));
  const built = buildResults({ places: picks, travel, people, prefs, ctx });
  return { ...built, mid, searched: places.length, demo: isDemo };
}
