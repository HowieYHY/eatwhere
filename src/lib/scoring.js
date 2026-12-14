import { CONFIG } from '../config.js';
import { CUISINE_MATCH, expandCraving } from '../data/dishes.js';
import { LAST_TRAIN_MIN, STATIONS } from '../data/stations.js';
import { haversineKm } from './geo.js';
import { isOpenAt, sgParts } from './hours.js';

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

export function placeText(p) {
  return `${p.name} ${p.primaryType || ''} ${(p.types || []).join(' ')} ${p.address || ''}`.toLowerCase();
}

// 1. Average food cost: priceRange midpoint, else priceLevel, else type estimate, else unknown.
export function estimateCost(p) {
  if (p.priceRange && p.priceRange.min != null && p.priceRange.max != null) {
    return { sgd: (p.priceRange.min + p.priceRange.max) / 2, est: false };
  }
  if (p.priceLevel && CONFIG.priceLevelSgd[p.priceLevel] != null) {
    return { sgd: CONFIG.priceLevelSgd[p.priceLevel], est: true };
  }
  const txt = placeText(p);
  for (const t of CONFIG.typeCostSgd) if (t.re.test(txt)) return { sgd: t.sgd, est: true };
  return { sgd: null, est: true };
}

export function weightedRating(r, v) {
  const { m, C } = CONFIG.rating;
  if (r == null) return null;
  const n = v || 0;
  return (n / (n + m)) * r + (m / (n + m)) * C;
}

export function ratingScore(p) {
  const w = weightedRating(p.rating, p.reviews);
  if (w == null) return 0;
  return clamp((w - CONFIG.rating.lo) / (CONFIG.rating.hi - CONFIG.rating.lo));
}

// Fairness from the longest single trip; small tie-break on total minutes.
export function fairnessScore(times) {
  const ok = times.filter((t) => t != null);
  if (!ok.length) return null;
  const { fullMin, zeroMin, tieBreak } = CONFIG.fairness;
  const maxT = Math.max(...ok);
  const base = clamp((zeroMin - maxT) / (zeroMin - fullMin));
  const total = ok.reduce((a, b) => a + b, 0);
  const tb = 1 - clamp(total / (ok.length * zeroMin));
  return base * (1 - tieBreak) + tb * tieBreak;
}

// 1 if craving and a chosen cuisine both match, 0.5 for one, 0 otherwise.
// If the user gave only one of the two, that one decides (1 or 0). If neither, a neutral 0.5.
export function matchScore(p, prefs, isFav) {
  const txt = placeText(p);
  const cr = expandCraving(prefs.craving);
  const hasCraving = cr.terms.length > 0;
  const hasCuisine = prefs.cuisines && prefs.cuisines.length > 0;
  const cravingHit = hasCraving && (cr.terms.some((t) => txt.includes(t.toLowerCase())) || (p.matchedTerms || []).length > 0);
  const cuisineHit = hasCuisine && prefs.cuisines.some((c) => (CUISINE_MATCH[c] || []).some((k) => txt.includes(k)));
  let m;
  if (hasCraving && hasCuisine) m = (cravingHit ? 0.5 : 0) + (cuisineHit ? 0.5 : 0);
  else if (hasCraving) m = cravingHit ? 1 : 0;
  else if (hasCuisine) m = cuisineHit ? 1 : 0;
  else m = 0.5;
  if (isFav) m += CONFIG.match.favouriteBonus;
  return clamp(m);
}

export function affordabilityScore(cost, cap) {
  if (cost.sgd == null) return 0.5;
  const c = cap || CONFIG.defaultBudgetCap;
  return clamp(1 - cost.sgd / c);
}

export function nearestStationDistKm(p) {
  let bd = Infinity;
  for (const s of STATIONS) bd = Math.min(bd, haversineKm(p, s));
  return bd;
}

