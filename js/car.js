// Procedural vehicles (sedan, hatchback, police, rickshaw, motorcycle), driving physics and traffic AI.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, paint, hits, halfW, signals, HZ, VX, osmRoads } from './city.js';

const basic = c => new THREE.MeshBasicMaterial({ color: c });
let M;
function materials() {
  if (M) return M;
  const plate = canvasTex(128, 48, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 48);
    g.fillStyle = '#0b6b3a'; g.fillRect(0, 0, 128, 12);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = '900 26px system-ui'; g.fillText('ICT-786', 64, 40);
  });
  return (M = {
    glass: new THREE.MeshStandardMaterial({ color: 0x172b3d, metalness: 0.34, roughness: 0.16 }),
    black: new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.62 }), chrome: new THREE.MeshStandardMaterial({ color: 0xb9c2ca, metalness: 0.88, roughness: 0.22 }),
    head: basic(0xfff3c4), tail: basic(0xff2733), amber: basic(0xffa21f),
    plate: new THREE.MeshBasicMaterial({ map: plate }), red: basic(0xff2030), blue: basic(0x2060ff),
  });
}
const paints = {};
// CC0 realistic sedan exterior, loaded once and shared by sedan traffic/player cars.
const vehicleLoader = new GLTFLoader();
let realisticSedanPromise = null;
function attachRealisticSedan(v, body) {
  if (!realisticSedanPromise) realisticSedanPromise = vehicleLoader.loadAsync('https://mint.gg/free-3d-models/download/black-sedan-car.glb');
  realisticSedanPromise.then(gltf => {
    if (v.disposed) return;
    const model = gltf.scene.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const length = Math.max(0.1, bounds.max.z - bounds.min.z);
    const scale = 4.45 / length;
    model.scale.setScalar(scale);
    model.position.set(0, 0.36 - bounds.min.y * scale, 0);
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // Replace only the procedural exterior and wheel shells; keep the local RHD cabin controls.
    if (body.children[0]) body.children[0].visible = false;
    for (const w of v.wheels) w.spin.visible = false;
    v.group.add(model);
    v.realisticModel = model;
  }).catch(error => console.warn('CC0 sedan model unavailable; detailed procedural sedan fallback active.', error));
}

const importedVehiclePromises = new Map();
const importedVehicleUrls = {
  rickshaw: 'https://mint.gg/free-3d-models/download/auto-rickshaw.glb',
  bike: 'https://mint.gg/free-3d-models/download/naked-street-motorcycle.glb'
};
function attachImportedVehicle(v, body) {
  const url = importedVehicleUrls[v.type];
  if (!url) return;
  if (!importedVehiclePromises.has(v.type)) importedVehiclePromises.set(v.type, vehicleLoader.loadAsync(url));
  importedVehiclePromises.get(v.type).then(gltf => {
    if (v.disposed) return;
    const model = gltf.scene.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const length = Math.max(0.1, bounds.max.z - bounds.min.z);
    const targetLength = v.type === 'rickshaw' ? 2.9 : 2.2;
    const scale = targetLength / length;
    model.scale.setScalar(scale);
    model.position.set(0, -bounds.min.y * scale, 0);
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (body.children[0]) body.children[0].visible = false;
    for (const w of v.wheels) w.spin.visible = false;
    v.group.add(model);
    v.realisticModel = model;
  }).catch(error => console.warn('CC0 imported ' + v.type + ' unavailable; procedural fallback active.', error));
}

const gloss = c => paints[c] || (paints[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.22, metalness: 0.48 }));

// collect parts per material, then merge: a detailed vehicle costs only a few draw calls
function builder() {
  const map = new Map();
  const put = (geo, mat) => { if (!map.has(mat)) map.set(mat, []); map.get(mat).push(geo.index ? geo.toNonIndexed() : geo); };
  return {
    box(w, h, d, mat, x, y, z, rx = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(x, y, z); put(g, mat); },
    cyl(r, h, mat, x, y, z, axis = 'y', seg = 10) {
      const g = new THREE.CylinderGeometry(r, r, h, seg);
      if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
      g.translate(x, y, z); put(g, mat);
    },
    // side profile [[z,y],...] extruded across the width, with rounded edges
    profile(points, width, mat) {
      const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
      const g = new THREE.ExtrudeGeometry(s, { depth: width - 0.16, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 2 });
      g.translate(0, 0, -(width - 0.16) / 2); g.rotateY(-Math.PI / 2); put(g, mat);
    },
    group() {
      const out = new THREE.Group();
      for (const [mat, list] of map) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = true; out.add(m); }
      return out;
    },
  };
}

