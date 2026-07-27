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

// FARETTO SHOWROOM (Posizionato sopra la griglia di partenza)
const srSpot = new THREE.SpotLight(0xffffff, 0, 50, Math.PI/5, 0.5, 1);
srSpot.position.set(0, 6, 2);
// Ombra proiettata dal faretto come negli esercizi del corso.
// (Il "cerchio nero" che si vedeva prima NON era un'ombra: erano le particelle
//  di fumo ferme in (0,0,0) — vedi particles.js — ora parcheggiate sotto il piano.)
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
  // big centred countdown; passing '' clears it. A fresh <span> re-triggers the pop.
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

// --- showroom helpers: mirror the course exercises (transforms / textures / shading) ---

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

// Abbassa tutte le luci di scena (tranne il faretto) per l'effetto showroom,
// ricordando i livelli correnti in originalIntensity (usati dalla transizione in gara).
// Va chiamata quando le luci sono al valore del preset (cioè subito dopo applyPreset).
function dimSceneForShowroom() {
  scene.traverse((obj) => {
    if (obj.isLight && obj !== srSpot) {
      obj.userData.originalIntensity = obj.intensity;
      obj.intensity = 0.02;
    }
  });
}

// Giorno/notte nello showroom: cambia cielo + env-map + preset luci + lampioni,
// poi ri-abbassa la scena. La scelta si porta anche in gara (via originalIntensity).
function setShowroomDay(day) {
  if (game.env) game.env.setDay(day);
  if (game.track) game.track.setNightLamps(!day);
  dimSceneForShowroom();
  updateShowroomLight();
}

// itera i materiali standard del kart (salta luci / materiali non-standard)
function forEachKartMat(fn) {
  if (!game.kart || !game.kart.root) return;
  game.kart.root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m && m.isMeshStandardMaterial) fn(m);
  });
}

// applica i controlli texture/shading del modello (dimostrazione dei concetti)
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
  const shadows = true;            // always on (menu toggles removed)
  bloomOn = true;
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

  // Accendiamo il faretto e prepariamo il materiale del veicolo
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
  resetKartMaterial();   // mantiene il modello scelto, scarta le modifiche di materiale dello showroom

  uiState = 'transitioning';
  transitionTimer = 1.5;

  startCamPos.copy(camera.position);

  // Posiziona subito kart/stato di gioco sulla vera linea di partenza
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

function showEnd(win, timeStr, sub) {
  uiState = 'ended';
  const t = $('end-title');
  t.textContent = win ? 'FINISH!' : 'GAME OVER';
  t.className = win ? 'win' : 'lose';
  $('end-sub').textContent = sub || (win ? `Time ${timeStr}` : '');
  hud.setCountdown('');                  // clear any leftover GO!
  if (win) {
    playFinishFlag(2.8);                  // big waving checkered flag first
    setTimeout(() => show(overlays.end), 2500);
  } else {
    show(overlays.end);
  }
}

