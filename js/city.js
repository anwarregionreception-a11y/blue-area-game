// Blue Area world: roads, plazas, street furniture, landmarks and sky.
// Static geometry is merged per material and per 130 m chunk to keep draw calls low.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const VX = [-120, 0, 120];          // north-south roads (x). 0 is Jinnah Avenue
export const HZ = [-180, -60, 60, 180];    // east-west roads (z)
export const LIMIT = 35000; // Full ICT play area; coordinates are projected from OSM.
export const halfW = x => (x === 0 ? 14 : 7);
export const solids = [];                  // {x0,x1,z0,z1}
const solidGrid = new Map(), SOLID_CELL = 100;
export function registerSolid(s) {
  solids.push(s);
  for (let x = Math.floor(s.x0 / SOLID_CELL); x <= Math.floor(s.x1 / SOLID_CELL); x++) {
    for (let z = Math.floor(s.z0 / SOLID_CELL); z <= Math.floor(s.z1 / SOLID_CELL); z++) {
      const key = x + ':' + z;
      if (!solidGrid.has(key)) solidGrid.set(key, []);
      solidGrid.get(key).push(s);
    }
  }
  return s;
}
export function nearbySolids(x, z, r = 1) {
  const found = new Set();
  for (let ix = Math.floor((x-r)/SOLID_CELL); ix <= Math.floor((x+r)/SOLID_CELL); ix++)
    for (let iz = Math.floor((z-r)/SOLID_CELL); iz <= Math.floor((z+r)/SOLID_CELL); iz++)
      for (const s of solidGrid.get(ix + ':' + iz) || []) found.add(s);
  return found;
}
export const signals = { ns: null, ew: null, phase: 'ns', t: 0 };

let seed = 20;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[(rnd() * a.length) | 0];
const solid = (x, z, w, d) => registerSolid({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
export const hits = (x, z, r) => Math.abs(x) > LIMIT || Math.abs(z) > LIMIT ||
  [...nearbySolids(x, z, r)].some(s => x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r);

export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const noise = (g, w, h, base, dots, n) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { g.fillStyle = pick(dots); g.fillRect(rnd() * w, rnd() * h, 2, 2); }
};

const lambert = o => new THREE.MeshLambertMaterial(o);
const basic = o => new THREE.MeshBasicMaterial(o);
const colorCache = {};
export const paint = c => colorCache[c] || (colorCache[c] = lambert({ color: c }));

export const osmRoads = [];
export const osmPlaces = [];
export const osmLandmarks = [];
const buckets = new Map();
function add(geo, material, x, y, z, ry = 0, cast = false) {
  if (ry) geo.rotateY(ry);
  geo.translate(x, y, z);
  const key = material.uuid + ':' + Math.floor(x / 130) + ':' + Math.floor(z / 130) + ':' + cast;
  if (!buckets.has(key)) buckets.set(key, { material, cast, list: [] });
  buckets.get(key).list.push(geo.index ? geo.toNonIndexed() : geo);
}
// box whose UVs repeat every `tile` metres, so windows keep one size on every building
function boxGeo(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv, size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = size[(i / 4) | 0];
      uv.setXY(i, uv.getX(i) * u / tile, uv.getY(i) * v / tile);
    }
  }
  return g;
}
const box = (w, h, d, m, x, y, z, cast, tile) => add(boxGeo(w, h, d, tile), m, x, y, z, 0, cast);
const cyl = (rt, rb, h, seg, m, x, y, z, cast) => add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, 0, cast);

function makeMaterials() {
  const road = canvasTex(512, 512, (g, w, h) => {
    noise(g,w,h,'#393a40',['#48494e','#2d3036','#55545a','#34363b'],5200);
    // Fine asphalt aggregate, repaired patches and faint tyre scuffs.
    for(let i=0;i<170;i++){
      const x=rnd()*w,y=rnd()*h;
      g.strokeStyle=i%3?'#171a2080':'#85817a55'; g.lineWidth=0.5+rnd()*1.4;
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+(rnd()-0.5)*34,y+(rnd()-0.5)*18); g.stroke();
    }
    for(let i=0;i<8;i++){
      const x=rnd()*w,y=rnd()*h;
      g.fillStyle='#24262b55'; g.beginPath(); g.ellipse(x,y,10+rnd()*18,4+rnd()*8,rnd(),0,Math.PI*2); g.fill();
    }
  },true);
  const walk = canvasTex(128, 128, (g, w, h) => {
    noise(g, w, h, '#a9969b', ['#b9a7aa', '#968489'], 500);
    g.strokeStyle = '#776870'; g.lineWidth = 2;
    for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  }, true);
  const grass = canvasTex(256, 256, (g, w, h) => noise(g, w, h, '#3f6b42', ['#4b7d49', '#365c3b', '#5a8a4c', '#2f5336'], 3500), true);
  const facade = (wall, frame) => {
    const lit = [];
    for (let i = 0; i < 16; i++) lit.push(rnd() < 0.42 ? pick(['#ffd58a', '#ffe9b8', '#9fe6ff']) : null);
    const draw = emissive => (g, w, h) => {
      g.fillStyle = emissive ? '#000' : wall; g.fillRect(0, 0, w, h);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const x = c * 64 + 8, y = r * 64 + 12, l = lit[r * 4 + c];
        if (!emissive) {
          g.fillStyle = frame; g.fillRect(x - 3, y - 3, 54, 46);
          const gr = g.createLinearGradient(x, y, x + 48, y + 40);
          gr.addColorStop(0, '#31466e'); gr.addColorStop(0.5, '#b56f93'); gr.addColorStop(1, '#2a3558');
          g.fillStyle = gr; g.fillRect(x, y, 48, 40);
          g.fillStyle = frame; g.fillRect(x + 23, y, 3, 40);
          g.fillStyle = '#0003'; g.fillRect(0, r * 64 + 58, w, 6);
        }
        if (l) { g.fillStyle = l; g.fillRect(x + 1, y + 1, 21, 38); g.fillRect(x + 27, y + 1, 20, 38); }
      }
    };
    const map = canvasTex(256, 256, draw(false), true), em = canvasTex(256, 256, draw(true), true);
    return new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 0.72, roughness: 0.78, metalness: 0.08 });
  };
  const shopfront = canvasTex(256, 128, g => {
    g.fillStyle = '#2b2035'; g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 3; i++) {
      const x = 6 + i * 84, gr = g.createLinearGradient(0, 20, 0, 128);
      gr.addColorStop(0, '#ffe2a6'); gr.addColorStop(1, '#c9745a');
      g.fillStyle = gr; g.fillRect(x, 18, 76, 110);
      g.fillStyle = '#3a2440';
      for (let k = 0; k < 7; k++) g.fillRect(x + 6 + k * 10, 70 + rnd() * 30, 7, 58);
      g.fillRect(x + 37, 18, 3, 110); g.fillRect(x, 48, 76, 3);
    }
  }, true);
  return {
    road: new THREE.MeshStandardMaterial({ map: road, roughness: 0.96, metalness: 0.02 }),
    walk: new THREE.MeshStandardMaterial({ map: walk, roughness: 0.9 }),
    grass: new THREE.MeshStandardMaterial({ map: grass, roughness: 1.0 }),
    facades: [facade('#cbb79c', '#6d5d52'), facade('#7b8fb0', '#2f3d5c'), facade('#b8705c', '#5a2f2a'), facade('#e6dfd2', '#8a8078'), facade('#3f5f7a', '#1d2c40')],
    shop: basic({ map: shopfront, color: 0xdddddd }),
    white: paint(0xf1eef5), yellow: basic({ color: 0xffc93f }), line: basic({ color: 0xe9e4ee }),
    curb: paint(0xd9d2dc), dark: paint(0x2b2737), metal: paint(0x6d6a7c), trunk: paint(0x6b4a3a),
    leaf: paint(0x2f7a48), leaf2: paint(0x44935a), lamp: basic({ color: 0xfff0c0 }),
    cyan: basic({ color: 0x4fd8ff }), pink: basic({ color: 0xff4fa3 }),
  };
}