// each wheel is one mesh with vertex colours: one draw call instead of three
const wheelCache = {};
let wheelMat = null;
function wheel(r, w) {
  const key = r + ':' + w;
  if (!wheelCache[key]) {
    const tinted = (g, hex) => {
      g = g.toNonIndexed();
      const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const disc = (rad, width, seg, hex) => tinted(new THREE.CylinderGeometry(rad, rad, width, seg).rotateZ(Math.PI / 2), hex);
    const parts = [disc(r, w, 14, 0x17161d), disc(r * 0.6, w + 0.03, 12, 0xb9bccb), disc(r * 0.2, w + 0.08, 8, 0x17161d)];
    for (let i = 0; i < 3; i++) parts.push(tinted(new THREE.BoxGeometry(w + 0.05, r * 1.12, r * 0.11).rotateX(i * Math.PI / 3), 0x17161d));
    wheelCache[key] = mergeGeometries(parts);
  }
  wheelMat = wheelMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0.12 });
  const assembly = new THREE.Group();
  const tyre = new THREE.Mesh(wheelCache[key], wheelMat);
  assembly.add(tyre);
  // Raised sidewall ring and six small alloy fasteners make wheels read better at close range.
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.92 });
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xc4cbd1, metalness: 0.82, roughness: 0.28 });
  for (const side of [-1, 1]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.61, Math.max(0.012, r * 0.035), 5, 18), alloyMat);
    ring.rotation.y = Math.PI / 2; ring.position.x = side * (w * 0.53); assembly.add(ring);
    for (let bolt = 0; bolt < 6; bolt++) {
      const a = bolt * Math.PI / 3;
      const stud = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.018, r * 0.045), 6, 5), sideMat);
      stud.position.set(side * (w * 0.57), Math.sin(a) * r * 0.38, Math.cos(a) * r * 0.38);
      assembly.add(stud);
    }
  }
  return assembly;
}

