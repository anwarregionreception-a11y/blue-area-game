// Articulated low-poly people (player and pedestrians) with walk/run animation.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// CC0 rigged pedestrian: 9k-triangle LOD with idle/walk/wave/look-around clips.
const walkerLoader = new GLTFLoader();
let walkerPromise = null;
function loadWalker() {
  if (!walkerPromise) walkerPromise = walkerLoader.loadAsync('https://tevy.dev/models/casual-walker/v1/lod1.glb');
  return walkerPromise;
}
function cloneRigged(source) {
  const copy = source.clone(true), sourceBones = [], copyBones = [], sourceSkins = [], copySkins = [];
  source.traverse(o => { if (o.isBone) sourceBones.push(o); if (o.isSkinnedMesh) sourceSkins.push(o); });
  copy.traverse(o => { if (o.isBone) copyBones.push(o); if (o.isSkinnedMesh) copySkins.push(o); });
  const boneMap = new Map(sourceBones.map((bone,i) => [bone, copyBones[i]]));
  sourceSkins.forEach((skin,i) => {
    const target = copySkins[i];
    if (!target || !skin.skeleton) return;
    const skeleton = new THREE.Skeleton(skin.skeleton.bones.map(b => boneMap.get(b)), skin.skeleton.boneInverses);
    target.bind(skeleton, skin.bindMatrix);
  });
  return copy;
}
function attachWalker(person) {
  loadWalker().then(gltf => {
    if (person.disposed) return;
    const model = cloneRigged(gltf.scene);
    const bounds = new THREE.Box3().setFromObject(model);
    const height = Math.max(0.1, bounds.max.y - bounds.min.y);
    model.scale.setScalar(1.78 / height);
    model.position.y = -bounds.min.y * model.scale.y;
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material) o.material = o.material.clone(); } });
    person.body.visible = false;
    person.group.add(model);
    person.model = model;
    person.mixer = new THREE.AnimationMixer(model);
    const walk = gltf.animations.find(a => /walk/i.test(a.name)) || gltf.animations[0];
    const idle = gltf.animations.find(a => /idle/i.test(a.name));
    person.walkAction = walk ? person.mixer.clipAction(walk) : null;
    person.idleAction = idle ? person.mixer.clipAction(idle) : null;
    person.activeAction = null;
    const action = person.idleAction || person.walkAction;
    if (action) { action.play(); person.activeAction = action; }
  }).catch(error => console.warn('CC0 pedestrian model unavailable; procedural character fallback active.', error));
}
import { paint, HZ, halfW } from './city.js';

const geo = {};
const capsule = (r, l) => geo['c' + r + l] || (geo['c' + r + l] = new THREE.CapsuleGeometry(r, l, 3, 8));
const sphere = r => geo['s' + r] || (geo['s' + r] = new THREE.SphereGeometry(r, 10, 8));
const cube = (w, h, d) => geo['b' + w + h + d] || (geo['b' + w + h + d] = new THREE.BoxGeometry(w, h, d));
function part(g, color, parent, x, y, z) {
  const m = new THREE.Mesh(g, paint(color)); m.position.set(x, y, z); parent.add(m); return m;
}
const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

