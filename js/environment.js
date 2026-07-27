// environment.js — lighting rig, procedural sky, dynamic shadows, day/night.

import * as THREE from 'three';

function drawClouds(ctx, w, h) {
  const top = h * 0.05, bottom = h * 0.4; 
  
  for (let i = 0; i < 9; i++) {
    const cx = Math.random() * w;
    const cy = top + Math.random() * (bottom - top);
    const scale = 0.6 + Math.random() * 1.3;
    
    ctx.save();
    ctx.globalAlpha = 0.3 + Math.random() * 0.3;
    
    for (let k = 0; k < 5; k++) {
      const ox = (Math.random() - 0.5) * 90 * scale;
      const oy = (Math.random() - 0.5) * 16 * scale;
      const r = (16 + Math.random() * 20) * scale;
      
      const px = cx + ox;
      const py = cy + oy;
      
      // Creiamo una funzione interna per poter disegnare lo sbuffo di nuvola più volte
      const drawPuff = (x, y) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); 
        ctx.arc(x, y, r, 0, Math.PI * 2); 
        ctx.fill();
      };
      drawPuff(px, py);
      
      // anti-taglio
      if (px + r > w) {
        drawPuff(px - w, py);
      } else if (px - r < 0) {
        drawPuff(px + w, py);
      }
    }
    ctx.restore();
  }
}

export function skyTexture(day) {
  const w = 1024, h = 512;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (day) {
    g.addColorStop(0, '#2f7fe0'); g.addColorStop(0.5, '#7fb8ee'); g.addColorStop(1, '#cfe6ef');
  } else {
    g.addColorStop(0, '#05060d'); g.addColorStop(0.55, '#141a2e'); g.addColorStop(1, '#3a2a20');
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

  if (day) {
    drawClouds(ctx, w, h);
  } else {
    for (let i = 0; i < 340; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h * 0.62;
      const r = 0.6 + Math.random() * (Math.random() < 0.08 ? 2.4 : 1.1);
      const a = 0.35 + Math.random() * 0.65;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(255,255,255,${a})`);
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const mx = w * 0.78, my = h * 0.16, mr = 46;
    const moon = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
    moon.addColorStop(0, 'rgba(255,250,235,0.95)');
    moon.addColorStop(0.35, 'rgba(255,250,235,0.55)');
    moon.addColorStop(1, 'rgba(255,250,235,0)');
    ctx.fillStyle = moon;
    ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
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

    scene.fog = new THREE.FogExp2(0x141a2e, 0.0045);

    this.applyPreset(false);
  }

  applyPreset(day) {
    this.isDay = day;
    const skyForEnv = skyTexture(day);
    if (this._env) this._env.dispose();
    this._env = this.pmrem.fromEquirectangular(skyForEnv).texture;
    this.scene.environment = this._env;
    skyForEnv.dispose();
    if (this.scene.background && this.scene.background.dispose) this.scene.background.dispose();
    this.scene.background = skyTexture(day);

    if (day) {
      this.sun.color.setHex(0xffe6ae); this.sun.intensity = 1.15;
      this.fill.intensity = 0.18; this.rim.intensity = 0.06;
      this.hemi.color.setHex(0x8fbfe8); this.hemi.groundColor.setHex(0x5a8a48); this.hemi.intensity = 0.55;
      this.ambient.color.setHex(0xdcd0a8); this.ambient.intensity = 0.28;
      this.scene.fog.color.setHex(0xa9d4ea); this.scene.fog.density = 0.0006;
    } else {
      this.sun.color.setHex(0xbcd0ff); this.sun.intensity = 1.1;
      this.fill.intensity = 0.3; this.rim.intensity = 0.4;
      this.hemi.color.setHex(0x4c62a0); this.hemi.groundColor.setHex(0x2a2018); this.hemi.intensity = 0.7;
      this.ambient.color.setHex(0x353048); this.ambient.intensity = 0.5;
      this.scene.fog.color.setHex(0x171522); this.scene.fog.density = 0.0035;
    }
  }

  setDay(day) { this.applyPreset(day); }
  toggle() { this.applyPreset(!this.isDay); return this.isDay; }

  setShadows(on) { this.renderer.shadowMap.enabled = on; this.sun.castShadow = on; }

  setExposure(v) { this.renderer.toneMappingExposure = v; }

  update(kartPos) {
    const off = new THREE.Vector3(28, 55, 32);
    this.sun.position.copy(kartPos).add(off);
    this.sun.target.position.copy(kartPos);
    this.sun.target.updateMatrixWorld();
  }
}