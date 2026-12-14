// Demo provider: bundled SAMPLE places so the app runs end to end with no Google key.
// Names, ratings and prices here are made up on purpose and always labelled "Sample".
import { haversineKm } from '../lib/geo.js';
import { simpleHours } from '../lib/hours.js';
import { CONFIG } from '../config.js';

const S = (id, name, lat, lng, type, rating, reviews, cost, extra = {}) => ({
  id: `demo-${id}`, name: `Sample · ${name}`, address: extra.address || '', lat, lng, rating, reviews,
  priceRange: cost ? { min: cost - 2, max: cost + 2 } : null, primaryType: type, types: [type, ...(extra.types || [])],
  hours: extra.hours || simpleHours(10, 22), goodForGroups: extra.groups ?? true, reservable: extra.res ?? false,
  vegetarian: extra.veg, mapsUri: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, demo: true,
});

const PLACES = [
  S(1, 'Bak Kut Teh House', 1.3236, 103.9302, 'chinese_restaurant', 4.4, 2100, 12, { types: ['bak kut teh'] }),
  S(2, 'Tampines Laksa Stall', 1.3547, 103.9439, 'malay_restaurant', 4.3, 950, 6, { types: ['laksa', 'hawker'], hours: simpleHours(7, 15) }),
  S(3, 'Ramen Corner', 1.3011, 103.8554, 'japanese_restaurant', 4.5, 3400, 18, { types: ['ramen'] }),
  S(4, 'Mala Hotpot Bugis', 1.3003, 103.8563, 'chinese_restaurant', 4.2, 1800, 22, { types: ['mala', 'hotpot'], hours: simpleHours(11, 27) }),
  S(5, 'Newton Hawker Centre', 1.3128, 103.8394, 'hawker_centre', 4.1, 12000, 8, { types: ['hawker centre', 'food court'], hours: simpleHours(16, 27), address: 'Newton Circus' }),
  S(6, 'Maxwell Chicken Rice', 1.2806, 103.8449, 'chinese_restaurant', 4.3, 7600, 5, { types: ['chicken rice', 'hawker'] }),
  S(7, 'Orchard Sushi Bar', 1.3045, 103.8318, 'japanese_restaurant', 4.6, 2200, 45, { types: ['sushi'], address: '#03-12 Orchard Mall' }),
  S(8, 'Jurong East Thai Kitchen', 1.3330, 103.7430, 'thai_restaurant', 4.2, 1300, 16, { types: ['tom yum'], address: '#02-30 Mall' }),
  S(9, 'Paya Lebar Prata Place', 1.3182, 103.8930, 'indian_restaurant', 4.4, 4200, 7, { types: ['prata', 'curry', '24 hours'], hours: simpleHours(0, 24) }),
  S(10, 'Korean BBQ Tanjong Pagar', 1.2770, 103.8463, 'korean_restaurant', 4.3, 2900, 35, { types: ['korean bbq'] }),
  S(11, 'Toa Payoh Soup House', 1.3330, 103.8470, 'chinese_restaurant', 4.2, 1100, 9, { types: ['fish soup'] }),
  S(12, 'Bishan Zi Char', 1.3513, 103.8488, 'chinese_restaurant', 4.1, 3000, 14, { types: ['zi char', 'supper'], hours: simpleHours(16, 27) }),
  S(13, 'Clementi Nasi Padang', 1.3150, 103.7650, 'indonesian_restaurant', 4.0, 1500, 9, { types: ['nasi padang', 'malay'] }),
  S(14, 'Katong Laksa & Rojak', 1.3040, 103.8940, 'malay_restaurant', 4.3, 2400, 8, { types: ['laksa'] }),
  S(15, 'Serangoon Burger Lab', 1.3500, 103.8730, 'american_restaurant', 4.4, 1900, 20, { types: ['burger', 'western'] }),
  S(16, 'Holland V Brunch Cafe', 1.3120, 103.7960, 'cafe', 4.5, 2600, 24, { types: ['brunch', 'coffee'], hours: simpleHours(8, 18) }),
  S(17, 'Chinatown Dim Sum', 1.2848, 103.8442, 'chinese_restaurant', 4.2, 3300, 20, { types: ['dim sum'], hours: simpleHours(7, 15) }),
  S(18, 'Dhoby Ghaut Curry House', 1.2995, 103.8450, 'indian_restaurant', 4.1, 1200, 13, { types: ['curry', 'biryani'] }),
  S(19, 'Little India Biryani', 1.3070, 103.8496, 'indian_restaurant', 4.5, 5100, 12, { types: ['biryani', 'prata'] }),
  S(20, 'Woodlands Seafood', 1.4372, 103.7870, 'seafood_restaurant', 4.0, 800, 28, { types: ['chilli crab', 'seafood'] }),
  S(21, 'Sengkang Ramen House', 1.3918, 103.8952, 'japanese_restaurant', 4.3, 1400, 16, { types: ['ramen'], address: '#B1-10 Mall' }),
  S(22, 'Punggol Hawker Corner', 1.4055, 103.9020, 'hawker_centre', 4.0, 2500, 6, { types: ['hawker centre', 'kopitiam'] }),
  S(23, 'Buona Vista Western Grill', 1.3072, 103.7893, 'american_restaurant', 4.0, 900, 25, { types: ['steak', 'western'] }),
  S(24, 'Kent Ridge Mala', 1.2937, 103.7849, 'chinese_restaurant', 4.2, 1600, 11, { types: ['mala xiang guo'] }),
  S(25, 'Pasir Ris Seafood Kopitiam', 1.3733, 103.9490, 'chinese_restaurant', 3.9, 700, 18, { types: ['zi char', 'kopitiam'] }),
  S(26, 'Lavender Supper Club', 1.3075, 103.8631, 'chinese_restaurant', 4.2, 2000, 12, { types: ['supper', 'zi char', '24 hours'], hours: simpleHours(0, 24) }),
  S(27, 'Somerset Izakaya', 1.3004, 103.8393, 'japanese_restaurant', 4.4, 1700, 38, { types: ['izakaya', 'sushi'], hours: simpleHours(17, 26), address: '#04-02 Plaza' }),
  S(28, 'Vegetarian Garden Novena', 1.3206, 103.8440, 'vegetarian_restaurant', 4.3, 1000, 14, { types: ['vegetarian', 'vegan'], veg: true }),
  S(29, 'City Hall Thai Garden', 1.2935, 103.8523, 'thai_restaurant', 4.1, 1500, 21, { types: ['thai'], address: '#02-14 City Square' }),
  S(30, 'Yishun Kopitiam Breakfast', 1.4296, 103.8352, 'hawker_centre', 3.9, 600, 5, { types: ['kopitiam'], hours: simpleHours(6, 15) }),
];

