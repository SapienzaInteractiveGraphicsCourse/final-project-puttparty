// track.js
// A CLOSED racing circuit. The centreline is a smooth *closed* Catmull-Rom curve,
// densely sampled into a polyline that also powers the collision model
// (nearest-point / lateral-offset queries). The drivable asphalt ribbon and the
// red/white kerbs are generated procedurally (from scratch); the trackside
// furniture and scenery (barriers, cones, fences, grandstands, tents, trees,
// light posts, billboards, banner-tower start gantry) are placed using pieces of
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

  // Kenney safety barriers (alternating red/white) just outside the kerb,
  // laid END-TO-END so their long axis runs PARALLEL to the driving direction.
  _buildBarriers(scene) {
    if (!this.props) return;
    const group = new THREE.Group();
    const barrierLen = this.props.size('barrierRed').x || 1.5;  // long axis
    const step = Math.max(1.2, barrierLen * 0.92);
    let n = 0;
    for (let d = 0; d < this.length; d += step, n++) {
      const info = this.at(d);
      const { right } = this._basis(info.angle);
      for (const side of [-1, 1]) {
        const name = (n + (side > 0 ? 0 : 1)) % 2 ? 'barrierWhite' : 'barrierRed';
        if (!this.props.has(name)) continue;
        // +90° so the barrier's long side is parallel to the track edge
        const b = this.props.make(name, { rotY: info.angle + Math.PI / 2 });
        const p = info.point.clone().addScaledVector(right, side * (HALF_W + 0.4));
        b.position.set(p.x, 0, p.z);
        group.add(b);
      }
    }
    scene.add(group);
    this.barriers = group;
  }

