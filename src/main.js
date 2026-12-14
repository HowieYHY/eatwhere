import './style.css';
import { APP_NAME, CONFIG } from './config.js';
import { CUISINES } from './data/dishes.js';
import { STATIONS } from './data/stations.js';
import { splitAreas } from './data/areas.js';
import { lookupStation, resolveArea } from './lib/resolve.js';
import { store, toggleFavourite, logAte, toggleNotAgain } from './lib/store.js';
import { rankItems, normaliseWeights, rangeLabel } from './lib/scoring.js';
import { createSearch, provider, isDemo } from './api/index.js';
import { MALL_NAMES, findMall, extractMalls, mallOfPlace } from './lib/malls.js';
import { $, esc, icon, toast, openSheet, closeSheet, wireSheet } from './ui.js';

document.title = APP_NAME;
$('.wordmark').textContent = APP_NAME;
$('#demoPill').hidden = !isDemo;
$('#openSaved').innerHTML = icon('sliders');
$('#openHow').innerHTML = icon('help');
$('#mallList').innerHTML = MALL_NAMES.map((n) => `<option value="${esc(n)}"></option>`).join('');
$('#stationList').innerHTML = STATIONS.map((s) => `<option value="${esc(s.name)}"></option>`).join('');
wireSheet();

// ---------- state ----------
const saved = store.get().settings || {};
if (saved.weeks) CONFIG.recentWeeks = saved.weeks;

const S = {
  people: (store.get().lastPeople || []).map((p) => ({ ...p, station: p.station || null })),
  meetAt: nextMealSlot(),
  size: null,
  malls: (saved.malls || []).map(findMall).filter(Boolean),
  craving: saved.craving || '',
  cuisines: new Set(saved.cuisines || []),
  budget: saved.budget || '',
  halal: !!saved.halal,
  vegetarian: !!saved.vegetarian,
  rainy: !!saved.rainy,
  preset: saved.preset || 'Fair for everyone',
  custom: saved.custom || { F: 0.3, R: 0.25, M: 0.25, A: 0.2 },
  view: 'setup',
  tab: 'list',
  run: null, // { items, dropped, mid, prefs, people, demo }
  status: null, // loading message
  error: null,
  open: null, // card id with details open
  session: null, order: [], mallFilter: null, busyMore: false, moreError: null,
};
let nextId = Date.now();
let map = null;
let runToken = 0;

function nextMealSlot() {
  const d = new Date();
  const m = d.getHours() * 60 + d.getMinutes();
  const set = (day, h, mi) => { const x = new Date(d); x.setDate(x.getDate() + day); x.setHours(h, mi, 0, 0); return x; };
  if (m < 11 * 60) return set(0, 12, 30);
  if (m < 18 * 60 + 30) return set(0, 19, 0);
  if (m < 21 * 60) { const x = new Date(d.getTime() + 45 * 60000); x.setMinutes(Math.ceil(x.getMinutes() / 15) * 15, 0, 0); return x; }
  return set(1, 12, 30);
}
const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const groupSize = () => S.size ?? Math.max(S.people.length, 1);

function persist() {
  store.set({
    settings: { malls: S.malls.map((m) => m.name), craving: S.craving, cuisines: [...S.cuisines], budget: S.budget, halal: S.halal, vegetarian: S.vegetarian, rainy: S.rainy, preset: S.preset, custom: S.custom, weeks: CONFIG.recentWeeks },
    lastPeople: S.people.filter((p) => !p.live).map((p) => ({ id: p.id, name: p.name, area: p.area, station: p.station })),
  });
  updateTuneSum();
}

function updateTuneSum() {
  const el = $('#tuneSum');
  if (!el) return;
  const bits = [...S.cuisines, S.budget ? `under $${S.budget}` : '', S.halal ? 'Halal' : '', S.vegetarian ? 'Vegetarian' : '', S.rainy ? 'Rainy day' : ''].filter(Boolean);
  el.textContent = bits.length ? bits.join(' · ') : 'Cuisine, budget, dietary';
}

// ---------- setup: malls ----------
function renderMalls() {
  $('#malls').innerHTML = S.malls.map((m) => `<li><button class="chip mall" data-mall="${esc(m.name)}" aria-label="Remove ${esc(m.name)}">${icon('pin2')} ${esc(m.name)} <span class="x">${icon('x')}</span></button></li>`).join('');
}
function addMall(m) {
  if (S.malls.some((x) => x.name === m.name)) return;
  if (S.malls.length >= 3) { toast('Up to 3 malls at a time.'); return; }
  S.malls.push(m);
  persist(); renderMalls();
}
$('#mallForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#mallIn').value.trim();
  if (!v) return;
  const m = findMall(v);
  if (!m) { toast(`"${v}" isn't a mall I know. Pick one from the list.`); return; }
  addMall(m);
  $('#mallIn').value = '';
});
$('#mallIn').addEventListener('change', (e) => { // picking from the list adds it straight away
  const m = findMall(e.target.value);
  if (m && e.target.value.trim().toLowerCase() === m.name.toLowerCase()) { addMall(m); e.target.value = ''; }
});
$('#malls').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mall]');
  if (!b) return;
  S.malls = S.malls.filter((m) => m.name !== b.dataset.mall);
  persist(); renderMalls();
});

// "Near me": the phone's position stands in as one person's start point (real GPS, not a station).
async function addNearMe(auto = false) {
  if (!navigator.geolocation) { if (!auto) toast("This browser can't share a location."); return null; }
  if (!auto) toast('Finding you…');
  const pos = await new Promise((res) => navigator.geolocation.getCurrentPosition(res, () => res(null), { enableHighAccuracy: false, timeout: 9000, maximumAge: 120000 }));
  if (!pos) { toast("Couldn't get your location. Allow it in the browser, or type where you are."); return null; }
  S.people = S.people.filter((p) => !p.live);
  const me = { id: ++nextId, name: 'You', area: 'Near me', live: true, station: { name: 'My location', lat: pos.coords.latitude, lng: pos.coords.longitude, lines: ['EW'] } };
  S.people.unshift(me);
  persist(); renderPeople();
  return me;
}
$('#nearMe').onclick = () => addNearMe();
$('#craving').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });

