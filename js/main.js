import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const overlays = { menu: $('menu'), loading: $('loading') };
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }

// ---------- base three.js ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 900);
camera.position.set(0, 2, 6);

// Play listener
$('btn-play').onclick = () => {
  const diff = $('difficulty').value;
  const shadows = $('opt-shadows').checked;
  const bloomOn = $('opt-bloom').checked;

  hide(overlays.menu);
  show(overlays.loading);

  // menu -> loading -> scene
  hide(overlays.loading);
};

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// render loop
function loop() {
  requestAnimationFrame(loop);
  renderer.render(scene, camera);
}
loop();