function carBody(b, color, hatch, variant = 'generic') {
  const m = materials(), p = gloss(color), W = 1.9;
  const lower = variant === 'mehran'
    ? [[-1.55,0.38],[1.55,0.38],[1.62,0.68],[1.52,0.9],[0.72,0.98],[-1.42,0.98],[-1.58,0.68]]
    : variant === 'alto'
    ? [[-1.72,0.38],[1.72,0.38],[1.82,0.72],[1.68,0.92],[0.85,1.02],[-1.72,1.04],[-1.8,0.7]]
    : variant === 'corolla' ? [[-2.2,0.38],[2.2,0.38],[2.28,0.7],[2.12,0.91],[1.55,1.0],[-1.45,1.02],[-2.18,0.96],[-2.26,0.65]]
    : hatch ? [[-1.75, 0.38], [1.75, 0.38], [1.82, 0.72], [1.68, 0.92], [0.85, 1.02], [-1.72, 1.04], [-1.8, 0.7]]
    : [[-2.2, 0.38], [2.2, 0.38], [2.28, 0.7], [2.1, 0.88], [0.95, 1.0], [-1.45, 1.02], [-2.18, 0.96], [-2.26, 0.65]];
  const glass = variant === 'mehran'
    ? [[-1.35,0.98],[0.78,0.98],[0.18,1.48],[-1.2,1.5]]
    : variant === 'corolla' ? [[-1.58,1.0],[1.48,1.0],[0.75,1.58],[-1.12,1.58]]
    : hatch ? [[-1.7, 1.02], [0.92, 1.02], [0.3, 1.62], [-1.5, 1.66]]
    : [[-1.55, 1.0], [1.02, 1.0], [0.3, 1.54], [-0.85, 1.56]];
  const roof = variant === 'mehran'
    ? [[-1.2,1.48],[0.2,1.46],[0.08,1.58],[-1.12,1.6]]
    : variant === 'corolla' ? [[-1.12,1.58],[0.75,1.58],[0.58,1.72],[-0.98,1.72]]
    : hatch ? [[-1.55, 1.62], [0.35, 1.6], [0.15, 1.74], [-1.45, 1.77]]
    : [[-0.95, 1.52], [0.38, 1.5], [0.15, 1.64], [-0.75, 1.66]];
  b.profile(lower, W, p);
  b.profile(glass, W - 0.22, m.glass);
  b.profile(roof, W - 0.18, p);
  const F = hatch ? 1.8 : 2.26, R = hatch ? -1.8 : -2.25;
  for (const s of [-1, 1]) {
    b.box(0.08, 0.62, 0.1, p, s * 0.86, 1.3, hatch ? -0.45 : -0.28);             // centre pillar
    b.box(0.34, 0.16, 0.2, p, s * 1.12, 1.14, hatch ? 0.75 : 0.85);                // mirrors
    b.box(0.2, 0.06, 0.08, m.black, s * 0.98, 1.08, hatch ? 0.78 : 0.88);
    b.box(0.04, 0.05, 0.22, m.chrome, s * 0.97, 0.88, 0.1);                        // door handles
    b.box(0.05, 0.14, hatch ? 2.1 : 2.6, m.black, s * 0.96, 0.46, 0);              // side skirt
    // Door seams, window pillars, mirrors and handles give the body proper scale.
    b.box(0.025, 0.43, 0.025, m.black, s * 0.965, 0.91, -0.62);
    b.box(0.025, 0.42, 0.025, m.black, s * 0.965, 0.91, 0.48);
    b.box(0.22, 0.035, 0.045, m.chrome, s * 0.97, 0.94, -0.1);
    b.box(0.035, 0.12, 0.18, m.chrome, s * 0.96, 1.42, 0.48);
    b.box(0.46, 0.17, 0.08, m.head, s * 0.64, 0.74, F - 0.01);
    b.box(0.44, 0.19, 0.08, m.tail, s * 0.66, 0.78, R + 0.01);
    b.box(0.14, 0.1, 0.09, m.amber, s * 0.88, 0.6, F - 0.01);
  }
  b.box(W + 0.02, 0.24, 0.22, m.black, 0, 0.46, F - 0.06);                          // bumpers
  b.box(W + 0.02, 0.24, 0.22, m.black, 0, 0.46, R + 0.06);
  // Windshield wipers and grille slats add readable close-up details.
  b.box(0.7, 0.035, 0.035, m.black, 0, 1.05, 0.55);
  b.box(0.7, 0.025, 0.035, m.chrome, 0, 1.04, 0.63);
  b.box(0.7, 0.18, 0.06, m.chrome, 0, 0.72, F);                                      // grille
  b.box(0.66, 0.05, 0.08, m.black, 0, 0.72, F + 0.005);
  // Corolla-inspired front fascia: layered grille bars, bonnet crease and fog lamps.
  if (variant === 'corolla') {
    for (let i = 0; i < 3; i++) b.box(0.62, 0.018, 0.018, m.chrome, 0, 0.69 + i * 0.045, F + 0.045);
    for (const side of [-1,1]) {
      b.box(0.22,0.11,0.045,m.black,side*0.69,0.56,F+0.08);
      b.cyl(0.055,0.025,m.chrome,side*0.69,0.56,F+0.11,'z',12);
      b.box(0.08,0.045,0.12,m.chrome,side*0.72,0.91,-1.95);
      b.box(0.34,0.045,0.035,m.chrome,side*0.54,1.005,-0.92);
    }
    b.box(1.3,0.035,0.025,m.chrome,0,0.99,-1.96);
    b.box(1.25,0.035,0.025,m.chrome,0,0.96,1.88);
  }
  b.box(0.62, 0.22, 0.02, m.plate, 0, 0.5, F + 0.06);
  b.box(0.62, 0.22, 0.02, m.plate, 0, 0.72, R - 0.07);
  b.cyl(0.07, 0.25, m.chrome, -0.55, 0.34, R + 0.05, 'z', 8);                        // exhaust
  if (variant === 'mehran') {
    // Original compact, squared-off 1990s city-hatch styling; no third-party model.
    for (const side of [-1,1]) {
      b.box(0.055,0.16,0.34,m.black,side*0.91,0.78,1.52);
      b.box(0.045,0.13,0.32,m.chrome,side*0.91,0.79,-1.5);
      b.box(0.07,0.11,0.5,m.black,side*0.94,0.58,-0.12);
    }
    b.box(0.72,0.13,0.06,m.black,0,0.73,1.84);
    b.box(0.7,0.06,0.035,m.chrome,0,0.81,1.84);
  } else if (variant === 'alto') {
    // Taller modern compact hatch proportions, roof rails and split grille.
    for (const side of [-1,1]) b.box(0.055,0.07,1.45,m.black,side*0.72,1.72,-0.35);
    b.box(0.62,0.08,0.045,m.black,0,0.75,1.83);
    b.box(0.58,0.045,0.035,m.chrome,0,0.83,1.83);
    for (const side of [-1,1]) {
      b.box(0.12,0.12,0.06,m.black,side*0.78,0.58,1.82);
      b.box(0.08,0.06,0.035,m.chrome,side*0.78,0.6,1.86);
      b.box(0.04,0.24,0.04,m.black,side*0.74,1.66,-0.35);
    }
  }
}

