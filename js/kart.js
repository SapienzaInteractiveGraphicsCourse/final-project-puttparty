import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================================
// GLOW PATCHES  ←  MODIFICA QUI le luci emissive di ogni kart
// ============================================================================
// Ogni modello ha le sue patch luminose "front" (fari, si accendono col tasto H)
// e "rear" (stop). Per OGNI patch puoi regolare A MANO:
//   x, y, z : posizione 3D in unità-mondo, relativa al centro dello chassis.
//             x>0 = destra,  y>0 = alto,  z<0 = DAVANTI (muso),  z>0 = DIETRO.
//   w, h    : dimensioni (larghezza, altezza).
//             Con shape:'circle' conta SOLO w = DIAMETRO (h è ignorata).
//   shape   : 'rect' (rettangolo)  oppure  'circle' (disco).
//   color   : (opzionale, solo front) colore della patch DA SPENTA. Default:
//             grigio chiaro 0xcfd6df. Es. il purple truck usa il giallo.
//   glow    : (opzionale, solo front) colore emesso DA ACCESA (tasto H).
//             Default: bianco-caldo 0xfff0d0.
// La chiave è il path del modello, uguale ai <option value="..."> di index.html.
// I modelli non elencati (es. enemyCar.glb) usano il fallback in _buildModelRig.
// ============================================================================
const GLOW_PATCHES = {
  // ---- Red Kart -----------------------------------------------------------
  'models/kart.glb': {
    front: [
      { x: -0.48, y: 0.75, z: -1.405, w: 0.333, h: 0.23, shape: 'rect' },
      { x:  0.48, y: 0.75, z: -1.405, w: 0.333, h: 0.23, shape: 'rect' },
    ],
    rear: [
      { x: -0.45, y: 0.65, z: 1.51, w: 0.22, h: 0.14, shape: 'rect' },
      { x:  0.45, y: 0.65, z: 1.51, w: 0.22, h: 0.14, shape: 'rect' },
    ],
  },
  // ---- Green Truck --------------------------------------------------------
  'models/kart2.glb': {
    front: [
      { x: -0.47, y: 0.74, z: -1.35, w: 0.32, h: 0.2, shape: 'rect' },
      { x:  0.47, y: 0.74, z: -1.35, w: 0.32, h: 0.2, shape: 'rect' },
    ],
    rear: [
      { x: -0.43, y: 0.82, z: 1.35, w: 0.22, h: 0.22, shape: 'rect' },
      { x:  0.43, y: 0.82, z: 1.35, w: 0.22, h: 0.22, shape: 'rect' },
    ],
  },
  // ---- Purple Truck  →  patch ANTERIORI CIRCOLARI -------------------------
  'models/kart3.glb': {
    front: [
      { x: -0.43, y: 0.75, z: -1.51, w: 0.21, shape: 'circle', color: 0xf4b400, glow: 0xffd21a },
      { x:  0.43, y: 0.75, z: -1.51, w: 0.21, shape: 'circle', color: 0xf4b400, glow: 0xffd21a },
    ],
    rear: [
      { x: -0.43, y: 0.85, z: 1.4, w: 0.22, h: 0.22, shape: 'rect' },
      { x:  0.43, y: 0.85, z: 1.4, w: 0.22, h: 0.22, shape: 'rect' },
    ],
  },
};