const signCache = {};
function sign(text, color, w, x, y, z, ry, bg = '#160a2e') {
  const key = text + color + bg;
  const m = signCache[key] || (signCache[key] = basic({ map: canvasTex(512, 96, g => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(5, 5, 502, 86);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 50px system-ui, sans-serif'; g.fillText(text, 256, 51, 478);
  }) }));
  add(new THREE.PlaneGeometry(w, w * 96 / 512), m, x, y, z, ry);
}

function roads(M) {
  const ground = new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2);
  const uv = ground.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 110, uv.getY(i) * 110);
  add(ground, M.grass, 0, -0.06, 0);
  const slab = (w, d, m, x, z, y, tile) => {
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), u = g.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w / tile, u.getY(i) * d / tile);
    add(g, m, x, y, z);
  };
  const L = 520; // Keep the original Blue Area showcase roads local; OSM supplies the wider network.
  for (const x of VX) slab(halfW(x) * 2, L, M.road, x, 0, 0.02, 10);
  for (const z of HZ) slab(L, 14, M.road, 0, z, 0.03, 10);
  const nearH = (v, pad) => HZ.some(z => Math.abs(v - z) < pad);
  const nearV = (v, pad) => VX.some(x => Math.abs(v - x) < halfW(x) + pad - 7);
  // footpaths and curbs, broken at every crossing
  const zs = [-260, ...HZ, 260], xs = [-260, ...VX, 260];
  for (const x of VX) for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i] + (i ? 7 : 0), b = zs[i + 1] - (i < zs.length - 2 ? 7 : 0);
    for (const s of [-1, 1]) {
      slab(5, b - a, M.walk, x + s * (halfW(x) + 2.5), (a + b) / 2, 0.1, 4);
      box(0.3, 0.22, b - a, M.curb, x + s * (halfW(x) + 0.1), 0.11, (a + b) / 2);
    }
  }
  for (const z of HZ) for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i] + (i ? halfW(xs[i]) + 5 : 0), b = xs[i + 1] - (i < xs.length - 2 ? halfW(xs[i + 1]) + 5 : 0);
    for (const s of [-1, 1]) {
      slab(b - a, 5, M.walk, (a + b) / 2, z + s * 9.5, 0.1, 4);
      box(b - a, 0.22, 0.3, M.curb, (a + b) / 2, 0.11, z + s * 7.1);
    }
  }
  // lane markings
  for (let t = -256; t < 256; t += 8) {
    if (!nearH(t, 14)) {
      for (const x of [-7.5, 7.5]) box(0.18, 0.02, 3.5, M.line, x, 0.05, t);
      for (const x of [-120, 120]) box(0.2, 0.02, 3.5, M.yellow, x, 0.05, t);
    }
    if (!nearV(t, 12)) for (const z of HZ) box(3.5, 0.02, 0.2, M.yellow, t, 0.06, z);
  }
  // Jinnah Avenue: solid edge lines, planted divider, zebra crossings and stop lines
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i] + (i ? 14 : 0), b = zs[i + 1] - (i < zs.length - 2 ? 14 : 0), len = b - a, z = (a + b) / 2;
    for (const x of [-13.2, -1.9, 1.9, 13.2]) box(0.18, 0.02, len, x * x < 4 ? M.yellow : M.line, x, 0.05, z);
    box(2.4, 0.35, len, M.curb, 0, 0.17, z);
    box(1.9, 0.1, len - 0.6, M.grass, 0, 0.38, z);
    for (let p = a + 5; p < b - 3; p += 9) {
      add(new THREE.SphereGeometry(0.75, 7, 5), p % 2 > 0 ? M.leaf : M.leaf2, 0, 0.9, p);
    }
  }
  for (const z of HZ) for (const s of [-1, 1]) {
    for (let x = -12.5; x <= 12.5; x += 2.1) if (Math.abs(x) > 1.5) box(1.1, 0.02, 3.6, M.line, x, 0.07, z + s * 10);
    box(12, 0.02, 0.45, M.line, s * 7.6, 0.07, z + s * 12.8);
  }
}

