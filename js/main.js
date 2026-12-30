// Game setup, main loop, vehicles in and out, police, missions and camera.
import * as THREE from 'three';
import { buildCity, buildSocialPlaza, updateSignals, hits, nearbySolids, LIMIT, VX, HZ } from './city.js';
import { createVehicle, place, animateVehicle, drive, trafficLanes, setLane, updateTraffic } from './car.js';
import { createPerson, animatePerson, sitOnBike, standUp, createPedestrians, updatePedestrians } from './player.js';
import { input, initControls, releaseAll } from './controls.js';
import { drawMap, updateHud, toast, tickToast } from './hud.js';
import { createSocial } from './social.js';

const $ = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x07182b, 150, 900);
const camera = new THREE.PerspectiveCamera(62, 2, 0.5, 1000);
scene.add(new THREE.HemisphereLight(0xb8d1e8, 0x17202a, 1.15));
const sun = new THREE.DirectionalLight(0xd7e5f5, 1.55);
const SUN = new THREE.Vector3(-45, 55, 25);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.radius = 3;
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 180 });
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const state = { cash: 0, health: 100, stars: 0, minutes: 18 * 60 + 45, paused: true, calm: 0, crashCool: 0, busted: 0 };
const vehicles = [], police = [];
let traffic = [], peds = [], plazaVisitors = [], city, socialPlaza, social = null, atPlaza = false, hero, car = null, vy = 0, yaw = 0, pitch = 0.2, cockpit = false;
const remotePlayers = new Map();

const addVehicle = v => { vehicles.push(v); scene.add(v.group); return v; };

// ---------- world population ----------
function populate() {
  hero = createPerson({ shirt: 0x1d1b26, pants: 0x3a4f7a, shadow: true });
  hero.group.position.set(-6.5, 0, 46);
  hero.group.rotation.y = Math.PI;
  scene.add(hero.group);
  // parked: a choice of rides beside the spawn point, plus more around town
  const N = Math.PI;
  place(addVehicle(createVehicle('sedan', 0xc9cfdc)), -11.6, 38, N);
  place(addVehicle(createVehicle('rickshaw')), -12, 51, N);
  place(addVehicle(createVehicle('bike', 0xc4263e)), -3.4, 40, N);
  place(addVehicle(createVehicle('alto', 0xeeeef4)), -28, -30, Math.PI / 2);
  place(addVehicle(createVehicle('mehran', 0x2c8b58)), -28, -40, Math.PI / 2);
  place(addVehicle(createVehicle('sedan', 0xd9d9e4)), -28, -20, Math.PI / 2);
  place(addVehicle(createVehicle('alto', 0x2f6fd6)), -28, 2, -Math.PI / 2);
  place(addVehicle(createVehicle('mehran', 0xe7e0c8)), -28, 14, -Math.PI / 2);
  place(addVehicle(createVehicle('sedan', 0x8d2038)), 12, -105, N);
  place(addVehicle(createVehicle('bike', 0x1f4fa8)), -17, 27, 0);
  const colors = [0xf2f0f6, 0x9a9db2, 0x2a6fd0, 0x23232e, 0xe8a930, 0xb8323f, 0x3c8f7a];
  const lanes = trafficLanes();
  for (let i = 0; i < 26; i++) {
    const type = i % 9 === 3 ? 'rickshaw' : i % 9 === 5 ? 'bike' : i % 9 === 7 ? 'mehran' : i % 3 === 0 ? 'alto' : i % 2 ? 'sedan' : 'hatch';
    const v = addVehicle(createVehicle(type, colors[i % colors.length]));
    const lane = i < 10 ? lanes[i % 4] : lanes[4 + (i - 10) % (lanes.length - 4)];
    let along = -230 + (i * 97) % 460;
    if (Math.abs(along - 45) < 25 && Math.abs(lane.at) < 14) along -= 60;
    setLane(v, lane, along);
    if (type === 'bike') { const r = createPerson({ shirt: colors[(i + 2) % 7] }); sitOnBike(r); r.group.position.set(0, -0.05, -0.3); v.group.add(r.group); v.rider = r; }
    traffic.push(v);
  }
  peds = createPedestrians(scene, 26);
  // A small local crowd makes the Social Plaza feel inhabited; models use CC0 rigged animations.
  for (let i=0;i<8;i++) {
    const visitor=createPerson({shirt:[0x344f70,0x6e4b39,0x8b3e55,0xddd2bd][i%4],pants:[0x242b38,0x343b46][i%2],long:i%3===0});
    visitor.plazaAngle=i*Math.PI/4; visitor.plazaRadius=15+(i%3)*3; visitor.plazaSpeed=(i%2?1:-1)*(0.035+(i%3)*0.012);
    visitor.group.position.set(300+Math.cos(visitor.plazaAngle)*visitor.plazaRadius,0,300+Math.sin(visitor.plazaAngle)*visitor.plazaRadius);
    visitor.group.rotation.y=-visitor.plazaAngle; scene.add(visitor.group); plazaVisitors.push(visitor);
  }
}

