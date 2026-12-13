// Local dish dictionary: craving word -> search terms and cuisines.
// Search terms go into the Places text query; cuisines feed the match score.
export const DISHES = [
  { words: ['soupy', 'soup', 'broth', 'warm', 'rainy', 'bkt'], terms: ['bak kut teh', 'laksa', 'ramen', 'fish soup'], cuisines: ['Chinese', 'Japanese', 'Malay'] },
  { words: ['spicy', 'hot', 'fiery'], terms: ['mala', 'sichuan', 'tom yum', 'curry'], cuisines: ['Chinese', 'Thai', 'Indian'] },
  { words: ['mala', 'hotpot', 'steamboat'], terms: ['mala xiang guo', 'steamboat', 'hotpot'], cuisines: ['Chinese'] },
  { words: ['supper', 'late', 'midnight', 'zichar', 'tze char'], terms: ['supper', '24 hours', 'zi char', 'prata'], cuisines: ['Chinese', 'Indian', 'Malay'] },
  { words: ['cheap', 'budget', 'value'], terms: ['hawker centre', 'kopitiam', 'food court'], cuisines: ['Hawker centre'] },
  { words: ['chicken rice', 'hainanese'], terms: ['chicken rice'], cuisines: ['Chinese', 'Hawker centre'] },
  { words: ['bbq', 'grill', 'korean bbq', 'kbbq'], terms: ['korean bbq', 'yakiniku', 'bbq'], cuisines: ['Korean', 'Japanese'] },
  { words: ['korean'], terms: ['korean restaurant', 'korean fried chicken'], cuisines: ['Korean'] },
  { words: ['japanese', 'sushi', 'don', 'izakaya'], terms: ['sushi', 'donburi', 'izakaya'], cuisines: ['Japanese'] },
  { words: ['ramen', 'noodles', 'noodle'], terms: ['ramen', 'noodles', 'bak chor mee'], cuisines: ['Japanese', 'Chinese'] },
  { words: ['thai'], terms: ['thai restaurant', 'tom yum'], cuisines: ['Thai'] },
  { words: ['indian', 'prata', 'biryani', 'curry'], terms: ['indian restaurant', 'prata', 'biryani'], cuisines: ['Indian'] },
  { words: ['malay', 'nasi', 'rendang', 'nasi lemak'], terms: ['nasi lemak', 'nasi padang', 'malay food'], cuisines: ['Malay'] },
  { words: ['western', 'burger', 'steak', 'pasta', 'pizza'], terms: ['burger', 'steak', 'pasta', 'pizza'], cuisines: ['Western'] },
  { words: ['brunch', 'cafe', 'café', 'coffee'], terms: ['brunch cafe', 'cafe'], cuisines: ['Café'] },
  { words: ['seafood', 'crab', 'chilli crab'], terms: ['seafood restaurant', 'chilli crab'], cuisines: ['Chinese'] },
  { words: ['vegetarian', 'vegan', 'plant'], terms: ['vegetarian restaurant'], cuisines: [] },
  { words: ['dim sum', 'dimsum', 'yum cha'], terms: ['dim sum'], cuisines: ['Chinese'] },
  { words: ['dessert', 'sweet', 'ice cream', 'bubble tea'], terms: ['dessert', 'bubble tea'], cuisines: ['Café'] },
];

export const CUISINES = ['Chinese', 'Malay', 'Indian', 'Japanese', 'Korean', 'Thai', 'Western', 'Hawker centre', 'Café'];

// Google primary types / keywords that count as each cuisine.
export const CUISINE_MATCH = {
  Chinese: ['chinese', 'dim sum', 'zi char', 'bak kut teh', 'hokkien', 'cantonese', 'sichuan', 'teochew', 'hainanese'],
  Malay: ['malay', 'nasi', 'padang', 'indonesian', 'rendang'],
  Indian: ['indian', 'prata', 'biryani', 'murugan', 'north indian', 'south indian'],
  Japanese: ['japanese', 'sushi', 'ramen', 'izakaya', 'yakiniku', 'tonkatsu', 'donburi'],
  Korean: ['korean', 'kbbq', 'bibimbap'],
  Thai: ['thai'],
  Western: ['western', 'steak', 'burger', 'pizza', 'italian', 'american', 'french', 'pasta'],
  'Hawker centre': ['hawker', 'food court', 'kopitiam', 'food centre', 'coffee shop'],
  Café: ['cafe', 'café', 'coffee', 'brunch', 'bakery'],
};

export function expandCraving(text) {
  const t = String(text || '').toLowerCase().trim().replace(/\s+/g, ' ');
  if (!t) return { terms: [], cuisines: [], raw: [] };
  const terms = new Set();
  const cuisines = new Set();
  let hit = false;
  for (const d of DISHES) {
    // A craving matches a dish entry by its trigger words ("soupy") or by naming one of its dishes ("bak kut teh").
    const named = d.terms.filter((x) => t.includes(x));
    if (named.length || d.words.some((w) => t.includes(w))) {
      hit = true;
      // Naming a dish searches that dish only; a mood word ("soupy") searches the whole entry.
      (named.length ? named : d.terms).forEach((x) => terms.add(x));
      d.cuisines.forEach((x) => cuisines.add(x));
    }
  }
  const raw = t.split(/[^a-zà-ÿ]+/).filter((w) => w.length > 3 && !STOP.has(w));
  // Unknown craving: search the phrase as typed (short phrases are dish names, not word lists), else its long words.
  if (!hit) {
    const words = t.split(' ');
    if (words.length <= 4) terms.add(t);
    else raw.forEach((w) => terms.add(w));
  }
  return { terms: [...terms], cuisines: [...cuisines], raw };
}
const STOP = new Set(['something', 'with', 'that', 'want', 'wanna', 'some', 'good', 'nice', 'food', 'place', 'eat', 'near', 'and', 'the', 'for']);