// ---------- setup: people ----------
function renderPeople() {
  $('#people').innerHTML = S.people.map((p) => {
    const body = p.station
      ? (p.live ? `${esc(p.name)} <small>your location</small>` : `${esc(p.name)} <small>${esc(p.area)} → ${esc(p.station.name)} MRT</small>`)
      : p.pending
        ? `${esc(p.name)} <small>finding ${esc(p.area)}…</small>`
        : `${esc(p.name)} <small>${esc(p.area)}: pick a station</small>`;
    return `<li><button class="chip${p.station ? '' : ' warn'}" data-person="${p.id}" aria-label="Edit ${esc(p.name)}">${body}</button></li>`;
  }).join('');
  if (S.size == null) $('#size').value = groupSize();
  renderGroups();
}

const MAX_PEOPLE = 12;
function addPeople(text) {
  for (const area of splitAreas(text)) {
    if (S.people.length >= MAX_PEOPLE) { toast(`That's plenty: ${MAX_PEOPLE} people is the most.`); break; }
    const p = { id: ++nextId, name: `Person ${S.people.length + 1}`, area, station: lookupStation(area), pending: false };
    S.people.push(p);
    if (!p.station) {
      p.pending = true;
      resolveArea(area).then(({ station }) => { p.pending = false; p.station = station; persist(); renderPeople(); if (!station) toast(`Couldn't place "${area}". Tap its chip to pick a station.`); });
    }
  }
  persist();
  renderPeople();
}

$('#peopleForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#areas').value;
  if (!v.trim()) return;
  addPeople(v);
  $('#areas').value = '';
});

$('#people').addEventListener('click', (e) => {
  const b = e.target.closest('[data-person]');
  if (!b) return;
  const p = S.people.find((x) => x.id === +b.dataset.person);
  if (p.live) { S.people = S.people.filter((x) => x !== p); persist(); renderPeople(); toast('Removed your location.'); return; }
  openSheet(`
    <h2>Edit person</h2>
    <label class="field"><span>Name</span><input id="pName" value="${esc(p.name)}" maxlength="24" /></label>
    <label class="field"><span>Station</span><input id="pStation" list="stationList" value="${esc(p.station ? p.station.name : '')}" placeholder="e.g. Bedok" /></label>
    <p class="hint" id="pErr" role="alert"></p>
    <div class="sheet-actions">
      <button class="btn danger" id="pDel">Remove</button>
      <button class="btn primary grow" id="pSave">Save</button>
    </div>`, (root, close) => {
    $('#pSave', root).onclick = () => {
      const st = lookupStation($('#pStation', root).value);
      if (!st) { $('#pErr', root).textContent = 'Not a station I know. Pick one from the list.'; return; }
      p.name = $('#pName', root).value.trim() || p.name;
      p.station = st;
      p.pending = false;
      persist(); renderPeople(); close();
    };
    $('#pDel', root).onclick = () => { S.people = S.people.filter((x) => x !== p); persist(); renderPeople(); close(); };
  });
});

// Saved groups
function renderGroups() {
  const g = store.get().groups;
  const ready = S.people.filter((p) => p.station);
  $('#groups').innerHTML = (g.length ? '<span class="label">Groups</span>' : '') +
    g.map((x, i) => `<button class="chip group" data-load="${i}">${esc(x.name)}</button>`).join('') +
    (ready.length ? `<button class="chip" data-savegroup>Save as group</button>` : '');
}
$('#groups').addEventListener('click', (e) => {
  const load = e.target.closest('[data-load]');
  if (load) {
    const g = store.get().groups[+load.dataset.load];
    S.people = g.people.map((p) => ({ id: ++nextId, name: p.name, area: p.area || p.station.name, station: lookupStation(p.station.name) || p.station }));
    S.size = null;
    persist(); renderPeople(); toast(`Loaded ${g.name}`);
  } else if (e.target.closest('[data-savegroup]')) {
    openSheet(`<h2>Save group</h2>
      <label class="field"><span>Group name</span><input id="gName" placeholder="Revonix crew" maxlength="30" /></label>
      <div class="sheet-actions"><button class="btn primary grow" id="gSave">Save</button></div>`, (root, close) => {
      $('#gName', root).focus();
      $('#gSave', root).onclick = () => {
        const name = $('#gName', root).value.trim();
        if (!name) return;
        const people = S.people.filter((p) => p.station).map((p) => ({ name: p.name, area: p.area, station: { name: p.station.name } }));
        store.set({ groups: [...store.get().groups.filter((x) => x.name !== name), { name, people }] });
        renderGroups(); close(); toast(`Saved ${name}`);
      };
    });
  }
});

// ---------- setup: other inputs ----------
$('#when').value = toLocalInput(S.meetAt);
$('#when').addEventListener('change', (e) => { const d = new Date(e.target.value); if (!isNaN(d)) S.meetAt = d; });
$('#size').addEventListener('input', (e) => { const n = parseInt(e.target.value, 10); S.size = n > 0 ? Math.min(n, 99) : null; });
$('#size').addEventListener('blur', (e) => { e.target.value = groupSize(); });
$('#sizeUp').onclick = () => { S.size = Math.min(99, groupSize() + 1); $('#size').value = S.size; };
$('#sizeDown').onclick = () => { S.size = Math.max(1, groupSize() - 1); $('#size').value = S.size; };

