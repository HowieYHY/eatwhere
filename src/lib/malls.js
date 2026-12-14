// Mall lookup and "is this place inside that mall?" tests. Coordinates come from src/data/malls.js (built by scripts/make-malls.mjs).
import { MALLS } from '../data/malls.js';
import { haversineKm } from './geo.js';

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9@+ ]/g, ' ').replace(/\s+/g, ' ').trim();
// Short names people actually type. Names of 3 letters or fewer only count after "at", "in" or "@" (see extractMalls).
const ALIASES = {
  jp: 'Jurong Point', plq: 'Paya Lebar Quarter', 'amk hub': 'AMK Hub', vivo: 'VivoCity', jewel: 'Jewel Changi Airport',
  '313': '313@somerset', 'sun plaza': 'Sun Plaza', cp: 'Causeway Point', 'city sq': 'City Square Mall',
  pr: 'Pasir Ris Mall', wp: 'Waterway Point', mbs: 'The Shoppes at Marina Bay Sands', 'marina bay sands': 'The Shoppes at Marina Bay Sands', 'paya lebar quarter': 'PLQ Mall', 'hdb hub': 'HDB Hub Toa Payoh', takashimaya: 'Ngee Ann City', 'ion': 'ION Orchard', 'ion orchard': 'ION Orchard', 'raffles city': 'Raffles City', tp: 'Tiong Bahru Plaza',
};
const BY_KEY = new Map();
MALLS.forEach((m) => BY_KEY.set(norm(m.name), m));
Object.entries(ALIASES).forEach(([k, v]) => { const m = BY_KEY.get(norm(v)); if (m) BY_KEY.set(norm(k), m); });

export const MALL_NAMES = MALLS.map((m) => m.name);

export function findMall(text) {
  const k = norm(text);
  if (!k) return null;
  if (BY_KEY.has(k)) return BY_KEY.get(k);
  if (k.length >= 3) return MALLS.find((m) => norm(m.name).startsWith(k)) || null;
  return null;
}

// Pull mall names out of free text ("ramen at tampines mall") so one box can carry both craving and place.
export function extractMalls(text) {
  let rest = ` ${norm(text)} `;
  const found = [];
  const keys = [...BY_KEY.keys()].sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const re = new RegExp(`\\s((?:at|in|near|@)\\s)?${k.replace(/[+@]/g, '\\$&')}(?=\\s)`);
    const m = re.exec(rest);
    if (!m) continue;
    if ((k.length <= 2 || k === 'ion') && !m[1]) continue; // "jp", "ion": ambiguous unless introduced by at/in/@
    const mall = BY_KEY.get(k);
    if (!found.includes(mall)) found.push(mall);
    rest = rest.replace(re, ' ');
  }
  return { malls: found, rest: rest.trim() };
}

const UNIT = /#\s?[a-z]?\d{1,2}\s?-\s?\d/i;

// Is this Google place inside that mall? A postal code or unit number plus distance; being nearby alone is not enough.
export function inMall(p, mall) {
  const addr = p.address || '';
  const d = haversineKm(p, mall) * 1000;
  if (mall.postal && addr.includes(mall.postal) && d <= 400) return true;
  if (UNIT.test(addr) && d <= 150) return true;
  return addr.toLowerCase().includes(norm(mall.name)) && d <= 400;
}

// Which known mall (if any) a place sits in. Results found by a mall search carry p.mall already.
export function mallOfPlace(p) {
  if (p.mall) return p.mall;
  let best = null; let bd = Infinity;
  for (const m of MALLS) { const d = haversineKm(p, m) * 1000; if (d < bd) { bd = d; best = m; } }
  return best && inMall(p, best) ? best.name : null;
}
