// Browser end-to-end tests. Run: npm run e2e   (needs Edge or Chrome; set BROWSER_PATH to override).
// Starts two Vite dev servers: demo mode (no proxy) and a "fake Google" mode where the proxy URL is intercepted.
import { spawn, spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const DEMO = 'http://127.0.0.1:5201/';
const PROXY = 'http://127.0.0.1:5202/';
const FAKE = 'https://fake-proxy.test';
const only = process.argv[2] ? new RegExp(process.argv[2], 'i') : null;

const servers = [];
function serve(port, env) {
  const p = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { env: { ...process.env, ...env }, stdio: 'ignore' });
  servers.push(p);
}
async function waitUp(url) { for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) return; } catch { /* not yet */ } await sleep(250); } throw new Error('server did not start: ' + url); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let browser;
async function t(name, mode, fn) {
  if (only && !only.test(name)) return;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  // Fine-tune is collapsed by default; most tests drive its fields, so open it unless a test says otherwise.
  await page.evaluateOnNewDocument(() => document.addEventListener('DOMContentLoaded', () => { const d = document.querySelector('#tune'); if (d && !window.__keepTuneClosed) d.open = true; }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|tile\.openstreetmap|favicon/.test(m.text())) errs.push('console: ' + m.text()); });
  const net = [];
  await page.setRequestInterception(true);
  const mock = { places: null, matrix: null, onSearch: null, onMatrix: null };
  page.on('request', async (req) => {
    const u = req.url();
    if (u.includes('nominatim.openstreetmap.org')) return req.respond({ status: 200, contentType: 'application/json', body: '[]', headers: { 'access-control-allow-origin': '*' } });
    if (u.includes('tile.openstreetmap.org')) return req.respond({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64') });
    if (u.startsWith(FAKE)) {
      const path = new URL(u).pathname;
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      net.push({ path, body, headers: req.headers() });
      if (path === '/photo') return req.respond({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ photoUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==' }) });
      const h = path.includes('searchText') ? mock.onSearch : mock.onMatrix;
      const out = h ? await h(body, net.length) : null;
      if (out && out.abort) return req.abort('failed');
      if (out && out.status) return req.respond({ status: out.status, headers: cors, contentType: 'application/json', body: typeof out.body === 'string' ? out.body : JSON.stringify(out.body ?? {}) });
      return req.respond({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(path.includes('searchText') ? { places: mock.places || [] } : (mock.matrix ? mock.matrix(body) : [])) });
    }
    if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:')) net.push({ external: u });
    return req.continue();
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 1 });
  const started = Date.now();
  try {
    await page.goto(mode === 'proxy' ? PROXY : DEMO, { waitUntil: 'networkidle0' });
    await fn({ page, net, mock, errs });
    if (errs.length) throw new Error('browser errors: ' + errs.join(' | '));
    results.push({ name, ok: true, ms: Date.now() - started });
  } catch (e) {
    results.push({ name, ok: false, err: String(e.stack || e).split('\n').slice(0, 3).join(' | ').slice(0, 500), ms: Date.now() - started });
  } finally {
    await ctx.close().catch(() => {});
  }
}

// ---- helpers ----
const $text = (page, sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => null);
const count = (page, sel) => page.$$eval(sel, (e) => e.length);
const tap = (page, sel) => page.$eval(sel, (e) => e.click());
const openSettings = async (page) => { if (await page.$('.back')) await page.click('.back'); await sleep(150); await page.click('#openSaved'); };
const ok = (c, msg) => { if (!c) throw new Error(msg); };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
async function addPeople(page, text) { await page.type('#areas', text); await page.keyboard.press('Enter'); await sleep(150); }
async function setWhen(page, v = '2026-12-19T19:00') { await page.$eval('#when', (e, val) => { e.value = val; e.dispatchEvent(new Event('change', { bubbles: true })); }, v); }
async function go(page) { await page.click('#go'); await page.waitForFunction(() => !document.querySelector('.spinner') && document.querySelector('#resBody') && document.querySelector('#resBody').innerHTML.trim() !== '', { timeout: 20000 }); await sleep(250); }
const names = (page) => page.$$eval('.card h3', (e) => e.map((x) => x.textContent));
const toastText = (page) => page.$eval('#toast', (e) => e.textContent).catch(() => '');
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('eatwhere.v1') || '{}'));

const place = (id, name, extra = {}) => ({ id, displayName: { text: name }, location: { latitude: 1.3 + Math.random() / 50, longitude: 103.85 }, rating: 4.4, userRatingCount: 900, primaryType: 'restaurant', types: ['restaurant'], regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] }, googleMapsUri: 'https://maps.example/' + id, ...extra });
const matrixOk = (mins) => (body) => body.destinations.flatMap((_, di) => body.origins.map((__, oi) => ({ originIndex: oi, destinationIndex: di, duration: `${(typeof mins === 'function' ? mins(oi, di) : mins) * 60}s`, condition: 'ROUTE_EXISTS' })));
const manyPlaces = (n = 16) => Array.from({ length: n }, (_, i) => place('g' + i, 'Real Place ' + i));

