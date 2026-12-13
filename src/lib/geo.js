import { STATIONS } from '../data/stations.js';

export function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function nearestStation(p) {
  let best = null;
  let bd = Infinity;
  for (const s of STATIONS) {
    const d = haversineKm(p, s);
    if (d < bd) { bd = d; best = s; }
  }
  return { station: best, km: bd };
}

export function midpoint(points) {
  const n = points.length || 1;
  return { lat: points.reduce((a, p) => a + p.lat, 0) / n, lng: points.reduce((a, p) => a + p.lng, 0) / n };
}