function receiveRemotePlayers(players) {
  const active = new Set();
  for (const data of players) {
    if (!data.uid) continue;
    active.add(data.uid);
    let entry = remotePlayers.get(data.uid);
    if (!entry) {
      const colors = { blue: 0x3979b8, green: 0x47865b, gold: 0xc39b42, red: 0x9b4252 };
      const person = createPerson({ shirt: colors[data.avatar] || colors.blue, pants: 0x263246, long: true });
      person.group.position.set(Number(data.x) || 300, 0, Number(data.z) || 330);
      scene.add(person.group);
      entry = { person, name: data.name || 'Player', target: new THREE.Vector3(person.group.position.x, 0, person.group.position.z), rotation: Number(data.rotation) || 0 };
      remotePlayers.set(data.uid, entry);
    }
    entry.name = data.name || 'Player';
    entry.target.set(Number(data.x) || 300, 0, Number(data.z) || 330);
    entry.rotation = Number(data.rotation) || 0;
  }
  for (const [uid, entry] of remotePlayers) {
    if (!active.has(uid)) { scene.remove(entry.person.group); remotePlayers.delete(uid); }
  }
  const roster = $('onlinePlayers');
  if (roster) roster.textContent = players.length ? players.map(p => p.name || 'Player').join(' · ') : 'No other players connected yet.';
}

// ---------- missions ----------
const markerMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
const marker = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 9, 20, 1, true), markerMat);
scene.add(marker);
const mission = { i: 0, step: 0, time: 0, car: null };
const MISSIONS = [
  { name: 'CHAI DELIVERY', reward: 1000, steps: [{ x: -15, z: 30, text: 'Chai Dhaba se parcel uthayein' }, { x: 15, z: -40, text: 'Jinnah Avenue par parcel dein' }] },
  { name: 'CAR DELIVERY', reward: 2500, steal: true, steps: [{ x: -28, z: -30, text: 'Parking se pink marker wali gaari lein', get: true }, { x: 127, z: 120, text: 'Gaari sahi salamat garage pohanchayein' }] },
  { name: 'CENTAURUS RUSH', reward: 3000, limit: 150, steps: [{ x: -666, z: -99, text: 'Waqt khatam hone se pehle Centaurus pohanchein' }] },
];
const current = () => MISSIONS[mission.i % MISSIONS.length];
function startMission() {
  const m = current();
  mission.step = 0; mission.time = 0;
  if (m.steal) {
    if (!mission.car) mission.car = addVehicle(createVehicle('sedan', 0xff4fa3));
    if (car !== mission.car) place(mission.car, -28, -10, Math.PI / 2);
  }
}
function target() {
  const s = current().steps[mission.step];
  if (s.get) return { x: mission.car.group.position.x, z: mission.car.group.position.z };
  return s;
}
function updateMission(dt, p) {
  const m = current(), s = m.steps[mission.step], t = target();
  marker.position.set(t.x, 4.5, t.z);
  marker.rotation.y += dt;
  if (m.limit) {
    mission.time += dt;
    if (mission.time > m.limit) { toast('Waqt khatam! Dobara koshish karein'); startMission(); return; }
  }
  const done = s.get ? car === mission.car : Math.hypot(p.x - t.x, p.z - t.z) < 5 && (!m.steal || car === mission.car);
  if (!done) return;
  if (++mission.step >= m.steps.length) {
    state.cash += m.reward;
    toast(`MISSION PASSED  +Rs ${m.reward.toLocaleString('en-US')}`, 3);
    mission.i++; startMission();
  } else toast('Aage barhein');
}

