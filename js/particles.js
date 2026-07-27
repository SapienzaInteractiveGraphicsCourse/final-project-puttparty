// particles.js — custom point-based particle systems (exhaust smoke, boost
// flames, impact sparks). Simulated with explicit Euler integration; no libs.

import * as THREE from 'three';
import { radialSprite } from './textures.js';

class Pool {
  constructor(scene, count, sprite, size, blending, color) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    // Park every un-emitted particle far below the floor (the same "dead" sink
    // update() uses). Otherwise they all sit at (0,0,0) and, while the game loop
    // isn't running update() — e.g. in the showroom — the 200 overlapping smoke
    // sprites pile up into a dark dome/disc under the car.
    for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = -9999;
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.max = new Float32Array(count);
    this.color = new Float32Array(count * 3);
    this.next = 0;

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.colAttr = new THREE.BufferAttribute(this.color, 3);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    const mat = new THREE.PointsMaterial({
      size, map: sprite, transparent: true, depthWrite: false,
      blending, vertexColors: true, opacity: 0.9, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.baseColor = new THREE.Color(color);
  }

  emit(x, y, z, vx, vy, vz, life, color) {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.max[i] = life;
    const c = color || this.baseColor;
    this.color[i * 3] = c.r; this.color[i * 3 + 1] = c.g; this.color[i * 3 + 2] = c.b;
  }

  update(dt, gravity = 0, drag = 1) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] += gravity * dt;
      this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -9999;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }
}

export class Particles {
  constructor(scene) {
    const smoke = radialSprite('rgba(200,200,200,0.9)', 'rgba(120,120,120,0)');
    const flame = radialSprite('rgba(255,240,180,1)', 'rgba(255,80,0,0)');
    const drop = radialSprite('rgba(210,235,255,0.95)', 'rgba(150,200,255,0)');
    this.smoke = new Pool(scene, 200, smoke, 0.9, THREE.NormalBlending, 0x888888);
    this.boost = new Pool(scene, 200, flame, 0.8, THREE.AdditiveBlending, 0xff8020);
    this.spark = new Pool(scene, 300, flame, 0.5, THREE.AdditiveBlending, 0xffcc40);
    this.splashPool = new Pool(scene, 300, drop, 0.4, THREE.NormalBlending, 0xbfe4ff);
    this._c = new THREE.Color();
  }

  // water splash: droplets kicked up + sideways from a wheel, scaled by speed
  splash(p, speed = 8) {
    const n = 3 + Math.floor(Math.min(6, speed * 0.4));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * speed * 0.5;
      this._c.setHSL(0.58, 0.5, 0.75 + Math.random() * 0.2);
      this.splashPool.emit(
        p.x + (Math.random() - 0.5) * 0.4, p.y + 0.05, p.z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * s, 2.5 + Math.random() * 3.5, Math.sin(a) * s,
        0.3 + Math.random() * 0.35, this._c
      );
    }
  }

  exhaust(p, speed01) {
    if (Math.random() > 0.5) return;
    this.smoke.emit(
      p.x + (Math.random() - 0.5) * 0.2, p.y, p.z + (Math.random() - 0.5) * 0.2,
      (Math.random() - 0.5) * 0.5, 0.8 + Math.random(), (Math.random() - 0.5) * 0.5 + 1.5,
      0.7 + Math.random() * 0.4
    );
  }

  boostFlame(p, dir) {
    for (let i = 0; i < 3; i++) {
      this._c.setHSL(0.08 + Math.random() * 0.05, 1, 0.6);
      this.boost.emit(
        p.x, p.y, p.z,
        dir.x * 6 + (Math.random() - 0.5) * 2, 0.5 + Math.random(), dir.z * 6 + (Math.random() - 0.5) * 2,
        0.4 + Math.random() * 0.3, this._c
      );
    }
  }

  sparks(p) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 4 + Math.random() * 6;
      this._c.setHSL(0.1, 1, 0.5 + Math.random() * 0.3);
      this.spark.emit(
        p.x, p.y + 0.3, p.z,
        Math.cos(a) * s, 3 + Math.random() * 4, Math.sin(a) * s,
        0.4 + Math.random() * 0.4, this._c
      );
    }
  }

  update(dt) {
    this.smoke.update(dt, 1.5, 0.98);
    this.boost.update(dt, 2, 0.9);
    this.spark.update(dt, -14, 0.96);
    this.splashPool.update(dt, -16, 0.97);   // gravity pulls droplets back down
  }
}