export function createPerson({ shirt = 0x1d1b26, pants = 0x34456b, skin = 0xc68a62, hair = 0x17100e, long = false, shadow = false, cap = false, vest = false, dupatta = false } = {}) {
  const root = new THREE.Group(), body = joint(root, 0, 0, 0), legs = [], arms = [];
  const top = long ? shirt : pants;
  for (const s of [-1, 1]) {
    const hip = joint(body, s * 0.13, 0.95, 0);
    part(capsule(0.1, 0.32), pants, hip, 0, -0.23, 0);
    const knee = joint(hip, 0, -0.46, 0);
    part(capsule(0.085, 0.3), pants, knee, 0, -0.2, 0);
    part(cube(0.17, 0.11, 0.32), 0x282a30, knee, 0, -0.43, 0.06);
    // trouser seam and cuff detail
    part(cube(0.205, 0.055, 0.22), 0x20242c, knee, 0, -0.36, 0);
    legs.push({ hip, knee });
    const shoulder = joint(body, s * 0.34, 1.52, 0);
    part(capsule(0.08, 0.2), shirt, shoulder, 0, -0.14, 0);
    const elbow = joint(shoulder, 0, -0.32, 0);
    part(capsule(0.065, 0.22), skin, elbow, 0, -0.13, 0);
    part(sphere(0.07), skin, elbow, 0, -0.31, 0);
    arms.push({ shoulder, elbow });
  }
  part(cube(0.44, 0.14, 0.26), top, body, 0, 0.97, 0);
  const torso = part(capsule(0.23, 0.32), shirt, body, 0, 1.3, 0); torso.scale.set(1.04,1.02,0.68);
  if (vest) { part(cube(0.34,0.43,0.045),0x263345,body,0,1.27,0.18); }
  if (dupatta) { part(cube(0.18,0.42,0.055),shirt,body,0.27,1.3,0.13); part(cube(0.42,0.055,0.09),shirt,body,0.06,1.5,0.1); }
  if (long) {
    part(cube(0.48, 0.52, 0.3), shirt, body, 0, 0.79, 0); // longer Pakistani kameez silhouette
    part(cube(0.035, 0.42, 0.025), 0xd7c9ad, body, 0, 1.04, 0.158);
    // Tailored kameez placket, collar, cuff and hem seams.
    part(cube(0.11, 0.22, 0.035), 0xd9d0bf, body, 0, 1.48, 0.17);
    part(cube(0.16, 0.045, 0.045), 0xe4dac7, body, 0, 1.58, 0.16);
    for (let i = 0; i < 3; i++) part(sphere(0.012), 0x292a30, body, 0, 1.43 - i * 0.1, 0.19);
    part(cube(0.5, 0.045, 0.31), shirt, body, 0, 0.53, 0);
    for (const side of [-1,1]) {
      part(cube(0.19, 0.07, 0.19), shirt, body, side * 0.34, 1.23, 0);
      part(cube(0.12, 0.055, 0.22), 0xd8cbb6, body, side * 0.39, 1.12, 0);
    }
  } else {
    // Casual shirt seams, collar and hem give non-kameez characters a less toy-like silhouette.
    part(cube(0.18, 0.055, 0.08), shirt, body, 0, 1.55, 0.12);
    part(cube(0.47, 0.035, 0.22), shirt, body, 0, 1.08, 0);
  }
  // Neck, shaped head, ears, nose, eyes, brows and hair cap create a readable human face.
  part(capsule(0.075, 0.08), skin, body, 0, 1.63, 0);
  const face = part(sphere(0.16), skin, body, 0, 1.81, 0); face.scale.set(0.91,1.12,0.92);
  for (const side of [-1,1]) {
    const ear=part(sphere(0.045),skin,body,side*0.153,1.81,0); ear.scale.set(0.72,1.2,0.72);
    part(sphere(0.018),0x211b18,body,side*0.061,1.835,0.145);
    part(cube(0.052,0.018,0.025),hair,body,side*0.06,1.88,0.142);
  }
  const nose=part(sphere(0.035),skin,body,0,1.79,0.158); nose.scale.set(0.7,0.85,1.2);
  const h = part(sphere(0.172), hair, body, 0, 1.91, -0.025); h.scale.set(1.02,0.66,1.02);
  part(sphere(0.09),hair,body,0,1.86,-0.13);
  if (cap) { const capMat=paint(0xeee8dc); part(new THREE.CylinderGeometry(0.13,0.15,0.095,12),capMat,body,0,1.99,-0.005); part(new THREE.CylinderGeometry(0.16,0.16,0.025,12),capMat,body,0,1.94,0); }
  if (shadow) root.traverse(o => { o.castShadow = !!o.isMesh; });
  const person = { group: root, body, legs, arms, phase: Math.random() * 6, mixer: null, model: null };
  attachWalker(person);
  return person;
}