function plaza(M, x, z, w, d, h, face, name, color) {
  const fm = pick(M.facades);
  // ground floor shops, upper floors, parapet and rooftop details
  box(w - 0.6, 4, d - 0.6, M.shop, x, 2, z, false, 4.6);
  box(w, h - 4.4, d, fm, x, 4.4 + (h - 4.4) / 2, z, true, 12.8);
  // Architectural facade pass: recessed glazing, concrete mullions, balcony slabs,
  // roof parapets and AC/service details replace the plain low-poly wall faces.
  const floors = Math.max(2, Math.floor((h - 4) / 3.25));
  const bays = Math.max(2, Math.floor(d / 4.2));
  const glass = lambert({ color: 0x66859b, emissive: 0x172b3b, emissiveIntensity: 0.18 });
  const frame = paint(0xd8d3c8), balcony = paint(0x9a9a96), shadowGlass = paint(0x263e50);
  for (let f = 0; f < floors; f++) {
    const fy = 6.0 + f * ((h - 7) / floors);
    for (let b = 0; b < bays; b++) {
      const pz = z - d / 2 + (b + 0.5) * d / bays;
      const ww = Math.min(2.15, d / bays * 0.66), wh = Math.min(1.65, (h - 7) / floors * 0.55);
      // Main street-facing glazed window and inset dark reveal.
      box(0.09, wh + 0.24, ww + 0.24, frame, x + face * (w / 2 + 0.055), fy, pz, true);
      box(0.055, wh, ww, glass, x + face * (w / 2 + 0.11), fy, pz);
      box(0.045, wh, 0.055, frame, x + face * (w / 2 + 0.145), fy, pz);
      box(0.06, 0.055, ww, frame, x + face * (w / 2 + 0.145), fy, pz);
      // A narrow balcony on alternating bays adds real facade depth.
      if ((b + f) % 2 === 0 && h > 17) {
        box(0.72, 0.12, ww + 0.45, balcony, x + face * (w / 2 + 0.42), fy - wh * 0.62, pz, true);
        box(0.55, 0.65, 0.07, frame, x + face * (w / 2 + 0.78), fy - wh * 0.25, pz - ww * 0.48);
        box(0.55, 0.65, 0.07, frame, x + face * (w / 2 + 0.78), fy - wh * 0.25, pz + ww * 0.48);
        box(0.055, 0.07, ww, frame, x + face * (w / 2 + 0.78), fy + wh * 0.08, pz);
      }
    }
  }
  // Visible side-wall windows and vertical expansion joints.
  const sideBays = Math.max(2, Math.floor(w / 5));
  for (let side = -1; side <= 1; side += 2) for (let f = 0; f < floors; f++) {
    const fy = 6 + f * ((h - 7) / floors);
    for (let b = 0; b < sideBays; b++) {
      const px = x - w / 2 + (b + 0.5) * w / sideBays;
      box(0.07, 1.35, 1.55, shadowGlass, px, fy, z + side * (d / 2 + 0.04));
      box(0.08, 0.07, 1.7, frame, px, fy + 0.72, z + side * (d / 2 + 0.08));
    }
  }
  // Rooftop plant rooms, water tanks and parapet cap.
  box(w + 1.2, 0.5, d + 1.2, M.curb, x, 4.3, z, true);
  box(w + 0.5, 0.9, d + 0.5, M.dark, x, h + 0.35, z, true);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.6, h, 0.6, M.curb, x + sx * w / 2, h / 2, z + sz * d / 2);
  for (let i = 0; i < 3; i++) box(2 + rnd() * 2, 1.4, 2 + rnd() * 2, M.metal, x + (rnd() - 0.5) * (w - 6), h + 1.4, z + (rnd() - 0.5) * (d - 6));
  cyl(1.2, 1.2, 1.8, 8, M.dark, x + w / 4, h + 1.8, z - d / 4);
  solid(x, z, w, d);
  // awning and sign boards on the road-facing side
  const aw = pick([M.pink, M.cyan, paint(0xd8563f), paint(0x2f8a70)]);
  const fx = x + face * (w / 2 + 0.7);
  box(1.6, 0.18, d - 2, aw, fx, 3.7, z);
  sign(name, color, Math.min(d - 3, 15), x + face * (w / 2 + 0.75), 5.6, z, face * Math.PI / 2);
  if (h > 20) sign(name.split(' ')[0], '#ffffff', Math.min(d - 6, 11), x + face * (w / 2 + 0.32), h - 2.5, z, face * Math.PI / 2, '#22407a');
  sign(name, color, Math.min(w - 3, 14), x, 5.6, z + d / 2 + 0.35, 0);
}

const NAMES = [['CAPITAL BANK', '#6dff9b'], ['BLUE AREA PLAZA', '#4fd8ff'], ['KABAB HOUSE', '#ffb347'], ['MOBILE MARKET', '#ff4fa3'],
  ['MARGALLA BANK', '#ffd23f'], ['BOOK POINT', '#c9a0ff'], ['بلیو ایریا', '#4fd8ff'], ['PIZZA CORNER', '#ff7a5c'], ['TRAVEL OFFICE', '#6dffe0'], ['FOOD STREET', '#ff4fa3']];

function buildings(M) {
  let n = 0;
  const zs = HZ;
  for (let i = 0; i < zs.length - 1; i++) for (const side of [-1, 1]) {
    if (side === -1 && i === 1) { gardenBlock(M, -60, 0); continue; }
    const z0 = zs[i] + 16, z1 = zs[i + 1] - 16;
    // two rows: facing Jinnah Avenue and facing the outer road
    for (const [cx, face] of [[side * 33, -side], [side * 98, side]]) {
      for (let k = 0; k < 4; k++) {
        const d = (z1 - z0) / 4, z = z0 + d * (k + 0.5), [name, col] = NAMES[n++ % NAMES.length];
        plaza(M, cx, z, 18 + rnd() * 4, d - 2.5, face === -side ? 14 + rnd() * 22 : 10 + rnd() * 12, face, name, col);
      }
    }
    for (let k = 0; k < 2; k++) plaza(M, side * 65.5, zs[i] + 34 + k * 52, 24, 30, 22 + rnd() * 30, -side, pick(NAMES)[0], '#4fd8ff');
  }
}