// ---------- wanted level and police ----------
function crime(level, text) {
  if (state.crashCool > 0) return;
  state.crashCool = 1.5; state.calm = 0;
  state.stars = Math.min(5, state.stars + level);
  toast(text);
}
function spawnPolice(p) {
  let best = null;
  for (const x of VX) for (const z of HZ) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > 55 && (!best || d < best.d)) best = { x, z, d };
  }
  const v = addVehicle(createVehicle('police'));
  place(v, best.x + (best.x ? 3 : 6), best.z, Math.atan2(p.x - best.x, p.z - best.z));
  v.mode = 'police'; v.node = null; v.stuck = 0;
  police.push(v);
}
function clearPolice() {
  for (const v of police.splice(0)) {
    if (v === car) continue;
    scene.remove(v.group); vehicles.splice(vehicles.indexOf(v), 1);
  }
}
function clearLine(a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
  for (let i = 1; i < n; i++) if (hits(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n, 1.2)) return false;
  return true;
}
// head straight for the player when visible, otherwise hop between road crossings
function policeGoal(v, p) {
  const q = v.group.position;
  if (Math.hypot(p.x - q.x, p.z - q.z) < 70 && clearLine(q, p)) { v.node = null; return p; }
  if (!v.node || Math.hypot(v.node.x - q.x, v.node.z - q.z) < 6) {
    const nodes = [];
    for (const x of VX) for (const z of HZ) nodes.push({ x: x === 0 ? Math.sign(q.x || 1) * 7 : x, z });
    const reachable = nodes.filter(n => Math.hypot(n.x - q.x, n.z - q.z) > 7 && clearLine(q, n));
    const score = n => Math.hypot(n.x - p.x, n.z - p.z) + 0.35 * Math.hypot(n.x - q.x, n.z - q.z);
    v.node = reachable.sort((a, b) => score(a) - score(b))[0] || nodes.sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
  }
  return v.node;
}
function updatePolice(dt, p) {
  const wanted = state.stars ? Math.min(3, state.stars) : 0;
  if (police.length < wanted) spawnPolice(p);
  let near = Infinity;
  for (const v of police) {
    if (v === car) continue;
    const q = v.group.position, g = policeGoal(v, p), dist = Math.hypot(p.x - q.x, p.z - q.z);
    near = Math.min(near, dist);
    let diff = Math.atan2(g.x - q.x, g.z - q.z) - v.a;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    let steer = Math.max(-1, Math.min(1, -diff * 2));
    let back = false;
    if (v.stuck > 1) { back = true; steer = -steer; if ((v.stuck += dt) > 2) v.stuck = 0; }
    const fast = Math.abs(diff) < 0.6 ? v.max : 9;
    const r = drive(v, { gas: !back && v.v < fast && dist > 5, brake: back || v.v > fast + 3 || dist <= 5, steer }, dt, vehicles);
    if (!back) v.stuck = Math.abs(v.v) < 1.5 && dist > 8 ? v.stuck + dt : 0;
    if (r.impact > 6 && car && r.other === car) state.health -= r.impact * 0.5;
    // caught: police right next to a slow or walking player
    if (dist < (car ? 5.5 : 3.5) && (!car || Math.abs(car.v) < 4)) state.busted += dt;
  }
  if (near > 6) state.busted = Math.max(0, state.busted - dt);
  if (state.stars) {
    state.calm = near > 60 ? state.calm + dt : 0;
    if (state.calm > 12) { state.stars--; state.calm = 0; if (!state.stars) { toast('Police se bach gaye!'); clearPolice(); } }
  }
  if (state.busted > 2.5) respawn('BUSTED! Rs 500 jurmana');
}
function respawn(text) {
  toast(text, 3);
  if (car) leaveCar(true);
  state.cash = Math.max(0, state.cash - 500);
  state.health = 100; state.stars = 0; state.busted = 0;
  clearPolice();
  hero.group.position.set(-6.5, 0, 46);
  startMission();
}

