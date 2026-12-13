// Area / neighbourhood / alias -> station name (must match a name in stations.js).
// Keys are lower-case. Towns with several stations default to the main interchange.
export const AREAS = {
  // North
  woodlands: 'Woodlands', 'woodlands n': 'Woodlands North', 'woodlands north': 'Woodlands North', 'woodlands s': 'Woodlands South',
  sembawang: 'Sembawang', yishun: 'Yishun', khatib: 'Khatib', canberra: 'Canberra', admiralty: 'Admiralty', marsiling: 'Marsiling',
  kranji: 'Kranji', 'yew tee': 'Yew Tee', 'choa chu kang': 'Choa Chu Kang', cck: 'Choa Chu Kang', 'bukit panjang': 'Bukit Panjang', bp: 'Bukit Panjang',
  'bukit gombak': 'Bukit Gombak', 'bukit batok': 'Bukit Batok', bb: 'Bukit Batok', 'ang mo kio': 'Ang Mo Kio', amk: 'Ang Mo Kio',
  'yio chu kang': 'Yio Chu Kang', ycks: 'Yio Chu Kang', thomson: 'Upper Thomson', 'upper thomson': 'Upper Thomson', springleaf: 'Springleaf',
  // North-east
  sengkang: 'Sengkang', sk: 'Sengkang', punggol: 'Punggol', buangkok: 'Buangkok', hougang: 'Hougang', kovan: 'Kovan', serangoon: 'Serangoon',
  'potong pasir': 'Potong Pasir', woodleigh: 'Woodleigh', bidadari: 'Woodleigh', lorong: 'Lorong Chuan', 'lorong chuan': 'Lorong Chuan',
  // Central
  bishan: 'Bishan', 'toa payoh': 'Toa Payoh', tpy: 'Toa Payoh', braddell: 'Braddell', novena: 'Novena', newton: 'Newton', balestier: 'Novena',
  caldecott: 'Caldecott', marymount: 'Marymount', 'sin ming': 'Marymount', orchard: 'Orchard', somerset: 'Somerset', dhoby: 'Dhoby Ghaut',
  'dhoby ghaut': 'Dhoby Ghaut', 'little india': 'Little India', 'farrer park': 'Farrer Park', bugis: 'Bugis', rochor: 'Rochor',
  'city hall': 'City Hall', 'raffles place': 'Raffles Place', cbd: 'Raffles Place', 'marina bay': 'Marina Bay', 'marina': 'Marina Bay',
  bayfront: 'Bayfront', 'clarke quay': 'Clarke Quay', chinatown: 'Chinatown', 'tanjong pagar': 'Tanjong Pagar', tg: 'Tanjong Pagar',
  'outram': 'Outram Park', 'outram park': 'Outram Park', 'tiong bahru': 'Tiong Bahru', redhill: 'Redhill', queenstown: 'Queenstown',
  harbourfront: 'HarbourFront', vivocity: 'HarbourFront', sentosa: 'HarbourFront', 'telok blangah': 'Telok Blangah', 'labrador park': 'Labrador Park',
  stevens: 'Stevens', 'botanic gardens': 'Botanic Gardens', 'bukit timah': 'Beauty World', 'beauty world': 'Beauty World', 'sixth avenue': 'Sixth Avenue',
  'tan kah kee': 'Tan Kah Kee', 'king albert park': 'King Albert Park', 'holland village': 'Holland Village', 'holland v': 'Holland Village',
  'farrer road': 'Farrer Road', 'tanglin': 'Orchard', 'dempsey': 'Orchard Boulevard', 'great world': 'Great World', 'robertson quay': 'Great World',
  // West
  'jurong east': 'Jurong East', je: 'Jurong East', jurong: 'Jurong East', 'boon lay': 'Boon Lay', pioneer: 'Pioneer', 'joo koon': 'Joo Koon',
  tuas: 'Joo Koon', lakeside: 'Lakeside', 'chinese garden': 'Chinese Garden', clementi: 'Clementi', dover: 'Dover', 'buona vista': 'Buona Vista',
  bv: 'Buona Vista', commonwealth: 'Commonwealth', 'one-north': 'one-north', 'one north': 'one-north', 'kent ridge': 'Kent Ridge', nus: 'Kent Ridge',
  'pasir panjang': 'Pasir Panjang', 'haw par villa': 'Haw Par Villa', ntu: 'Pioneer', 'nanyang technological university': 'Pioneer', sit: 'Dover',
  // East
  tampines: 'Tampines', 'tampines west': 'Tampines West', 'tampines east': 'Tampines East', 'pasir ris': 'Pasir Ris', pr: 'Pasir Ris', simei: 'Simei',
  'tanah merah': 'Tanah Merah', bedok: 'Bedok', 'bedok north': 'Bedok North', 'bedok reservoir': 'Bedok Reservoir', kembangan: 'Kembangan',
  eunos: 'Eunos', 'paya lebar': 'Paya Lebar', pl: 'Paya Lebar', aljunied: 'Aljunied', geylang: 'Aljunied', kallang: 'Kallang', lavender: 'Lavender',
  ubi: 'Ubi', 'kaki bukit': 'Kaki Bukit', mattar: 'Mattar', macpherson: 'MacPherson', 'tai seng': 'Tai Seng', bartley: 'Bartley',
  katong: 'Tanjong Katong', 'joo chiat': 'Marine Parade', 'marine parade': 'Marine Parade', siglap: 'Siglap', 'east coast': 'Marine Terrace',
  changi: 'Changi Airport', 'changi airport': 'Changi Airport', expo: 'Expo', 'upper changi': 'Upper Changi', 'changi business park': 'Expo',
  mountbatten: 'Mountbatten', dakota: 'Dakota', stadium: 'Stadium', 'nicoll highway': 'Nicoll Highway', promenade: 'Promenade', esplanade: 'Esplanade',
  'tanjong rhu': 'Tanjong Rhu', 'gardens by the bay': 'Gardens by the Bay', 'bayshore': 'Bayshore',
};

// Optional: split "bedok, tampines  NUS ; AMK" into raw entries.
export function splitAreas(text) {
  return String(text)
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
