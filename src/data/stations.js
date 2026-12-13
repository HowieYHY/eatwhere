// MRT stations: name|lat|lng|lines. Coordinates are approximate (within a few hundred metres),
// which is fine: people are rough areas, not exact addresses.
const RAW = `
Jurong East|1.3333|103.7423|NS EW
Bukit Batok|1.3490|103.7496|NS
Bukit Gombak|1.3588|103.7518|NS
Choa Chu Kang|1.3854|103.7443|NS
Yew Tee|1.3973|103.7473|NS
Kranji|1.4250|103.7619|NS
Marsiling|1.4326|103.7742|NS
Woodlands|1.4370|103.7865|NS TE
Admiralty|1.4406|103.8009|NS
Sembawang|1.4491|103.8200|NS
Canberra|1.4430|103.8297|NS
Yishun|1.4294|103.8350|NS
Khatib|1.4172|103.8329|NS
Yio Chu Kang|1.3818|103.8449|NS
Ang Mo Kio|1.3700|103.8496|NS
Bishan|1.3510|103.8485|NS CC
Braddell|1.3404|103.8468|NS
Toa Payoh|1.3327|103.8472|NS
Novena|1.3204|103.8438|NS
Newton|1.3127|103.8381|NS DT
Orchard|1.3043|103.8322|NS TE
Somerset|1.3002|103.8391|NS
Dhoby Ghaut|1.2993|103.8455|NS NE CC
City Hall|1.2931|103.8520|NS EW
Raffles Place|1.2840|103.8515|NS EW
Marina Bay|1.2763|103.8545|NS TE CC
Marina South Pier|1.2711|103.8630|NS
Pasir Ris|1.3731|103.9494|EW
Tampines|1.3544|103.9453|EW DT
Simei|1.3433|103.9533|EW
Tanah Merah|1.3276|103.9464|EW
Bedok|1.3240|103.9300|EW
Kembangan|1.3209|103.9129|EW
Eunos|1.3197|103.9033|EW
Paya Lebar|1.3177|103.8926|EW CC
Aljunied|1.3164|103.8829|EW
Kallang|1.3114|103.8714|EW
Lavender|1.3072|103.8630|EW
Bugis|1.3009|103.8559|EW DT
Tanjong Pagar|1.2766|103.8458|EW
Outram Park|1.2802|103.8396|EW NE TE
Tiong Bahru|1.2863|103.8270|EW
Redhill|1.2897|103.8168|EW
Queenstown|1.2943|103.8059|EW
Commonwealth|1.3025|103.7980|EW
Buona Vista|1.3071|103.7900|EW CC
Dover|1.3113|103.7786|EW
Clementi|1.3151|103.7653|EW
Chinese Garden|1.3422|103.7326|EW
Lakeside|1.3443|103.7208|EW
Boon Lay|1.3388|103.7060|EW
Pioneer|1.3375|103.6975|EW
Joo Koon|1.3277|103.6785|EW
Expo|1.3354|103.9615|EW DT
Changi Airport|1.3574|103.9886|EW
HarbourFront|1.2653|103.8223|NE CC
Chinatown|1.2846|103.8440|NE DT
Clarke Quay|1.2886|103.8465|NE
Little India|1.3066|103.8493|NE DT
Farrer Park|1.3123|103.8543|NE
Boon Keng|1.3195|103.8617|NE
Potong Pasir|1.3313|103.8688|NE
Woodleigh|1.3392|103.8708|NE
Serangoon|1.3498|103.8736|NE CC
Kovan|1.3601|103.8848|NE
Hougang|1.3712|103.8923|NE
Buangkok|1.3829|103.8929|NE
Sengkang|1.3916|103.8954|NE
Punggol|1.4053|103.9023|NE
Bras Basah|1.2967|103.8506|CC
Esplanade|1.2937|103.8555|CC
Promenade|1.2932|103.8611|CC DT
Nicoll Highway|1.2999|103.8636|CC
Stadium|1.3029|103.8754|CC
Mountbatten|1.3063|103.8826|CC
Dakota|1.3082|103.8886|CC
MacPherson|1.3267|103.8900|CC DT
Tai Seng|1.3358|103.8883|CC
Bartley|1.3425|103.8795|CC
Lorong Chuan|1.3516|103.8640|CC
Marymount|1.3486|103.8397|CC
Caldecott|1.3376|103.8396|CC TE
Botanic Gardens|1.3225|103.8153|CC DT
Farrer Road|1.3175|103.8076|CC
Holland Village|1.3121|103.7960|CC
Haw Par Villa|1.2823|103.7819|CC
Pasir Panjang|1.2762|103.7916|CC
Labrador Park|1.2723|103.8027|CC
Telok Blangah|1.2707|103.8097|CC
Kent Ridge|1.2935|103.7845|CC
one-north|1.2994|103.7873|CC
Bukit Panjang|1.3794|103.7615|DT
Cashew|1.3692|103.7645|DT
Hillview|1.3626|103.7676|DT
Hume|1.3546|103.7686|DT
Beauty World|1.3414|103.7758|DT
King Albert Park|1.3355|103.7832|DT
Sixth Avenue|1.3306|103.7968|DT
Tan Kah Kee|1.3258|103.8070|DT
Stevens|1.3200|103.8257|DT TE
Rochor|1.3037|103.8524|DT
Downtown|1.2795|103.8529|DT
Telok Ayer|1.2822|103.8484|DT
Fort Canning|1.2926|103.8445|DT
Bencoolen|1.2987|103.8505|DT
Jalan Besar|1.3052|103.8555|DT
Bendemeer|1.3139|103.8628|DT
Geylang Bahru|1.3213|103.8714|DT
Mattar|1.3267|103.8832|DT
Ubi|1.3300|103.8996|DT
Kaki Bukit|1.3349|103.9087|DT
Bedok North|1.3351|103.9179|DT
Bedok Reservoir|1.3365|103.9324|DT
Tampines West|1.3454|103.9382|DT
Tampines East|1.3565|103.9546|DT
Upper Changi|1.3416|103.9615|DT
Bayfront|1.2822|103.8591|DT CC
Woodlands North|1.4482|103.7853|TE
Woodlands South|1.4271|103.7948|TE
Springleaf|1.3975|103.8178|TE
Lentor|1.3849|103.8362|TE
Mayflower|1.3718|103.8368|TE
Bright Hill|1.3631|103.8329|TE
Upper Thomson|1.3546|103.8326|TE
Napier|1.3067|103.8186|TE
Orchard Boulevard|1.3019|103.8236|TE
Great World|1.2935|103.8317|TE
Havelock|1.2882|103.8346|TE
Maxwell|1.2806|103.8447|TE
Shenton Way|1.2791|103.8503|TE
Gardens by the Bay|1.2790|103.8634|TE
Tanjong Rhu|1.2946|103.8730|TE
Katong Park|1.2997|103.8897|TE
Tanjong Katong|1.3045|103.8943|TE
Marine Parade|1.3028|103.9057|TE
Marine Terrace|1.3070|103.9150|TE
Siglap|1.3135|103.9250|TE
Bayshore|1.3180|103.9410|TE
`;

export const STATIONS = RAW.trim()
  .split('\n')
  .map((l) => {
    const [name, lat, lng, lines] = l.split('|');
    return { name, lat: +lat, lng: +lng, lines: lines.split(' ') };
  });

export const STATION_BY_NAME = new Map(STATIONS.map((s) => [s.name.toLowerCase(), s]));

export function findStation(name) {
  return STATION_BY_NAME.get(String(name).trim().toLowerCase().replace(/\s+mrt$/, '')) || null;
}

// Rough last-train arrival time (minutes after midnight) per line. Approximate: a "check the app" hint only.
export const LAST_TRAIN_MIN = { NS: 23 * 60 + 50, EW: 23 * 60 + 50, NE: 23 * 60 + 45, CC: 23 * 60 + 45, DT: 23 * 60 + 45, TE: 23 * 60 + 45 };
