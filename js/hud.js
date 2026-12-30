// HUD text, minimap and full map.
import { VX, HZ, halfW, solids, LIMIT, osmRoads, osmPlaces, osmLandmarks } from './city.js';
const $ = id => document.getElementById(id);
let toastTimer = 0, toastTimeout = null, base = null;
const BASE = 2048, SCALE = BASE / (LIMIT * 2);

function drawBase() {
  base = document.createElement('canvas'); base.width = base.height = BASE;
  const g = base.getContext('2d');
  g.fillStyle = '#1d3a33'; g.fillRect(0, 0, BASE, BASE);
  g.translate(BASE / 2, BASE / 2); g.scale(SCALE, SCALE);
  g.fillStyle = '#4a3f70';
  for (const s of solids) g.fillRect(s.x0, s.z0, s.x1 - s.x0, s.z1 - s.z0);
  g.fillStyle = '#c9c3dd';
  for (const x of VX) g.fillRect(x - halfW(x), -260, halfW(x) * 2, 520);
  for (const z of HZ) g.fillRect(-260, z - 7, 520, 14);
  g.fillStyle = '#ff4fa3'; g.fillRect(-1.5, -260, 3, 520);
}

function arrow(g, x, z, a, color, s) {
  g.save(); g.translate(x, z); g.rotate(-a);
  g.fillStyle = color; g.strokeStyle = '#000'; g.lineWidth = s * 0.18;
  g.beginPath(); g.moveTo(0, s); g.lineTo(-s * 0.7, -s * 0.8); g.lineTo(0, -s * 0.35); g.lineTo(s * 0.7, -s * 0.8); g.closePath();
  g.stroke(); g.fill(); g.restore();
}
const dot = (g, x, z, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, z, r, 0, 7); g.fill(); };

export function drawMap(canvas, s, full) {
  if (!base) drawBase();
  const g = canvas.getContext('2d'), W = canvas.width;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#14082a'; g.fillRect(0, 0, W, W);
  const k = full ? W / (LIMIT * 2) : 1.5;                 // pixels per metre
  g.translate(W / 2, W / 2); g.scale(k, k);
  if (!full) g.translate(-s.x, -s.z);
  g.drawImage(base, -LIMIT, -LIMIT, LIMIT * 2, LIMIT * 2);
  if (!full && osmRoads.length) {
    const range = W / (2 * k) + 60;
    const widths = { motorway: 28, trunk: 23, primary: 18, secondary: 13.5, tertiary: 10.5, residential: 7.8, unclassified: 7, service: 5.2, living_street: 5.5, track: 5 };
    g.lineCap = 'round'; g.strokeStyle = '#e1dce8';
    for (const way of osmRoads) {
      if (!way.c.some(p => Math.abs(p[0] - s.x) < range && Math.abs(p[1] - s.z) < range)) continue;
      g.lineWidth = widths[way.t] || 5;
      g.beginPath();
      way.c.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      g.stroke();
    }
  }
  for (const c of s.police) dot(g, c.group.position.x, c.group.position.z, full ? 6 / k : 4, performance.now() % 400 < 200 ? '#ff3344' : '#3377ff');
  if (s.target) {
    let { x, z } = s.target;
    if (!full) {                                   // keep the objective on the rim when it is far
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), max = (W / 2 - 14) / k;
      if (d > max) { x = s.x + dx / d * max; z = s.z + dz / d * max; }
    }
    dot(g, x, z, full ? 7 / k : 5.5, '#ffd23f');
  }
  if (full) {
    g.font = `bold ${12 / k}px system-ui`; g.textAlign = 'center'; g.lineWidth = 3 / k; g.strokeStyle = '#14082a'; g.fillStyle = '#fff';
    for (const [t, x, z] of [['CENTAURUS', -666, -99], ['CHAI DHABA', -30, 40], ['FAISAL MASJID', -1844, -2527], ['MARGALLA HILLS', -3500, -4900], ['DAMAN-E-KOH', -120, -3600], ['BHARA KAHU', 11740, -3520], ['JINNAH AVENUE', 0, 215], ['BLUE AREA', 60, 0]]) {
      g.strokeText(t, x, z); g.fillText(t, x, z);
    }
    g.font = `600 ${Math.max(8, 10 / k)}px system-ui`;
    for (const place of [...osmPlaces, ...osmLandmarks]) {
      if (!place.name || Math.hypot(place.x, place.z) > LIMIT) continue;
      g.strokeText(place.name.toUpperCase(), place.x, place.z);
      g.fillText(place.name.toUpperCase(), place.x, place.z);
    }
  }
  arrow(g, s.x, s.z, s.a, '#4fd8ff', full ? 10 / k : 7);
  if (!full) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.font = 'bold 20px system-ui'; g.textAlign = 'center'; g.fillText('N', W / 2, 24); }
}

const last = {};
const set = (id, html) => { if (last[id] !== html) { $(id).innerHTML = html; last[id] = html; } };
export function updateHud(s) {
  set('cash', 'Rs ' + s.cash.toLocaleString('en-US'));
  const m = Math.floor(s.minutes) % 1440;
  set('clock', String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  $('hp').firstElementChild.style.width = Math.max(0, s.health) + '%';
  set('stars', '<b>' + '★'.repeat(s.stars) + '</b>' + '★'.repeat(5 - s.stars));
  set('mtitle', s.title); set('msub', s.sub);
  $('speed').hidden = s.speed === null;
  if (s.speed !== null) $('speed').firstElementChild.textContent = s.speed;
}
export function toast(text, seconds = 2.2) {
  const node = $('toast');
  if (!node) return;
  if (toastTimeout !== null) clearTimeout(toastTimeout);
  node.textContent = text;
  node.hidden = false;
  toastTimer = seconds;
  // Wall-clock fallback: the message still clears if the render/update loop pauses.
  toastTimeout = setTimeout(() => {
    node.textContent = '';
    node.hidden = true;
    toastTimer = 0;
    toastTimeout = null;
  }, Math.max(0.25, seconds) * 1000);
}
export function tickToast(dt) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) {
    $('toast').textContent = '';
    $('toast').hidden = true;
    if (toastTimeout !== null) clearTimeout(toastTimeout);
    toastTimeout = null;
  }
}