$('#craving').value = S.craving;
$('#craving').addEventListener('input', (e) => { S.craving = e.target.value; persist(); });
$('#budget').value = S.budget;
$('#budget').addEventListener('input', (e) => { S.budget = e.target.value.replace(/[^\d.]/g, ''); if (e.target.value !== S.budget) e.target.value = S.budget; persist(); });
$('#rainy').checked = S.rainy;
$('#rainy').addEventListener('change', (e) => { S.rainy = e.target.checked; persist(); });

function pickChips(el, items, isOn, toggle) {
  el.innerHTML = items.map((c) => `<button type="button" class="chip" data-v="${esc(c)}" aria-pressed="${isOn(c)}">${esc(c)}</button>`).join('');
  el.onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    toggle(b.dataset.v);
    persist();
    el.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', isOn(x.dataset.v)));
  };
}
pickChips($('#cuisines'), CUISINES, (c) => S.cuisines.has(c), (c) => (S.cuisines.has(c) ? S.cuisines.delete(c) : S.cuisines.add(c)));
pickChips($('#diet'), ['Halal', 'Vegetarian'], (c) => (c === 'Halal' ? S.halal : S.vegetarian), (c) => { if (c === 'Halal') S.halal = !S.halal; else S.vegetarian = !S.vegetarian; });

// ---------- search ----------
const PAGE = 10; // cards added each time the list is extended
function prefsNow() {
  return { meetAt: S.meetAt, craving: S.craving, cuisines: [...S.cuisines], budget: S.budget ? +S.budget : null, halal: S.halal, vegetarian: S.vegetarian, rainy: S.rainy, groupSize: groupSize() };
}
const ctxNow = () => { const s = store.get(); return { notAgain: s.notAgain, history: s.history, favourites: s.favourites }; };

