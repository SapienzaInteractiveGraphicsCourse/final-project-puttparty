// track.js
// A CLOSED racing circuit. The centreline is a smooth *closed* Catmull-Rom curve,
// densely sampled into a polyline that also powers the collision model
// (nearest-point / lateral-offset queries). The drivable asphalt ribbon and the
// red/white kerbs are generated procedurally; the trackside
// furniture and scenery are placed using pieces of
// the Kenney "Racing Kit" (CC0) — static meshes only, no imported animation.

import * as THREE from 'three';
import * as TEX from './textures.js';

const HALF_W = 6.0;          // road half width
const SAMPLES = 720;

export class Track {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.halfWidth = HALF_W;
    this.props = opts.props || null;   // Kenney prop library (may be null)

    // control points (x, y, z) of the closed circuit loop
    const cps = [
      [0, 0, 0], [80, 0, 6], [140, 0, -6],
      [172, 0, -46], [160, 0, -92],
      [110, 0, -116], [50, 0, -110],
      [8, 0, -80], [-14, 0, -40],
    ].map(p => new THREE.Vector3(...p));

    // closed = true → the curve loops back on itself smoothly
    this.curve = new THREE.CatmullRomCurve3(cps, true, 'catmullrom', 0.5);

    // dense sampling with cumulative arc length + heading
    this.pts = [];
    this.cum = [];
    this.head = [];
    let len = 0;
    let prev = this.curve.getPoint(0);
    for (let i = 0; i <= SAMPLES; i++) {
      const p = this.curve.getPoint(i / SAMPLES);
      if (i > 0) len += p.distanceTo(prev);
      this.pts.push(p);
      this.cum.push(len);
      const tan = this.curve.getTangent(i / SAMPLES);
      this.head.push(Math.atan2(tan.x, tan.z)); // heading angle in XZ
      prev = p;
    }
    this.length = len;

    // No holes on a closed circuit: the danger comes from the hazards sitting ON
    // the road (including lava strips you must jump over), not from gaps.
    this.pits = [];

    // checkpoints (fractions of track length) — passed in order, then finish
    const cpFracs = [0.16, 0.32, 0.5, 0.66, 0.84];
    this.checkpoints = cpFracs.map((f, i) => this._marker(f * len, i + 1));
    this.finishDist = len;

    // start pose
    const s = this.at(0);
    this.startPos = s.point.clone();
    this.startAngle = s.angle;

