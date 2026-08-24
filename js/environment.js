import * as THREE from 'three';

export const SUN_OFFSET = new THREE.Vector3(28, 55, 32);

const SKY_W = 2048, SKY_H = 1024;

function stretchAt(y, h) {
  const theta = Math.PI * (y / h);
  return 1 / Math.max(Math.sin(theta), 0.2);
}

function dirToPixel(dir, w, h) {
  const d = dir.clone().normalize();
  const u = Math.atan2(d.z, d.x) / (Math.PI * 2) + 0.5;
  const v = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) / Math.PI + 0.5;
  return { x: u * w, y: (1 - v) * h };
}

function radialBlob(ctx, x, y, r, sx, sy, stops) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const s of stops) g.addColorStop(s[0], s[1]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function blobWrapped(ctx, x, y, r, sx, sy, stops, w) {
  radialBlob(ctx, x, y, r, sx, sy, stops);
  const hw = r * sx;
  if (x + hw > w) radialBlob(ctx, x - w, y, r, sx, sy, stops);
  if (x - hw < 0) radialBlob(ctx, x + w, y, r, sx, sy, stops);
}

const PUFF_STOPS = [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']];

function drawClouds(ctx, w, h) {
  const s = h / 512;
  const top = h * 0.12, bottom = h * 0.475; 

  for (let i = 0; i < 14; i++) {
    const f = Math.pow(Math.random(), 0.6);
    const cy = top + f * (bottom - top);
    const cx = Math.random() * w;

    const scale = (0.6 + Math.random() * 1.3) * s * (1 - 0.55 * f);
    const sy = 1 - 0.45 * f;
    const sx = stretchAt(cy, h);

    ctx.save();
    ctx.globalAlpha = 0.3 + Math.random() * 0.3;

    for (let k = 0; k < 5; k++) {
      const px = cx + (Math.random() - 0.5) * 90 * scale * sx;
      const py = cy + (Math.random() - 0.5) * 16 * scale * sy;
      const r = (16 + Math.random() * 20) * scale;
      blobWrapped(ctx, px, py, r, sx, sy, PUFF_STOPS, w);
    }
    ctx.restore();
  }
}

function drawStars(ctx, w, h) {
  const s = h / 512;
  for (let i = 0; i < 340; i++) {
    const e = Math.asin(Math.random());
    const y = (0.5 - e / Math.PI) * h;
    const x = Math.random() * w;
    const r = (0.5 + Math.random() * (Math.random() < 0.08 ? 1.8 : 0.9)) * s;
    const a = (0.35 + Math.random() * 0.65) * THREE.MathUtils.smoothstep(e, 0.02, 0.35);
    if (a < 0.02) continue;
    blobWrapped(ctx, x, y, r, stretchAt(y, h), 1, [
      [0, `rgba(255,255,255,${a})`],
      [0.4, `rgba(255,255,255,${a * 0.85})`],
      [1, 'rgba(255,255,255,0)'],
    ], w);
  }
}

function drawSunOrMoon(ctx, w, h, day) {
  const p = dirToPixel(SUN_OFFSET, w, h);
  const sx = stretchAt(p.y, h);
  const s = h / 512;

  if (day) {
    blobWrapped(ctx, p.x, p.y, 150 * s, sx, 1, [
      [0, 'rgba(255,241,205,0.50)'], [0.45, 'rgba(255,228,175,0.14)'], [1, 'rgba(255,222,165,0)'],
    ], w);
    blobWrapped(ctx, p.x, p.y, 20 * s, sx, 1, [
      [0, 'rgba(255,255,252,1)'], [0.6, 'rgba(255,247,225,0.9)'], [1, 'rgba(255,240,200,0)'],
    ], w);
  } else {
    blobWrapped(ctx, p.x, p.y, 110 * s, sx, 1, [
      [0, 'rgba(205,222,255,0.20)'], [1, 'rgba(190,210,255,0)'],
    ], w);
    blobWrapped(ctx, p.x, p.y, 26 * s, sx, 1, [
      [0, 'rgba(255,250,235,0.95)'], [0.6, 'rgba(255,250,235,0.6)'], [1, 'rgba(255,250,235,0)'],
    ], w);
  }
}

let _noiseTile = null;
function noisePattern(ctx) {
  if (!_noiseTile) {
    const n = 64;
    const c = document.createElement('canvas'); c.width = c.height = n;
    const nctx = c.getContext('2d');
    const img = nctx.createImageData(n, n);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 90 + Math.random() * 76;   
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    nctx.putImageData(img, 0, 0);
    _noiseTile = c;
  }
  return ctx.createPattern(_noiseTile, 'repeat');
}

export function skyTexture(day) {
  const w = SKY_W, h = SKY_H;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (day) {
    g.addColorStop(0, '#2f7fe0'); g.addColorStop(0.5, '#7fb8ee'); g.addColorStop(1, '#cfe6ef');
  } else {
    g.addColorStop(0, '#05060d'); g.addColorStop(0.55, '#141a2e'); g.addColorStop(1, '#3a2a20');
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalAlpha = 0.03;
  ctx.fillStyle = noisePattern(ctx);
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  if (day) {
    drawSunOrMoon(ctx, w, h, true);
    drawClouds(ctx, w, h);  
  } else {
    drawStars(ctx, w, h);
    drawSunOrMoon(ctx, w, h, false); 
  }

  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.isDay = false;

    // tone mapping
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.sun = new THREE.DirectionalLight(0xdfe8ff, 1.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    const cam = this.sun.shadow.camera;
    cam.near = 1; cam.far = 120;
    cam.left = -45; cam.right = 45; cam.top = 45; cam.bottom = -45;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.fill = new THREE.DirectionalLight(0xffb070, 0.35);
    this.fill.position.set(-40, 30, 40);
    scene.add(this.fill);

    this.rim = new THREE.DirectionalLight(0x4488ff, 0.4);
    this.rim.position.set(30, 20, -60);
    scene.add(this.rim);

    this.hemi = new THREE.HemisphereLight(0x88a0c8, 0x2a2320, 0.9);
    scene.add(this.hemi);

    this.ambient = new THREE.AmbientLight(0x404860, 0.6);
    scene.add(this.ambient);

    this.applyPreset(false);
  }

  applyPreset(day) {
    this.isDay = day;
    const sky = skyTexture(day);
    if (this._env) this._env.dispose();
    this._env = this.pmrem.fromEquirectangular(sky).texture;
    this.scene.environment = this._env;
    if (this.scene.background && this.scene.background.dispose) this.scene.background.dispose();
    this.scene.background = sky;

    if (day) {
      this.sun.color.setHex(0xffe6ae); this.sun.intensity = 1.15;
      this.fill.intensity = 0.18; this.rim.intensity = 0.06;
      this.hemi.color.setHex(0x8fbfe8); this.hemi.groundColor.setHex(0x5a8a48); this.hemi.intensity = 0.55;
      this.ambient.color.setHex(0xdcd0a8); this.ambient.intensity = 0.28;
    } else {
      this.sun.color.setHex(0xbcd0ff); this.sun.intensity = 1.1;
      this.fill.intensity = 0.3; this.rim.intensity = 0.4;
      this.hemi.color.setHex(0x4c62a0); this.hemi.groundColor.setHex(0x2a2018); this.hemi.intensity = 0.7;
      this.ambient.color.setHex(0x353048); this.ambient.intensity = 0.5;
    }
  }

  setDay(day) { this.applyPreset(day); }
  toggle() { this.applyPreset(!this.isDay); return this.isDay; }

  setShadows(on) { this.renderer.shadowMap.enabled = on; this.sun.castShadow = on; }

  setExposure(v) { this.renderer.toneMappingExposure = v; }

  update(kartPos) {
    this.sun.position.copy(kartPos).add(SUN_OFFSET);
    this.sun.target.position.copy(kartPos);
    this.sun.target.updateMatrixWorld();
  }
}
