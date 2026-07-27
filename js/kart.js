import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const WHEEL_R = 0.34;

export class Kart {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'kart';

    this.wheelRadius = WHEEL_R;
    this.time = 0;
    this._spin = 0;
    this._bodyRoll = 0;
    this._bodyPitch = 0;
    this._wingFlap = 0;
    this.headlightsOn = false;
    this._mode = null;
  }

  async load(url) {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      this._wireModel(gltf.scene);
      this._mode = 'model';
    } catch (e) {
      console.warn('[kart] model load failed, using the primitive kart instead:', e);
      this._build();
      this._mode = 'primitive';
    }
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
    const s = 3.0 / (size.z || 3.0);   // slightly larger kart (player + obstacle cars)
    model.scale.setScalar(s);
    model.updateMatrixWorld(true);

    this.wheels = [];
    this.frontWheels = [];
    this.bodyMats = [];
    model.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      const n = (o.name || '').toLowerCase();
      // 'underside' è un piano scuro fake-shadow incluso nel modello (Kenney):
      // ridondante ora che il faretto proietta un'ombra vera, e con l'auto
      // sollevata resterebbe una macchia piatta sotto la scocca. Lo nascondiamo.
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

    this.exhaustAnchors = [];
    for (const sx of [-1, 1]) {
      const a = new THREE.Object3D();
      a.position.set(sx * wid * 0.22, top * 0.35, rear + 0.15);
      this.chassis.add(a);
      this.exhaustAnchors.push(a);
    }

    this.brakeMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1500, emissiveIntensity: 0 });
    for (const sx of [-1, 1]) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.05), this.brakeMat);
      bl.position.set(sx * wid * 0.3, top * 0.45, rear + 0.02);
      this.chassis.add(bl);
    }
  }

  update(dt, state) {
    this.time += dt;
    if (this._mode === 'primitive') { this._updatePrimitive(dt, state); return; }
    if (this._mode !== 'model') return;
    const t = this.time;

    this._spin += (state.speed / this.wheelRadius) * dt;
    for (const w of this.wheels) w.rotation.x = this._spin;
    const steerAngle = state.steerInput * 0.5;   // match the kart's actual turn direction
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

  _build() {
    const bodyColor = 0xff5a2c;
    const dark = 0x1c1f26;

    this.chassis = new THREE.Group();
    this.chassis.position.y = WHEEL_R + 0.05;
    this.root.add(this.chassis);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.14, 2.35), this._mat(dark, 0.7, 0.5));
    floor.position.y = 0.02;
    this.chassis.add(floor);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 1.5), this._mat(bodyColor, 0.55, 0.35));
    body.position.set(0, 0.28, -0.05);
    this.chassis.add(body);
    this.bodyMat = body.material;

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.0, 4), this._mat(bodyColor, 0.55, 0.35));
    nose.rotation.x = -Math.PI / 2;
    nose.rotation.y = Math.PI / 4;
    nose.scale.set(1, 1, 0.7);
    nose.position.set(0, 0.24, -1.15);
    this.chassis.add(nose);

    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 1.1), this._mat(dark, 0.8, 0.4));
      pod.position.set(sx * 0.72, 0.24, 0.05);
      this.chassis.add(pod);
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.9), this._mat(0xf4b400, 0.3, 0.6, 0x241a00));
      grille.position.set(sx * 0.88, 0.24, 0.05);
      this.chassis.add(grille);
    }

    const cage = new THREE.Group();
    const tubeMat = this._mat(0xcfd6df, 0.9, 0.25);
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 16, Math.PI), tubeMat);
    hoop.position.set(0, 0.5, 0.35);
    cage.add(hoop);
    for (const sx of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 8), tubeMat);
      bar.position.set(sx * 0.4, 0.55, 0.05);
      bar.rotation.x = 0.5;
      cage.add(bar);
    }
    this.chassis.add(cage);

    this.spoiler = new THREE.Group();
    this.spoiler.position.set(0, 0.62, 1.15);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.34), this._mat(dark, 0.6, 0.4));
    this.spoiler.add(wing);
    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), this._mat(0xcfd6df, 0.9, 0.3));
      strut.position.set(sx * 0.5, -0.2, 0);
      this.spoiler.add(strut);
    }
    this.chassis.add(this.spoiler);

    this.driver = new THREE.Group();
    this.driver.position.set(0, 0.5, 0.28);
    const skin = this._mat(0xd9a271, 0.0, 0.8);
    const suit = this._mat(0x2b6cff, 0.1, 0.7);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.28, 4, 8), suit);
    torso.rotation.x = 0.35;
    this.driver.add(torso);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.4, -0.05);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 16), this._mat(0xffb020, 0.3, 0.3));
    this.head.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 16, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.3), this._mat(0x0a0a12, 0.1, 0.1, 0x001018));
    visor.position.z = -0.03; visor.rotation.x = 0.2;
    this.head.add(visor);
    this.driver.add(this.head);

    this.armL = this._arm(suit, skin, -1);
    this.armR = this._arm(suit, skin, 1);
    this.driver.add(this.armL, this.armR);
    this.chassis.add(this.driver);

    this.steer = new THREE.Group();
    this.steer.position.set(0, 0.62, -0.15);
    this.steer.rotation.x = -0.7;
    const sw = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 20), this._mat(0x111318, 0.4, 0.5));
    this.steer.add(sw);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), this._mat(0x333, 0.4, 0.5));
    this.steer.add(spoke);
    this.chassis.add(this.steer);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.12), this._mat(0x15171c, 0.2, 0.8));
    seat.position.set(0, 0.5, 0.5);
    this.chassis.add(seat);

    this.exhaustAnchors = [];
    for (const sx of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.4, 10), this._mat(0x555, 0.9, 0.3));
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx * 0.25, 0.35, 1.25);
      this.chassis.add(pipe);
      const anchor = new THREE.Object3D();
      anchor.position.set(sx * 0.25, 0.35, 1.45);
      this.chassis.add(anchor);
      this.exhaustAnchors.push(anchor);
    }

    const hw = 0.66, front = -0.85, rear = 0.85;
    this.wheels = [];
    this.wheelFL = this._wheel(-hw, front, true);
    this.wheelFR = this._wheel(hw, front, true);
    this.wheelRL = this._wheel(-hw, rear, false);
    this.wheelRR = this._wheel(hw, rear, false);
    this.frontWheels = [this.wheelFL, this.wheelFR];

    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 34, Math.PI / 5, 0.4, 1.2);
    this.headlight.position.set(0, 0.5, -1.1);
    this.headTarget = new THREE.Object3D();
    this.headTarget.position.set(0, 0.1, -8);
    this.chassis.add(this.headlight, this.headTarget);
    this.headlight.target = this.headTarget;
    this.headlight.castShadow = false;

    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x332a10, emissive: 0x000000, emissiveIntensity: 2 });
    for (const sx of [-0.3, 0.3]) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), this.lampMat);
      lamp.position.set(sx, 0.28, -1.42);
      this.chassis.add(lamp);
    }

    this.brakeMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1500, emissiveIntensity: 0 });
    for (const sx of [-0.4, 0.4]) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.04), this.brakeMat);
      bl.position.set(sx, 0.34, 1.28);
      this.chassis.add(bl);
    }

    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  _arm(suit, skin, sx) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.2, 0.18, -0.02);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 4, 6), suit);
    upper.position.set(0, -0.05, -0.12);
    upper.rotation.x = -1.0;
    arm.add(upper);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), skin);
    hand.position.set(sx * 0.02, -0.02, -0.32);
    arm.add(hand);
    return arm;
  }

  _wheel(x, z, isFront) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(x, WHEEL_R, z);
    const spin = new THREE.Group();
    steerPivot.add(spin);

    const tyre = new THREE.Mesh(
      new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.32, 20),
      new THREE.MeshStandardMaterial({ color: 0x121316, metalness: 0.1, roughness: 0.85 })
    );
    tyre.rotation.z = Math.PI / 2;
    spin.add(tyre);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: 0xffb020, metalness: 0.9, roughness: 0.3 })
    );
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.3), this._mat(0x888, 0.9, 0.3));
    spin.add(spoke);

    this.root.add(steerPivot);
    this.wheels = this.wheels || [];
    this.wheels.push({ steerPivot, spin, isFront });
    return { steerPivot, spin, isFront };
  }

  _updatePrimitive(dt, state) {
    const t = this.time;

    this._spin += (state.speed / this.wheelRadius) * dt;
    for (const w of this.wheels) w.spin.rotation.x = this._spin;

    const steerAngle = state.steerInput * 0.5;
    for (const w of this.frontWheels) w.steerPivot.rotation.y = steerAngle;

    const swAngle = -state.steerInput * 1.4;
    this.steer.rotation.z = swAngle;
    this.armL.rotation.z = swAngle * 0.4 - 0.1;
    this.armR.rotation.z = swAngle * 0.4 + 0.1;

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
    this.chassis.position.y = WHEEL_R + 0.05 + bob - squash * 0.5;
    this.chassis.scale.y = 1 + squash;

    this.head.rotation.z = -state.steerInput * 0.12;
    this.head.position.y = 0.4 + Math.sin(t * 10) * 0.01;
    this.head.rotation.x = 0.05 + Math.min(0.2, Math.abs(state.speed) * 0.006);

    this._wingFlap = Math.sin(t * 40) * Math.min(1, Math.abs(state.speed) / 18) * 0.05;
    this.spoiler.rotation.x = this._wingFlap;

    this.brakeMat.emissiveIntensity = state.braking ? 3 : 0.15;
    this.lampMat.emissiveIntensity = this.headlightsOn ? 2.5 : 0.0;
    this.lampMat.emissive.setHex(this.headlightsOn ? 0xfff0d0 : 0x000000);
    this.bodyMat.emissive.setHex(state.boosting ? 0x662200 : 0x000000);
  }
}