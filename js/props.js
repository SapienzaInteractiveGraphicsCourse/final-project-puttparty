// props.js — loads the Kenney "Racing Kit" (CC0, kenney.nl) GLB pieces used to
// dress the circuit and its surroundings (kerb barriers, cones, fences, trees,
// grandstands, tents, light posts, billboards, banner towers, start gantry).
//
// These are STATIC meshes only: no animation is imported from the files — every
// animation in the project is written by hand in JS (see obstacles.js / kart.js).
// Each prototype is normalised once (footprint centred on XZ, base sitting on the
// ground plane) so callers can place clones by their base position, and clones
// share geometry + materials for cheap instancing.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = 'models/kenney/';
// Kenney tiles are ~1 world-unit; our road half-width is ~5.2, so props are
// scaled up to sit believably next to the kart.
const GLOBAL_SCALE = 6;

export class Props {
  constructor() {
    this.loader = new GLTFLoader();
    this.proto = {};   // name -> normalised THREE.Group prototype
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
      // normalise: centre the footprint on XZ and drop the base to y=0
      const box = new THREE.Box3().setFromObject(model);
      const c = new THREE.Vector3(); box.getCenter(c);
      model.position.set(-c.x, -box.min.y, -c.z);
      const proto = new THREE.Group();
      proto.add(model);
      proto.userData.size = new THREE.Vector3().subVectors(box.max, box.min); // pre-scale size
      this.proto[name] = proto;
    } catch (e) {
      console.warn('[props] failed to load', name, e);
    }
  }

  has(name) { return !!this.proto[name]; }

  // world size (X,Y,Z) of a prop at the given scale — handy for tiling/placement
  size(name, scale = 1) {
    const p = this.proto[name];
    if (!p) return new THREE.Vector3(1, 1, 1);
    return p.userData.size.clone().multiplyScalar(GLOBAL_SCALE * scale);
  }

  // fresh clone (shared geometry/materials); base at local origin, sitting on ground
  make(name, { scale = 1, rotY = 0 } = {}) {
    const p = this.proto[name];
    if (!p) return new THREE.Group();
    const g = p.clone(true);
    g.scale.setScalar(GLOBAL_SCALE * scale);
    g.rotation.y = rotY;
    return g;
  }
}