async function go() {
  if (S.status) return; // a search is already running
  // One box can carry both: "ramen at Tampines Mall" becomes craving "ramen" plus the mall.
  const ex = extractMalls(S.craving);
  if (ex.malls.length) {
    ex.malls.forEach(addMall);
    S.craving = ex.rest; $('#craving').value = S.craving; persist();
    toast(`Looking inside ${ex.malls.map((m) => m.name).join(' and ')}`);
  }
  let ready = S.people.filter((p) => p.station);
  if (!ready.length && !S.malls.length) {
    if (S.people.length) { toast('Tap the chip to pick a station first, or add a mall.'); $('#areas').focus(); return; }
    // Nothing to anchor on: use where the phone is rather than making the user fill anything in.
    if (!(await addNearMe(true))) { toast('Add a mall, or where people are coming from, or allow your location.'); $('#mallIn').focus(); return; }
    ready = S.people.filter((p) => p.station);
  }
  if (ready.length < S.people.length) toast('Some people have no station yet and were left out.');
  S.view = 'results'; S.tab = 'list'; S.error = null; S.run = null; S.status = 'Starting…'; S.order = []; S.mallFilter = null; S.moreError = null;
  document.querySelector('.app').dataset.view = 'results';
  window.scrollTo({ top: 0 });
  renderResults();
  const prefs = prefsNow();
  const token = ++runToken;
  try {
    S.session = createSearch({ people: ready, malls: S.malls, prefs, ctx: ctxNow(), onStatus: (m) => { if (!S.run) { S.status = m; renderBody(); } } }); // later pages (loadMore) show their own footer, never a full-screen status
    const run = await S.session.first();
    if (token !== runToken) return;
    S.run = { ...run, prefs, people: ready };
    tagMalls();
    S.status = null;
  } catch (e) {
    if (token !== runToken) return;
    S.status = null;
    S.error = friendlyError(e);
  }
  renderResults();
}
function friendlyError(e) {
  const m = String(e && e.message || e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Could not reach the Google proxy. Check your connection, then try again.';
  if (/Daily limit/.test(m)) return "Today's search limit is used up. Try again tomorrow.";
  if (/busy|429|5\d\d/.test(m)) return 'Google is busy right now. Wait a moment and try again.';
  if (/403|Forbidden/.test(m)) return 'The proxy refused this site. Check ALLOWED_ORIGIN in the worker settings.';
  return `Something went wrong: ${m.slice(0, 140)}`;
}
$('#go').onclick = go;
$('#openSaved').onclick = openSaved;
$('#openHow').onclick = openHow;

// ---------- results ----------
const weights = () => normaliseWeights(S.preset === 'Custom' ? S.custom : CONFIG.presets[S.preset]);

function tagMalls() {
  S.run.items.forEach((it) => { if (it.mall === undefined) it.mall = mallOfPlace(it.place); });
}

// Everything that passes the user's own hides, best first. `anyMall` ignores the mall filter chips (used to count them).
function visibleRanked(anyMall = false) {
  if (!S.run) return [];
  const c = store.get();
  const cutoff = Date.now() - CONFIG.recentWeeks * 7 * 864e5;
  const f = S.mallFilter;
  return rankItems(S.run.items, weights(), S.run.prefs).filter((it) => !c.notAgain[it.place.id] && !c.history.some((h) => h.id === it.place.id && h.at >= cutoff))
    .filter((it) => anyMall || !f || (f === '*' ? !!it.mall : it.mall === f));
}

// The list is a stable top-N: cards already shown keep their place while the user scrolls; the unshown rest stays sorted by score.
function syncOrder(minLen) {
  const ranked = visibleRanked();
  const byId = new Map(ranked.map((it) => [it.place.id, it]));
  const keep = S.order.filter((id) => byId.has(id));
  const kept = new Set(keep);
  const rest = ranked.filter((it) => !kept.has(it.place.id));
  const want = Math.max(minLen, keep.length);
  S.order = [...keep, ...rest.slice(0, Math.max(0, want - keep.length)).map((it) => it.place.id)];
  return { ranked, byId, tail: ranked.length - S.order.length };
}
const reorder = () => { const n = S.order.length; S.order = []; syncOrder(Math.max(n, PAGE)); };

let moreIO = null;
async function loadMore() {
  if (S.busyMore || !S.run || S.status) return;
  const token = runToken;
  let { tail } = syncOrder(S.order.length);
  if (tail < PAGE && !S.run.exhausted) {
    S.busyMore = true; S.moreError = null; renderFoot();
    try {
      // With a mall filter on, keep searching until enough of the matches turn up (at most 3 rounds at a time).
      for (let i = 0; i < 3 && tail < PAGE && !S.run.exhausted; i++) {
        const r = await S.session.more();
        if (token !== runToken) return;
        Object.assign(S.run, { items: r.items, dropped: r.dropped, searched: r.searched, exhausted: r.exhausted });
        tagMalls();
        tail = syncOrder(S.order.length).tail;
      }
    } catch (e) { S.moreError = friendlyError(e); }
    S.busyMore = false;
  }
  syncOrder(S.order.length + PAGE);
  renderBody();
}

function renderFoot() {
  const el = $('#moreFoot');
  if (el) el.innerHTML = footHtml(S.run && syncOrder(S.order.length).tail);
}
function footHtml(tail) {
  if (S.busyMore) return '<div class="spinner"></div>Finding more, a bit further down the list…';
  if (S.moreError) return `<p class="notice err" role="alert">${esc(S.moreError)}</p><button class="btn small" data-a="more">Try again</button>`;
  if (tail > 0 || !S.run.exhausted) return '<button class="btn small" data-a="more">Show more</button>';
  return 'That is everything I could find within reach. Each place down the list is a weaker fit than the one above.';
}

function mallFilterHtml() {
  if (!S.run) return '';
  const counts = new Map();
  visibleRanked(true).forEach((it) => { if (it.mall) counts.set(it.mall, (counts.get(it.mall) || 0) + 1); });
  if (!counts.size) return '';
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (counts.size === 1 && total === visibleRanked(true).length) return ''; // everything is in the one mall: a filter would do nothing
  const chip = (v, label, n) => `<button type="button" class="chip small" data-mallf="${esc(v)}" aria-pressed="${(S.mallFilter || '') === v}">${esc(label)} <span class="num">${n}</span></button>`;
  return `<div class="mallf" role="group" aria-label="Filter by mall">${chip('', 'All', visibleRanked(true).length)}${chip('*', 'In a mall', total)}${[...counts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([m, n]) => chip(m, m, n)).join('')}</div>`;
}

function renderResults() {
  const root = $('#results');
  if (map) { map.remove(); map = null; }
  const presets = [...Object.keys(CONFIG.presets), 'Custom'];
  const w = S.custom;
  root.innerHTML = `
    <div class="res-head">
      <div class="line">
        <button class="back" data-a="back">${icon('back')} Edit</button>
        <h2 id="resCount">${S.run ? '' : 'Finding food'}</h2>
        ${S.run ? `<div class="seg view" role="group" aria-label="View"><button data-tab="list" aria-pressed="${S.tab === 'list'}">List</button><button data-tab="map" aria-pressed="${S.tab === 'map'}">Map</button></div>` : ''}
      </div>
      <div id="mallFilters"></div>
      <div class="seg" role="group" aria-label="Ranking preset">${presets.map((p) => `<button data-preset="${esc(p)}" aria-pressed="${S.preset === p}">${esc(p)}</button>`).join('')}</div>
      ${S.preset === 'Custom' ? `<div class="sliders">${[['F', 'Fairness'], ['R', 'Rating'], ['M', 'Match'], ['A', 'Affordability']].map(([k, l]) => `<label>${l}<input type="range" min="0" max="1" step="0.05" value="${w[k]}" data-w="${k}" /><output>${Math.round(w[k] * 100)}</output></label>`).join('')}</div>` : ''}
    </div>
    <div id="resBody"></div>`;
  renderBody();
}

function fmtReviews(v) { return v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(v || 0); }
function cuisineOf(p) { return (p.primaryType || p.types[0] || 'restaurant').replace(/_restaurant$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()); }
function areaOf(p) { const a = (p.address || '').split(',')[0]; return a.length > 40 ? '' : a; }
const unitOf = (p) => ((p.address || '').match(/#\s?[A-Za-z]?\d{1,2}\s?-\s?\d+[A-Za-z]?/) || [''])[0].replace(/\s/g, '');

const photoUris = new Map(); // place photo name -> thumbnail url, kept for the session

function cardHtml(it, i) {
  const p = it.place;
  const fav = !!store.get().favourites[p.id];
  const cost = it.cost.sgd == null ? 'price n/a' : `~$${Math.round(it.cost.sgd)}${it.cost.est ? ' est.' : ''}`;
  const flags = [];
  it.flags.lastTrain.forEach((l) => flags.push(`<span class="flag warn">Last train: ${esc(l.person)} ${l.slack < 0 ? 'may miss it' : `only ${l.slack} min spare`}</span>`));
  if (it.flags.groupWarn) flags.push('<span class="flag warn">No bookings: risky for 6+</span>');
  else if (it.flags.reservable) flags.push('<span class="flag good">Takes bookings</span>');
  if (it.flags.goodForGroups) flags.push('<span class="flag good">Good for groups</span>');
  if (it.sheltered) flags.push('<span class="flag good">Mall or sheltered (est.)</span>');
  if (it.flags.verify) flags.push('<span class="flag warn">Verify dietary match</span>');
  if (it.flags.overBudgetEst) flags.push('<span class="flag warn">Might run over budget</span>');
  const sub = it.sub;
  const bars = [['Fairness', sub.F], ['Rating', sub.R], ['Match', sub.M], ['Affordability', sub.A]].filter(([, v]) => v != null)
    .map(([l, v]) => `<div class="bar"><span>${l}</span><i style="--v:${v.toFixed(2)}"></i><span>${Math.round(v * 100)}</span></div>`).join('');
  const names = S.run.people;
  const where = it.mall ? [it.mall, unitOf(p)].filter(Boolean).join(' ') : areaOf(p);
  const meta = [where, cuisineOf(p), cost, p.rating != null ? `${p.rating.toFixed(1)}★ (${fmtReviews(p.reviews)})` : 'no rating'].filter(Boolean).join(' · ');
  const uri = p.photo && photoUris.get(p.photo);
  const thumb = p.photo ? `<div class="thumb" data-photo="${esc(p.photo)}" aria-hidden="true">${uri ? `<img src="${esc(uri)}" alt="" loading="lazy" />` : ''}</div>` : '';
  const trips = names.length
    ? `<p class="longest">Longest trip <b class="num">${rangeLabel(it.maxT)} min</b> (${esc(it.longestWho)})</p>
      <ul class="times">${names.map((n, k) => `<li class="num${it.times[k] === it.maxT ? ' max' : ''}">${esc(n.name)} ${it.times[k] == null ? 'no route' : rangeLabel(it.times[k])}</li>`).join('')}</ul>` : '';
  const revs = (p.reviewSnippets || []).map((r) => `<li><p>${esc(r.text)}${r.text.length >= 220 ? '…' : ''}</p><small>${'★'.repeat(Math.round(r.stars || 0))} ${esc(r.who)}${r.when ? `, ${esc(r.when)}` : ''}</small></li>`).join('');
  const info = p.demo ? '' : `<details class="info"><summary>Reviews, photos and menu</summary>
      ${p.summary ? `<p class="blurb">${esc(p.summary)}</p>` : ''}
      ${revs ? `<ul class="revs">${revs}</ul>` : ''}
      <p class="links">${p.website ? `<a href="${esc(p.website)}" target="_blank" rel="noopener">Website</a>` : ''}<a href="${esc(p.mapsUri || '#')}" target="_blank" rel="noopener">Menu, photos and all reviews on Google Maps</a></p>
      <p class="src">From Google Maps. Google doesn't give apps a place's menu, so it's on the Maps page.${p.photoBy ? ` Photo: ${esc(p.photoBy)}.` : ''}</p></details>`;
  return `<li class="card reveal" style="--i:${Math.min(i % PAGE, 8)}" id="c-${esc(p.id)}" data-id="${esc(p.id)}">
    <div class="rank">${i + 1}</div>
    <div class="cbody">
      <div class="chead"><div class="titles"><h3>${esc(p.name)}</h3><p class="meta">${esc(meta)}</p></div>${thumb}</div>
      ${trips}
      ${flags.length ? `<div class="flags">${flags.join('')}</div>` : ''}
      <details class="why"><summary>Why this rank</summary><div class="bars">${bars}</div>${names.length ? '' : '<p class="src">No start points were added, so fairness isn\'t part of the score.</p>'}</details>
      ${info}
      <div class="actions">
        <button class="act" data-a="fav" aria-pressed="${fav}">${icon('heart', fav)} ${fav ? 'Saved' : 'Favourite'}</button>
        <button class="act" data-a="ate">${icon('check')} We ate here</button>
        <button class="act" data-a="dessert">${icon('cup')} Dessert nearby</button>
        <a class="act" href="${esc(p.mapsUri || '#')}" target="_blank" rel="noopener">${icon('out')} Maps</a>
        <button class="act" data-a="never">${icon('ban')} Not again</button>
      </div>
    </div>
  </li>`;
}

// Photos load only for cards that scroll into view: each one is a billed Google call.
let photoIO = null;
function hydratePhotos() {
  if (photoIO) photoIO.disconnect();
  if (!provider.photoUri || !('IntersectionObserver' in window)) return;
  photoIO = new IntersectionObserver((entries) => {
    entries.forEach(async (en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      photoIO.unobserve(el);
      const name = el.dataset.photo;
      try {
        let uri = photoUris.get(name);
        if (!uri) { uri = await provider.photoUri(name); if (uri) photoUris.set(name, uri); }
        if (uri && !el.querySelector('img')) { const im = new Image(); im.alt = ''; im.src = uri; im.onload = () => el.classList.add('on'); el.appendChild(im); }
      } catch { /* a missing thumbnail is fine */ }
    });
  }, { rootMargin: '300px' });
  document.querySelectorAll('.thumb[data-photo]:not(:has(img))').forEach((el) => photoIO.observe(el));
  document.querySelectorAll('.thumb img').forEach((im) => im.parentElement.classList.add('on'));
}

function observeMore() {
  if (moreIO) moreIO.disconnect();
  const el = $('#moreFoot');
  if (!el || !('IntersectionObserver' in window)) return;
  moreIO = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '700px' });
  moreIO.observe(el);
}

function renderBody() {
  const el = $('#resBody');
  if (!el) return;
  if (S.status) { el.innerHTML = `<div class="status"><div class="spinner"></div>${esc(S.status)}</div>`; return; }
  if (S.error) { el.innerHTML = `<div class="notice err" role="alert">${esc(S.error)}</div><div class="actions"><button class="btn small" data-a="retry">Try again</button></div>`; return; }
  if (!S.run) { el.innerHTML = ''; return; }
  const { ranked, byId, tail } = syncOrder(Math.max(S.order.length, PAGE));
  const d = S.run.dropped;
  const lab = { closed: 'closed at that time', budget: 'over budget', dietary: 'no dietary match', 'not-again': 'on your not-again list', recent: 'eaten at recently', noroute: 'no transit route' };
  const hid = Object.entries(d).map(([k, v]) => `${v} ${lab[k] || k}`).join(', ');
  const countEl = $('#resCount');
  if (countEl) countEl.textContent = `${ranked.length}${S.run.exhausted ? '' : '+'} place${ranked.length === 1 ? '' : 's'}`;
  const mf = $('#mallFilters');
  if (mf) mf.innerHTML = mallFilterHtml();
  const demoNote = S.run.demo ? '<p class="notice">Demo data: sample places and estimated travel times. Connect the Google proxy for real results.</p>' : '';
  const where = S.run.malls && S.run.malls.length ? `<p class="scope">Inside ${esc(S.run.malls.map((m) => m.name).join(', '))}</p>` : '';
  const noPeople = !S.run.people.length ? '<p class="notice soft">No start points added, so the order uses rating, match and price. Add where people are coming from to rank by fair travel too.</p>' : '';
  const head = demoNote + where + noPeople;
  if (!ranked.length) {
    const msg = S.mallFilter ? 'No places in that mall yet. Pick All to see everything found.' : hid ? `Hidden: ${esc(hid)}.` : 'Nothing came back for this area.';
    el.innerHTML = `${head}<div class="status"><p><b>No places match.</b></p><p>${msg} Try a later or earlier time, a higher budget, or fewer filters.</p><button class="btn small" data-a="back">Change inputs</button></div>${S.run.exhausted ? '' : '<div class="more" id="moreFoot"></div>'}`;
    renderFoot(); observeMore();
    return;
  }
  const surprise = `<div class="actions"><button class="btn small" data-a="wheel" ${ranked.length < 2 ? 'disabled title="Needs at least 2 places"' : ''}>${icon('dice')} Surprise me</button></div>`;
  if (S.tab === 'map') {
    el.innerHTML = `${head}<div class="map" id="map" role="application" aria-label="Map of ranked places"></div>${surprise}`;
    drawMap(ranked);
    return;
  }
  el.innerHTML = `${head}${surprise}<ol class="list">${S.order.map((id, i) => cardHtml(byId.get(id), i)).join('')}</ol>
    <div class="more" id="moreFoot">${footHtml(tail)}</div>${hid ? `<p class="hidden-note">Hidden: ${esc(hid)}.</p>` : ''}`;
  hydratePhotos();
  observeMore();
}

// ---------- how it works ----------
function openHow() {
  const pct = (w) => Object.fromEntries(Object.entries(normaliseWeights(w)).map(([k, v]) => [k, Math.round(v * 100)]));
  const rows = Object.entries(CONFIG.presets).map(([n, w]) => { const p = pct(w); return `<tr><th scope="row">${esc(n)}</th><td class="num">${p.F}%</td><td class="num">${p.R}%</td><td class="num">${p.M}%</td><td class="num">${p.A}%</td></tr>`; }).join('');
  const f = CONFIG.fairness;
  openSheet(`
    <h2>How this works</h2>
    <h3>Where the information comes from</h3>
    <ul class="how">
      <li><b>Places, ratings, reviews, photos, opening hours, price</b>: Google Maps (Places API). Nothing is made up. A rating is Google's, and the review count is how many people left one.</li>
      <li><b>Travel times</b>: Google's public-transport routing (Routes API), for the meetup time you set, from each person's start point to each place. Shown as a range because start points are the nearest MRT station, not a street address.</li>
      <li><b>Start points</b>: a built-in list of areas and MRT stations. Names it doesn't know are looked up on OpenStreetMap and snapped to the nearest station. "Use my location" uses your phone's position for you only.</li>
      <li><b>Malls</b>: a built-in list of 100 or so malls with their coordinates from OpenStreetMap. A place counts as inside a mall when its Google address has the mall's postal code or a unit number (like #02-14) right at the mall.</li>
      <li><b>Map tiles</b>: OpenStreetMap. <b>Your favourites, history and settings</b>: stored on this device only.</li>
    </ul>
    <h3>What is estimated, not known</h3>
    <ul class="how">
      <li>Cost per person: Google's price range if it has one, else its price level, else a guess from the place type (hawker about $6, cafe about $15). Marked "est."</li>
      <li>Halal and vegetarian are guessed from names and types, not certificates. Marked "verify".</li>
      <li>"Sheltered" is a guess from mall-like names or an MRT within 200 m. Menus aren't available from Google, so the card links to the Maps page.</li>
    </ul>
    <h3>How the order is decided</h3>
    <p>First, places that are closed at your meetup time, over budget, wrong diet, on your Not again list or eaten at recently are hidden. Each remaining place gets four scores from 0 to 1:</p>
    <ul class="how">
      <li><b>Fairness</b>: based on the longest single trip, not the average. Full marks at ${f.fullMin} min or less, falling to zero at ${f.zeroMin} min. A small tie-break favours less total travel. If someone has no transit route, the score is halved.</li>
      <li><b>Rating</b>: Google's rating pulled toward ${CONFIG.rating.C} when there are few reviews (a 5.0 from 6 people counts for less than 4.5 from 3,000), then scaled so ${CONFIG.rating.lo} is 0 and ${CONFIG.rating.hi} is 1.</li>
      <li><b>Match</b>: whether the place's name or type fits your craving and chosen cuisines. Favourites get a bonus. With no craving it is neutral.</li>
      <li><b>Affordability</b>: cheaper than your budget (or $${CONFIG.defaultBudgetCap}) scores higher.</li>
    </ul>
    <p>The scores are combined with the weights of the preset you pick. With no start points, fairness is left out and the others are rescaled. Rainy day adds a small bonus to sheltered places.</p>
    <table class="weights"><thead><tr><th></th><th>Fairness</th><th>Rating</th><th>Match</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table>
    <p>Only the first ${CONFIG.candidatesToMatrix} candidates are routed at a time, picked by a quick score on rating, match and closeness. Scrolling to the end routes the next batch, so the list keeps going from best to least favourable. Changing presets or the mall filter never calls Google again.</p>
    <p class="src">Every card has "Why this rank" showing its four scores.</p>`);
}

async function drawMap(ranked) {
  let L;
  try { L = (await import('leaflet')).default; } catch {
    const box = $('#map');
    if (box) box.outerHTML = '<p class="notice err" role="alert">The map could not load. Check your connection; the list still works.</p>';
    return;
  }
  const el = $('#map');
  if (!el) return;
  map = L.map(el, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
  const pts = [];
  S.run.people.forEach((p, pi) => {
    const ic = L.divIcon({ className: '', html: `<div class="pin person"><b>${String.fromCharCode(65 + (pi % 26))}</b></div>`, iconSize: [26, 26], iconAnchor: [13, 13] });
    L.marker([p.station.lat, p.station.lng], { icon: ic, title: `${String.fromCharCode(65 + (pi % 26))}: ${p.name} · ${p.station.name}` }).addTo(map).bindPopup(`${esc(p.name)} · ${esc(p.station.name)} MRT`);
    pts.push([p.station.lat, p.station.lng]);
  });
  ranked.slice(0, 15).forEach((it, i) => {
    const ic = L.divIcon({ className: '', html: `<div class="pin"><b>${i + 1}</b></div>`, iconSize: [30, 30], iconAnchor: [15, 30] });
    L.marker([it.place.lat, it.place.lng], { icon: ic, title: it.place.name }).addTo(map)
      .bindPopup(`<b>${esc(it.place.name)}</b><br>Longest trip ${rangeLabel(it.maxT)} min (${esc(it.longestWho)})`);
    pts.push([it.place.lat, it.place.lng]);
  });
  map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
}

$('#results').addEventListener('input', (e) => {
  const k = e.target.dataset.w;
  if (!k) return;
  S.custom[k] = +e.target.value;
  e.target.nextElementSibling.textContent = Math.round(S.custom[k] * 100);
  persist();
  reorder();
  renderBody(); // instant re-sort, no API calls
});

$('#results').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-preset],[data-a],[data-mallf]');
  if (!t) return;
  if (t.dataset.mallf !== undefined) { S.mallFilter = t.dataset.mallf || null; S.order = []; renderBody(); return; }
  if (t.dataset.tab) { S.tab = t.dataset.tab; renderResults(); return; }
  if (t.dataset.preset) { S.preset = t.dataset.preset; persist(); reorder(); renderResults(); return; }
  const a = t.dataset.a;
  if (a === 'back') { S.view = 'setup'; document.querySelector('.app').dataset.view = 'setup'; window.scrollTo({ top: 0 }); return; }
  if (a === 'retry') { go(); return; }
  if (a === 'more') { loadMore(); return; }
  if (a === 'wheel') { openWheel(); return; }
  const card = t.closest('.card');
  const it = card && S.run.items.find((x) => x.place.id === card.dataset.id);
  if (!it) return;
  const p = it.place;
  if (a === 'fav') { toggleFavourite(p); t.setAttribute('aria-pressed', !!store.get().favourites[p.id]); t.innerHTML = `${icon('heart', !!store.get().favourites[p.id])} ${store.get().favourites[p.id] ? 'Saved' : 'Favourite'}`; }
  if (a === 'ate') { logAte(p); toast(`Logged. Hidden for ${CONFIG.recentWeeks} weeks.`); renderResults(); }
  if (a === 'never') { toggleNotAgain(p); toast('Hidden for good. To undo, remove it in Settings and search again.'); renderResults(); }
  if (a === 'dessert') openDessert(p);
});

