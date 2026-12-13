import { AREAS } from '../data/areas.js';
import { findStation, STATION_BY_NAME } from '../data/stations.js';
import { nearestStation } from './geo.js';

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').replace(/\bmrt\b/g, '').trim();

// Synchronous lookup: exact station name, alias table, then a loose "starts with" match. Returns a station or null.
export function lookupStation(text) {
  const k = norm(text);
  if (!k) return null;
  const st = findStation(k);
  if (st) return st;
  // hasOwn: plain objects also have keys like "constructor" that must not count as areas.
  if (Object.hasOwn(AREAS, k)) return STATION_BY_NAME.get(AREAS[k].toLowerCase()) || null;
  const keys = Object.keys(AREAS).filter((a) => a.startsWith(k) && k.length >= 3);
  if (keys.length) return STATION_BY_NAME.get(AREAS[keys[0]].toLowerCase()) || null;
  const loose = [...STATION_BY_NAME.values()].find((s) => s.name.toLowerCase().startsWith(k) && k.length >= 3);
  return loose || null;
}

// Unknown names: geocode the area centre with OneMap (free, no key) and snap to the nearest station.
export async function resolveArea(text, fetchImpl = fetch) {
  const hit = lookupStation(text);
  if (hit) return { station: hit, how: 'lookup' };
  try {
    const url = `https://www.onemap.gov.sg/api/common/elastic/search?searchVal=${encodeURIComponent(text)}&returnGeom=Y&getAddrDetails=N&pageNum=1`;
    const r = await fetchImpl(url);
    const j = await r.json();
    const g = j.results && j.results[0];
    if (g) {
      const { station } = nearestStation({ lat: +g.LATITUDE, lng: +g.LONGITUDE });
      return { station, how: 'geocoded' };
    }
  } catch { /* offline or blocked: fall through */ }
  return { station: null, how: 'unknown' };
}
