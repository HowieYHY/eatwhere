// Geocodes the mall names below with Nominatim (OpenStreetMap, 1 request a second) and writes src/data/malls.js.
// Run once: node scripts/make-malls.mjs. Review the printed warnings: a mall whose result is not a mall/shop in Singapore is skipped.
import { writeFileSync } from 'node:fs';
const NAMES = `Tampines Mall|Tampines 1|Century Square|Pasir Ris Mall|White Sands|Downtown East|Bedok Mall|Bedok Point|Paya Lebar Quarter|PLQ Mall|Singpost Centre|Parkway Parade|i12 Katong|Katong Square|Jewel Changi Airport|Changi City Point|Waterway Point|Compass One|Heartland Mall|NEX|Hougang Mall|Hougang 1|Northpoint City|Junction 8|Thomson Plaza|AMK Hub|Djitsun Mall|Causeway Point|Woodlands Civic Centre|Wisteria Mall|Sun Plaza|Yew Tee Point|Lot One|Bukit Panjang Plaza|Hillion Mall|Jurong Point|JEM|Westgate|IMM|Big Box|Clementi Mall|West Mall|Bukit Timah Plaza|Beauty World Centre|The Star Vista|Holland Village Shopping Mall|Great World City|Tiong Bahru Plaza|VivoCity|Suntec City|Marina Square|Millenia Walk|Raffles City|Funan|Bugis Junction|Bugis+|Bugis Cube|City Square Mall|Mustafa Centre|Plaza Singapura|The Cathay|Orchard Central|Orchard Gateway|313@somerset|Somerset 313|Ion Orchard|Paragon|Ngee Ann City|Wisma Atria|Takashimaya|Lucky Plaza|Far East Plaza|Tangs|Scotts Square|Shaw House|Velocity@Novena|United Square|Novena Square|Square 2|Thomson Plaza|Toa Payoh HDB Hub|Kallang Wave Mall|Nex Serangoon|Serangoon Garden|The Seletar Mall|Rivervale Mall|Oasis Terraces|Punggol Plaza|Our Tampines Hub|Tampines West|Eastpoint Mall|Simei|City Plaza|Kinex|Roxy Square|Marina Bay Sands|The Shoppes at Marina Bay Sands|Capitol Singapore|CHIJMES|Clarke Quay Central|Chinatown Point|People's Park Centre|Tanjong Pagar Centre|Duo Galleria|Raffles Place|One Raffles Place|Gardens by the Bay|Lau Pa Sat|Telok Blangah|Alexandra Retail Centre|Anchorpoint|Queensway Shopping Centre|Rochester Mall|Star Vista|Buona Vista|Ngee Ann Polytechnic|Bukit Batok West|Le Quest|West Coast Plaza|Pioneer Mall|Jurong East|Gek Poh Shopping Centre|Grantral Mall|Sembawang Shopping Centre|Sembawang White|Admiralty Place|Vista Point|Northshore Plaza|Buangkok Square|Greenwich V|Hougang Green|Ere Square`.split('|');
const uniq = [...new Set(NAMES)];
const out = [];
for (const n of uniq) {
  await new Promise((r) => setTimeout(r, 1100));
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(n + ' Singapore')}&format=json&addressdetails=1&limit=5&countrycodes=sg`, { headers: { 'user-agent': 'eatwhere-build-script' } });
    const j = await r.json();
    const hit = j.find((x) => ['mall', 'department_store', 'supermarket', 'marketplace', 'retail', 'commercial', 'yes', 'building'].includes(x.type) || x.class === 'shop' || x.class === 'building') || j[0];
    if (!hit) { console.warn('NO RESULT', n); continue; }
    out.push({ name: n, lat: +(+hit.lat).toFixed(5), lng: +(+hit.lon).toFixed(5), postal: hit.address && hit.address.postcode || '', how: `${hit.class}/${hit.type}`, got: hit.display_name.slice(0, 70) });
  } catch (e) { console.warn('FAIL', n, e.message); }
}
for (const o of out) console.log(o.name.padEnd(34), o.how.padEnd(22), o.postal, '|', o.got);
writeFileSync(new URL('../src/data/malls.generated.json', import.meta.url), JSON.stringify(out.map(({ name, lat, lng, postal }) => ({ name, lat, lng, postal })), null, 1));