function gardenBlock(M, cx, cz) {
  // parking and chai dhaba beside the avenue
  box(46, 0.08, 56, M.road, -42, 0.04, cz - 10);
  for (let z = -36; z <= 14; z += 5) box(9, 0.02, 0.15, M.line, -24, 0.1, z);
  const x = -27, z = 31;
  box(18, 0.16, 18, M.walk, x, 0.08, z);
  for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(0.12, 0.12, 3.6, 6, M.trunk, x + a * 5, 1.8, z + b * 4);
  for (let i = 0; i < 8; i++) box(1.4, 0.2, 9.6, i % 2 ? M.pink : M.white, x - 4.9 + i * 1.4, 3.7, z, true);
  box(1.4, 1.1, 6, paint(0x8a4b32), x - 3.5, 0.6, z, true); solid(x - 3.5, z, 1.4, 6);
  for (const k of [-2, 0, 2]) { cyl(0.34, 0.45, 0.55, 10, M.metal, x - 3.5, 1.45, z + k); cyl(0.05, 0.05, 0.3, 5, M.metal, x - 3.5, 1.85, z + k); }
  for (const k of [-4.5, 0, 4.5]) {
    cyl(0.9, 0.9, 0.08, 12, paint(0xc9a06a), x + 3, 0.85, z + k); cyl(0.08, 0.2, 0.8, 6, M.dark, x + 3, 0.42, z + k);
    for (const s of [-1.3, 1.3]) { box(0.6, 0.12, 0.6, paint(0xd8363f), x + 3 + s, 0.55, z + k); cyl(0.2, 0.3, 0.5, 6, paint(0xd8363f), x + 3 + s, 0.27, z + k); }
  }
  sign('چائے ڈھابہ  CHAI DHABA', '#ffd23f', 10, x + 5.3, 4.6, z, Math.PI / 2, '#7a1f3f');
  box(0.2, 0.2, 9, M.lamp, x + 5.2, 3.45, z);
  plaza(M, -92, -18, 26, 44, 30, 1, 'BLUE AREA TOWER', '#4fd8ff');
  plaza(M, -92, 28, 26, 26, 18, 1, 'FOOD STREET', '#ff4fa3');
}

const glowPoints = [];
function streetFurniture(M) {
  const lamp = (x, z, dx) => {
    cyl(0.12, 0.18, 8, 6, M.metal, x, 4, z);
    box(Math.abs(dx) + 0.2, 0.12, 0.12, M.metal, x + dx / 2, 8, z);
    box(0.9, 0.18, 0.45, M.lamp, x + dx, 7.9, z);
    glowPoints.push(x + dx, 7.7, z);
  };
  const clear = z => !HZ.some(h => Math.abs(z - h) < 16);
  for (let z = -245; z <= 245; z += 26) if (clear(z)) {
    for (const s of [-1, 1]) lamp(s * 15, z, -s * 2.4);
    for (const x of [-120, 120]) lamp(x + 8, z + 8, -2);
  }
  // trees along every footpath
  const tree = (x, z) => {
    // Layered broad-canopy street tree: visible trunk, branching limbs and
    // overlapping foliage clusters rather than a single low-poly green blob.
    const height = 2.8 + rnd() * 0.7;
    cyl(0.16, 0.25, height, 8, M.trunk, x, height / 2, z, true);
    for (let b = 0; b < 4; b++) {
      const a = b * Math.PI / 2 + rnd() * 0.35;
      const bx = x + Math.cos(a) * 0.8, bz = z + Math.sin(a) * 0.8;
      const limb = new THREE.CylinderGeometry(0.045, 0.09, 1.8, 6);
      limb.rotateZ(Math.PI / 2 - 0.62); add(limb, M.trunk, (x + bx) / 2, height + 0.45, (z + bz) / 2, a, true);
      add(new THREE.SphereGeometry(1.45 + rnd() * 0.35, 10, 8), b % 2 ? M.leaf : M.leaf2,
        x + Math.cos(a) * 1.05, height + 1.05 + rnd() * 0.45, z + Math.sin(a) * 1.05, rnd() * 3, true);
    }
    add(new THREE.SphereGeometry(1.35, 10, 8), M.leaf2, x, height + 1.65, z, rnd() * 3, true);
    // Low planted verge shrubs make footpaths and medians feel landscaped.
    for (let q = 0; q < 3; q++) add(new THREE.SphereGeometry(0.42, 8, 6),
      q % 2 ? M.leaf : M.leaf2, x + (q - 1) * 0.62, 0.48, z + 1.7, rnd() * 2, true);
  };
  for (let z = -238; z <= 240; z += 13) if (clear(z)) {
    for (const s of [-1, 1]) if (Math.floor((z + 238) / 13) % 2) tree(s * 18, z);
    for (const x of [-132, -108, 108, 132]) if (rnd() > 0.35) tree(x, z);
  }
  // traffic signals at the avenue crossings
  signals.ns = basic({ color: 0x33ff77 }); signals.ew = basic({ color: 0xff3344 });
  for (const z of HZ) for (const s of [-1, 1]) {
    const px = s * 15.2, pz = z + s * 13;
    cyl(0.14, 0.18, 6, 6, M.dark, px, 3, pz);
    box(5.5, 0.14, 0.14, M.dark, px - s * 2.7, 5.9, pz);
    box(0.6, 1.5, 0.5, M.dark, px - s * 5, 5.4, pz);
    add(new THREE.SphereGeometry(0.23, 8, 6), signals.ns, px - s * 5, 5.75, pz + s * 0.3);
    box(0.5, 1.5, 0.6, M.dark, px, 4.4, pz - s * 0.4);
    add(new THREE.SphereGeometry(0.23, 8, 6), signals.ew, px - s * 0.3, 4.75, pz - s * 0.4);
  }
  // road signs, gantry and benches
  const gantry = (z, text) => {
    for (const s of [-1, 1]) cyl(0.25, 0.25, 7.5, 8, M.metal, s * 14.8, 3.75, z);
    box(30, 0.3, 0.3, M.metal, 0, 7.4, z);
    sign(text, '#ffffff', 11, -7, 6.7, z + 0.25, 0, '#0b6b3a');
    sign('مارگلہ روڈ  MARGALLA ROAD', '#ffffff', 11, 7, 6.7, z + 0.25, 0, '#0b6b3a');
  };
  gantry(20, 'JINNAH AVENUE ↑'); gantry(-100, 'CENTAURUS ← ');
  for (let z = -220; z < 240; z += 55) if (clear(z)) for (const s of [-1, 1]) {
    box(0.6, 0.1, 2.4, M.trunk, s * 17.6, 0.65, z); box(0.1, 0.6, 2.4, M.trunk, s * 17.9, 1, z);
    for (const k of [-1, 1]) box(0.5, 0.55, 0.12, M.dark, s * 17.6, 0.35, z + k);
  }
}