export function animatePerson(p, speed, dt, airborne) {
  const k = Math.min(speed / 5, 1), run = speed > 4.5;
  if (p.mixer) {
    const wanted = speed > 0.12 ? p.walkAction : (p.idleAction || p.walkAction);
    if (wanted && wanted !== p.activeAction) { p.activeAction?.fadeOut(0.18); wanted.reset().fadeIn(0.18).play(); p.activeAction = wanted; }
    p.mixer.update(dt);
    return;
  }
  p.phase += dt * (speed > 0.1 ? 4 + speed * 1.15 : 1.5);
  const s = Math.sin(p.phase);
  p.legs.forEach((l, i) => {
    const d = i ? -1 : 1;
    l.hip.rotation.x = airborne ? -0.5 * d : s * d * k * (run ? 1.0 : 1.3 * Math.min(1, speed / 2.5));
    l.knee.rotation.x = airborne ? 0.9 : Math.max(0, -Math.cos(p.phase) * d) * k * (run ? 1.6 : 0.9);
  });
  p.arms.forEach((a, i) => {
    const d = i ? 1 : -1;
    a.shoulder.rotation.x = airborne ? -1.2 : s * d * (run ? 1.0 : Math.min(0.55, speed / 4));
    a.shoulder.rotation.z = (i ? 1 : -1) * 0.07;
    a.elbow.rotation.x = run ? -1.3 : -0.15;
  });
  p.body.rotation.x = run ? 0.16 : 0;
  p.body.rotation.z = speed > 0.1 ? Math.sin(p.phase * 0.5) * 0.025 * k : Math.sin(p.phase) * 0.008;
  p.body.position.y = speed > 0.1 ? Math.abs(Math.cos(p.phase)) * 0.045 * k : Math.sin(p.phase) * 0.008;
}

export function sitOnBike(p) {
  p.legs.forEach((l, i) => { l.hip.rotation.x = -1.35; l.hip.rotation.z = (i ? 1 : -1) * 0.2; l.knee.rotation.x = 1.4; });
  p.arms.forEach(a => { a.shoulder.rotation.x = -1.0; a.elbow.rotation.x = -0.4; });
  p.body.rotation.x = 0.18; p.body.position.y = 0;
}
export function standUp(p) { p.legs.forEach(l => { l.hip.rotation.z = 0; }); p.body.rotation.x = 0; }

// ---- pedestrians walk along the footpaths and get knocked down by vehicles ----
export function createPedestrians(scene, count) {
  const looks = [
    { shirt:0xf0ead8,pants:0xf0ead8,long:true,cap:true }, { shirt:0x3d6b8f,pants:0x3d6b8f,long:true },
    { shirt:0x8a3f68,pants:0x2c2a3a,long:true,dupatta:true }, { shirt:0x4f7a58,pants:0x34456b,vest:true },
    { shirt:0xd8d5de,pants:0x222633,cap:true }, { shirt:0xc0563f,pants:0x3b3b48 },
    { shirt:0x9a744f,pants:0x272d3a,long:true,vest:true }, { shirt:0x263f68,pants:0xddd5c7,long:true },
    { shirt:0x6d3c55,pants:0x302638,long:true,dupatta:true }, { shirt:0x567a71,pants:0x252d39 },
    { shirt:0xe0b96c,pants:0x343a45,long:true,cap:true }, { shirt:0x5a536d,pants:0x242630 },
  ];  const paths = [-17.5, 17.5, -129.5, -110.5, 110.5, 129.5];
  const list = [];
  for (let i = 0; i < count; i++) {
    const p = createPerson(looks[i % looks.length]);
    // the first ones walk the avenue near the spawn point
    const x = i < count * 0.6 ? paths[i % 2] + (i % 3) * 0.4 : paths[2 + (i % 4)];
    const z = i < count * 0.6 ? -90 + (i * 37) % 180 : -220 + (i * 71) % 440;
    p.group.position.set(x, 0.1, z);
    p.dir = i % 3 ? 1 : -1; p.down = 0; p.speed = 1.3 + (i % 4) * 0.2;
    scene.add(p.group); list.push(p);
  }
  return list;
}
export function updatePedestrians(list, dt, focus) {
  for (const p of list) {
    const q = p.group.position;
    if (p.down > 0) {
      p.down -= dt;
      p.group.rotation.x = -Math.min(1.5, (3 - p.down) * 8);
      if (p.down <= 0) { p.group.rotation.x = 0; q.y = 0.1; }
      continue;
    }
    p.group.visible = Math.abs(q.x - focus.x) < 75 && Math.abs(q.z - focus.z) < 75;
    const crossing = HZ.some(h => Math.abs(q.z - h) < 7);
    q.z += p.dir * p.speed * (crossing ? 1.8 : 1) * dt;
    if (Math.abs(q.z) > 235) p.dir = -Math.sign(q.z);
    q.y = crossing ? 0 : 0.1;
    p.group.rotation.y = p.dir > 0 ? 0 : Math.PI;
    if (p.group.visible) animatePerson(p, p.speed, dt);
  }
}
export const isCrossAt = x => halfW(x);