export function createVehicle(type, color = 0xf0eef5) {
  const m = materials(), b = builder(), root = new THREE.Group();
  const wheels = [], steer = [];
  let cfg;
  const addWheel = (x, y, z, r, w, front) => {
    const spin = wheel(r, w), pivot = new THREE.Group();
    pivot.position.set(x, y, z); pivot.add(spin); root.add(pivot);
    wheels.push({ spin, r }); if (front) steer.push(pivot);
  };
  if (type === 'rickshaw') {
    const green = gloss(0x158a4c), yellow = gloss(0xf4c430);
    b.profile([[-1.3, 0.45], [0.55, 0.45], [1.45, 0.62], [1.3, 1.15], [0.6, 1.2], [0.55, 0.7], [-0.6, 0.7], [-0.7, 1.15], [-1.35, 1.15]], 1.5, green);
    b.profile([[-1.4, 1.95], [0.85, 1.95], [0.6, 2.2], [-1.2, 2.25]], 1.6, yellow);
    b.box(1.46, 0.85, 0.08, m.black, 0, 1.55, -1.3);
    b.box(0.5, 0.25, 0.03, m.glass, 0, 1.68, -1.35);
    for (const s of [-1, 1]) {
      b.box(0.06, 0.85, 0.06, m.black, s * 0.72, 1.55, 0.7, -0.25);
      b.box(0.06, 0.8, 0.5, green, s * 0.73, 1.55, -1.05);
      b.box(0.2, 0.14, 0.06, m.tail, s * 0.55, 0.85, -1.37);
      b.box(0.1, 0.18, 0.1, m.chrome, s * 0.82, 1.4, 0.9);
    }
    b.box(1.3, 0.7, 0.04, m.glass, 0, 1.55, 0.82, -0.25);
    b.box(1.1, 0.18, 0.5, m.black, 0, 0.98, -0.85);                                 // seat
    b.cyl(0.17, 0.12, m.head, 0, 1.0, 1.4, 'z');
    b.box(0.5, 0.18, 0.02, m.plate, 0, 0.62, -1.38);
    b.cyl(0.03, 0.9, m.chrome, 0, 1.15, 0.65, 'x');                                 // handlebar
    addWheel(0, 0.34, 1.25, 0.34, 0.18, true);
    for (const s of [-1, 1]) addWheel(s * 0.76, 0.36, -0.85, 0.36, 0.2);
    cfg = { max: 19, acc: 8, len: 2.9, rad: 1.0, horn: 640, seat: 'hidden' };
  } else if (type === 'bike') {
    const p = gloss(color);
    b.profile([[-0.2, 0.62], [0.45, 0.62], [0.55, 0.95], [0.15, 1.02], [-0.15, 0.88]], 0.36, p); // tank
    b.box(0.3, 0.14, 0.75, m.black, 0, 0.9, -0.45);                                  // long CD70 seat
    b.box(0.26, 0.3, 0.45, m.chrome, 0, 0.5, 0.05);                                  // engine
    // CD70 commuter-bike details: rounded tank, side covers, chain case and chrome mudguards.
    b.profile([[-0.12,0.78],[0.42,0.78],[0.5,0.94],[0.34,1.08],[-0.08,1.03]],0.4,p);
    for (const side of [-1,1]) {
      b.box(0.22,0.2,0.36,p,side*0.2,0.68,-0.55);
      b.box(0.045,0.09,0.62,m.chrome,side*0.16,0.4,-0.12);
      b.box(0.035,0.22,0.22,m.chrome,side*0.17,0.45,0.12);
    }
    b.cyl(0.055,0.72,m.chrome,0,0.36,-0.45,'z',10);
    b.cyl(0.035,0.58,m.chrome,0,0.68,0.83,'z',10);
    b.box(0.36,0.08,0.08,m.black,0,1.18,0.54);
    b.cyl(0.07, 0.95, m.chrome, 0.2, 0.42, -0.45, 'z');                              // silencer
    b.box(0.2, 0.1, 0.4, p, 0, 0.82, -0.9);
    for (const s of [-1, 1]) b.box(0.05, 0.85, 0.07, m.chrome, s * 0.11, 0.7, 0.72, -0.42);
    b.cyl(0.035, 0.7, m.black, 0, 1.18, 0.55, 'x');
    b.cyl(0.16, 0.16, m.chrome, 0, 1.0, 0.72, 'z', 16);
    b.cyl(0.12, 0.12, m.head, 0, 1.0, 0.78, 'z', 16);
    b.cyl(0.42,0.42,m.chrome,0,0.36,0.9,'z',16);
    b.cyl(0.42,0.42,m.chrome,0,0.36,-0.82,'z',16);
    b.box(0.16, 0.1, 0.06, m.tail, 0, 0.82, -1.11);
    b.box(0.3, 0.14, 0.02, m.plate, 0, 0.66, -1.12);
    addWheel(0, 0.36, 0.9, 0.36, 0.14, true);
    addWheel(0, 0.36, -0.82, 0.36, 0.18);
    cfg = { max: 34, acc: 17, len: 2.2, rad: 0.55, horn: 520, seat: 'bike' };
  } else {
    const hatch = ['hatch','alto','mehran'].includes(type);
    const variant = type === 'sedan' || type === 'police' ? 'corolla' : type === 'alto' || type === 'mehran' ? type : 'generic';
    carBody(b, type === 'police' ? 0xf4f4f8 : color, hatch, variant);
    const zf = type === 'mehran' ? 1.08 : hatch ? 1.22 : 1.45, zr = type === 'mehran' ? -1.08 : hatch ? -1.2 : -1.45;
    for (const s of [-1, 1]) {
      addWheel(s * 0.94, 0.37, zf, 0.37, 0.26, true);
      addWheel(s * 0.94, 0.37, zr, 0.37, 0.26);
    }
    cfg = { max: type === 'mehran' ? 25 : hatch ? 29 : 36, acc: type === 'mehran' ? 10 : hatch ? 12 : 15, len: type === 'mehran' ? 3.2 : hatch ? 3.6 : 4.5, rad: type === 'mehran' ? 0.92 : 1.05, horn: 390, seat: 'hidden' };
  }
  const body = b.group();
  root.add(body);
  // Right-hand steering cockpit for Pakistan's left-side traffic.
  if (type !== 'bike' && type !== 'rickshaw') {
    const dashMat = new THREE.MeshPhongMaterial({ color: 0x171923, shininess: 24 });
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.2, 0.62), dashMat);
    dash.position.set(0, 0.98, 1.02); body.add(dash);
    const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 0.14), m.black);
    cluster.position.set(0.12, 1.13, 0.76); body.add(cluster);
    const wheelMat = new THREE.MeshPhongMaterial({ color: 0x111216, shininess: 50 });
    const steering = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 8, 24), wheelMat);
    steering.position.set(0.56, 1.24, 0.69); body.add(steering);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 10), m.chrome);
    hub.rotation.x = Math.PI / 2; hub.position.set(0.56, 1.24, 0.69); body.add(hub);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.42, 8), m.black);
    column.rotation.x = Math.PI / 2; column.position.set(0.56, 1.12, 0.88); body.add(column);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.08), m.black);
    mirror.position.set(0, 1.67, -0.02); body.add(mirror);
    // Expanded right-hand-drive cabin: textured-looking instrument binnacle,
    // center stack, vents, infotainment, console and passenger-side trim.
    const trim = new THREE.MeshStandardMaterial({ color: 0x303946, metalness: 0.58, roughness: 0.38 });
    const soft = new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.92 });
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x143b52 });
    const dashTop = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.09, 0.68), soft);
    dashTop.position.set(0, 1.105, 1.08); body.add(dashTop);
    const center = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.12), trim);
    center.position.set(-0.34, 0.91, 0.91); body.add(center);
    const display = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.19, 0.025), screenMat);
    display.position.set(-0.34, 1.015, 0.835); body.add(display);
    for (const yy of [0.86, 0.79]) {
      const control = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.035, 12), m.chrome);
      control.rotation.x = Math.PI / 2; control.position.set(-0.34, yy, 0.83); body.add(control);
    }
    for (const xx of [-0.53, -0.15, 0.83]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.025), trim);
      vent.position.set(xx, 1.08, 0.79); body.add(vent);
      for (let k = 0; k < 3; k++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.026, 0.012), m.chrome);
        slat.position.set(xx - 0.035 + k * 0.035, 1.08, 0.77); body.add(slat);
      }
    }
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.035, 24), soft);
    gauge.rotation.x = Math.PI / 2; gauge.position.set(0.56, 1.24, 0.83); body.add(gauge);
    const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), new THREE.MeshBasicMaterial({ color: 0x172b3a }));
    gaugeFace.position.set(0.56, 1.24, 0.805); body.add(gaugeFace);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.105, 0.012), new THREE.MeshBasicMaterial({ color: 0xe9bd63 }));
    needle.position.set(0.56, 1.27, 0.79); needle.rotation.z = -0.55; body.add(needle);
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.62), soft);
    consoleBox.position.set(0.27, 0.72, 0.56); body.add(consoleBox);
    const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.2, 10), trim);
    gear.position.set(0.27, 0.87, 0.62); body.add(gear);
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x171d27, roughness: 0.96 });
    for (const side of [-1, 1]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.68, 0.62), seatMat);
      seat.position.set(side * 0.55, 0.62, -0.28); body.add(seat);
      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.18), seatMat);
      headrest.position.set(side * 0.55, 1.08, -0.47); body.add(headrest);
      const doorTrim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 1.42), trim);
      doorTrim.position.set(side * 0.91, 0.83, -0.05); body.add(doorTrim);
    }
  }
  let lights = null;
  if (type === 'police') {
    const lb = (mat, x) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.3), mat); l.position.set(x, 1.75, -0.3); body.add(l); return l; };
    lights = [lb(m.red, -0.3), lb(m.blue, 0.3)];
    const label = new THREE.MeshBasicMaterial({ map: canvasTex(256, 48, g => {
      g.fillStyle = '#14357a'; g.fillRect(0, 0, 256, 48);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '900 25px system-ui'; g.fillText('ISLAMABAD POLICE', 128, 33, 246);
    }) });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.4), label);
      d.position.set(s * 0.965, 0.7, 0); d.rotation.y = s * Math.PI / 2; body.add(d);
    }
    cfg.max = 27;
  }
  const vehicle = { type, group: root, body, wheels, steer, lights, ...cfg, v: 0, a: 0, turn: 0, mode: 'parked' };
  if (type === 'rickshaw' || type === 'bike') attachImportedVehicle(vehicle, body);
  return vehicle;
}

