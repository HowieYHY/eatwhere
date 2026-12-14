// Google provider: every call goes through the proxy (it holds the API key). New APIs only.
import { CONFIG, PROXY_URL } from '../config.js';
import { CUISINE_MATCH } from '../data/dishes.js';

const SEARCH_MASK = 'places.id,places.displayName,places.location,places.formattedAddress,places.rating,places.userRatingCount,places.priceLevel,places.priceRange,places.primaryType,places.types,places.regularOpeningHours,places.goodForGroups,places.reservable,places.servesVegetarianFood,places.googleMapsUri,places.photos,places.reviews,places.websiteUri,places.editorialSummary,nextPageToken';
const MATRIX_MASK = 'originIndex,destinationIndex,duration,status,condition';

const cacheKey = (k) => `eatwhere.cache.${k}`;
function cached(k) {
  try {
    const j = JSON.parse(sessionStorage.getItem(cacheKey(k)) || 'null');
    if (j && Date.now() - j.at < CONFIG.cacheMinutes * 60000) return j.v;
  } catch { /* ignore */ }
  return null;
}
function remember(k, v) {
  try { sessionStorage.setItem(cacheKey(k), JSON.stringify({ at: Date.now(), v })); } catch { /* quota */ }
}

async function post(path, body, mask, key) {
  const hit = key && cached(key);
  if (hit) return hit;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`${PROXY_URL}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-fieldmask': mask },
        body: JSON.stringify(body),
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`Google busy (${r.status})`);
      if (!r.ok) {
        const t = await r.text();
        const e = new Error(`Request failed (${r.status}): ${t.slice(0, 160)}`);
        e.fatal = true;
        throw e;
      }
      const j = await r.json();
      if (key) remember(key, j);
      return j;
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      await new Promise((res) => setTimeout(res, 400 * 2 ** attempt)); // backoff on transient errors
    }
  }
  throw lastErr;
}

function money(m) { return m && m.units != null ? Number(m.units) + (m.nanos || 0) / 1e9 : null; }

export function normalisePlace(g, term) {
  const range = g.priceRange ? { min: money(g.priceRange.startPrice), max: money(g.priceRange.endPrice ?? g.priceRange.startPrice) } : null;
  return {
    id: g.id, name: g.displayName ? g.displayName.text : '', address: g.formattedAddress || '',
    lat: g.location.latitude, lng: g.location.longitude, rating: g.rating ?? null, reviews: g.userRatingCount ?? 0,
    priceLevel: g.priceLevel || null, priceRange: range && range.min != null ? range : null,
    primaryType: g.primaryType || '', types: g.types || [], hours: g.regularOpeningHours ? g.regularOpeningHours.periods : null,
    goodForGroups: g.goodForGroups, reservable: g.reservable, vegetarian: g.servesVegetarianFood,
    mapsUri: g.googleMapsUri, matchedTerms: term ? [term] : [],
    photo: g.photos && g.photos[0] ? g.photos[0].name : null,
    photoBy: g.photos && g.photos[0] && g.photos[0].authorAttributions && g.photos[0].authorAttributions[0] ? g.photos[0].authorAttributions[0].displayName : '', website: g.websiteUri || null,
    summary: g.editorialSummary ? g.editorialSummary.text : '',
    // Google returns at most 5 reviews per place; keep three short ones.
    reviewSnippets: (g.reviews || []).slice(0, 3).map((r) => ({
      who: r.authorAttribution ? r.authorAttribution.displayName : '', stars: r.rating, when: r.relativePublishTimeDescription || '',
      text: String((r.text && r.text.text) || (r.originalText && r.originalText.text) || '').slice(0, 220),
    })).filter((r) => r.text),
  };
}

export function buildQueries({ terms, cuisines, hawker }) {
  const q = [];
  terms.slice(0, 3).forEach((t) => q.push(t));
  cuisines.filter((c) => c !== 'Hawker centre').slice(0, 3).forEach((c) => q.push(`${c} restaurant`));
  if (hawker) q.push('hawker centre food court');
  if (!q.length) q.push('restaurant');
  return [...new Set(q)];
}

export const google = {
  name: 'google',
  // `where` is "Singapore" for an area search or a mall's name to look inside that mall; `pages` follows Google's next-page token.
  async searchPlaces({ center, radiusM, queries, where = 'Singapore', pages = 1 }) {
    const all = new Map();
    await Promise.all(queries.map(async (q) => {
      let token = null;
      for (let pg = 0; pg < pages; pg++) {
        const body = {
          textQuery: where === 'Singapore' ? `${q} in Singapore` : `${q} at ${where}, Singapore`, languageCode: 'en', regionCode: 'SG', pageSize: 20,
          locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: radiusM } },
        };
        if (token) body.pageToken = token;
        const j = await post('/places:searchText', body, SEARCH_MASK, `s:${q}:${where}:${pg}:${center.lat.toFixed(3)},${center.lng.toFixed(3)}:${radiusM}`);
        (j.places || []).filter((g) => g && g.id && g.location).forEach((g) => {
          const p = normalisePlace(g, q);
          const prev = all.get(p.id);
          if (prev) prev.matchedTerms = [...new Set([...prev.matchedTerms, q])];
          else all.set(p.id, p);
        });
        token = j.nextPageToken;
        if (!token) break;
      }
    }));
    return [...all.values()];
  },
  // A small thumbnail for a place's first Google photo. Fetched only when a card is on screen.
  async photoUri(name, w = 240) {
    const j = await post('/photo', { name, w }, 'photoUri', `p:${name}:${w}`);
    return j.photoUri || null;
  },
  async travelTimes({ origins, places, departureTime }) {
    // At most 100 elements per transit request: batch destinations.
    const per = Math.max(1, Math.floor(CONFIG.matrixMaxElements / origins.length));
    const out = places.map(() => origins.map(() => null));
    for (let i = 0; i < places.length; i += per) {
      const chunk = places.slice(i, i + per);
      const body = {
        origins: origins.map((o) => ({ waypoint: { location: { latLng: { latitude: o.lat, longitude: o.lng } } } })),
        destinations: chunk.map((p) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } })),
        travelMode: 'TRANSIT', departureTime: departureTime.toISOString(),
      };
      const key = `m:${origins.map((o) => `${o.lat},${o.lng}`).join('|')}>${chunk.map((p) => p.id).join(',')}@${departureTime.toISOString().slice(0, 13)}`;
      const j = await post('/distanceMatrix/v2:computeRouteMatrix', body, MATRIX_MASK, key);
      const rows = Array.isArray(j) ? j : j.elements || [];
      rows.forEach((el) => {
        if (el.condition === 'ROUTE_EXISTS' && el.duration) {
          out[i + el.destinationIndex][el.originIndex] = Math.round(parseFloat(el.duration) / 60);
        }
      });
    }
    return out;
  },
  async dessertNear({ place }) {
    const body = {
      textQuery: 'dessert bubble tea cafe', languageCode: 'en', regionCode: 'SG', pageSize: 10,
      locationBias: { circle: { center: { latitude: place.lat, longitude: place.lng }, radius: CONFIG.dessertRadiusM } },
    };
    const j = await post('/places:searchText', body, SEARCH_MASK, `d:${place.id}`);
    return (j.places || []).filter((g) => g && g.id && g.location).map((g) => normalisePlace(g)).filter((p) => p.id !== place.id)
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  },
  note: '',
};
export { CUISINE_MATCH };