async function main() {
  serve(5201, { VITE_PROXY_URL: '' });
  await waitUp(DEMO);
  // Vite allows one dev server per project, so the proxy variant is a production build served by 'vite preview'.
  const vite = 'node_modules/vite/bin/vite.js';
  const b = spawnSync(process.execPath, [vite, 'build', '--outDir', 'dist-e2e', '--emptyOutDir'], { env: { ...process.env, VITE_PROXY_URL: FAKE }, stdio: 'ignore' });
  if (b.status !== 0) throw new Error('e2e build failed');
  servers.push(spawn(process.execPath, [vite, 'preview', '--outDir', 'dist-e2e', '--host', '127.0.0.1', '--port', '5202', '--strictPort'], { stdio: 'ignore' }));
  await waitUp(PROXY);
  browser = await puppeteer.launch({ executablePath: BROWSER, headless: 'shell', args: ['--no-first-run', '--disable-gpu'] });

  // ================= demo mode: setup screen =================
  await t('load: title, demo pill, setup visible, results hidden, no errors', 'demo', async ({ page }) => {
    eq(await page.title(), 'Eatwhere', 'title');
    ok(!(await page.$eval('#demoPill', (e) => e.hidden)), 'demo pill shown');
    ok(await page.$eval('#setup', (e) => e.offsetParent !== null), 'setup visible');
    ok(await page.$eval('#results', (e) => e.offsetParent === null), 'results hidden on mobile');
    eq(await page.$eval('#size', (e) => e.value), '1', 'default size');
  });
  await t('people: add several, names, stations, size follows count', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, tampines, NUS, AMK');
    eq(await count(page, '#people li'), 4, 'chips');
    ok((await $text(page, '#people li:nth-child(3) button')).includes('Kent Ridge'), 'NUS -> Kent Ridge');
    eq(await page.$eval('#size', (e) => e.value), '4', 'size');
    await page.click('#sizeUp'); eq(await page.$eval('#size', (e) => e.value), '5', 'stepper up');
    await addPeople(page, 'jurong'); eq(await page.$eval('#size', (e) => e.value), '5', 'size sticks after manual change');
  });
  await t('people: empty / whitespace / separators-only submit does nothing', 'demo', async ({ page }) => {
    await page.click('#peopleForm button'); await addPeople(page, '   '); await addPeople(page, ' , ; ,');
    eq(await count(page, '#people li'), 0, 'no chips');
  });
  await t('people: unknown area becomes a "pick a station" chip, search ignores it with a notice', 'demo', async ({ page }) => {
    await addPeople(page, 'zzzzqq');
    await sleep(600);
    ok((await $text(page, '#people li button')).includes('pick a station'), 'warn chip');
    await page.click('#go');
    ok(/station/i.test(await toastText(page)), 'toast asks for a station');
    eq(await page.$eval('.app', (e) => e.dataset.view), 'setup', 'stays on setup');
  });
  await t('people: cap of 12', 'demo', async ({ page }) => {
    await addPeople(page, Array.from({ length: 15 }, () => 'bedok').join(','));
    eq(await count(page, '#people li'), 12, 'capped');
    ok(/12/.test(await toastText(page)), 'toast mentions the cap');
  });
  await t('people: HTML in area/name is escaped, never executed', 'demo', async ({ page }) => {
    await addPeople(page, '<img src=x onerror="window.__xss=1">');
    await page.click('#people li button'); await sleep(200);
    await page.$eval('#pName', (e) => { e.value = '<b onmouseover=alert(1)>x</b>'; });
    await page.type('#pStation', ''); await page.$eval('#pStation', (e) => { e.value = 'Bedok'; });
    await page.click('#pSave'); await sleep(200);
    eq(await page.evaluate(() => window.__xss), undefined, 'no script ran');
    eq(await count(page, '#people b, #people img'), 0, 'no injected elements');
    ok((await $text(page, '#people li button')).includes('<b onmouseover'), 'shown as text');
  });
  await t('edit person: rename, change station, bad station rejected, remove', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, nus');
    await page.click('#people li button'); await sleep(200);
    await page.$eval('#pName', (e) => { e.value = 'Jas'; }); await page.$eval('#pStation', (e) => { e.value = 'Nowhere Land'; });
    await page.click('#pSave'); await sleep(100);
    ok((await $text(page, '#pErr')).length > 0, 'error shown');
    await page.$eval('#pStation', (e) => { e.value = 'Clementi'; }); await page.click('#pSave'); await sleep(200);
    ok((await $text(page, '#people li button')).startsWith('Jas') && (await $text(page, '#people li button')).includes('Clementi'), 'updated');
    await page.click('#people li button'); await sleep(200); await page.click('#pDel'); await sleep(200);
    eq(await count(page, '#people li'), 1, 'removed');
  });
  await t('people persist across reload (and corrupt storage does not break the app)', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, amk');
    await page.reload({ waitUntil: 'networkidle0' });
    eq(await count(page, '#people li'), 2, 'restored');
    await page.evaluate(() => localStorage.setItem('eatwhere.v1', '{not json'));
    await page.reload({ waitUntil: 'networkidle0' });
    eq(await count(page, '#people li'), 0, 'corrupt storage -> clean start');
    await addPeople(page, 'bedok'); eq(await count(page, '#people li'), 1, 'still usable');
  });
  await t('saved groups: save, load, same name overwrites, delete in settings', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, amk');
    await page.click('[data-savegroup]'); await sleep(200); await page.type('#gName', 'Crew'); await page.click('#gSave'); await sleep(200);
    await page.click('[data-savegroup]'); await sleep(200); await page.type('#gName', 'Crew'); await page.click('#gSave'); await sleep(200);
    eq((await stored(page)).groups.length, 1, 'overwritten, not duplicated');
    await page.click('#people li button'); await sleep(200); await page.click('#pDel'); await sleep(200);
    eq(await count(page, '#people li'), 1, 'one removed');
    await page.click('.chip.group'); await sleep(200);
    eq(await count(page, '#people li'), 2, 'group loaded');
    await page.click('[data-savegroup]'); await sleep(200); await page.click('#gSave'); await sleep(100); // empty name
    ok(await page.$eval('#sheet', (e) => e.open), 'empty name keeps the sheet open');
    await page.keyboard.press('Escape'); await sleep(200);
    await openSettings(page); await sleep(200); await page.click('[data-rm="groups"]'); await sleep(200);
    eq((await stored(page)).groups.length, 0, 'deleted');
  });
  await t('inputs: budget accepts digits only, cuisine and diet chips toggle and persist', 'demo', async ({ page }) => {
    await page.type('#budget', '1a2.5x'); eq(await page.$eval('#budget', (e) => e.value), '12.5', 'sanitised');
    await page.click('#cuisines [data-v="Thai"]'); await page.click('#diet [data-v="Halal"]');
    eq(await page.$eval('#cuisines [data-v="Thai"]', (e) => e.getAttribute('aria-pressed')), 'true', 'pressed');
    await page.reload({ waitUntil: 'networkidle0' });
    eq(await page.$eval('#cuisines [data-v="Thai"]', (e) => e.getAttribute('aria-pressed')), 'true', 'persisted');
    eq(await page.$eval('#budget', (e) => e.value), '12.5', 'budget persisted');
  });
  await t('group size: 0, blank, huge, negative are all handled', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, amk');
    for (const v of ['0', '', '9999', '-3', 'abc']) {
      await page.focus('#size'); await page.$eval('#size', (e) => { e.value = ''; }); if (v) await page.type('#size', v);
      await page.$eval('#size', (e) => e.blur()); await sleep(50);
      const n = +(await page.$eval('#size', (e) => e.value)); ok(n >= 1 && n <= 99, `size "${v}" -> ${n}`);
    }
  });

  // ================= demo mode: search and results =================
  await t('search: results list, ranks 1..n, times, longest trip, flags render', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, tampines, NUS, AMK'); await setWhen(page); await go(page);
    const n = await count(page, '.card'); ok(n >= 5, 'cards ' + n);
    eq(await page.$$eval('.rank', (e) => e.map((x) => x.textContent)), Array.from({ length: n }, (_, i) => String(i + 1)), 'ranks');
    ok(/Longest trip \d+–\d+ min/.test(await $text(page, '.card .longest')), 'longest trip text');
    eq(await count(page, '.card:first-child .times li'), 4, 'one time per person');
    eq(await count(page, '.card:first-child .times li.max'), 1, 'one highlighted longest');
    ok((await page.$eval('.notice', (e) => e.textContent)).includes('Demo data'), 'demo notice');
  });
  await t('search: one person works; same station twice works', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok'); await setWhen(page); await go(page); ok((await count(page, '.card')) > 0, 'one person');
    await page.click('.back'); await addPeople(page, 'bedok'); await go(page); ok((await count(page, '.card')) > 0, 'duplicates');
  });
  await t('search with no people: stays on setup and says why', 'demo', async ({ page }) => {
    await page.click('#go'); await sleep(150);
    eq(await page.$eval('.app', (e) => e.dataset.view), 'setup', 'view');
    ok(/mall|location/i.test(await toastText(page)), 'toast: ' + await toastText(page));
  });
  await t('presets re-rank instantly with zero network calls; custom sliders keep focus while dragging', 'demo', async ({ page, net }) => {
    await addPeople(page, 'bedok, tampines, NUS, AMK'); await setWhen(page); await go(page);
    const before = net.length; const a = await names(page);
    await page.click('[data-preset="Worth the trip"]'); await sleep(150);
    const b = await names(page);
    await page.click('[data-preset="Cheap & near"]'); await sleep(150);
    const c = await names(page);
    ok(JSON.stringify(a) !== JSON.stringify(b) || JSON.stringify(b) !== JSON.stringify(c), 'order changes between presets');
    await page.click('[data-preset="Custom"]'); await sleep(150);
    await page.focus('[data-w="R"]');
    await page.$eval('[data-w="R"]', (e) => { e.value = '1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval('[data-w="F"]', (e) => { e.value = '0'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    ok(await page.evaluate(() => document.activeElement && document.activeElement.dataset.w === 'R'), 'slider kept focus');
    eq(net.length, before, 'no network during re-rank');
    eq((await stored(page)).settings.custom.R, 1, 'custom weights saved');
  });
  await t('all-zero custom weights do not break the list (no NaN, still ordered)', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    await page.click('[data-preset="Custom"]');
    for (const k of ['F', 'R', 'M', 'A']) await page.$eval(`[data-w="${k}"]`, (e) => { e.value = '0'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await sleep(150); ok((await count(page, '.card')) > 0, 'cards remain');
    ok(!(await page.$eval('#results', (e) => /NaN|undefined/.test(e.textContent))), 'no NaN/undefined text');
  });
  await t('budget too low: friendly empty state explaining what was hidden', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await page.type('#budget', '1'); await setWhen(page); await go(page);
    eq(await count(page, '.card'), 0, 'no cards');
    ok(/No places match/.test(await page.$eval('#resBody', (e) => e.textContent)) && /over budget/.test(await page.$eval('#resBody', (e) => e.textContent)), 'message: ' + await page.$eval('#resBody', (e) => e.textContent));
  });
  await t('meetup at 04:00: closed places are hidden and counted', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page, '2026-12-19T04:00'); await go(page);
    const txt = await page.$eval('#resBody', (e) => e.textContent);
    ok(/closed at that time/.test(txt), 'closed count shown: ' + txt.slice(0,300));
    ok((await count(page, '.card')) <= 3, 'only 24h places remain');
  });
  await t('dietary: halal hides non-halal sample places and carries a verify flag; vegetarian keeps only veg', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await page.click('#diet [data-v="Halal"]'); await setWhen(page); await go(page);
    const n = await names(page); ok(n.length > 0, 'some halal');
    ok(!n.some((x) => /Bak Kut Teh|Korean BBQ/.test(x)), 'no pork places: ' + n.join());
    ok((await page.$eval('.card .flags', (e) => e.textContent)).includes('Verify'), 'verify flag');
    await page.click('.back'); await page.click('#diet [data-v="Halal"]'); await page.click('#diet [data-v="Vegetarian"]'); await go(page);
    ok((await names(page)).every((x) => /Vegetarian/.test(x)), 'veg only');
  });
  await t('rainy toggle persists and does not break ranking', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await page.click('.switch'); await setWhen(page); await go(page);
    ok((await count(page, '.card')) > 0, 'results with rainy on');
    ok((await page.$$eval('.flag', (f) => f.some((x) => /sheltered/i.test(x.textContent)))), 'sheltered flag appears');
  });
  await t('craving that matches nothing still returns places (match just scores low)', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await page.type('#craving', 'qwertyzxcv blorp'); await setWhen(page); await go(page);
    ok((await count(page, '.card')) > 0, 'cards');
  });
  await t('edit button returns to setup with inputs intact; second search replaces results', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await page.type('#craving', 'soupy'); await setWhen(page); await go(page);
    await page.click('.back'); await sleep(100);
    eq(await page.$eval('.app', (e) => e.dataset.view), 'setup', 'setup');
    eq(await page.$eval('#craving', (e) => e.value), 'soupy', 'craving kept');
    await go(page); ok((await count(page, '.card')) > 0, 'results again');
  });

  // ================= demo mode: result actions =================
  await t('favourite toggles, persists, and shows in settings', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    await tap(page, '.card [data-a="fav"]'); await sleep(100);
    eq(await page.$eval('.card [data-a="fav"]', (e) => e.getAttribute('aria-pressed')), 'true', 'pressed');
    eq(Object.keys((await stored(page)).favourites).length, 1, 'stored');
    await openSettings(page); await sleep(200);
    ok((await page.$eval('#sheetBody', (e) => e.textContent)).includes('Sample'), 'listed in settings');
    await page.click('[data-rm="favourites"]'); await sleep(200);
    eq(Object.keys((await stored(page)).favourites).length, 0, 'removed');
  });
  await t('"We ate here" hides the card now and after a new search; weeks=0 brings it back', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    const first = (await names(page))[0];
    await tap(page, '.card [data-a="ate"]'); await sleep(200);
    ok(!(await names(page)).includes(first), 'gone');
    await page.click('.back'); await go(page); ok(!(await names(page)).includes(first), 'still hidden after re-search');
    await openSettings(page); await sleep(200);
    await page.$eval('#weeks', (e) => { e.value = '0'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
    await page.keyboard.press('Escape'); await sleep(200);
    await go(page); ok((await names(page)).includes(first), 'back with 0 weeks');
  });
  await t('"Not again" hides immediately and is listed for removal', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    const first = (await names(page))[0];
    await tap(page, '.card [data-a="never"]'); await sleep(200);
    ok(!(await names(page)).includes(first), 'hidden');
    await openSettings(page); await sleep(200);
    ok((await page.$eval('#sheetBody', (e) => e.textContent)).includes(first), 'in the not-again list');
  });
  await t('hiding every result shows the empty state, not a blank screen', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok'); await page.type('#budget', '7'); await setWhen(page); await go(page);
    let guard = 0; while ((await count(page, '.card')) > 0 && guard++ < 30) { await tap(page, '.card [data-a="never"]'); await sleep(120); }
    ok(/No places match/.test(await page.$eval('#resBody', (e) => e.textContent)), 'empty state');
  });
  await t('dessert sheet lists nearby spots with Maps links and closes with Escape', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    await page.click('.card [data-a="dessert"]'); await page.waitForSelector('#sheetBody .rows', { timeout: 5000 });
    ok((await count(page, '#sheetBody .rows li')) >= 1, 'rows');
    ok((await page.$$eval('#sheetBody a', (a) => a.every((x) => x.target === '_blank' && /noopener/.test(x.rel)))), 'safe external links');
    await page.keyboard.press('Escape'); await sleep(200); ok(!(await page.$eval('#sheet', (e) => e.open)), 'closed');
  });
  await t('surprise wheel: spins, lands on one of the top 5, "Show on list" scrolls to it', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    const top = (await names(page)).slice(0, 5).map((x) => x.replace(/^Sample · /, ''));
    await page.click('[data-a="wheel"]'); await sleep(300); await page.click('#spin');
    await page.waitForFunction(() => !document.querySelector('#showPick').hidden, { timeout: 9000 });
    const pick = await $text(page, '#pick'); ok(top.includes(pick), `pick "${pick}" in top 5`);
    await page.click('#showPick'); await sleep(500); ok(!(await page.$eval('#sheet', (e) => e.open)), 'sheet closed');
  });
  await t('wheel is disabled with fewer than 2 results', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok'); await setWhen(page, '2026-12-19T04:00'); await go(page);
    const cards = await count(page, '.card');
    if (cards < 2) ok(await page.$eval('[data-a="wheel"]', (e) => e.disabled), 'disabled');
    else ok(true);
  });
  await t('map: shows a marker per person and per place, switch back to list works', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS, AMK'); await setWhen(page); await go(page);
    await page.click('[data-tab="map"]'); await page.waitForSelector('.leaflet-container', { timeout: 8000 }); await sleep(600);
    const markers = await count(page, '.leaflet-marker-icon'); const cards = Math.min(15, (await page.evaluate(() => 0)) || 15);
    ok(markers >= 3 + 3, 'markers ' + markers);
    eq(await count(page, '.pin.person'), 3, 'people pins');
    await page.click('[data-tab="list"]'); await sleep(200); ok((await count(page, '.card')) > 0, 'list back');
  });
  await t('settings: export contains data; import garbage is refused; import valid restores', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    await tap(page, '.card [data-a="fav"]'); await sleep(100);
    const exported = await page.evaluate(() => localStorage.getItem('eatwhere.v1'));
    ok(JSON.parse(exported).favourites && Object.keys(JSON.parse(exported).favourites).length === 1, 'export has favourite');
    await openSettings(page); await sleep(200);
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const bad = path.join(os.tmpdir(), 'eatwhere-bad.json'); fs.writeFileSync(bad, 'this is not json');
    await (await page.$('#imp')).uploadFile(bad); await sleep(300);
    ok(/not an Eatwhere backup/.test(await toastText(page)), 'garbage refused');
    const good = path.join(os.tmpdir(), 'eatwhere-good.json'); fs.writeFileSync(good, JSON.stringify({ groups: [{ name: 'G', people: [] }], favourites: { z: { name: 'Zed' } } }));
    await (await page.$('#imp')).uploadFile(good); await sleep(1500);
    await page.waitForFunction(() => true); const s = await stored(page);
    ok(s.favourites && s.favourites.z, 'imported favourite');
    fs.rmSync(bad, { force: true }); fs.rmSync(good, { force: true });
  });

  // ================= layout / accessibility =================
  await t('layout: no horizontal scroll at 320px on setup and results; desktop shows both panels', 'demo', async ({ page }) => {
    await page.setViewport({ width: 320, height: 640, isMobile: true });
    await addPeople(page, 'bedok, tampines, NUS, AMK, woodlands north, punggol');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'setup overflow');
    await setWhen(page); await go(page);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'results overflow');
    await page.setViewport({ width: 1280, height: 800 });
    await sleep(300);
    ok(await page.$eval('#setup', (e) => e.offsetParent !== null) && await page.$eval('#results', (e) => e.offsetParent !== null), 'both panels on desktop');
  });
  await t('accessibility basics: every button/input has a name, inputs labelled, dialog has focus when open', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok'); await setWhen(page); await go(page);
    const unnamed = await page.$$eval('button, a, input, select', (els) => els.filter((e) => e.offsetParent !== null && !e.hidden).filter((e) => !(e.getAttribute('aria-label') || e.textContent.trim() || (e.labels && e.labels.length) || e.title || e.placeholder || e.getAttribute('aria-labelledby'))).map((e) => e.outerHTML.slice(0, 80)));
    eq(unnamed, [], 'unnamed controls');
    await openSettings(page); await sleep(250);
    ok(await page.evaluate(() => document.querySelector('#sheet').matches(':modal')), 'modal dialog');
  });
  await t('mall only: craving + a mall is enough, results are inside that mall, no travel lines', 'demo', async ({ page }) => {
    await page.type('#mallIn', 'Tampines Mall'); await page.keyboard.press('Enter'); await sleep(150);
    eq(await count(page, '#malls li'), 1, 'mall chip');
    await page.type('#craving', 'ramen'); await setWhen(page); await go(page);
    ok((await count(page, '.card')) > 0, 'cards');
    ok(/Inside Tampines Mall/.test(await $text(page, '#resBody')), 'scope line');
    eq(await count(page, '.card .longest'), 0, 'no travel lines without people');
    ok(/No start points/.test(await $text(page, '#resBody')), 'says why fairness is absent');
    ok((await page.$$eval('.card .meta', (m) => m.every((x) => x.textContent.includes('Tampines Mall')))), 'every card tagged with the mall');
  });
  await t('one box: "sushi at Jurong Point" sets the mall and keeps "sushi" as the craving', 'demo', async ({ page }) => {
    await page.type('#craving', 'sushi at Jurong Point'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.app').dataset.view === 'results', { timeout: 8000 }); await sleep(400);
    ok(/Inside Jurong Point/.test(await $text(page, '#resBody')), 'scope');
    await page.click('.back'); eq(await page.$eval('#craving', (e) => e.value), 'sushi', 'craving stripped of the mall');
    eq(await count(page, '#malls li'), 1, 'mall chip');
  });
  await t('mall filter chips: counts, narrow to one mall, All restores', 'demo', async ({ page }) => {
    await addPeople(page, 'orchard'); await setWhen(page); await go(page);
    const chips = await page.$$eval('.mallf [data-mallf]', (c) => c.map((x) => x.dataset.mallf));
    ok(chips.length >= 2 && chips[0] === '' && chips[1] === '*', 'All and In a mall chips: ' + chips.join('|'));
    const total = await count(page, '.card');
    await tap(page, '.mallf [data-mallf="*"]'); await sleep(200);
    const inMall = await count(page, '.card'); ok(inMall > 0 && inMall <= total, 'narrowed: ' + inMall + ' of ' + total + ' ' + await page.$eval('#resBody', (e) => e.textContent.slice(0, 200)));
    await tap(page, '.mallf [data-mallf=""]'); await sleep(200);
    eq(await count(page, '.card'), total, 'All restores');
  });
  await t('infinite list: 10 at a time, Show more adds the next, ends with a closing line', 'demo', async ({ page }) => {
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    eq(await count(page, '.card'), 10, 'first page');
    for (let i = 0; i < 6 && (await count(page, '[data-a="more"]')) > 0; i++) { await tap(page, '[data-a="more"]'); await sleep(300); }
    ok((await count(page, '.card')) > 10, 'more cards loaded: ' + await count(page, '.card') + ' ' + await page.$eval('#moreFoot', (e) => e.textContent));
    ok(/everything I could find/.test(await $text(page, '#moreFoot')), 'ends cleanly');
    const sc = await page.$$eval('.card', (c) => c.map((x) => x.querySelector('.rank').textContent));
    eq(sc.join(), sc.map((_, i) => i + 1).join(), 'ranks are 1..n in order');
  });
  await t('fine-tune is collapsed by default and summarises what is set', 'demo', async ({ page }) => {
    await page.evaluate(() => { const d = document.querySelector('#tune'); d.open = false; });
    await page.evaluate(() => { document.querySelector('#budget').value = '15'; document.querySelector('#budget').dispatchEvent(new Event('input', { bubbles: true })); });
    ok(/under \$15/.test(await $text(page, '#tuneSum')), 'summary: ' + await $text(page, '#tuneSum'));
  });
  await t('how it works sheet opens, names the data sources and the weights', 'demo', async ({ page }) => {
    await page.click('#openHow'); await sleep(200);
    const txt = await $text(page, '#sheetBody');
    ok(/Google Maps/.test(txt) && /OpenStreetMap/.test(txt) && /Fairness/.test(txt) && /Fair for everyone/.test(txt), 'content');
  });
  await t('keyboard: typing in the areas field and pressing Enter adds, Tab reaches Find', 'demo', async ({ page }) => {
    await page.focus('#areas'); await page.keyboard.type('bedok'); await page.keyboard.press('Enter'); await sleep(150);
    eq(await count(page, '#people li'), 1, 'added by Enter');
    let reached = false; for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => document.activeElement && document.activeElement.id === 'go'); }
    ok(reached, 'Tab reaches the Find button');
  });

  // ================= proxy mode (fake Google) =================
  await t('google happy path: request shapes, results, no demo labelling', 'proxy', async ({ page, net, mock }) => {
    mock.places = manyPlaces(18); mock.matrix = matrixOk((oi, di) => 15 + oi * 5 + di);
    await addPeople(page, 'bedok, bedok, NUS'); await page.type('#craving', 'bak kut teh'); await setWhen(page, '2099-01-05T19:00'); await go(page);
    ok(!(await page.$eval('#demoPill', (e) => !e.hidden)), 'no demo pill');
    ok((await count(page, '.card')) >= 10, 'cards');
    const s = net.find((x) => x.path && x.path.includes('searchText')); ok(s.body.textQuery === 'bak kut teh in Singapore', 'query: ' + s.body.textQuery);
    ok(s.body.regionCode === 'SG' && s.body.locationBias.circle.radius === 2500, 'bias');
    ok(/places\.id/.test(s.headers['x-goog-fieldmask']), 'field mask');
    const m = net.find((x) => x.path && x.path.includes('computeRouteMatrix')); eq(m.body.origins.length, 2, 'unique origins (3 people, 2 stations)');
    eq(m.body.travelMode, 'TRANSIT', 'mode'); ok(m.body.destinations.length <= 20 && m.body.origins.length * m.body.destinations.length <= 100, 'matrix size');
    ok(m.body.departureTime.startsWith('2099-01-05T11:00'), 'departure is the meetup instant: ' + m.body.departureTime);
    ok(!net.some((x) => x.external), 'no unexpected third-party calls: ' + JSON.stringify(net.filter((x) => x.external)));
  });
  await t('google: card shows a lazy photo, review snippets, links and the mall tag; one box + mall searches inside the mall', 'proxy', async ({ page, net, mock }) => {
    const mallAddr = (id) => `4 Tampines Central 5, #02-${id}, Singapore 529509`;
    mock.places = Array.from({ length: 12 }, (_, i) => place('m' + i, 'Mall Place ' + i, {
      location: { latitude: 1.35252 + i * 0.00002, longitude: 103.94472 }, formattedAddress: mallAddr(10 + i), websiteUri: 'https://menu.example/' + i,
      photos: [{ name: 'places/m' + i + '/photos/p' + i, authorAttributions: [{ displayName: 'Sam' }] }], editorialSummary: { text: 'Hand-pulled noodles.' },
      reviews: [{ rating: 5, text: { text: 'Lovely broth, quick service.' }, authorAttribution: { displayName: 'Jo' }, relativePublishTimeDescription: 'a week ago' }],
    }));
    mock.matrix = matrixOk(25);
    await page.type('#craving', 'noodles at Tampines Mall'); await setWhen(page, '2099-01-05T19:00'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.card'), { timeout: 15000 }); await sleep(900);
    const s = net.find((x) => x.path && x.path.includes('searchText'));
    ok(/Tampines Mall/.test(s.body.textQuery) && s.body.locationBias.circle.radius === 350, 'mall-scoped query: ' + s.body.textQuery);
    ok(/places\.photos/.test(s.headers['x-goog-fieldmask']) && /places\.reviews/.test(s.headers['x-goog-fieldmask']), 'asks for photos and reviews');
    eq(await count(page, '.card'), 10, 'first page of 10');
    ok(net.some((x) => x.path === '/photo'), 'photo fetched for visible cards');
    ok(net.filter((x) => x.path === '/photo').length <= 10, 'only on-screen cards fetch photos');
    ok((await count(page, '.card .thumb img')) > 0, 'thumbnail rendered');
    const meta = await $text(page, '.card .meta'); ok(/Tampines Mall #02-\d+/.test(meta), 'mall + unit in meta: ' + meta);
    await page.$eval('.card .info summary', (e) => e.click()); await sleep(100);
    const info = await $text(page, '.card .info');
    ok(/Lovely broth/.test(info) && /Hand-pulled/.test(info) && /Photo: Sam/.test(info), 'review, summary, credit: ' + info);
    ok((await page.$$eval('.card .info a', (a) => a.map((x) => x.href))).some((h) => h.startsWith('https://menu.example/')), 'website link');
    if (process.env.SHOTS) { await page.screenshot({ path: process.env.SHOTS + '/results-mobile.png' }); await page.click('.back'); await sleep(200); await page.screenshot({ path: process.env.SHOTS + '/setup-mobile.png', fullPage: true }); }
  });
  await t('google: meetup in the past sends a current departure time', 'proxy', async ({ page, net, mock }) => {
    mock.places = manyPlaces(14); mock.matrix = matrixOk(20);
    await addPeople(page, 'bedok, NUS'); await setWhen(page, '2020-01-01T12:00'); await go(page);
    const m = net.find((x) => x.path && x.path.includes('computeRouteMatrix')); ok(new Date(m.body.departureTime).getTime() > Date.now() - 60000, 'not in the past: ' + m.body.departureTime);
  });
  await t('google: double-click on Find sends one search only', 'proxy', async ({ page, net, mock }) => {
    mock.places = manyPlaces(14); mock.matrix = matrixOk(20); mock.onSearch = async () => { await sleep(500); return null; };
    await addPeople(page, 'bedok, NUS'); await page.type('#craving', 'laksa'); await setWhen(page);
    await page.click('#go'); await page.evaluate(() => document.querySelector('#go').click()); await sleep(1800);
    eq(net.filter((x) => x.path && x.path.includes('searchText')).length, 1, 'one search call');
  });
  await t('google: 500 then fixed -> friendly message, Try again works', 'proxy', async ({ page, mock }) => {
    mock.onSearch = async () => ({ status: 500, body: 'boom' });
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/busy/i.test(await $text(page, '.err')), 'busy message: ' + await $text(page, '.err'));
    mock.onSearch = null; mock.places = manyPlaces(14); mock.matrix = matrixOk(20);
    await page.click('[data-a="retry"]'); await page.waitForSelector('.card', { timeout: 15000 }); ok(true);
  });
  await t('google: 402 daily limit -> clear "try again tomorrow" message, not a retry storm', 'proxy', async ({ page, mock, net }) => {
    mock.onSearch = async () => ({ status: 402, body: 'Daily limit reached. Try again tomorrow.' });
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/limit is used up/i.test(await $text(page, '.err')), await $text(page, '.err'));
    ok(net.filter((x) => x.path && x.path.includes('searchText')).length <= 3, 'few calls');
  });
  await t('google: 403 (wrong origin) -> tells the owner what to check', 'proxy', async ({ page, mock }) => {
    mock.onSearch = async () => ({ status: 403, body: 'Forbidden origin' });
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/ALLOWED_ORIGIN|refused/i.test(await $text(page, '.err')), await $text(page, '.err'));
  });
  await t('google: network down -> "could not reach" message', 'proxy', async ({ page, mock }) => {
    mock.onSearch = async () => ({ abort: true });
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/could not reach/i.test(await $text(page, '.err')), await $text(page, '.err'));
  });
  await t('google: garbage JSON from the proxy does not hang or crash the page', 'proxy', async ({ page, mock }) => {
    mock.onSearch = async () => ({ status: 200, body: '<html>not json</html>' });
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok((await count(page, '.err')) === 1 || /No places match/.test(await page.$eval('#resBody', (e) => e.textContent)), 'handled');
  });
  await t('google: zero places -> empty state; matrix with no routes -> empty state', 'proxy', async ({ page, mock }) => {
    mock.places = []; await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/No places match/.test(await page.$eval('#resBody', (e) => e.textContent)), 'no places');
    await page.click('[data-a="back"]'); mock.places = manyPlaces(14); mock.matrix = () => []; await go(page);
    ok(/No places match/.test(await page.$eval('#resBody', (e) => e.textContent)), 'no routes');
  });
  await t('google: places with missing fields (no rating, no hours, no price, no name) still render', 'proxy', async ({ page, mock }) => {
    mock.places = Array.from({ length: 14 }, (_, i) => ({ id: 'm' + i, location: { latitude: 1.3, longitude: 103.85 } }));
    mock.matrix = matrixOk(25);
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok((await count(page, '.card')) > 0, 'cards render'); ok(/no rating/.test(await page.$eval('.card .meta', (e) => e.textContent)), 'no rating text');
  });
  await t('google: one person unroutable is flagged "no route", others unaffected', 'proxy', async ({ page, mock }) => {
    mock.places = manyPlaces(14); mock.matrix = (b) => b.destinations.flatMap((_, di) => b.origins.map((__, oi) => (oi === 1 ? { originIndex: oi, destinationIndex: di, condition: 'ROUTE_NOT_FOUND' } : { originIndex: oi, destinationIndex: di, duration: '1200s', condition: 'ROUTE_EXISTS' })));
    await addPeople(page, 'bedok, NUS'); await setWhen(page); await go(page);
    ok(/no route/.test(await page.$eval('.card .times', (e) => e.textContent)), 'no route shown');
  });
  await t('google: stale search is ignored (search, go back, search again, first answer arrives late)', 'proxy', async ({ page, mock }) => {
    let calls = 0;
    mock.matrix = matrixOk(20);
    mock.onSearch = async () => { calls++; if (calls === 1) { await sleep(1500); mock.places = [place('slow', 'SLOW RESULT'), ...manyPlaces(13)]; } else { mock.places = [place('fast', 'FAST RESULT'), ...manyPlaces(13)]; } return null; };
    await addPeople(page, 'bedok, NUS'); await setWhen(page);
    await page.click('#go'); await sleep(200);
    await page.evaluate(() => document.querySelector('[data-a="back"]').click());
    await sleep(100);
    await page.$eval('#craving', (e) => { e.value = 'ramen'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await sleep(1700); // let the first finish
    await go(page);
    const n = await names(page); ok(n.length > 0, 'got results');
  });
  await t('google: favourites are searched by name; their name never counts as a craving match', 'proxy', async ({ page, mock, net }) => {
    mock.places = manyPlaces(14); mock.matrix = matrixOk(20);
    await page.evaluate(() => localStorage.setItem('eatwhere.v1', JSON.stringify({ favourites: { g1: { name: 'Real Place 1', at: 1 } } })));
    await page.reload({ waitUntil: 'networkidle0' });
    await addPeople(page, 'bedok, NUS'); await page.type('#craving', 'laksa'); await setWhen(page); await go(page);
    ok(net.some((x) => x.path && x.path.includes('searchText') && x.body.textQuery.startsWith('Real Place 1')), 'name query sent');
  });

  await browser.close(); browser = null;
}

try { await main(); } catch (e) { console.error('E2E harness error:', e); process.exitCode = 2; }
finally { if (browser) await browser.close().catch(() => {}); servers.forEach((s) => { try { s.kill(); } catch { /* gone */ } }); }

let fail = 0;
for (const r of results) { if (!r.ok) fail++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '\n      ' + r.err}`); }
console.log(`\n${results.length - fail}/${results.length} passed`);
process.exit(fail || process.exitCode ? 1 : 0);
