import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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

    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 34, Math.PI / 5, 0.4, 1.2);
    this.headlight.position.set(0, top * 0.55, -len * 0.45);
    this.headTarget = new THREE.Object3D();
    this.headTarget.position.set(0, 0, -8);
    this.chassis.add(this.headlight, this.headTarget);
    this.headlight.target = this.headTarget;
    this.headlight.castShadow = false;

    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x332a10, emissive: 0x000000, emissiveIntensity: 2, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(wid * 0.2, wid * 0.11), this.lampMat);
      lens.position.set(sx * wid * 0.32, top * 0.5, -len * 0.5);
      lens.rotation.y = Math.PI;
      this.chassis.add(lens);
    }

    this.exhaustAnchors = [];
    for (const sx of [-1, 1]) {
      const a = new THREE.Object3D();
      a.position.set(sx * wid * 0.22, top * 0.35, rear + 0.15);
      this.chassis.add(a);
      this.exhaustAnchors.push(a);
    }

    this.brakeMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1500, emissiveIntensity: 0, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(wid * 0.16, top * 0.14), this.brakeMat);
      bl.position.set(sx * wid * 0.32, top * 0.22, rear + 0.02);
      this.chassis.add(bl);
    }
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

    this.brakeMat.emissiveIntensity = state.braking ? 3 : 0.15;
    const boostHex = state.boosting ? 0x662200 : 0x000000;
    for (const m of this.bodyMats) m.emissive.setHex(boostHex);
  }

  setHeadlights(on) {
    this.headlightsOn = on;
    if (this.headlight) this.headlight.intensity = on ? 60 : 0;
    if (this.lampMat) {
      this.lampMat.emissiveIntensity = on ? 2.5 : 0.0;
      this.lampMat.emissive.setHex(on ? 0xfff0d0 : 0x000000);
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