function landmarks(M) {
  // Centaurus Mall: three stepped glass towers, illuminated mullions and a broad retail podium.
  const cx=-666, cz=-99;
  const tower=(dx,h,w)=>{
    add(boxGeo(w,h,15,8.5),M.facades[4],cx+dx,10+h/2,cz,0,true);
    for(const side of [-1,1]){
      box(0.42,h,0.42,M.cyan,cx+dx+side*(w/2-0.2),10+h/2,cz+7.72,true);
      box(0.28,h,0.28,M.cyan,cx+dx+side*(w/2-0.2),10+h/2,cz-7.72,true);
    }
    for(let floor=1;floor<h/4;floor++) box(w+0.15,0.16,15.25,M.curb,cx+dx,10+floor*4,cz,true);
    for(const face of [-1,1]) for(let col=-1;col<=1;col++) box(0.12,h-3,0.08,M.cyan,cx+dx+col*(w/3),10+h/2,cz+face*7.62,true);
    box(w+0.8,0.75,16.2,M.cyan,cx+dx,10+h,cz,true);
    add(new THREE.CylinderGeometry(w*0.49,w*0.52,2.2,20),M.white,cx+dx,11+h,cz);
  };
  box(82,10,42,M.shop,cx,5,cz,true,7);
  box(84,0.9,44,M.curb,cx,10.2,cz,true);
  box(82,2.4,1.2,M.dark,cx,3.4,cz+21.2,true);
  for(let bay=0;bay<12;bay++){
    const x=cx-37+bay*6.7;
    box(5.6,4.2,0.16,M.facades[1],x,5.4,cz+21.9,true);
    box(5.8,0.22,0.5,M.cyan,x,7.6,cz+21.7,true);
  }
  tower(-25,66,14); tower(0,78,15); tower(25,66,14);
  box(70,4,10,M.facades[1],cx,12,cz-22,true,7);
  sign('THE CENTAURUS','#4fd8ff',34,cx,16,cz+22.1,0);
  solid(cx,cz,84,44);

  // Faisal Mosque: central tent roof, prayer hall, landscaped court and four minarets.
  const mx=-1844,mz=-2527,white=paint(0xf6f1fa),stone=paint(0xd8d0e0);
  box(142,2.2,112,stone,mx,1.1,mz,true);
  box(112,0.9,84,paint(0xeee9e0),mx,2.65,mz,true);
  box(82,17,58,white,mx,11.4,mz,true);
  box(84,11,1,M.facades[1],mx,10.7,mz+29.2,true);
  box(84,11,1,M.facades[1],mx,10.7,mz-29.2,true);
  for(let col=-5;col<=5;col++){
    const x=mx+col*7.2;
    box(0.24,10.5,0.2,M.curb,x,10.6,mz+29.8,true);
    box(0.24,10.5,0.2,M.curb,x,10.6,mz-29.8,true);
  }
  add(new THREE.ConeGeometry(39,38,4,1),white,mx,29,mz,Math.PI/4,true);
  box(10,1.2,10,M.curb,mx,47.8,mz,true);
  for(let k=0;k<4;k++){
    const a=k*Math.PI/2,x=mx+Math.cos(a)*22,z=mz+Math.sin(a)*22;
    add(new THREE.ConeGeometry(4.2,25,4,1),white,x,17.5,z,-Math.PI/4,true);
  }
  for(const sx of [-1,1]) for(const sz of [-1,1]){
    const x=mx+sx*57,z=mz+sz*43;
    box(5,1.5,5,stone,x,3,z,true);
    cyl(1.25,1.7,61,12,white,x,34.2,z,true);
    cyl(1.55,1.55,1,12,M.curb,x,53,z,true);
    cyl(1.9,1.9,1,12,white,x,55,z,true);
    cyl(0.8,1,9,10,white,x,60,z,true);
    add(new THREE.ConeGeometry(0.85,3.4,10),white,x,66.2,z,0,true);
  }
  for(let i=-5;i<=5;i++){
    box(0.18,0.08,92,M.curb,mx+i*11,2.25,mz,true);
    box(132,0.08,0.18,M.curb,mx,2.25,mz+i*8.2,true);
  }
  box(4,2.4,48,M.white,mx-72,1.2,mz,true);
  box(4,2.4,48,M.white,mx+72,1.2,mz,true);
  // Margalla Hills: two ridges
  const hill = (color, z, hmin, hmax, step, r) => {
    const m = lambert({ color, flatShading: true });
    for (let x = -9000; x <= 9000; x += step) {
      const h = hmin + rnd() * (hmax - hmin);
      add(new THREE.ConeGeometry(r + rnd() * 30, h, 7, 2), m, x + rnd() * 30, h / 2 - 4, z - rnd() * 45, rnd() * 3);
    }
  };
  hill(0x3c6150, -4800, 120, 260, 650, 320);
  hill(0x55548a, -6200, 200, 420, 900, 480);
  // Daman-e-Koh lookout, aligned to its Margalla Hills location.
  const dkx = -120, dkz = -3600;
  box(64, 0.8, 38, M.walk, dkx, 0.4, dkz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.35, 0.35, 4, 8, M.metal, dkx + sx * 28, 2.4, dkz + sz * 15);
  box(58, 0.22, 0.25, M.metal, dkx, 3.6, dkz - 15);
  sign('DAMAN-E-KOH', '#ffffff', 22, dkx, 6, dkz + 19, 0, '#17633f');
  // Bhara Kahu gateway marker inside Islamabad Capital Territory.
  const bkx = 11740, bkz = -3520;
  box(34, 0.45, 3, M.curb, bkx, 0.25, bkz);
  for (const sx of [-1, 1]) box(1.2, 7, 1.2, M.curb, bkx + sx * 15, 3.5, bkz);
  box(32, 1.2, 1.2, M.leaf, bkx, 7.3, bkz);
  sign('BHARA KAHU', '#ffffff', 20, bkx, 9, bkz + 1, 0, '#17633f');
}