// Mall or sheltered MRT access (estimated).
export function isSheltered(p) {
  const txt = placeText(p);
  if ((p.types || []).includes('shopping_mall')) return true;
  if (/#\s?\d|mall|plaza|square|\bcity\b|point|centre|center|hub|wisma|suntec|\bion\b|vivo|jewel/.test(txt)) return true;
  return nearestStationDistKm(p) <= 0.2;
}

const HALAL_RE = /halal|muslim|nasi|malay|padang|biryani|prata|\bmamak\b|murtabak/i;
const VEG_RE = /vegetarian|vegan|veggie|plant|buddhist|zhai/i;

export function dietaryOk(p, prefs) {
  if (prefs.halal && !HALAL_RE.test(placeText(p))) return false;
  if (prefs.vegetarian && !(p.vegetarian === true || VEG_RE.test(placeText(p)))) return false;
  return true;
}

// Hard filters. Returns a reason string or null if the place stays.
export function hardFilter(p, prefs, ctx) {
  const open = isOpenAt(p.hours, prefs.meetAt);
  if (open === false) return 'closed';
  const cost = estimateCost(p);
  if (prefs.budget && cost.sgd != null) {
    const limit = cost.est ? prefs.budget * (1 + CONFIG.estCostTolerance) : prefs.budget;
    if (cost.sgd > limit) return 'budget';
  }
  if (!dietaryOk(p, prefs)) return 'dietary';
  if (ctx.notAgain && ctx.notAgain[p.id]) return 'not-again';
  const cutoff = prefs.meetAt.getTime() - CONFIG.recentWeeks * 7 * 864e5 * 1; // N weeks before the meetup
  if ((ctx.history || []).some((h) => h.id === p.id && h.at >= cutoff)) return 'recent';
  return null;
}

// Heads-up when the meal ends close to the last train for someone's trip home.
export function lastTrainWarning(times, people, prefs) {
  const sg = sgParts(prefs.meetAt);
  const end = sg.hour * 60 + sg.minute + CONFIG.mealDwellMin;
  const out = [];
  people.forEach((person, i) => {
    const t = times[i];
    if (t == null) return;
    const line = (person.station.lines || ['EW'])[0];
    const last = LAST_TRAIN_MIN[line] || 1430;
    const home = end + t;
    if (home >= last - 15) out.push({ person: person.name, slack: last - home });
  });
  return out;
}

// Build the scored list once; re-ranking by weights is `total()` + sort, no API calls.
export function buildResults({ places, travel, people, prefs, ctx }) {
  const out = [];
  const dropped = {};
  for (const p of places) {
    const reason = hardFilter(p, prefs, ctx);
    if (reason) { dropped[reason] = (dropped[reason] || 0) + 1; continue; }
    const times = people.length ? travel.get(p.id) : [];
    if (!times) continue; // not sent to the matrix (pre-filtered out)
    // With nobody's start point given there is no fairness to measure: F is null and the other scores carry the rank.
    const F0 = people.length ? fairnessScore(times) : null;
    if (people.length && F0 == null) { dropped.noroute = (dropped.noroute || 0) + 1; continue; }
    // Someone with no transit route is not "fair": halve the score instead of quietly ignoring them.
    const missing = people.filter((_, i) => times[i] == null).map((x) => x.name);
    const F = F0 == null ? null : missing.length ? F0 * 0.5 : F0;
    const cost = estimateCost(p);
    const isFav = !!(ctx.favourites && ctx.favourites[p.id]);
    const ok = times.filter((t) => t != null);
    const maxT = ok.length ? Math.max(...ok) : 0;
    const who = ok.length ? people[times.indexOf(maxT)] : null;
    out.push({
      place: p, times, maxT, minT: ok.length ? Math.min(...ok) : 0, longestWho: who ? who.name : '',
      cost,
      sub: { F, R: ratingScore(p), M: matchScore(p, prefs, isFav), A: affordabilityScore(cost, prefs.budget) },
      sheltered: prefs.rainy ? isSheltered(p) : false,
      isFav,
      flags: {
        lastTrain: lastTrainWarning(times, people, prefs),
        noRoute: missing,
        groupWarn: prefs.groupSize >= 6 && p.reservable === false,
        goodForGroups: p.goodForGroups === true,
        reservable: p.reservable === true,
        verify: !!(prefs.halal || prefs.vegetarian),
        overBudgetEst: !!(prefs.budget && cost.sgd != null && cost.sgd > prefs.budget),
      },
    });
  }
  return { items: out, dropped };
}

export function total(item, w, prefs) {
  const { F, R, M, A } = item.sub;
  // No fairness score (no start points): drop its weight and rescale the other three to add up to 1 again.
  let s = F == null ? (w.R * R + w.M * M + w.A * A) / (1 - w.F || 1) : w.F * F + w.R * R + w.M * M + w.A * A;
  if (prefs.rainy && item.sheltered) s += CONFIG.rainyBonus;
  return s;
}

export function rankItems(items, w, prefs) {
  return items
    .map((it) => ({ ...it, score: total(it, w, prefs) }))
    .sort((a, b) => b.score - a.score || a.maxT - b.maxT || (b.place.rating || 0) - (a.place.rating || 0));
}

export function normaliseWeights(w) {
  const sum = w.F + w.R + w.M + w.A || 1;
  return { F: w.F / sum, R: w.R / sum, M: w.M / sum, A: w.A / sum };
}

// Cheap pre-score to choose which ~20 candidates go to the transit matrix.
export function prefilter(places, prefs, mid, ctx, limit = CONFIG.candidatesToMatrix) {
  const ranked = places
    .filter((p) => hardFilter(p, prefs, ctx) == null)
    .map((p) => {
      const d = haversineKm(p, mid);
      const fav = ctx.favourites && ctx.favourites[p.id] ? 0.2 : 0;
      const s = ratingScore(p) * 0.4 + matchScore(p, prefs, false) * 0.35 + Math.max(0, 1 - d / 12) * 0.25 + fav;
      return { p, s };
    })
    .sort((a, b) => b.s - a.s);
  return ranked.slice(0, limit).map((x) => x.p);
}

// Format a trip time as a range because origins are station estimates.
export function rangeLabel(min) {
  const r = CONFIG.fairness.rangeMin;
  const lo = Math.max(1, Math.round(min - r / 2));
  return `${lo}–${Math.round(min + r / 2)}`;
}