export function place(v, x, z, a) {
  v.group.position.set(x, 0, z); v.a = a; v.group.rotation.y = a; v.v = 0;
  return v;
}

export function animateVehicle(v, dt) {
  for (const w of v.wheels) w.spin.rotation.x += v.v * dt / w.r;
  for (const s of v.steer) s.rotation.y += (v.turn * 0.45 - s.rotation.y) * Math.min(1, dt * 10);
  if (v.type === 'bike') v.group.rotation.z = -v.turn * Math.min(Math.abs(v.v) / 30, 1) * 0.35;
  if (v.lights) {
    const on = (performance.now() / 180 | 0) % 2 === 0;
    v.lights[0].visible = v.mode !== 'police' || on; v.lights[1].visible = v.mode !== 'police' || !on;
  }
}

// which other vehicle would this one overlap at (x,z)?
function bump(v, x, z, all) {
  const fx = Math.sin(v.a), fz = Math.cos(v.a), h = v.len / 2 - v.rad;
  for (const o of all) {
    if (o === v) continue;
    const op = o.group.position;
    if (Math.abs(op.x - x) > 7 || Math.abs(op.z - z) > 7) continue;
    const ox = Math.sin(o.a), oz = Math.cos(o.a), oh = o.len / 2 - o.rad;
    for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) {
      const ax = x + fx * h * i, az = z + fz * h * i, bx = op.x + ox * oh * k, bz = op.z + oz * oh * k;
      const d = Math.hypot(ax - bx, az - bz);
      if (d < v.rad + o.rad - 0.1) {
        const now = Math.hypot(v.group.position.x - op.x, v.group.position.z - op.z);
        if (Math.hypot(x - op.x, z - op.z) < now) return o;   // moving apart is always allowed
      }
    }
  }
  return null;
}