    this._buildGround(scene);
    this._buildRoad(scene);
    this._buildKerbs(scene);
    this._buildBarriers(scene);
    this._buildCheckpointGates(scene);
    this._buildStartFinish(scene);
    this._buildLake(scene);    
    this._buildScenery(scene);
    this._buildLamps(scene);
  }

  // nearest centreline info for a world position (used every frame)
  project(pos) {
    let best = Infinity, bi = 0;
    for (let i = 0; i < this.pts.length; i++) {
      const dx = this.pts[i].x - pos.x, dz = this.pts[i].z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    const p = this.pts[bi];
    const ang = this.head[bi];
    const rx = Math.cos(ang), rz = -Math.sin(ang);
    const lateral = (pos.x - p.x) * rx + (pos.z - p.z) * rz;
    return { index: bi, dist: this.cum[bi], point: p, angle: ang, lateral, right: new THREE.Vector3(rx, 0, rz) };
  }

  isPit(dist) {
    return this.pits.some(pt => dist >= pt.start && dist <= pt.end);
  }

  _marker(dist, index) {
    const info = this.at(dist);
    return { dist, index, pos: info.point.clone(), angle: info.angle, passed: false };
  }

  // right / forward unit vectors at a heading angle
  _basis(ang) {
    return {
      right: new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang)),
      fwd: new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)),
    };
  }

  // ---- geometry construction ----

  _buildGround(scene) {
    const { map, normalMap } = TEX.grass();
    map.repeat.set(50, 50); normalMap.repeat.set(50, 50);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900),
      new THREE.MeshStandardMaterial({ map, normalMap, metalness: 0.0, roughness: 1.0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(75, -0.02, -55);
    floor.receiveShadow = true;
    scene.add(floor);
    this.floor = floor;
  }

  _buildRoad(scene) {
    const positions = [], uvs = [], indices = [];
    let vi = 0;
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i], b = this.pts[i + 1];
      const rA = this._basis(this.head[i]).right;
      const rB = this._basis(this.head[i + 1]).right;
      const aL = a.clone().addScaledVector(rA, -HALF_W), aR = a.clone().addScaledVector(rA, HALF_W);
      const bL = b.clone().addScaledVector(rB, -HALF_W), bR = b.clone().addScaledVector(rB, HALF_W);
      const vA = this.cum[i] / 8, vB = this.cum[i + 1] / 8;
      positions.push(aL.x, 0.01, aL.z, aR.x, 0.01, aR.z, bL.x, 0.01, bL.z, bR.x, 0.01, bR.z);
      uvs.push(0, vA, 1, vA, 0, vB, 1, vB);
      indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
      vi += 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const { map, normalMap } = TEX.asphalt();
    const road = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map, normalMap, metalness: 0.0, roughness: 0.95,
    }));
    road.receiveShadow = true;
    scene.add(road);
    this.road = road;

    // painted centre line (dashed) as thin boxes
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x222222, roughness: 0.6 });
    for (let d = 4; d < this.length; d += 10) {
      const info = this.at(d);
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 3), lineMat);
      dash.position.copy(info.point); dash.position.y = 0.035;
      dash.rotation.y = info.angle;
      dash.receiveShadow = true;
      scene.add(dash);
    }
  }

  // red/white rumble kerbs generated as two thin ribbons along the edges
  _buildKerbs(scene) {
    const KW = 0.7;    // kerb width
    const map = TEX.kerb();
    for (const side of [-1, 1]) {
      const positions = [], uvs = [], indices = [];
      let vi = 0;
      for (let i = 0; i < this.pts.length - 1; i++) {
        const a = this.pts[i], b = this.pts[i + 1];
        const rA = this._basis(this.head[i]).right;
        const rB = this._basis(this.head[i + 1]).right;
        const inA = a.clone().addScaledVector(rA, side * HALF_W);
        const outA = a.clone().addScaledVector(rA, side * (HALF_W + KW));
        const inB = b.clone().addScaledVector(rB, side * HALF_W);
        const outB = b.clone().addScaledVector(rB, side * (HALF_W + KW));
        const uA = this.cum[i] / 2, uB = this.cum[i + 1] / 2;   // dense stripes
        positions.push(inA.x, 0.05, inA.z, outA.x, 0.05, outA.z, inB.x, 0.05, inB.z, outB.x, 0.05, outB.z);
        uvs.push(uA, 0, uA, 1, uB, 0, uB, 1);
        // wind so it faces up regardless of side
        if (side < 0) indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
        else indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
        vi += 4;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const kerb = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: map.clone(), roughness: 0.7 }));
      kerb.material.map.needsUpdate = true;
      kerb.receiveShadow = true;
      scene.add(kerb);
    }
  }

  // Kenney safety barriers just outside the kerb
  _buildBarriers(scene) {
    if (!this.props) return;
    const group = new THREE.Group();
    const barrierLen = this.props.size('barrierRed').x || 1.5;  // long axis
    const step = Math.max(0.6, barrierLen * 0.45);              // fine sampling
    const minGap = barrierLen * 0.9;                            // spacing between barriers
    const last = { '-1': null, '1': null };                    // last placed pos per side
    const cnt = { '-1': 0, '1': 0 };                           // placed count per side (colour)
    for (let d = 0; d < this.length; d += step) {
      const info = this.at(d);
      const { right } = this._basis(info.angle);
      for (const side of [-1, 1]) {
        const p = info.point.clone().addScaledVector(right, side * (HALF_W + 0.4));
        const lp = last[side];
        if (lp && p.distanceTo(lp) < minGap) continue;         // would overlap → skip
        const name = cnt[side] % 2 ? 'barrierWhite' : 'barrierRed';
        if (!this.props.has(name)) continue;
        // +90° so the barrier's long side is parallel to the track edge
        const b = this.props.make(name, { rotY: info.angle + Math.PI / 2 });
        b.position.set(p.x, 0, p.z);
        group.add(b);
        last[side] = p; cnt[side]++;
      }
    }
    scene.add(group);
    this.barriers = group;
  }

  _buildCheckpointGates(scene) {
    this.gateGroup = new THREE.Group();
    for (const cp of this.checkpoints) {
      const gate = new THREE.Group();
      const r = new THREE.Vector3(Math.cos(cp.angle), 0, -Math.sin(cp.angle));
      const postMat = new THREE.MeshStandardMaterial({ color: 0x35c8ff, emissive: 0x0a4a6a, emissiveIntensity: 1.4, roughness: 0.4 });
      cp.mat = postMat;
      for (const side of [-1, 1]) {
        const p = cp.pos.clone().addScaledVector(r, side * (HALF_W + 0.9));
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.4, 0.3), postMat);
        post.position.set(p.x, 2.2, p.z);
        gate.add(post);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry((HALF_W + 0.9) * 2, 0.35, 0.3), postMat);
      bar.position.copy(cp.pos); bar.position.y = 4.4; bar.rotation.y = cp.angle;
      gate.add(bar);
      cp.gate = gate;
      this.gateGroup.add(gate);
    }
    scene.add(this.gateGroup);
  }

  _buildStartFinish(scene) {
    const info = { point: this.startPos, angle: this.startAngle };
    const { right } = this._basis(info.angle);

    // checkered ground strip on the start/finish line
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 3.2), this._checkerMat());
    strip.rotation.x = -Math.PI / 2; strip.rotation.z = info.angle;
    strip.position.copy(info.point); strip.position.y = 0.06;
    strip.receiveShadow = true;
    scene.add(strip);

    // Kenney banner towers either side + a checkered overhead banner (hand-built)
    const span = HALF_W + 1.4;
    if (this.props) {
      const towers = ['bannerTowerRed', 'bannerTowerGreen'];
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? -1 : 1;
        const name = towers[s];
        if (!this.props.has(name)) continue;
        const t = this.props.make(name, { rotY: info.angle + (side < 0 ? 0 : Math.PI) });
        const p = info.point.clone().addScaledVector(right, side * span);
        t.position.set(p.x, 0, p.z);
        scene.add(t);
      }
    }
    // overhead checkered banner beam between the towers
    const beamH = this.props ? Math.max(6.5, this.props.size('bannerTowerRed').y * 0.92) : 7;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2, 1.1, 0.25), this._checkerMat(6));
    beam.position.copy(info.point); beam.position.y = beamH; beam.rotation.y = info.angle;
    beam.castShadow = true;
    scene.add(beam);

    // hanging checkered flags near the line (Kenney)
    if (this.props && this.props.has('flagCheckers')) {
      for (const side of [-1, 1]) {
        const f = this.props.make('flagCheckers', { rotY: info.angle });
        const p = info.point.clone().addScaledVector(right, side * (HALF_W + 0.4));
        f.position.set(p.x, 0.05, p.z);
        scene.add(f);
      }
    }
  }

  // shortest distance from a world position to the track centreline
  _distToTrack(x, z) {
    let best = Infinity;
    for (let i = 0; i < this.pts.length; i += 2) {
      const dx = this.pts[i].x - x, dz = this.pts[i].z - z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
}