// ---------- in and out of vehicles ----------
function nearest() {
  let best = null, d = 3.6;
  const p = hero.group.position;
  for (const v of vehicles) {
    const q = Math.hypot(v.group.position.x - p.x, v.group.position.z - p.z) - v.len / 4;
    if (q < d) { d = q; best = v; }
  }
  return best;
}
function enterCar() {
  const v = nearest();
  if (!v) return toast('Gaari ke qareeb jayein');
  const i = traffic.indexOf(v);
  if (i >= 0) traffic.splice(i, 1);
  if (v.rider) { v.group.remove(v.rider.group); v.rider = null; }
  const k = police.indexOf(v);
  if (k >= 0) { police.splice(k, 1); crime(2, 'Police ki gaari churayi!'); } else if (i >= 0) crime(1, 'Gaari cheen li!');
  car = v; v.mode = 'player'; v.turn = 0; vy = 0;
  cockpit = false; $('cameraMode').textContent = '3RD';
  if (v.seat === 'bike') { sitOnBike(hero); v.group.add(hero.group); hero.group.position.set(0, -0.05, -0.3); hero.group.rotation.set(0, 0, 0); }
  else hero.group.visible = false;
  setButtons();
}
function leaveCar(force) {
  if (!force && Math.abs(car.v) > 4) return toast('Pehle gaari rokein');
  const p = car.group.position;
  let spot = null;
  for (const off of [Math.PI / 2, -Math.PI / 2, Math.PI, 0]) {
    const x = p.x + Math.sin(car.a + off) * (car.len / 2 + 0.6), z = p.z + Math.cos(car.a + off) * (car.len / 2 + 0.6);
    if (!hits(x, z, 0.5)) { spot = [x, z]; break; }
  }
  if (!spot && !force) return toast('Yahan utarne ki jagah nahi');
  if (car.seat === 'bike') { car.group.remove(hero.group); scene.add(hero.group); standUp(hero); }
  hero.group.position.set(spot ? spot[0] : p.x, 0, spot ? spot[1] : p.z);
  hero.group.rotation.set(0, car.a, 0);
  hero.group.visible = true;
  car.v = 0; car.turn = 0; car.mode = 'parked'; car.group.rotation.z = 0;
  car = null; cockpit = false; $('cameraMode').textContent = '3RD';
  horn(false);
  setButtons();
}
function setButtons() {
  releaseAll();
  $('carbtns').hidden = !car;
  $('walkbtns').hidden = !!car;
  $('benter').querySelector('small').textContent = car ? 'EXIT' : 'ENTER';
}

