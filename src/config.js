// All tunable constants live here.
export const APP_NAME = 'Eatwhere';

export const CONFIG = {
  // Fairness: F = 1 at <= fullMin, falling linearly to 0 at >= zeroMin (longest single trip).
  fairness: { fullMin: 15, zeroMin: 60, tieBreak: 0.05, rangeMin: 5 },
  // Weighted rating prior: v/(v+m)*r + m/(v+m)*C, then scaled from lo..hi to 0..1.
  rating: { m: 200, C: 4.1, lo: 3.5, hi: 5.0 },
  match: { favouriteBonus: 0.2 },
  // Used when the budget cap is empty.
  defaultBudgetCap: 40,
  // priceLevel -> rough SGD per person
  priceLevelSgd: { PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 8, PRICE_LEVEL_MODERATE: 20, PRICE_LEVEL_EXPENSIVE: 45, PRICE_LEVEL_VERY_EXPENSIVE: 80 },
  // Estimates by type when Google has no price fields.
  typeCostSgd: [
    { re: /hawker|food.?court|kopitiam|food centre|coffee shop/i, sgd: 6 },
    { re: /cafe|café|coffee|bakery|brunch/i, sgd: 15 },
  ],
  estCostTolerance: 0.2,
  rainyBonus: 0.1,
  recentWeeks: 3,
  mealDwellMin: 90,
  candidatesToMatrix: 20,
  matrixMaxElements: 100,
  cacheMinutes: 60,
  radii: [2500, 5000, 9000],
  minCandidates: 12,
  dessertRadiusM: 500,
  presets: {
    'Cheap & near': { F: 0.35, R: 0.15, M: 0.2, A: 0.3 },
    'Worth the trip': { F: 0.15, R: 0.45, M: 0.25, A: 0.15 },
    'Fair for everyone': { F: 0.45, R: 0.2, M: 0.2, A: 0.15 },
  },
};

// Proxy for Google APIs. Leave empty to run in demo mode with bundled sample places.
export const PROXY_URL = (import.meta.env && import.meta.env.VITE_PROXY_URL) || '';