// Shared physics for the player and police. Returns the impact speed (0 = no crash) and what was hit.
export function drive(v, { gas, brake, hand, steer }, dt, all) {
  if (gas) v.v += (v.v < 0 ? 30 : v.acc * (1 - Math.max(0, v.v) / v.max * 0.6)) * dt;
  if (brake) v.v -= (v.v > 0 ? 28 : v.acc * 0.6) * dt;
  if (!gas && !brake) v.v *= Math.pow(0.65, dt);
  if (hand) v.v *= Math.pow(0.12, dt);
  v.v = Math.max(-9, Math.min(v.max, v.v));
  v.turn += (steer - v.turn) * Math.min(1, dt * 8);
  const grip = Math.max(-1, Math.min(1, v.v / 7)) * (1 - Math.min(Math.abs(v.v) / v.max, 1) * 0.35);
  v.a -= v.turn * grip * (hand ? 3 : 1.9) * dt;
  const p = v.group.position, nx = p.x + Math.sin(v.a) * v.v * dt, nz = p.z + Math.cos(v.a) * v.v * dt;
  const fx = Math.sin(v.a) * (v.len / 2 - v.rad), fz = Math.cos(v.a) * (v.len / 2 - v.rad);
  const wall = hits(nx + fx, nz + fz, v.rad) || hits(nx - fx, nz - fz, v.rad) || hits(nx, nz, v.rad) ||
    (v.mode !== 'police' && Math.abs(nx) < 1.2 + v.rad * 0.5 && Math.abs(p.x) >= 1.2 + v.rad * 0.5 && !HZ.some(h => Math.abs(nz - h) < 14)); // road divider
  const other = bump(v, nx, nz, all);
  let impact = 0;
  if (wall || other) {
    impact = Math.abs(v.v);
    v.v *= -0.25;
  } else { p.x = nx; p.z = nz; }
  v.group.rotation.y = v.a;
  return { impact, other };
}