// ---------- sound ----------
let audio = null, hornOsc = null, hornOsc2 = null, engine = null, engineHarmonic = null, siren = null, ambience = null, nextTrafficHorn = 0;
function tone(type, freq, vol) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq; g.gain.value = vol;
  o.connect(g).connect(audio.destination); o.start();
  return { o, g };
}
function startAmbience() {
  if (!audio || ambience) return;
  // Locally generated filtered road/wind bed; no network audio dependency.
  const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.22;
  const source = audio.createBufferSource(); source.buffer = buffer; source.loop = true;
  const filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 260;
  const gain = audio.createGain(); gain.gain.value = 0.012;
  source.connect(filter).connect(gain).connect(audio.destination); source.start();
  ambience = { source, filter, gain };
}
function horn(on) {
  if (!audio) return;
  if (on && !hornOsc) {
    const base = car ? car.horn : 400;
    hornOsc = tone('square', base, 0.055);
    hornOsc2 = tone('triangle', base * 1.19, 0.035);
  } else if (!on && hornOsc) {
    hornOsc.o.stop(); hornOsc2?.o.stop(); hornOsc = null; hornOsc2 = null;
  }
}
function ambientTrafficHorn() {
  if (!audio || state.paused) return;
  const now = audio.currentTime, base = [350,390,425,465][Math.floor(Math.random()*4)];
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001,now);
  gain.gain.exponentialRampToValueAtTime(0.018,now+0.045);
  gain.gain.exponentialRampToValueAtTime(0.0001,now+0.52);
  const a=audio.createOscillator(), b=audio.createOscillator();
  a.type='sawtooth'; b.type='triangle'; a.frequency.value=base; b.frequency.value=base*1.2;
  const filter=audio.createBiquadFilter(); filter.type='lowpass'; filter.frequency.value=1450;
  a.connect(filter); b.connect(filter); filter.connect(gain).connect(audio.destination);
  a.start(now); b.start(now); a.stop(now+0.55); b.stop(now+0.55);
}
function updateSound() {
  if (!audio) return;
  const moving = !!car && !state.paused;
  const rpm = moving ? Math.abs(car.v) : 0;
  engine.g.gain.value = moving ? 0.028 + Math.min(0.045, rpm * 0.0014) : 0;
  engine.o.frequency.value = 38 + rpm * 4.4;
  engineHarmonic.g.gain.value = moving ? 0.008 + Math.min(0.018, rpm * 0.00055) : 0;
  engineHarmonic.o.frequency.value = 76 + rpm * 8.8;
  if (ambience) {
    ambience.gain.gain.value = state.paused ? 0 : (car ? 0.014 + Math.min(0.026, rpm * 0.0008) : 0.009);
    ambience.filter.frequency.value = car ? 220 + Math.min(950, rpm * 24) : 320;
  }
  siren.g.gain.value = police.length && !state.paused ? 0.018 : 0;
  siren.o.frequency.value = performance.now() % 1000 < 500 ? 660 : 880;
  const now = performance.now();
  if (!state.paused && now > nextTrafficHorn) {
    if (Math.random() < 0.72) ambientTrafficHorn();
    nextTrafficHorn = now + 6500 + Math.random() * 8500;
  }
}

// ---------- update ----------
function walk(dt) {
  const p = hero.group.position, m = Math.min(1, Math.hypot(input.jx, input.jy));
  let speed = 0;
  if (m > 0.12) {
    const a = yaw + Math.atan2(input.jx, input.jy);
    speed = (input.held.run ? 8.5 : 3.6) * m;
    const free = (x, z) => !hits(x, z, 0.4) && !vehicles.some(v => {
      const dx = v.group.position.x - x, dz = v.group.position.z - z;
      return Math.hypot(dx, dz) < v.rad + 0.25 && Math.hypot(dx, dz) < Math.hypot(v.group.position.x - p.x, v.group.position.z - p.z);
    });
    const nx = p.x + Math.sin(a) * speed * dt, nz = p.z + Math.cos(a) * speed * dt;
    if (p.y > 0.4 || free(nx, p.z)) p.x = Math.max(-LIMIT, Math.min(LIMIT, nx));
    if (p.y > 0.4 || free(p.x, nz)) p.z = Math.max(-LIMIT, Math.min(LIMIT, nz));
    const d = a - hero.group.rotation.y;
    hero.group.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 14);
  }
  vy -= 18 * dt;
  p.y = Math.max(0, p.y + vy * dt);
  if (!p.y) vy = 0;
  animatePerson(hero, speed, dt, p.y > 0.05);
}

