const KEY = 'eatwhere.v1';
const empty = () => ({ groups: [], favourites: {}, history: [], notAgain: {}, settings: {}, lastPeople: [] });

let state = empty();
try { state = { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { state = empty(); }

const subs = new Set();
export const store = {
  get: () => state,
  set(patch) {
    state = { ...state, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
    subs.forEach((f) => f(state));
  },
  // Every subscription returns an unsubscribe.
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  exportJson: () => JSON.stringify(state, null, 2),
  importJson(text) {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Not a backup file');
    const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const arr = (x) => (Array.isArray(x) ? x : []);
    store.set({
      groups: arr(j.groups).filter((g) => g && typeof g.name === 'string' && Array.isArray(g.people)),
      favourites: obj(j.favourites), notAgain: obj(j.notAgain), settings: obj(j.settings),
      history: arr(j.history).filter((h) => h && typeof h.id === 'string' && Number.isFinite(h.at)),
      lastPeople: [],
    });
  },
};

// Favourites / history store place ids and names only; details are re-fetched (Google terms).
export function toggleFavourite(p) {
  const f = { ...state.favourites };
  if (f[p.id]) delete f[p.id]; else f[p.id] = { name: p.name, at: Date.now() };
  store.set({ favourites: f });
}
export function logAte(p) {
  store.set({ history: [{ id: p.id, name: p.name, at: Date.now() }, ...state.history].slice(0, 200) });
}
export function toggleNotAgain(p) {
  const n = { ...state.notAgain };
  if (n[p.id]) delete n[p.id]; else n[p.id] = { name: p.name, at: Date.now() };
  store.set({ notAgain: n });
}
