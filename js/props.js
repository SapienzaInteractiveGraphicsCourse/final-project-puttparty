import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = 'models/kenney/';

const GLOBAL_SCALE = 6;

export class Props {
  constructor() {
    this.loader = new GLTFLoader();
    this.proto = {};
  }

  async loadAll(names) {
    await Promise.all(names.map((n) => this._load(n)));
    return this;
  }

  async _load(name) {
    try {
      const gltf = await this.loader.loadAsync(new URL(BASE + name + '.glb', document.baseURI).href);
      const model = gltf.scene;
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

      const box = new THREE.Box3().setFromObject(model);
      const c = new THREE.Vector3(); box.getCenter(c);
      model.position.set(-c.x, -box.min.y, -c.z);
      const proto = new THREE.Group();
      proto.add(model);
      proto.userData.size = new THREE.Vector3().subVectors(box.max, box.min);
      this.proto[name] = proto;

    } catch (e) {
      console.warn('[props] failed to load', name, e);
    }
  }

  has(name) { return !!this.proto[name]; }

  size(name, scale = 1) {
    const p = this.proto[name];
    if (!p) return new THREE.Vector3(1, 1, 1);
    return p.userData.size.clone().multiplyScalar(GLOBAL_SCALE * scale);
  }

  make(name, { scale = 1, rotY = 0 } = {}) {
    const p = this.proto[name];
    if (!p) return new THREE.Group();
    const g = p.clone(true);
    g.scale.setScalar(GLOBAL_SCALE * scale);
    g.rotation.y = rotY;
    return g;
  }
}