function update(dt) {
  state.minutes += dt;
  state.crashCool = Math.max(0, state.crashCool - dt);
  updateSignals(dt);
  if (car) {
    const r = drive(car, {
      gas: input.held.gas, brake: input.held.brake, hand: input.held.hand,
      steer: Math.abs(input.jx) > 0.08 ? input.jx : 0,
    }, dt, vehicles);
    if (r.impact > 7) {
      state.health -= (r.impact - 7) * 0.7;
      if (r.other) crime(1, r.other.mode === 'police' ? 'Police ko takkar!' : 'Gaari ko takkar!');
    }
  } else walk(dt);
  const p = car ? car.group.position : hero.group.position;

  // traffic stops for the player, pedestrians in the road and other vehicles
  const obstacles = vehicles.map(v => v.group.position);
  if (!car) obstacles.push(hero.group.position);
  for (const v of traffic) {
    updateTraffic(v, dt, obstacles);
    v.group.visible = Math.abs(v.group.position.x - p.x) < 150 && Math.abs(v.group.position.z - p.z) < 150;
  }
  updatePedestrians(peds, dt, p);
  if (social) social.updatePosition({ x: p.x, z: p.z, rotation: car ? car.a : yaw }, atPlaza);
  for (const entry of remotePlayers.values()) {
    const before = entry.person.group.position.clone();
    entry.person.group.position.lerp(entry.target, Math.min(1, dt * 5));
    entry.person.group.rotation.y = entry.rotation;
    animatePerson(entry.person, before.distanceTo(entry.person.group.position) / Math.max(dt, 0.001), dt);
  }
  for (const visitor of plazaVisitors) {
    visitor.plazaAngle += visitor.plazaSpeed * dt;
    const x=300+Math.cos(visitor.plazaAngle)*visitor.plazaRadius, z=300+Math.sin(visitor.plazaAngle)*visitor.plazaRadius;
    visitor.group.position.set(x,0,z); visitor.group.rotation.y=-visitor.plazaAngle+Math.PI/2;
    animatePerson(visitor, Math.abs(visitor.plazaSpeed)*visitor.plazaRadius, dt);
  }
  if (car && Math.abs(car.v) > 4) {
    for (const q of peds) {
      if (q.down <= 0 && Math.hypot(q.group.position.x - p.x, q.group.position.z - p.z) < car.rad + 0.6) {
        q.down = 3; car.v *= 0.8; state.crashCool = 0;
        crime(1, 'Raahgeer ko takkar! Police aa rahi hai');
      }
    }
  }
  updatePolice(dt, p);
  for (const v of vehicles) animateVehicle(v, dt);
  updateMission(dt, car ? car.group.position : hero.group.position);
  if (state.health <= 0) respawn('WASTED TIME! Hospital bill Rs 500');
}

// ---------- camera ----------
const aim = new THREE.Vector3();
function updateCamera(dt) {
  const p = car ? car.group.position : hero.group.position;
  yaw -= input.lookX * 0.007;
  pitch = Math.max(0.03, Math.min(1.1, pitch + input.lookY * 0.004));
  input.lookX = input.lookY = 0;
  if (car && performance.now() - input.lastLook > 1400 && Math.abs(car.v) > 1) {
    const d = car.a + Math.PI - yaw;
    yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 3);
  }
  if (cockpit && car) {
    const forward = new THREE.Vector3(Math.sin(car.a), 0, Math.cos(car.a));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);
    camera.position.copy(p).addScaledVector(forward, 0.48).addScaledVector(right, 0.0);
    camera.position.y += 1.32;
    aim.copy(camera.position).addScaledVector(forward, 28).add(new THREE.Vector3(0, 1.0, 0));
    camera.lookAt(aim);
    sun.position.copy(p).add(SUN); sun.target.position.copy(p);
    city.dome.position.set(camera.position.x, 0, camera.position.z);
    return;
  }
  let dist = car ? 8.5 + Math.abs(car.v) * 0.08 : 5.5;
  const cp = Math.cos(pitch);
  while (dist > 2 && (() => {
    const x = p.x + Math.sin(yaw) * dist * cp, z = p.z + Math.cos(yaw) * dist * cp;
    return [...nearbySolids(x, z, 1)].some(s => x > s.x0 - 0.5 && x < s.x1 + 0.5 && z > s.z0 - 0.5 && z < s.z1 + 0.5);
  })()) dist -= 0.5;
  camera.position.set(p.x + Math.sin(yaw) * dist * cp, p.y + (car ? 2.1 : 2) + Math.sin(pitch) * dist, p.z + Math.cos(yaw) * dist * cp);
  aim.set(p.x, p.y + (car ? 1.6 : 1.7), p.z);
  camera.lookAt(aim);
  sun.position.copy(p).add(SUN);
  sun.target.position.copy(p);
  city.dome.position.set(camera.position.x, 0, camera.position.z);
}