// A large black/white checkered flag waving across the screen (hand-drawn on a
// 2D canvas with a per-column sine displacement — no imported animation).
const flagCanvas = $('finish-flag');
function playFinishFlag(duration = 2.8) {
  const ctx = flagCanvas.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  flagCanvas.width = innerWidth * dpr;
  flagCanvas.height = innerHeight * dpr;
  flagCanvas.classList.add('show');
  const start = performance.now();
  const cols = 14, rows = 9;

  function frame(now) {
    const el = (now - start) / 1000;
    if (el > duration) { flagCanvas.classList.remove('show'); ctx.clearRect(0, 0, flagCanvas.width, flagCanvas.height); return; }
    const W = flagCanvas.width, H = flagCanvas.height;
    const alpha = Math.min(1, el / 0.3) * Math.min(1, (duration - el) / 0.6);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = alpha;
    const fw = W * 0.33, fh = H * 0.24, ox = (W - fw) / 2, oy = (H - fh) / 2, amp = fh * 0.12;
    const pt = (u, v) => {
      const wave = Math.sin(u * Math.PI * 3 - el * 7) * amp * (0.25 + u * 0.9);
      return [ox + u * fw, oy + v * fh + wave];
    };
    for (let i = 0; i < cols; i++) {
      const shade = 0.72 + 0.28 * Math.cos((i / cols) * Math.PI * 3 - el * 7); // cloth lighting
      for (let j = 0; j < rows; j++) {
        const [x0, y0] = pt(i / cols, j / rows), [x1, y1] = pt((i + 1) / cols, j / rows);
        const [x2, y2] = pt((i + 1) / cols, (j + 1) / rows), [x3, y3] = pt(i / cols, (j + 1) / rows);
        const base = (i + j) % 2 ? 245 : 22;
        const c = Math.round(base * shade);
        ctx.fillStyle = `rgb(${c},${c},${c})`;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function toMenu() {
  hideAllOverlays(); hide(hudEl);
  show(overlays.menu);
  uiState = 'menu';
  game.state = 'idle';
}

function togglePause() {
  if (uiState === 'playing') { game.pause(); show(overlays.pause); uiState = 'paused'; }
  else if (uiState === 'paused') { game.resume(); hide(overlays.pause); uiState = 'playing'; }
}

$('btn-play').onclick = startShowroom;
$('btn-start-race').onclick = startRace;

// Auto-rotate on/off — swaps the "rotation speed" slider (auto) for the
// "manual rotation" slider (which sets the orbit angle directly).
$('sr-auto-rot').onchange = (e) => {
  autoRotate = e.target.checked;
  $('sr-speed-field').classList.toggle('hidden', !autoRotate);
  $('sr-manual-field').classList.toggle('hidden', autoRotate);
  if (!autoRotate) {
    // keep the view where it is: sync the manual slider to the current angle so
    // rotation resumes from here instead of snapping back to the start.
    const deg = ((currentAngle * 180 / Math.PI) % 360 + 360) % 360;
    $('sr-manual').value = deg;
  }
};

// rotation speed (auto mode)
$('sr-rot').oninput = (e) => { if (uiState === 'showroom') rotSpeed = parseFloat(e.target.value); };

// manual rotation angle (when auto-rotate is off)
$('sr-manual').oninput = (e) => {
  if (uiState === 'showroom' && !autoRotate) currentAngle = parseFloat(e.target.value) * Math.PI / 180;
};

// Ambiente giorno/notte (anche nello showroom); la scelta si porta in gara
$('sr-day').onchange = (e) => { if (uiState === 'showroom') setShowroomDay(e.target.checked); };

// Shading (Blinn-Phong): intensità + direzione della luce, lucentezza speculare
$('sr-light').oninput = () => { if (uiState === 'showroom') updateShowroomLight(); };
$('sr-light-dir').oninput = (e) => {
  lightAngle = parseFloat(e.target.value) * Math.PI / 180;
  if (uiState === 'showroom') updateShowroomLight();
};
$('sr-shine').oninput = () => { if (uiState === 'showroom') applyShowroomMaterial(); };

// Texture & mesh: mostra/nascondi la texture, wireframe
$('sr-tex').onchange = () => { if (uiState === 'showroom') applyShowroomMaterial(); };
$('sr-wire').onchange = () => { if (uiState === 'showroom') applyShowroomMaterial(); };

$('model-select').onchange = async (e) => {
  if (!game.kart) return;
  await game.kart.changeModel(e.target.value);
  srSpot.target = game.kart.root;   // riaggancia il faretto al nuovo modello
  applyShowroomMaterial();          // riapplica l'aspetto corrente
};

$('btn-resume').onclick = togglePause;
$('btn-restart').onclick = () => { hide(overlays.pause); game.start($('difficulty').value); uiState = 'playing'; };
$('btn-menu').onclick = toMenu;
$('btn-again').onclick = () => { hide(overlays.end); game.start($('difficulty').value); uiState = 'playing'; };
$('btn-end-menu').onclick = toMenu;
$('btn-pause').onclick = togglePause;
$('btn-cam').onclick = () => hud.flash('Camera: ' + game.cycleCam(), 1);
$('btn-day').onclick = () => hud.flash(game.toggleDay() ? 'Day' : 'Night', 1);

window.addEventListener('keydown', (e) => {
  if (uiState !== 'playing' && uiState !== 'paused') return;
  switch (e.code) {
    case 'KeyP': case 'Escape': togglePause(); break;
    case 'KeyC': if (uiState === 'playing') hud.flash('Camera: ' + game.cycleCam(), 1); break;
    case 'KeyV': if (uiState === 'playing') hud.flash(game.toggleDay() ? 'Day' : 'Night', 1); break;
    case 'KeyH': if (uiState === 'playing') { game.kart.setHeadlights(!game.kart.headlightsOn); } break;
    case 'KeyR': if (uiState === 'playing' && game.invuln <= 0) game.respawnKart('Respawn'); break;
  }
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = clock.getDelta();
  const t = clock.elapsedTime;

  if (built) {
    // Ottieni la posizione di partenza della pista (o origine come fallback)
    const startP = game.track ? game.track.startPos : new THREE.Vector3(0, 0, 0);

    if (uiState === 'showroom') {
      const dtC = Math.min(dt, 0.05);

      if (game.kart) {
        const showAngle = game.track ? game.track.startAngle : 0;
        game.kart.root.rotation.y = showAngle + Math.PI; // stessa convenzione di _syncKart
      }
      
      if (autoRotate) {
        currentAngle += rotSpeed * dtC; // Calcolo angolo
      }
      
      // Orbita telecamera attorno alla griglia di partenza
      camera.position.x = startP.x + Math.sin(currentAngle) * camRadius;
      camera.position.z = startP.z + Math.cos(currentAngle) * camRadius;
      camera.position.y = startP.y + 1.5;
      camera.lookAt(startP.x, startP.y + 0.5, startP.z);

    } else if (uiState === 'transitioning') {
      
      // Calcola quanto siamo avanti nell'animazione (da 0 a 1)
      transitionTimer -= dt;
      let progress = 1 - (transitionTimer / 1.5);
      if (progress > 1) progress = 1;
      
      // Curva di accelerazione/decelerazione (Ease-in-out) per un volo fluido
      const ease = progress < 0.5 ? 2 * progress * progress : -1 + (4 - 2 * progress) * progress;

      // 1. Accende le luci della pista gradualmente
      scene.traverse(obj => {
        if (obj.isLight && obj !== srSpot && obj.userData.originalIntensity !== undefined) {
          obj.intensity = 0.02 + (obj.userData.originalIntensity - 0.02) * ease;
        }
      });
      // 2. Spegne il faretto dello showroom gradualmente
      const maxSpot = parseFloat($('sr-light').value) || 1;
      srSpot.intensity = maxSpot - (maxSpot * ease);

      // 3. Fa scivolare la telecamera al suo posto
      game.updateCamera(dt); // Il gioco decide dove va la telecamera da gara
      camera.position.lerpVectors(startCamPos, camera.position, ease); // Mix con lo showroom
      camera.lookAt(startP.x, startP.y + 0.5, startP.z); // Continua a guardare il kart sulla linea di partenza

      // 4. Finita la transizione, parte la gara!
      if (transitionTimer <= 0) {
        srSpot.intensity = 0; // Spegne definitivamente il faretto dello showroom
        uiState = 'playing';
        game.start($('difficulty').value);
      }
      
    } else {
      // In gara normale
      game.update(dt, t);
      game.updateCamera(dt);
    }
  }

  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) hudMsg.classList.remove('show'); }

  input.endFrame();

  if (built && bloomOn) composer.render();
  else renderer.render(scene, camera);
}
loop();