// normalizza il path del modello in una chiave di GLOW_PATCHES.
// Estrae 'models/xxx.glb' anche da URL assoluti (es. http://host/models/kart.glb),
// così il caricamento iniziale (game.js usa un URL assoluto) trova la config
// esattamente come changeModel (che passa il path relativo).
function glowKey(url) {
  const m = (url || '').match(/models\/[^/?#]+\.glb/i);
  return m ? m[0] : (url || '').replace(/^\.?\//, '');
}

export class Kart {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'kart';

    this.wheelRadius = 0.34;
    this.time = 0;
    this._spin = 0;
    this._bodyRoll = 0;
    this._bodyPitch = 0;
    this.headlightsOn = false;
    this._mode = null;
  }

  async load(url) {
    this.modelUrl = glowKey(url);   // chiave per GLOW_PATCHES
    const gltf = await new GLTFLoader().loadAsync(url);
    this._wireModel(gltf.scene);
    this._mode = 'model';
    return this;
  }

  async changeModel(url) {
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.chassis = null;
    this.wheels = [];
    this.frontWheels = [];
    this.bodyMats = [];
    this._mode = null;
    await this.load(url);
  }

  _wireModel(model) {
    model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);

    let box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const s = 3.0 / (size.z || 3.0);
    model.scale.setScalar(s);
    model.updateMatrixWorld(true);

    this.wheels = [];
    this.frontWheels = [];
    this.bodyMats = [];
    model.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      const n = (o.name || '').toLowerCase();
      if (n === 'underside') { o.visible = false; return; }
      if (n.includes('wheel')) {
        o.rotation.order = 'YXZ';
        this.wheels.push(o);
        if (n.includes('front')) this.frontWheels.push(o);
      } else if (o.isMesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m && m.emissive) this.bodyMats.push(m);
      }
    });

    if (this.wheels.length) {
      const wb = new THREE.Box3().setFromObject(this.wheels[0]);
      this.wheelRadius = Math.max(0.15, (wb.max.y - wb.min.y) / 2);
    }

    this.chassis = new THREE.Group();
    this.chassis.add(model);
    this.root.add(this.chassis);
    this.model = model;

    this._buildModelRig(size.multiplyScalar(s));
  }

  _buildModelRig(dim) {
    const len = dim.z, wid = dim.x, ht = dim.y;
    const rear = len * 0.42, top = ht;
    const cfg = GLOW_PATCHES[this.modelUrl];   // luci per-modello (o undefined → fallback)

    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 34, Math.PI / 5, 0.4, 1.2);
    this.headlight.position.set(0, top * 0.55, -len * 0.45);
    this.headTarget = new THREE.Object3D();
    this.headTarget.position.set(0, 0, -8);
    this.chassis.add(this.headlight, this.headTarget);
    this.headlight.target = this.headTarget;
    this.headlight.castShadow = false;

    // ----- FARI ANTERIORI (glow, accesi col tasto H) — parametri in GLOW_PATCHES -----
    // Ogni patch ha il suo materiale: color = aspetto da SPENTA (default grigio
    // chiaro, il purple truck usa il giallo), glow = colore da ACCESA. Tutti i
    // materiali finiscono in _frontMats, gestiti da setHeadlights().
    this._frontMats = [];
    const frontMat = (spec) => {
      const m = new THREE.MeshStandardMaterial({
        color: spec.color ?? 0xcfd6df, emissive: 0x000000, emissiveIntensity: 2,
        roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide,
      });
      m.userData.glowHex = spec.glow ?? 0xfff0d0;
      this._frontMats.push(m);
      return m;
    };
    if (cfg) {
      for (const spec of cfg.front || []) this.chassis.add(this._glowPatch(spec, frontMat(spec), true));
    } else {
      const m = frontMat({});
      for (const sx of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(wid * 0.2, wid * 0.11), m);
        lens.position.set(sx * wid * 0.32, top * 0.5, -len * 0.5);
        lens.rotation.y = Math.PI;
        this.chassis.add(lens);
      }
    }

    this.exhaustAnchors = [];
    for (const sx of [-1, 1]) {
      const a = new THREE.Object3D();
      a.position.set(sx * wid * 0.22, top * 0.35, rear + 0.15);
      this.chassis.add(a);
      this.exhaustAnchors.push(a);
    }

    // ----- STOP POSTERIORI (glow, si accende in frenata) — parametri in GLOW_PATCHES -----
    // Da SPENTE: rosso scuro (base rossa + emissive tenue). In frenata update()
    // alza l'emissiveIntensity per il rosso acceso e brillante.
    this.brakeMat = new THREE.MeshStandardMaterial({ color: 0x4a0006, emissive: 0x8a0a00, emissiveIntensity: 0.28, roughness: 0.6, side: THREE.DoubleSide });
    if (cfg) {
      for (const spec of cfg.rear || []) this.chassis.add(this._glowPatch(spec, this.brakeMat, false));
    } else {
      for (const sx of [-1, 1]) {
        const bl = new THREE.Mesh(new THREE.PlaneGeometry(wid * 0.16, top * 0.14), this.brakeMat);
        bl.position.set(sx * wid * 0.32, top * 0.22, rear + 0.02);
        this.chassis.add(bl);
      }
    }
  }

  // Crea una singola patch di glow (rettangolo o disco) da uno spec di GLOW_PATCHES.
  // isFront=true → la patch guarda verso il muso (-z); isFront=false → verso il retro (+z).
  _glowPatch(spec, mat, isFront) {
    const geo = spec.shape === 'circle'
      ? new THREE.CircleGeometry((spec.w ?? 0.16) * 0.5, 24)
      : new THREE.PlaneGeometry(spec.w ?? 0.16, spec.h ?? 0.1);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(spec.x, spec.y, spec.z);
    m.rotation.y = isFront ? Math.PI : 0;
    return m;
  }

  update(dt, state) {
    this.time += dt;
    const t = this.time;

    this._spin += (state.speed / this.wheelRadius) * dt;
    for (const w of this.wheels) w.rotation.x = this._spin;
    const steerAngle = state.steerInput * 0.5;
    for (const w of this.frontWheels) w.rotation.y = steerAngle;

    const targetRoll = -state.steerInput * Math.min(1, Math.abs(state.speed) / 12) * 0.16
                       + (state.drifting ? -state.steerInput * 0.12 : 0);
    const targetPitch = THREE.MathUtils.clamp(-state.accel * 0.02, -0.12, 0.12);
    this._bodyRoll = THREE.MathUtils.lerp(this._bodyRoll, targetRoll, 1 - Math.pow(0.001, dt));
    this._bodyPitch = THREE.MathUtils.lerp(this._bodyPitch, targetPitch, 1 - Math.pow(0.001, dt));
    this.chassis.rotation.z = this._bodyRoll;
    this.chassis.rotation.x = this._bodyPitch;

    const bob = Math.sin(t * 22) * 0.006 * (0.4 + Math.min(1, Math.abs(state.speed) / 10))
              + Math.sin(t * 6) * 0.004;
    const squash = state.airborne ? 0.04 : 0;
    this.chassis.position.y = bob - squash * 0.5;
    this.chassis.scale.y = 1 + squash;

    this.brakeMat.emissiveIntensity = state.braking ? 3 : 0.5;   // 0.5 = rosso scuro a riposo
    const boostHex = state.boosting ? 0x662200 : 0x000000;
    for (const m of this.bodyMats) m.emissive.setHex(boostHex);
  }

  setHeadlights(on) {
    this.headlightsOn = on;
    if (this.headlight) this.headlight.intensity = on ? 60 : 0;
    for (const m of (this._frontMats || [])) {
      m.emissiveIntensity = on ? 2.5 : 0.0;
      m.emissive.setHex(on ? m.userData.glowHex : 0x000000);
    }
  }

  exhaustWorld(target0, target1) {
    this.exhaustAnchors[0].getWorldPosition(target0);
    this.exhaustAnchors[1].getWorldPosition(target1);
  }

  _mat(color, metal = 0.6, rough = 0.4, emissive = 0x000000) {
    return new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive });
  }
}