// ---------- HUD ----------
const snapshot = () => {
  const p = car ? car.group.position : hero.group.position;
  return { x: p.x, z: p.z, a: car ? car.a : hero.group.rotation.y, police, target: target() };
};
function refreshHud() {
  const m = current(), t = target(), s = snapshot();
  const left = m.limit ? ` • ${Math.max(0, Math.ceil(m.limit - mission.time))}s` : '';
  updateHud({
    cash: state.cash, minutes: state.minutes, health: state.health, stars: state.stars,
    title: `${m.name}${left} • ${Math.round(Math.hypot(t.x - s.x, t.z - s.z))} m`,
    sub: m.steps[mission.step].text,
    speed: car ? Math.round(Math.abs(car.v) * 3.6) : null,
  });
  drawMap($('mini'), s);
}

// ---------- loop, capped at 30 FPS, lowers quality on slow phones ----------
let last = performance.now(), hudTime = 0, slow = 0, lowQuality = false;
function loop(now) {
  requestAnimationFrame(loop);
  const elapsed = now - last;
  if (elapsed < 31) return;
  last = now;
  const dt = Math.min(0.05, elapsed / 1000);
  if (!state.paused) {
    update(dt);
    tickToast(dt);
    slow = elapsed > 46 ? slow + dt : Math.max(0, slow - dt);
    if (slow > 3 && !lowQuality) {
      lowQuality = true;
      sun.castShadow = false;
      renderer.setPixelRatio(1); resize();
    }
  }
  updateCamera(dt);
  updateSound();
  if ((hudTime += dt) > 0.09) { hudTime = 0; refreshHud(); }
  renderer.render(scene, camera);
}

function pause(screen) {
  releaseAll(); horn(false);
  state.paused = true;
  $(screen).hidden = false;
}