// ---- traffic: left-hand driving, stops at red lights and behind obstacles ----
export function trafficLanes() {
  const lanes = [];
  if (osmRoads.length) {
    for (const way of osmRoads) {
      if (!['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(way.t)) continue;
      for (let i = 1; i < way.c.length; i++) {
        const a = way.c[i - 1], b = way.c[i];
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        if (mx * mx + mz * mz > 35000 * 35000) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
        if (length < 22 || length > 500) continue;
        const ux = dx / length, uz = dz / length;
        for (const dir of [1, -1]) {
          const sx = dir > 0 ? a[0] : b[0], sz = dir > 0 ? a[1] : b[1];
          const ex = dir > 0 ? b[0] : a[0], ez = dir > 0 ? b[1] : a[1];
          const vx = dir * ux, vz = dir * uz;
          const ox = -vz * 1.7, oz = vx * 1.7;
          lanes.push({ axis: 'osm', a: { x: sx + ox, z: sz + oz }, b: { x: ex + ox, z: ez + oz }, length, heading: Math.atan2(vx, vz) });
        }
      }
    }
    if (lanes.length) return lanes;
  }
  for (const off of [4.6, 10.4]) lanes.push({ axis: 'z', at: -off, dir: -1 }, { axis: 'z', at: off, dir: 1 });
  for (const x of [-120, 120]) lanes.push({ axis: 'z', at: x - 3.4, dir: -1 }, { axis: 'z', at: x + 3.4, dir: 1 });
  for (const z of HZ) lanes.push({ axis: 'x', at: z - 3.4, dir: 1 }, { axis: 'x', at: z + 3.4, dir: -1 });
  return lanes;
}
export function setLane(v, lane, along) {
  if (lane.axis === 'osm') {
    const t = 0.08 + (Math.abs(along) % 1000) / 1000 * 0.78;
    v.laneT = t;
    place(v, lane.a.x + (lane.b.x - lane.a.x) * t, lane.a.z + (lane.b.z - lane.a.z) * t, lane.heading);
  } else {
    const a = lane.axis === 'z' ? (lane.dir > 0 ? 0 : Math.PI) : (lane.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    place(v, lane.axis === 'z' ? lane.at : along, lane.axis === 'z' ? along : lane.at, a);
  }
  v.lane = lane; v.mode = 'traffic'; v.v = 9; v.wait = 0;
}
export function updateTraffic(v, dt, obstacles) {
  const p = v.group.position, L = v.lane;
  if (L.axis === 'osm') {
    const ux = Math.sin(L.heading), uz = Math.cos(L.heading);
    let want = 10;
    for (const q of obstacles) {
      if (q === p) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      const ahead = dx * ux + dz * uz, side = Math.abs(dx * uz - dz * ux);
      if (ahead > 0 && ahead < 12 && side < 2.8) want = Math.min(want, Math.max(0, (ahead - 4.5) * 1.4));
    }
    v.wait = want < 1 ? v.wait + dt : 0;
    v.v += Math.max(-20 * dt, Math.min(6 * dt, want - v.v));
    let t = v.laneT + v.v * dt / L.length;
    if (t > 0.96) t = 0.04;
    v.laneT = t;
    p.x = L.a.x + (L.b.x - L.a.x) * t;
    p.z = L.a.z + (L.b.z - L.a.z) * t;
    v.a = L.heading; v.group.rotation.y = v.a;
    return;
  }
  const along = L.axis === 'z' ? p.z : p.x;
  const fx = Math.sin(v.a), fz = Math.cos(v.a);
  let want = 10;
  const green = signals.phase === (L.axis === 'z' ? 'ns' : 'ew');
  if (!green) {
    for (const cross of L.axis === 'z' ? HZ : VX) {
      const gap = (cross - along) * L.dir - (L.axis === 'z' ? 13 : halfW(cross) + 6);
      if (gap > 0 && gap < 9) want = Math.min(want, Math.max(0, gap - 1.5));
    }
  }
  let blocked = false;
  for (const q of obstacles) {
    if (q === p) continue;
    const dx = q.x - p.x, dz = q.z - p.z, f = dx * fx + dz * fz;
    if (f > 0 && f < v.len / 2 + 6 && Math.abs(dx * fz - dz * fx) < 2) { blocked = true; break; }
  }
  v.wait = blocked ? v.wait + dt : 0;
  if (blocked && v.wait < 7) want = 0;
  v.v += Math.max(-20 * dt, Math.min(6 * dt, want - v.v));
  let next = along + L.dir * v.v * dt;
  if (next > 255) next = -255; if (next < -255) next = 255;
  if (L.axis === 'z') p.z = next; else p.x = next;
}
