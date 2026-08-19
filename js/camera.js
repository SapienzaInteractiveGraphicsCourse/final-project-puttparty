// camera.js — several viewpoints with smooth follow. Modes: chase, cockpit,
// top-down, orbit (free look with the mouse).

import * as THREE from 'three';

export const CAM_MODES = ['chase', 'cockpit', 'top', 'orbit'];

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this._pos = new THREE.Vector3(0, 5, 10);
    this._look = new THREE.Vector3();
    this.orbitYaw = 0; this.orbitPitch = 0.35; this.orbitDist = 12;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
  }

  setMode(m) { this.mode = m; }
  cycle() {
    const i = CAM_MODES.indexOf(this.mode);
    this.mode = CAM_MODES[(i + 1) % CAM_MODES.length];
    return this.mode;
  }

  // kart: {position, heading(angle), speed}, input for orbit
  update(dt, kart, input, instant = false) {
    const heading = kart.heading;
    const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    const pos = kart.position;

    let desiredPos = this._tmp, lookAt = this._tmp2;

    if (this.mode === 'chase') {
      const back = 8 + Math.min(4, Math.abs(kart.speed) * 0.15);
      desiredPos.copy(pos).addScaledVector(forward, -back).add(new THREE.Vector3(0, 4.2, 0));
      lookAt.copy(pos).addScaledVector(forward, 3).add(new THREE.Vector3(0, 1.2, 0));
    } else if (this.mode === 'cockpit') {
      desiredPos.copy(pos).addScaledVector(forward, 0.2).add(new THREE.Vector3(0, 1.6, 0));
      lookAt.copy(pos).addScaledVector(forward, 8).add(new THREE.Vector3(0, 1.3, 0));
      instant = true; // no lag inside the cockpit
    } else if (this.mode === 'top') {
      desiredPos.copy(pos).add(new THREE.Vector3(0, 26, 0.01));
      lookAt.copy(pos);
    } else { // orbit
      if (input) {
        this.orbitYaw -= input.mouse.dx * 0.005;
        this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + input.mouse.dy * 0.005, 0.05, 1.4);
        this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + input.mouse.wheel * 0.01, 5, 40);
      }
      const cp = Math.cos(this.orbitPitch), sp = Math.sin(this.orbitPitch);
      desiredPos.set(
        pos.x + Math.sin(this.orbitYaw) * cp * this.orbitDist,
        pos.y + sp * this.orbitDist + 2,
        pos.z + Math.cos(this.orbitYaw) * cp * this.orbitDist
      );
      lookAt.copy(pos).add(new THREE.Vector3(0, 1, 0));
    }

    const k = instant ? 1 : 1 - Math.pow(0.0025, dt);
    this._pos.lerp(desiredPos, k);
    this._look.lerp(lookAt, instant ? 1 : 1 - Math.pow(0.0001, dt));
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._look);
  }

  snap(kart) {
    const heading = kart.heading;
    const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    this._pos.copy(kart.position).addScaledVector(forward, -9).add(new THREE.Vector3(0, 4.2, 0));
    this._look.copy(kart.position);
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._look);
  }
}