async function init() {
  const bar = $('bar').firstElementChild;
  city = await buildCity(scene, p => { bar.style.width = Math.round(p * 100) + '%'; });
  socialPlaza = buildSocialPlaza(scene);
  populate();
  social = createSocial(receiveRemotePlayers);
  const savedProfile = social.getProfile();
  $('profileName').value = savedProfile.name;
  $('profileAvatar').value = savedProfile.avatar;
  $('saveProfile').addEventListener('click', () => {
    const profile = social.saveProfile({ name: $('profileName').value, avatar: $('profileAvatar').value });
    $('profileName').value = profile.name;
    $('profileStatus').textContent = 'Profile saved on this device. Name: ' + profile.name;
    toast('Player profile saved');
  });
  $('connectOnline').addEventListener('click', async () => {
    $('connectOnline').disabled = true;
    $('profileStatus').textContent = 'Connecting to online Social Plaza...';
    const result = await social.connect();
    $('profileStatus').textContent = result.message;
    $('connectOnline').textContent = result.ok ? 'CONNECTED' : 'SETUP REQUIRED';
    $('connectOnline').disabled = false;
    if (result.ok) toast('Online profile connected');
  });
  $('bprofile').addEventListener('click', () => {
    $('profile').hidden = false; state.paused = true;
    $('profileStatus').textContent = social.connected ? 'Connected. Enter Social Plaza to appear online.' : 'Offline profile saved on this device. Connect online to join other players.';
  });
  startMission();
  initControls(k => {
    if (state.paused) return;
    if (k === 'profile') { pause('profile'); return; }
    if (k === 'plaza') {
      atPlaza = !atPlaza;
      const destination = atPlaza ? socialPlaza : {x:-6.5,z:46};
      const mover = car ? car.group : hero.group;
      mover.position.set(destination.x, 0, destination.z);
      if (car) { car.v = 0; car.a = atPlaza ? Math.PI : Math.PI; car.group.rotation.y = car.a; }
      else hero.group.rotation.y = atPlaza ? Math.PI : Math.PI;
      yaw = Math.PI; pitch = 0.22;
      $('bplaza').textContent = atPlaza ? 'CITY' : 'PLAZA';
      toast(atPlaza ? 'Welcome to Islamabad Social Plaza' : 'Back to Islamabad streets', 2.5);
    }
    else if (k === 'enter') car ? leaveCar() : enterCar();
    else if (k === 'camera') {
      if (!car) { cockpit = false; toast('Cockpit view ke liye gaari mein baithain'); }
      else { cockpit = !cockpit; $('cameraMode').textContent = cockpit ? '1ST' : '3RD'; toast(cockpit ? 'First-person cockpit' : 'Third-person camera'); }
    }
    else if (k === 'jump' && !car && hero.group.position.y <= 0) vy = 6.5;
    else if (k === 'horn') horn(true);
    else if (k === 'pause') pause('paused');
    else if (k === 'map') { pause('mapscr'); drawMap($('big'), snapshot(), true); }
  }, k => { if (k === 'horn') horn(false); });
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => {
    $(b.dataset.close).hidden = true; state.paused = false;
  }));
  document.addEventListener('visibilitychange', () => { if (document.hidden && !state.paused) pause('paused'); });

  renderer.compile(scene, camera);
  bar.style.width = '100%';
  const play = $('play');
  play.disabled = false;
  play.textContent = '▶ PLAY';
  play.addEventListener('click', async () => {
    $('start').hidden = true; $('hud').hidden = false; state.paused = false;
    // Load the first real Islamabad OSM district after gameplay begins, not
    // during the critical startup path. City loading yields between batches.
    toast('Islamabad map loading in background...', 3);
    setTimeout(() => {
      city.streamOsm()
        .then(() => {
          // Rebuild AI traffic from the real OSM road graph after it arrives.
          // The initial traffic uses showcase lanes because OSM is intentionally deferred at boot.
          const realLanes = trafficLanes();
          if (realLanes.some(lane => lane.axis === 'osm')) {
            traffic.forEach((vehicle, index) => {
              const lane = realLanes[(index * 7) % realLanes.length];
              const along = -Math.min(220, lane.length * 0.35) + (index % 9) * 31;
              setLane(vehicle, lane, along);
            });
            toast('Real Islamabad roads + traffic routes loaded', 4);
          } else {
            toast('Islamabad roads loaded; showcase traffic remains active', 4);
          }
        })
        .catch(error => { console.warn('Deferred Islamabad map load failed', error); toast('Map district unavailable; showcase city remains active', 3); });
    }, 1200);
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      engine = tone('sawtooth', 50, 0);
      engineHarmonic = tone('triangle', 100, 0);
      siren = tone('triangle', 700, 0);
      startAmbience();
      audio.resume?.();
    } catch (e) { audio = null; }
    try {
      await document.documentElement.requestFullscreen();
      await screen.orientation.lock('landscape');
    } catch (e) { /* not allowed in this browser: play in the window */ }
  });
  // handle for automated tests
  window.__game = { state, mission, vehicles, police, scene, renderer, get car() { return car; }, get hero() { return hero; } };
  requestAnimationFrame(loop);
}

init().catch(err => {
  console.error('Game startup failed:', err);
  const play = $('play');
  play.disabled = true;
  play.textContent = 'LOAD FAILED — CLOSE & REOPEN';
  const bar = $('bar').firstElementChild;
  if (bar) bar.style.background = '#ff4d67';
});
