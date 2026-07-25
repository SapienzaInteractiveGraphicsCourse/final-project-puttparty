import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Input } from './input.js';
import { Game } from './game.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.1, 900);

// FARETTO SHOWROOM
const srSpot = new THREE.SpotLight(0xffffff, 0, 50, Math.PI/5, 0.5, 1);
srSpot.position.set(0, 6, 2);
// Ombra proiettata dal faretto come negli esercizi del corso
srSpot.castShadow = true;
srSpot.shadow.mapSize.set(1024, 1024);
srSpot.shadow.camera.near = 0.5;
srSpot.shadow.camera.far = 20;
srSpot.shadow.bias = -0.0005;
scene.add(srSpot);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.7, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let bloomOn = true;

const input = new Input(canvas);
const $ = (id) => document.getElementById(id);
const hudMsg = $('hud-msg');
const cdEl = $('countdown');
let msgTimer = 0;
const hud = {
  time: $('hud-time'), limit: $('hud-limit'), cp: $('hud-cp'), cpTotal: $('hud-cp-total'),
  lives: $('hud-lives'), speed: $('hud-speed'), boostFill: $('hud-boost-fill'),
  needle: $('needle'), dialArc: $('dial-arc'),
  flash(text, dur = 1.5) { hudMsg.textContent = text; hudMsg.classList.add('show'); msgTimer = dur; },
  // big countdown
  setCountdown(label) {
    if (!label) { cdEl.classList.remove('show'); cdEl.innerHTML = ''; return; }
    cdEl.classList.add('show');
    cdEl.innerHTML = `<span class="${label === 'GO!' ? 'go' : ''}">${label}</span>`;
  },
};

const game = new Game(renderer, scene, camera, input, hud);
game.onEnd = (win, timeStr, sub) => showEnd(win, timeStr, sub);

const overlays = { menu: $('menu'), loading: $('loading'), pause: $('pause'), end: $('end'), showroom: $('showroom') };
const hudEl = $('hud');
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function hideAllOverlays() { Object.values(overlays).forEach(hide); }

let built = false;
let uiState = 'menu';
let autoRotate = true;
let rotSpeed = 0.5;
let currentAngle = 0.66; // Angolo orbita
const camRadius = 6.5;   // Raggio orbita
let transitionTimer = 0;                     // Timer per l'animazione
const startCamPos = new THREE.Vector3();     // Salva pos. iniziale
let lightAngle = 20 * Math.PI / 180;         // azimut della luce dello showroom

// --- transforms / textures / shading ---

// Sposta il faretto attorno al veicolo (direzione luce) + intensità — shading Blinn-Phong
function updateShowroomLight() {
  const R = 4;
  // Prendi la posizione di partenza, se la pista è stata caricata
  const startP = game.track ? game.track.startPos : new THREE.Vector3(0,0,0);
  srSpot.position.set(
    startP.x + Math.sin(lightAngle) * R, 
    startP.y + 5.5, 
    startP.z + Math.cos(lightAngle) * R + 1.5
  );
  srSpot.intensity = parseFloat($('sr-light').value);
}

// Abbassa tutte le luci di scena (tranne faretto) per l'effetto showroom
function dimSceneForShowroom() {
  scene.traverse((obj) => {
    if (obj.isLight && obj !== srSpot) {
      obj.userData.originalIntensity = obj.intensity;
      obj.intensity = 0.02;
    }
  });
}

// Giorno/notte
function setShowroomDay(day) {
  if (game.env) game.env.setDay(day);
  if (game.track) game.track.setNightLamps(!day);
  dimSceneForShowroom();
  updateShowroomLight();
}

// itera i materiali standard del kart
function forEachKartMat(fn) {
  if (!game.kart || !game.kart.root) return;
  game.kart.root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m && m.isMeshStandardMaterial) fn(m);
  });
}
// applica i controlli texture/shading del modello
function applyShowroomMaterial() {
  const shine = parseFloat($('sr-shine').value) / 100;   // 0..1 -> nitidezza speculare
  const showTex = $('sr-tex').checked;
  const wire = $('sr-wire').checked;
  forEachKartMat((m) => {
    if (m.userData._orig === undefined) {
      m.userData._orig = { map: m.map || null, metalness: m.metalness, roughness: m.roughness, wireframe: m.wireframe };
    }
    m.map = showTex ? m.userData._orig.map : null;   // texture mapping on/off
    m.metalness = 0.1 + shine * 0.85;                // più lucido -> più metallico
    m.roughness = 1 - shine * 0.9;                   // più lucido -> highlight più stretto
    m.wireframe = wire;                              // rappresentazione della mesh
    m.needsUpdate = true;
  });
}

// ripristina l'aspetto originale del modello prima della gara (mantiene solo il modello scelto)
function resetKartMaterial() {
  forEachKartMat((m) => {
    const o = m.userData._orig;
    if (!o) return;
    m.map = o.map; m.metalness = o.metalness; m.roughness = o.roughness; m.wireframe = o.wireframe;
    m.needsUpdate = true;
  });
}

async function startShowroom() {
  const diff = $('difficulty').value;
  const shadows = $('opt-shadows').checked;
  bloomOn = $('opt-bloom').checked;
  renderer.shadowMap.enabled = shadows;

  hideAllOverlays();
  show(overlays.loading);
  uiState = 'loading';

  if (!built) {
    game._diff = diff;
    await game.build((p) => {
      $('bar-fill').style.width = Math.round(p * 100) + '%';
      $('loading-pct').textContent = Math.round(p * 100) + '%';
    });
    game.env.setShadows(shadows);
    built = true;
  }

  scene.traverse((obj) => {
    if (obj.isMesh) {
      obj.receiveShadow = true;
    }
  });

  if (game.kart) {
    const startP = game.track.startPos;
    const startA = game.track.startAngle;

    game.pos.copy(startP);
    game.vel.set(0, 0, 0);
    game.y = 0; game.vy = 0; game.airborne = false;
    
    game.kart.root.position.set(startP.x, 0, startP.z);
    game.kart.root.rotation.y = startA + Math.PI;
    
    game.kart.chassis.rotation.set(0, 0, 0);
    game.kart.chassis.position.set(0, 0, 0);
    game.kart.chassis.scale.set(1, 1, 1);
  }

  if (game.particles) {
     game.particles.update(10.0); 
  }

  // Effetti showroom
  $('sr-day').checked = game.env.isDay;
  dimSceneForShowroom();
  if (game.kart) srSpot.target = game.kart.root;
  updateShowroomLight();
  applyShowroomMaterial();

  uiState = 'showroom';

  setTimeout(() => {
    hide(overlays.loading);
    show(overlays.showroom);
  }, 50);
}

function startRace() {
  hideAllOverlays();
  show(hudEl);
  resetKartMaterial();   // mantiene modello scelto, scarta modifiche di materiale dello showroom

  uiState = 'transitioning';
  transitionTimer = 1.5;

  startCamPos.copy(camera.position);

  // Posiziona kart/stato di gioco sulla vera linea di partenza
  game.pos.copy(game.track.startPos); game.pos.y = 0;
  game.heading = game.track.startAngle;
  game.y = 0; game.vy = 0; game.airborne = false;

  if (game.kart) {
    game.kart.root.position.set(game.pos.x, game.y, game.pos.z);
    game.kart.root.rotation.y = game.heading + Math.PI;   // stessa convenzione di _syncKart
  }
  if (game.cam) {
    game.cam.setMode('chase');
    game.cam.snap({ position: game.pos, heading: game.heading });
  }

}