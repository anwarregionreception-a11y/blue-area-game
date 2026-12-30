// Fetch and compact OpenStreetMap roads/building footprints for Islamabad Capital Territory.
// Projection origin is Blue Area; 1 projected game unit = 1 metre.
// OSM data is © OpenStreetMap contributors, ODbL 1.0.
import { mkdir, writeFile } from 'node:fs/promises';

const endpoints = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter'
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function overpass(query) {
  let last;
  for (let attempt = 0; attempt < 8; attempt++) {
    const endpoint = endpoints[attempt % endpoints.length];
    try {
      if (attempt) await sleep(Math.min(60000, 8000 * attempt));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 210000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'accept': 'application/json',
          'user-agent': 'BlueAreaNights/0.3 (OpenStreetMap offline map build; https://github.com/anwarregionreception-a11y/blue-area-game)'
        },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`${endpoint}: HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
      console.warn(String(e));
    }
  }
  throw last || new Error('All Overpass endpoints failed');
}

// OSM relation 358002 is the Islamabad Capital Territory administrative boundary (admin_level 4).
const boundary = { id: 358002, tags: { name: 'Islamabad Capital Territory', admin_level: '4' } };
console.log('Using verified OSM administrative boundary:', boundary.id);
const query = `[out:json][timeout:180];rel(${boundary.id});map_to_area->.ict;(way(area.ict)["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|track)$"];way(area.ict)["building"];node(area.ict)["place"~"^(city|town|suburb|neighbourhood|village|locality)$"];node(area.ict)["tourism"~"^(attraction|museum|viewpoint)$"]["name"];node(area.ict)["historic"]["name"];node(area.ict)["amenity"="place_of_worship"]["name"];);out body;>;out skel qt;`;
const raw = await overpass(query);
const nodes = new Map();
for (const e of raw.elements || []) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
const originLon = 73.057, originLat = 33.707, cosLat = Math.cos(originLat * Math.PI / 180), scale = 1.0;
const project = ([lon, lat]) => [
  Math.round((lon - originLon) * 111320 * cosLat * scale * 10) / 10,
  Math.round(-(lat - originLat) * 111320 * scale * 10) / 10
];
const roads = [], buildings = [], places = [], landmarks = [];
for (const e of raw.elements || []) {
  if (e.type === 'node' && e.tags?.name && nodes.has(e.id)) {
    const [x,z] = project(nodes.get(e.id));
    if (e.tags.place) places.push({ name: e.tags.name, type: e.tags.place, x, z });
    if (e.tags.tourism || e.tags.historic || e.tags.amenity === 'place_of_worship')
      landmarks.push({ name: e.tags.name, type: e.tags.tourism || e.tags.historic || e.tags.amenity, x, z });
    if (e.tags.place || e.tags.tourism || e.tags.historic || e.tags.amenity === 'place_of_worship') continue;
  }
  if (e.type !== 'way' || !Array.isArray(e.nodes)) continue;
  const c = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(project);
  if (c.length < 2) continue;
  if (e.tags?.highway) roads.push({ t: e.tags.highway, c });
  else if (e.tags?.building && c.length >= 4 && buildings.length < 18000) {
    buildings.push({ c, l: Number(e.tags['building:levels'] || 0) || (Number(e.tags.height) ? Math.round(Number(e.tags.height) / 3) : 2) });
  }
}
if (roads.length < 100 || buildings.length < 100) throw new Error(`OSM extract looks incomplete: ${roads.length} roads, ${buildings.length} buildings`);
const output = { source: 'OpenStreetMap', license: 'ODbL-1.0', attribution: '© OpenStreetMap contributors', boundary: { id: boundary.id, name: boundary.tags.name, admin_level: boundary.tags.admin_level }, projection: { origin: [originLon, originLat], scale }, roads, buildings, places, landmarks };
await mkdir('assets/data', { recursive: true });
await writeFile('assets/data/islamabad-map.json', JSON.stringify(output));
console.log(`Saved Islamabad OSM extract: ${roads.length} roads, ${buildings.length} buildings`);
