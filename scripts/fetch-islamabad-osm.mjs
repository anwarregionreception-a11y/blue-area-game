// Fetch and compact OpenStreetMap roads/building footprints for Islamabad Capital Territory.
// Projection origin is Blue Area; 1 projected game unit = 1/0.07 metres.
// OSM data is © OpenStreetMap contributors, ODbL 1.0.
import { mkdir, writeFile } from 'node:fs/promises';

const endpoints = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
async function overpass(query) {
  let last;
  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 210000);
      const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'data=' + encodeURIComponent(query), signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`${endpoint}: HTTP ${res.status}`);
      return await res.json();
    } catch (e) { last = e; console.warn(String(e)); }
  }
  throw last || new Error('All Overpass endpoints failed');
}
const relations = await overpass('[out:json][timeout:60];relation["boundary"="administrative"]["name"~"Islamabad",i];out tags;');
const candidates = (relations.elements || []).filter(e => e.type === 'relation');
const boundary = candidates.find(e => /capital territory/i.test(e.tags?.name || '')) ||
  candidates.find(e => /Islamabad/i.test(e.tags?.name || '') && ['4','5'].includes(e.tags?.admin_level)) ||
  candidates.find(e => /Islamabad/i.test(e.tags?.name || ''));
if (!boundary) throw new Error('Could not identify Islamabad Capital Territory administrative boundary in OSM.');
console.log('Using OSM boundary:', boundary.id, boundary.tags);
const query = `[out:json][timeout:180];rel(${boundary.id});map_to_area->.ict;(way(area.ict)["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|track)$"];way(area.ict)["building"];);out body;>;out skel qt;`;
const raw = await overpass(query);
const nodes = new Map();
for (const e of raw.elements || []) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
const originLon = 73.057, originLat = 33.707, cosLat = Math.cos(originLat * Math.PI / 180), scale = 0.07;
const project = ([lon, lat]) => [
  Math.round((lon - originLon) * 111320 * cosLat * scale * 10) / 10,
  Math.round(-(lat - originLat) * 111320 * scale * 10) / 10
];
const roads = [], buildings = [];
for (const e of raw.elements || []) {
  if (e.type !== 'way' || !Array.isArray(e.nodes)) continue;
  const c = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(project);
  if (c.length < 2) continue;
  if (e.tags?.highway) roads.push({ t: e.tags.highway, c });
  else if (e.tags?.building && c.length >= 4 && buildings.length < 18000) {
    buildings.push({ c, l: Number(e.tags['building:levels'] || 0) || (Number(e.tags.height) ? Math.round(Number(e.tags.height) / 3) : 2) });
  }
}
if (roads.length < 100 || buildings.length < 100) throw new Error(`OSM extract looks incomplete: ${roads.length} roads, ${buildings.length} buildings`);
const output = { source: 'OpenStreetMap', license: 'ODbL-1.0', attribution: '© OpenStreetMap contributors', boundary: { id: boundary.id, name: boundary.tags.name, admin_level: boundary.tags.admin_level }, projection: { origin: [originLon, originLat], scale }, roads, buildings };
await mkdir('assets/data', { recursive: true });
await writeFile('assets/data/islamabad-map.json', JSON.stringify(output));
console.log(`Saved Islamabad OSM extract: ${roads.length} roads, ${buildings.length} buildings`);