function sky(scene) {
  const g = new THREE.SphereGeometry(850, 24, 12);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 p;
      void main(){ vec3 d = normalize(p); float h = max(d.y, 0.0);
        vec3 c = mix(vec3(0.012,0.035,0.075), vec3(0.018,0.075,0.145), smoothstep(0.0,0.55,h));
        c = mix(c, vec3(0.035,0.12,0.22), smoothstep(0.55,1.0,h));
        float horizon = exp(-abs(d.y) * 13.0);
        c += vec3(0.025,0.055,0.085) * horizon;
        float moon = smoothstep(0.9990,0.9997,dot(d,normalize(vec3(-0.72,0.42,-0.55))));
        c += vec3(0.72,0.82,1.0) * moon * 1.8;
        vec3 cell = floor(p * 0.72);
        float starHash = fract(sin(dot(cell,vec3(127.1,311.7,74.7))) * 43758.5453);
        float stars = step(0.9972,starHash) * smoothstep(0.12,0.48,d.y);
        c += vec3(0.55,0.72,1.0) * stars * (0.45 + 0.55 * starHash);
        gl_FragColor = vec4(c,1.0); }`,
  });
  const dome = new THREE.Mesh(g, m); dome.renderOrder = -1;
  scene.add(dome);
  return dome;
}

async function models(scene, onProgress) {
  const loader = new GLTFLoader();
  const names = ['building-small-a', 'building-small-b', 'building-small-c', 'building-small-d', 'building-garage', 'grass-trees', 'grass-trees-tall'];
  let done = 0;
  const loaded = await Promise.all(names.map(n => loader.loadAsync(`assets/models/${n}.glb`)
    .then(g => { let mesh; g.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); return mesh; })
    .catch(() => null)
    .finally(() => onProgress(++done / names.length))));
  // houses and green lots in the outer sectors, instanced
  const spots = names.map(() => []);
  for (let x = -238; x <= 238; x += 17) for (let z = -238; z <= 238; z += 17) {
    if (Math.abs(x) < 142 || HZ.some(h => Math.abs(z - h) < 19)) continue;
    const i = rnd() < 0.62 ? (rnd() * 5) | 0 : 5 + ((rnd() * 2) | 0);
    spots[i].push([x, z]);
    if (i < 5) solid(x, z, 11, 11);
  }
  const dummy = new THREE.Object3D();
  spots.forEach((list, i) => {
    if (!list.length) return;
    const src = loaded[i];
    const geo = src ? src.geometry : new THREE.BoxGeometry(1, 0.9, 1).translate(0, 0.45, 0);
    const mat = src ? new THREE.MeshLambertMaterial({ map: src.material.map }) : paint(0xc9a58a);
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, z], k) => {
      dummy.position.set(x, 0, z); dummy.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      dummy.scale.setScalar(i < 5 ? 11 : 15); dummy.updateMatrix(); inst.setMatrixAt(k, dummy.matrix);
    });
    inst.computeBoundingSphere();
    scene.add(inst);
  });
}


async function loadIslamabadOsm(M, onProgress) {
  try {
    const response = await fetch('assets/data/islamabad-map.json');
    if (!response.ok) throw new Error('Islamabad OSM map asset missing');
    const data = await response.json();
    const roadMat = M.road;
    osmPlaces.splice(0, osmPlaces.length, ...(data.places || []));
    osmLandmarks.splice(0, osmLandmarks.length, ...(data.landmarks || []));
    let roadSegments = 0;
    const widths = { motorway: 28, trunk: 23, primary: 18, secondary: 13.5, tertiary: 10.5, residential: 7.8, unclassified: 7, service: 5.2, living_street: 5.5, track: 5 };
    const roadChunks = new Map();
    const renderRoadRadius = 35000; // Render the complete ICT extract, not only the Blue Area starter radius.
    let processedRoadWays = 0;
    for (const way of data.roads || []) {
      if (!Array.isArray(way.c) || way.c.length < 2) continue;
      if (++processedRoadWays % 350 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      osmRoads.push(way);
      const width = widths[way.t] || 5;
      for (let i = 1; i < way.c.length; i++) {
        const a = way.c[i - 1], b = way.c[i];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 2 || len > 1800) continue;
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        if (mx * mx + mz * mz > renderRoadRadius * renderRoadRadius) continue;
        const ix = Math.floor(mx / 130), iz = Math.floor(mz / 130), key = ix + ':' + iz;
        if (!roadChunks.has(key)) roadChunks.set(key, { x: (ix + 0.5) * 130, z: (iz + 0.5) * 130, positions: [], uvs: [] });
        const chunk = roadChunks.get(key);
        const nx = -dz / len * width / 2, nz = dx / len * width / 2, v = len / 10;
        // Counter-clockwise from above so road faces point upward.
        const points = [
          [a[0] + nx, a[1] + nz, 0, 0], [b[0] - nx, b[1] - nz, 1, v],
          [a[0] - nx, a[1] - nz, 1, 0], [a[0] + nx, a[1] + nz, 0, 0],
          [b[0] + nx, b[1] + nz, 0, v], [b[0] - nx, b[1] - nz, 1, v]
        ];
        for (const p of points) {
          chunk.positions.push(p[0] - chunk.x, 0.055, p[1] - chunk.z);
          chunk.uvs.push(p[2], p[3]);
        }
        roadSegments++;
      }
    }
    for (const chunk of roadChunks.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(chunk.positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(chunk.uvs, 2));
      geo.computeVertexNormals();
      add(geo, roadMat, chunk.x, 0, chunk.z);
    }
    let buildingCount = 0;
    const facadeGlass = new THREE.MeshStandardMaterial({ color: 0x344e63, metalness: 0.42, roughness: 0.24 });
    const facadeFrame = new THREE.MeshStandardMaterial({ color: 0xb8b5ad, metalness: 0.28, roughness: 0.68 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x777b7d, roughness: 0.88 });
    const buildingMats = M.facades;
    let detailedFacadeCount = 0;
    // Extruded footprints remain lightweight across the full ICT. Close to the player,
    // add real depth: inset-looking glazing, concrete mullions, parapets and rooftop plant.
    // Detail is deliberately capped so mid-range Android WebViews stay responsive.
    const starterBuildings = (data.buildings || []).filter(way => {
      if (!Array.isArray(way.c) || way.c.length < 4) return false;
      let x = 0, z = 0;
      for (const p of way.c) { x += p[0]; z += p[1]; }
      x /= way.c.length; z /= way.c.length;
      return Number.isFinite(x) && Number.isFinite(z);
    }).slice(0, 18000);
    for (const way of starterBuildings) {
      if (!Array.isArray(way.c) || way.c.length < 4 || buildingCount >= 18000) continue;
      if (buildingCount > 0 && buildingCount % 100 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      const pts = way.c;
      const shape = new THREE.Shape();
      const cx = pts.reduce((sum, p) => sum + p[0], 0) / pts.length;
      const cz = pts.reduce((sum, p) => sum + p[1], 0) / pts.length;
      shape.moveTo(pts[0][0] - cx, -(pts[0][1] - cz));
      for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0] - cx, -(pts[i][1] - cz));
      shape.closePath();
      const levels = Math.max(1, Math.min(18, Number(way.l) || 2));
      const height = Math.max(3, Math.min(54, levels * 3));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const facade = buildingMats[(Math.abs(Math.floor(cx / 17) + Math.floor(cz / 19)) + levels) % buildingMats.length];
      add(geo, facade, cx, 0, cz, 0, true);
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      const bw = Math.max(...xs) - Math.min(...xs), bd = Math.max(...zs) - Math.min(...zs);
      const nearShowcase = Math.hypot(cx, cz) < 1450;
      if (nearShowcase && detailedFacadeCount < 60 && bw > 9 && bd > 9 && height > 8 && bw < 95 && bd < 95) {
        detailedFacadeCount++;
        const floors = Math.max(2, Math.min(6, Math.floor(height / 3.2)));
        const floorHeight = height / (floors + 0.35);
        const windowH = Math.min(1.65, floorHeight * 0.52);
        const windowW = Math.min(2.15, Math.max(0.9, Math.min(bw, bd) / 5));
        const frontCount = Math.max(2, Math.min(4, Math.floor(bw / 7)));
        const sideCount = Math.max(2, Math.min(3, Math.floor(bd / 7)));
        const x0 = (Math.min(...xs) + Math.max(...xs)) / 2;
        const z0 = (Math.min(...zs) + Math.max(...zs)) / 2;
        for (let floor = 0; floor < floors; floor++) {
          const wy = 1.65 + floor * floorHeight;
          for (let col = 0; col < frontCount; col++) {
            const wx = x0 - bw * 0.38 + col * (bw * 0.76 / Math.max(1, frontCount - 1));
            for (const side of [-1, 1]) {
              const wz = z0 + side * (bd * 0.5 + 0.035);
              box(windowW, windowH, 0.07, facadeGlass, wx, wy, wz, true);
              box(0.075, windowH + 0.12, 0.09, facadeFrame, wx - windowW / 2, wy, wz + side * 0.035);
              box(0.075, windowH + 0.12, 0.09, facadeFrame, wx + windowW / 2, wy, wz + side * 0.035);
            }
          }
          for (let col = 0; col < sideCount; col++) {
            const wz = z0 - bd * 0.38 + col * (bd * 0.76 / Math.max(1, sideCount - 1));
            for (const side of [-1, 1]) {
              const wx = x0 + side * (bw * 0.5 + 0.035);
              box(0.07, windowH, windowW, facadeGlass, wx, wy, wz, true);
              box(0.09, windowH + 0.12, 0.075, facadeFrame, wx + side * 0.035, wy, wz - windowW / 2);
              box(0.09, windowH + 0.12, 0.075, facadeFrame, wx + side * 0.035, wy, wz + windowW / 2);
            }
          }
        }
        box(bw + 0.35, 0.35, bd + 0.35, roofMat, x0, height + 0.17, z0, true);
        const units = Math.max(1, Math.min(3, Math.floor(Math.min(bw, bd) / 13)));
        for (let unit = 0; unit < units; unit++) {
          const ux = x0 + (unit - (units - 1) / 2) * Math.min(5, bw * 0.22);
          box(2.2, 1.1, 1.8, roofMat, ux, height + 0.9, z0, true);
        }
      }
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      if ((x1 - x0) * (z1 - z0) < 250000) registerSolid({ x0, x1, z0, z1 });
      buildingCount++;
    }
    console.info('Islamabad OSM loaded', { roads: osmRoads.length, roadSegments, buildings: buildingCount, source: data.source, note: 'full ICT OSM boundary extract' });
    onProgress(0.92);
  } catch (error) {
    console.warn('Islamabad OSM map unavailable; showing local showcase map.', error);
    onProgress(0.92);
  }
}

export async function buildCity(scene, onProgress) {
  const M = makeMaterials();
  roads(M); onProgress(0.2);
  buildings(M); onProgress(0.4);
  streetFurniture(M); landmarks(M); onProgress(0.6);
  await models(scene, p => onProgress(0.6 + p * 0.2));
  // Defer the large OSM JSON parse and geometry generation so Android WebView
  // can reach the playable screen without processing the full city at boot.
  console.info('Base city ready; Islamabad OSM streaming is deferred.');
  onProgress(0.92);
  for (const { material, cast, list } of buckets.values()) {
    const geo = mergeGeometries(list);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = cast; mesh.receiveShadow = !material.isMeshBasicMaterial;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    list.forEach(g => g.dispose());
  }
  buckets.clear();
  // soft glow around every street light (one draw call)
  const glowTex = canvasTex(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff6d0'); r.addColorStop(0.25, '#ffd27a88'); r.addColorStop(1, '#ffb05000');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(glowPoints, 3));
  scene.add(new THREE.Points(pg, new THREE.PointsMaterial({ map: glowTex, size: 5.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  let osmStarted = false;
  return {
    dome: sky(scene),
    streamOsm: async () => {
      if (osmStarted) return;
      osmStarted = true;
      await loadIslamabadOsm(M, () => {});
      // Flush newly generated OSM geometry into renderable meshes after the
      // incremental build has yielded between road and building batches.
      for (const { material, cast, list } of buckets.values()) {
        const geo = mergeGeometries(list);
        if (!geo) continue;
        const mesh = new THREE.Mesh(geo, material);
        mesh.castShadow = cast; mesh.receiveShadow = !material.isMeshBasicMaterial;
        mesh.matrixAutoUpdate = false;
        scene.add(mesh);
        list.forEach(g => g.dispose());
      }
      buckets.clear();
    },
  };
}

export function updateSignals(dt) {
  signals.t += dt;
  const c = signals.t % 22;   // 9 s green, 2 s yellow, each way
  signals.phase = c < 9 ? 'ns' : c < 11 ? 'ns-y' : c < 20 ? 'ew' : 'ew-y';
  const col = (go, warn) => (go ? 0x33ff77 : warn ? 0xffcc22 : 0xff3344);
  signals.ns.color.setHex(col(signals.phase === 'ns', signals.phase === 'ns-y'));
  signals.ew.color.setHex(col(signals.phase === 'ew', signals.phase === 'ew-y'));
}

/** Dedicated walkable Social Plaza hub with fountain, seating, trees and night lighting. */
export function buildSocialPlaza(scene) {
  const group = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x536477, roughness: 0.78 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xb8c5ce, roughness: 0.62 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x17283a, roughness: 0.72 });
  const water = new THREE.MeshStandardMaterial({ color: 0x167da4, metalness: 0.38, roughness: 0.2, transparent: true, opacity: 0.86 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8b46c, metalness: 0.55, roughness: 0.34, emissive: 0x49300b, emissiveIntensity: 0.35 });
  const addMesh = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };
  const slab = addMesh(new THREE.BoxGeometry(112,0.5,112),stone,0,-0.25,0);
  slab.receiveShadow = true;
  addMesh(new THREE.BoxGeometry(100,0.12,100),pale,0,0.06,0);
  // Circular stepped fountain and central illuminated water bowl.
  for (const [r,t,y] of [[13,0.75,0.48],[10.8,0.55,0.98],[8.8,0.35,1.36]]) {
    const ring = addMesh(new THREE.CylinderGeometry(r,r,t,64,1,true),gold,0,y,0);
    ring.material.side = THREE.DoubleSide;
  }
  addMesh(new THREE.CylinderGeometry(8.4,8.4,0.12,64),water,0,1.58,0);
  addMesh(new THREE.CylinderGeometry(1.2,1.6,2.2,24),pale,0,2.55,0);
  addMesh(new THREE.CylinderGeometry(0.22,0.22,4.6,16),water,0,4.75,0);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,x=Math.cos(a)*5.8,z=Math.sin(a)*5.8;
    const jet=addMesh(new THREE.CylinderGeometry(0.045,0.09,1.6,8),water,x,2.5,z);
    jet.rotation.z=Math.cos(a)*0.16; jet.rotation.x=Math.sin(a)*0.16;
    const lamp=addMesh(new THREE.SphereGeometry(0.22,12,8),new THREE.MeshBasicMaterial({color:0x75dfff}),x,3.4,z);
  }
  // Four landscaped corners, low palms/trees and warm bollard lights.
  for(const [x,z] of [[-39,-39],[39,-39],[-39,39],[39,39]]){
    addMesh(new THREE.BoxGeometry(15,0.45,15),dark,x,0.25,z);
    addMesh(new THREE.CylinderGeometry(0.42,0.7,5.2,10),new THREE.MeshStandardMaterial({color:0x70513b}),x,2.8,z);
    for(let k=0;k<7;k++){const a=k*Math.PI*2/7;const leaf=addMesh(new THREE.SphereGeometry(2.8,10,7),new THREE.MeshStandardMaterial({color:k%2?0x285b4d:0x34765d,roughness:0.9}),x+Math.cos(a)*2.1,5.4+Math.sin(a)*0.5,z+Math.sin(a)*2.1);leaf.scale.set(1,0.38,0.7);}
  }
  // Benches on the inner promenade.
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,x=Math.cos(a)*22,z=Math.sin(a)*22;
    const seat=addMesh(new THREE.BoxGeometry(5.2,0.22,1.15),gold,x,0.72,z);seat.rotation.y=-a;
    const back=addMesh(new THREE.BoxGeometry(5.2,1.05,0.18),dark,x,1.25,z);back.rotation.y=-a;
    for(const dx of [-1.8,1.8])addMesh(new THREE.BoxGeometry(0.18,0.65,0.8),dark,x+Math.cos(a)*dx,0.35,z+Math.sin(a)*dx);
  }
  // Entry portal and readable plaza identity.
  addMesh(new THREE.BoxGeometry(18,0.55,1.2),gold,0,7,-47);
  for(const x of [-8.4,8.4])addMesh(new THREE.BoxGeometry(0.6,7,1.2),gold,x,3.5,-47);
  const signCanvas=document.createElement('canvas');signCanvas.width=1024;signCanvas.height=256;
  const ctx=signCanvas.getContext('2d');ctx.fillStyle='#071a2c';ctx.fillRect(0,0,1024,256);ctx.strokeStyle='#d9b86f';ctx.lineWidth=8;ctx.strokeRect(10,10,1004,236);ctx.fillStyle='#f5d58b';ctx.font='900 92px system-ui';ctx.textAlign='center';ctx.fillText('ISLAMABAD SOCIAL PLAZA',512,112);ctx.fillStyle='#c2d9eb';ctx.font='600 34px system-ui';ctx.fillText('MEET  •  EXPLORE  •  CONNECT',512,183);
  const tex=new THREE.CanvasTexture(signCanvas);tex.colorSpace=THREE.SRGBColorSpace;
  const signMesh=addMesh(new THREE.PlaneGeometry(15,3.75),new THREE.MeshBasicMaterial({map:tex,transparent:true}),0,5.7,-46.25);
  group.position.set(300,0,300);scene.add(group);
  return {x:300,z:330,group};
}
