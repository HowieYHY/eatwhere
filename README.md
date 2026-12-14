# Eatwhere

Live: https://howieyhy.github.io/eatwhere/ (demo mode until the Google proxy is connected; redeploys on every push to `main`).

A personal, mobile-first web app for picking where to eat with friends in Singapore. Type rough areas for each person plus a craving. It ranks food places by how fair the public-transport trip is, Google rating, craving/cuisine match and average cost.

Working name: change `APP_NAME` in [src/config.js](src/config.js), the `<title>` in [index.html](index.html), and rename the repo with `gh repo rename`.

## Run it

```
npm install
npm run dev      # http://localhost:5173, demo mode
npm test         # scoring, opening hours, area lookup
npm run build
```

With no `VITE_PROXY_URL` the app runs in **demo mode**: 30 clearly labelled "Sample" places and estimated travel times, so every feature can be tried without a Google key.

## Test on your phone

Plug in an Android phone with USB debugging on, then run `powershell scripts/phone.ps1`. It forwards the port over the cable (`adb reverse`), starts the dev server and opens the app in Chrome on the phone. Edits hot-reload. No Wi-Fi is needed and nothing is exposed on the network. The script only opens the URL; it sends no taps.

## Real data (Google)

All Google calls go through a small Cloudflare Worker that holds the key ([worker/](worker/)). The app only uses the new APIs: Places API (New) Text Search and Routes API `computeRouteMatrix` (TRANSIT).

1. In Google Cloud, enable Places API (New) and Routes API. Create a key restricted to those two APIs. Set a budget alert and a quota cap.
2. `cd worker && npx wrangler secret put GOOGLE_API_KEY`
3. Set `ALLOWED_ORIGIN` in `worker/wrangler.toml` to your site's origin, then `npx wrangler deploy`.
4. Build the front end with `VITE_PROXY_URL=https://<your-worker>.workers.dev npm run build` and set the same URL as the repository variable `VITE_PROXY_URL` (Settings > Secrets and variables > Actions > Variables) so the Pages build picks it up.

Spend guard: Google does not allow lowering Places daily quotas, so the Worker counts upstream calls in a KV namespace bound as `CAP` and refuses past `DAILY_CAP` (default 300) per day. A budget alert (SGD 10/month) is set on the billing account too. On a free-trial billing account nothing is charged until you upgrade.

Cost control: search and matrix results are cached for an hour (browser session and the Worker's edge cache); only the top ~20 pre-filtered candidates go to the transit matrix; re-ranking, presets and sliders never call the API.

## How it ranks

Hard filters first (closed at meetup time, over budget, dietary, "not again", eaten at recently), then four 0–1 sub-scores combined with preset weights. Constants (15/60 min, rating prior, price bands, weeks hidden) are in [src/config.js](src/config.js).

- **Fairness**: longest single trip, 1 at ≤15 min falling to 0 at ≥60 min, small tie-break on total minutes. Times are shown as ±5 min ranges because origins are station estimates.
- **Rating**: weighted so few-review places can't dominate, scaled from 3.5–5.0.
- **Match**: craving and cuisine; favourites get +0.2.
- **Affordability**: 1 at $0 down to 0 at the budget cap; unknown cost scores 0.5.
- Rainy-day toggle adds +0.1 for malls or sheltered MRT access (an estimate).

Code: [src/lib/scoring.js](src/lib/scoring.js).

## Known limits

- Halal and vegetarian are keyword matches, always shown with a "Verify" flag.
- Last-train times are rough per-line values, labelled as a heads-up only.
- Mall / sheltered access is estimated from the address and distance to the nearest station.
- Favourites join the search by name query; a favourite outside the search radius is not forced in.
- Area names not in the built-in table are geocoded with OneMap (no key) and snapped to the nearest station; if that fails you pick a station by hand.
- Data stays in your browser (localStorage): saved groups, favourites, history, "not again". Only place ids and names are stored. Use Export JSON in Settings to back up.
- Map tiles are the public OpenStreetMap server, fine for personal use. Check Google's terms on map and attribution rules before showing Google data on a non-Google map.

## Layout

```
src/data      MRT stations, area aliases, dish dictionary
src/lib       scoring, opening hours, area resolver, storage
src/api       demo provider, Google provider, search orchestration
worker/       Cloudflare Worker proxy
```

## Install as an app

The site is a PWA (`public/manifest.webmanifest`, `public/sw.js`, icons from `scripts/make-icons.mjs`). On Android Chrome open the live URL, then menu → **Install app**. The service worker caches only the app's own files; Google and proxy calls always go to the network. Bump `CACHE` in `public/sw.js` only if the cache logic itself changes.
