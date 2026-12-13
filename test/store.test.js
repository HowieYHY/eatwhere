import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { store, toggleFavourite, toggleNotAgain, logAte } = await import('../src/lib/store.js');

test('favourites, not-again, history round-trip', () => {
  toggleFavourite({ id: 'a', name: 'A' }); assert.ok(store.get().favourites.a);
  toggleFavourite({ id: 'a', name: 'A' }); assert.equal(store.get().favourites.a, undefined);
  toggleNotAgain({ id: 'b', name: 'B' }); assert.ok(store.get().notAgain.b);
  logAte({ id: 'c', name: 'C' }); assert.equal(store.get().history[0].id, 'c');
});
test('history keeps only the latest 200', () => {
  for (let i = 0; i < 230; i++) logAte({ id: 'h' + i, name: 'H' });
  assert.equal(store.get().history.length, 200);
});
test('subscribe returns an unsubscribe that works', () => {
  let n = 0; const off = store.subscribe(() => n++);
  store.set({ lastPeople: [] }); off(); store.set({ lastPeople: [] });
  assert.equal(n, 1);
});
test('import: bad JSON, arrays, wrong types are rejected or sanitised', () => {
  assert.throws(() => store.importJson('not json'));
  assert.throws(() => store.importJson('[1,2]'));
  assert.throws(() => store.importJson('null'));
  store.importJson(JSON.stringify({ groups: 'oops', favourites: [], history: [{ id: 1 }, { id: 'ok', at: 5 }, null], notAgain: { x: { name: 'X' } }, settings: 7 }));
  const s = store.get();
  assert.deepEqual(s.groups, []); assert.deepEqual(s.favourites, {}); assert.deepEqual(s.settings, {});
  assert.deepEqual(s.history.map((h) => h.id), ['ok']); assert.ok(s.notAgain.x);
});
test('export then import gives the same data', () => {
  toggleFavourite({ id: 'f', name: 'F' });
  const out = store.exportJson(); const before = store.get().favourites;
  store.set({ favourites: {} }); store.importJson(out);
  assert.deepEqual(store.get().favourites, before);
});
