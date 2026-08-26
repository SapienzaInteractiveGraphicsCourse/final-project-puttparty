import * as THREE from 'three';
import { waterSpecular } from './textures.js';

const _loader = new THREE.TextureLoader();
let _normalsSrc = null;

function normalsTexture() {
  if (!_normalsSrc) {
    _normalsSrc = _loader.load(new URL('assets/waternormals.jpg', document.baseURI).href);
    _normalsSrc.wrapS = _normalsSrc.wrapT = THREE.RepeatWrapping;
  }
  return _normalsSrc.clone();
}

function rectGeometry(w, h, sw, sh) {
  const geo = new THREE.PlaneGeometry(w, h, sw, sh);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function discGeometry(radius, grid) {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2, grid, grid);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const d = Math.hypot(x, z);
    if (d > radius) { const s = radius / d; p.setX(i, x * s); p.setZ(i, z * s); }
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export class Water {
  constructor(opts = {}) {
    const {
      shape = 'rect', width = 20, height = 20, segments = 40,
      radius = 16, grid = 44,
      color = 0x2a6f8f, opacity = 0.86, repeat = 4, amplitude = 0.18,
    } = opts;

    const geo = shape === 'disc'
      ? discGeometry(radius, grid)
      : rectGeometry(width, height, segments, Math.max(1, Math.round(segments * height / width)));
    this._amp = amplitude;

    const normalMap = normalsTexture();
    normalMap.repeat.set(repeat, repeat);
    this.normalMap = normalMap;

    const specMap = waterSpecular();
    specMap.repeat.set(repeat, repeat);

    this.material = new THREE.MeshPhongMaterial({
      color, emissive: 0x061018, emissiveIntensity: 0.15,
      transparent: true, opacity, shininess: 90,
      specular: new THREE.Color(0x9fd8ff),
      normalMap, normalScale: new THREE.Vector2(0.7, 0.7),
      side: THREE.DoubleSide, depthWrite: false,
      specularMap: specMap,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;

    const p = geo.attributes.position;
    this._pos = p;
    this._rest = p.array.slice();

    let maxD = 1e-3;
    for (let i = 0; i < p.count; i++) maxD = Math.max(maxD, Math.hypot(p.getX(i), p.getZ(i)));
    const fadeR = 0.14 * maxD;
    this._damp = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const d = Math.hypot(this._rest[i * 3], this._rest[i * 3 + 2]);
      const t = Math.min(1, d / fadeR);
      this._damp[i] = t * t * (3 - 2 * t);
    }
    this._rnd = [];
    for (let i = 0; i < p.count; i++) {
      this._rnd.push({
        a1: 0.6 + Math.random() * 0.8, a2: 0.3 + Math.random() * 0.5,
        f1: 0.16 + Math.random() * 0.14, f2: 0.10 + Math.random() * 0.10,
        p1: Math.random() * Math.PI * 2, p2: Math.random() * Math.PI * 2,
        s1: 1.2 + Math.random(), s2: 0.5 + Math.random(),
      });
    }
  }

  update(time) {
    const pos = this._pos, rest = this._rest, A = this._amp, rnd = this._rnd;
    for (let i = 0; i < pos.count; i++) {
      const ix = i * 3;
      const x = rest[ix], z = rest[ix + 2], r = rnd[i];
      const w1 = Math.sin(x * r.f1 + time * r.s1 + r.p1) * r.a1;
      const w2 = Math.sin(z * r.f2 + time * r.s2 + r.p2) * r.a2;
      const inter = Math.sin((x + z) * 0.15 + time * 1.1 + r.p1) * 0.3;
      pos.array[ix + 1] = rest[ix + 1] + (w1 + w2 + inter) * A * this._damp[i];
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.normalMap.offset.x = (time * 0.03) % 1;
    this.normalMap.offset.y = (time * 0.02) % 1;
  }
}