// ---------- dessert ----------
async function openDessert(place) {
  openSheet(`<h2>Dessert near ${esc(place.name)}</h2><div class="status"><div class="spinner"></div>Looking within about ${CONFIG.dessertRadiusM} m…</div>`);
  try {
    const list = (await provider.dessertNear({ place })).slice(0, 6);
    const body = list.length
      ? `<ul class="rows">${list.map((d) => `<li><span>${esc(d.name)}<br><small>${d.rating != null ? `${d.rating.toFixed(1)}★ (${fmtReviews(d.reviews)})` : 'no rating'}</small></span><a class="act" href="${esc(d.mapsUri)}" target="_blank" rel="noopener">${icon('out')} Maps</a></li>`).join('')}</ul>`
      : '<p class="empty">Nothing found within 500 m.</p>';
    $('#sheetBody').innerHTML = `<div class="sheet-in"><h2>Dessert near ${esc(place.name)}</h2>${body}</div>`;
  } catch (e) {
    $('#sheetBody').innerHTML = `<div class="sheet-in"><h2>Dessert</h2><p class="notice err">${esc(friendlyError(e))}</p></div>`;
  }
}

// ---------- surprise me wheel ----------
function openWheel() {
  const top = visibleRanked().slice(0, 5);
  const n = top.length;
  const colours = ['oklch(52% 0.19 31)', 'oklch(24% 0.03 45)', 'oklch(44% 0.09 155)', 'oklch(46% 0.1 70)', 'oklch(38% 0.06 55)'];
  const a = 360 / n;
  const pol = (deg, r) => [100 + r * Math.sin((deg * Math.PI) / 180), 100 - r * Math.cos((deg * Math.PI) / 180)];
  const slices = top.map((it, i) => {
    const [x1, y1] = pol(i * a, 98); const [x2, y2] = pol((i + 1) * a, 98);
    const [tx, ty] = pol((i + 0.5) * a, 62);
    const label = it.place.name.replace(/^Sample · /, '');
    return `<path d="M100 100 L${x1} ${y1} A98 98 0 0 1 ${x2} ${y2} Z" fill="${colours[i % colours.length]}" stroke="oklch(96.5% 0.022 85)" stroke-width="2"/>
      <text x="${tx}" y="${ty}" fill="oklch(98% 0.01 85)" font-size="9" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(${(i + 0.5) * a - 90 + ((i + 0.5) * a > 180 ? 180 : 0)} ${tx} ${ty})">${esc(label.length > 17 ? label.slice(0, 16) + '…' : label)}</text>`;
  }).join('');
  openSheet(`<h2>Surprise me</h2><div class="wheel-wrap">
    <div class="wheel"><div class="ptr"></div><svg viewBox="0 0 200 200" id="wheelSvg" role="img" aria-label="Wheel of the top ${n} places">${slices}</svg></div>
    <div class="pick-name" id="pick" aria-live="polite">Top ${n} places on the wheel</div>
    <div class="sheet-actions"><button class="btn primary" id="spin">Spin</button><button class="btn" id="showPick" hidden>Show on list</button></div></div>`, (root) => {
    let rot = 0; let chosen = -1; let busy = false;
    const svg = $('#wheelSvg', root);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finish = () => {
      busy = false;
      $('#pick', root).textContent = top[chosen].place.name.replace(/^Sample · /, '');
      $('#showPick', root).hidden = false; $('#spin', root).disabled = false; $('#spin', root).textContent = 'Spin again';
    };
    $('#spin', root).onclick = () => {
      if (busy) return;
      busy = true; $('#spin', root).disabled = true; $('#showPick', root).hidden = true; $('#pick', root).textContent = '…';
      chosen = Math.floor(Math.random() * n);
      const jitter = (Math.random() - 0.5) * a * 0.7;
      rot += 360 * 5 + ((360 - ((rot % 360) + (chosen + 0.5) * a + jitter) + 720) % 360);
      if (reduce) { svg.style.transition = 'none'; svg.style.transform = `rotate(${rot}deg)`; finish(); return; }
      svg.style.transform = `rotate(${rot}deg)`;
      svg.addEventListener('transitionend', finish, { once: true });
    };
    $('#showPick', root).onclick = () => {
      closeSheet();
      const id = top[chosen].place.id;
      if (S.tab !== 'list') { S.tab = 'list'; renderResults(); }
      const el = document.getElementById(`c-${CSS.escape(id)}`) || [...document.querySelectorAll('.card')].find((c) => c.dataset.id === id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
  });
}

// ---------- saved / settings ----------
function openSaved() {
  const c = store.get();
  const list = (obj, key, empty) => {
    const rows = Object.entries(obj);
    return rows.length ? `<ul class="rows">${rows.map(([id, v]) => `<li><span>${esc(v.name)}</span><button class="act" data-rm="${key}" data-id="${esc(id)}" aria-label="Remove ${esc(v.name)}">${icon('trash')}</button></li>`).join('')}</ul>` : `<p class="empty">${empty}</p>`;
  };
  openSheet(`
    <h2>Saved and settings</h2>
    <h3>Favourites</h3>${list(c.favourites, 'favourites', 'Tap Favourite on a result. They get a match bonus.')}
    <h3>Not again</h3>${list(c.notAgain, 'notAgain', 'Places you never want to see again appear here.')}
    <h3>Where we ate</h3>
    ${c.history.length ? `<ul class="rows">${c.history.slice(0, 30).map((h, i) => `<li><span>${esc(h.name)}<br><small>${new Date(h.at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</small></span><button class="act" data-rm="history" data-i="${i}" aria-label="Remove ${esc(h.name)}">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="empty">Tap "We ate here" on a result to log it.</p>'}
    <label class="field" style="margin-top:14px"><span>Hide places eaten at within (weeks)</span><input id="weeks" inputmode="numeric" value="${CONFIG.recentWeeks}" /></label>
    <h3>Groups</h3>
    ${c.groups.length ? `<ul class="rows">${c.groups.map((g, i) => `<li><span>${esc(g.name)}<br><small>${g.people.length} people</small></span><button class="act" data-rm="groups" data-i="${i}" aria-label="Delete ${esc(g.name)}">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="empty">No saved groups yet.</p>'}
    <h3>Backup</h3>
    <div class="sheet-actions"><button class="btn small" id="exp">Export JSON</button><label class="btn small" style="display:inline-flex;align-items:center;cursor:pointer">Import JSON<input type="file" id="imp" accept="application/json" class="sr" /></label></div>
    <p class="hint">Only place ids and names are stored, never addresses. Details are fetched fresh from Google.</p>`, (root) => {
    root.onclick = (e) => {
      const b = e.target.closest('[data-rm]');
      if (!b) return;
      const k = b.dataset.rm;
      const s = store.get();
      if (k === 'favourites' || k === 'notAgain') { const o = { ...s[k] }; delete o[b.dataset.id]; store.set({ [k]: o }); }
      else { const arr = [...s[k]]; arr.splice(+b.dataset.i, 1); store.set({ [k]: arr }); }
      openSaved(); renderGroups(); if (S.run) renderBody();
    };
    $('#weeks', root).onchange = (e) => { const n = parseInt(e.target.value, 10); if (n >= 0 && n <= 52) { CONFIG.recentWeeks = n; persist(); if (S.run) renderBody(); } };
    $('#exp', root).onclick = () => {
      const url = URL.createObjectURL(new Blob([store.exportJson()], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'eatwhere-backup.json'; a.click(); URL.revokeObjectURL(url);
    };
    $('#imp', root).onchange = async (e) => {
      try { store.importJson(await e.target.files[0].text()); toast('Backup restored. Reloading.'); setTimeout(() => location.reload(), 600); }
      catch { toast('That file is not an Eatwhere backup.'); }
    };
  });
}

// ---------- boot ----------
renderPeople();
renderMalls();
updateTuneSum();
document.querySelector('.app').dataset.view = 'setup';

// Installable app: the service worker caches the shell. Production only, so dev hot-reload is unaffected.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {}));
}