const DESSERT = [
  S(101, 'Bubble Tea Stop', 0, 0, 'cafe', 4.2, 800, 6, { types: ['bubble tea', 'dessert'], hours: simpleHours(11, 23) }),
  S(102, 'Ice Kachang Corner', 0, 0, 'dessert_shop', 4.4, 1400, 5, { types: ['dessert'], hours: simpleHours(11, 23) }),
  S(103, 'Gelato & Waffles', 0, 0, 'cafe', 4.1, 500, 9, { types: ['dessert', 'ice cream'], hours: simpleHours(12, 24) }),
];

// Sample places "inside" any mall, so mall search can be tried without a key. Fixed offsets, so results are stable.
const MALL_SAMPLES = [
  ['Ramen Stall', 'japanese_restaurant', 4.4, 1800, 16, ['ramen']], ['Chicken Rice Counter', 'chinese_restaurant', 4.2, 2600, 6, ['chicken rice', 'food court']],
  ['Mala Pot', 'chinese_restaurant', 4.1, 1200, 14, ['mala', 'hotpot']], ['Brunch Cafe', 'cafe', 4.5, 900, 18, ['brunch', 'coffee']],
  ['Sushi Belt', 'japanese_restaurant', 4.3, 2200, 22, ['sushi']], ['Korean Fried Chicken', 'korean_restaurant', 4.0, 700, 15, ['korean', 'fried chicken']],
  ['Dim Sum House', 'chinese_restaurant', 4.2, 1500, 20, ['dim sum']], ['Thai Kitchen', 'thai_restaurant', 4.1, 800, 13, ['tom yum', 'thai']],
  ['Bubble Tea Corner', 'cafe', 4.2, 3000, 6, ['bubble tea', 'dessert']], ['Burger Joint', 'american_restaurant', 4.3, 1900, 17, ['burger']],
  ['Curry Place', 'indian_restaurant', 4.0, 600, 11, ['curry', 'prata']], ['Food Court', 'food_court', 3.9, 5200, 7, ['food court', 'hawker']],
];
function mallSamples(mall) {
  return MALL_SAMPLES.map(([n, t, r, v, c, ty], i) => {
    const a = (i / MALL_SAMPLES.length) * Math.PI * 2;
    return S(`m${mall.name.replace(/\W/g, '')}${i}`, `${n}`, mall.lat + Math.sin(a) * 0.0004, mall.lng + Math.cos(a) * 0.0004, t, r, v, c,
      { types: ty, address: `#0${1 + (i % 4)}-${10 + i * 3} ${mall.name}, Singapore ${mall.postal || ''}`.trim() });
  });
}

function transitMin(a, b) {
  // Rough transit estimate: walk/wait 9 min + ~2.6 min per km straight-line. Capped.
  return Math.min(95, Math.round(9 + haversineKm(a, b) * 2.6));
}

export const demo = {
  name: 'demo',
  async searchPlaces({ center, radiusM, mall }) {
    if (mall) return mallSamples(mall);
    const r = Math.max(radiusM / 1000, 4);
    return PLACES.filter((p) => haversineKm(p, center) <= r + 6);
  },
  async travelTimes({ origins, places }) {
    return places.map((p) => origins.map((o) => transitMin(o, p)));
  },
  async dessertNear({ place }) {
    // Place a few sample dessert spots ~200-400 m around the pick.
    const off = [[0.0020, 0.0015], [-0.0018, 0.0022], [0.0012, -0.0030]];
    return DESSERT.map((d, i) => ({ ...d, lat: place.lat + off[i][0], lng: place.lng + off[i][1] }))
      .sort((a, b) => b.rating - a.rating);
  },
  note: 'Demo mode: sample places and estimated travel times. Add a proxy URL for real Google data.',
};
export { CONFIG };
