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
import { Water } from './water.js';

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

  // ---- query helpers (collision model) ----

  // point + heading at a given arc-length distance
  at(dist) {
    dist = THREE.MathUtils.clamp(dist, 0, this.length);
    let i = 0;
    while (i < this.cum.length - 1 && this.cum[i + 1] < dist) i++;
    const t = (dist - this.cum[i]) / Math.max(1e-4, this.cum[i + 1] - this.cum[i]);
    const point = this.pts[i].clone().lerp(this.pts[i + 1], t);
    return { point, angle: this.head[i] };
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

  // per-frame animation for track surfaces + scenery (water, tree sway, crowd)
  update(t) {
    if (this.waters) for (const w of this.waters) w.update(t);
    if (this.trees) {
      for (const tr of this.trees) {
        tr.obj.rotation.x = Math.sin(t * tr.spd + tr.phase) * tr.amp;
        tr.obj.rotation.z = Math.sin(t * tr.spd * 0.7 + tr.phase * 1.4) * tr.amp;
      }
    }
    if (this.crowd) {
      for (const c of this.crowd) {
        c.obj.position.y = c.baseY + Math.abs(Math.sin(t * c.spd + c.phase)) * c.amp * c.sc;
        c.obj.rotation.z = Math.sin(t * c.spd * 0.5 + c.phase) * 0.1;
      }
    }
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

  // Kenney safety barriers (alternating red/white) just outside the kerb, laid
  // END-TO-END so their long axis runs PARALLEL to the driving direction.
  // The centreline is sampled finely and, per side, a new barrier is only added
  // once it is far enough (minGap) from the previous one on that side — so on the
  // INSIDE of a corner (where the edge is shorter) barriers are simply skipped
  // instead of piling up and overlapping.
  _buildBarriers(scene) {
    if (!this.props) return;
    const group = new THREE.Group();
    const barrierLen = this.props.size('barrierRed').x || 1.5;  // long axis
    const step = Math.max(0.6, barrierLen * 0.45);              // fine sampling
    const minGap = barrierLen * 0.9;                            // spacing between barriers
    const last = { '-1': null, '1': null };                    // last placed pos per side
    const first = { '-1': null, '1': null };                   // first placed pos per side
    const cnt = { '-1': 0, '1': 0 };                           // placed count per side (colour)
    for (let d = 0; d < this.length; d += step) {
      const info = this.at(d);
      const { right } = this._basis(info.angle);
      for (const side of [-1, 1]) {
        const p = info.point.clone().addScaledVector(right, side * (HALF_W + 0.4));
        const lp = last[side];
        if (lp && p.distanceTo(lp) < minGap) continue;         // would overlap the previous → skip
        // on a closed loop, also skip the last barrier if it lands on the first one
        if (first[side] && p.distanceTo(first[side]) < minGap) continue;
        const name = cnt[side] % 2 ? 'barrierWhite' : 'barrierRed';
        if (!this.props.has(name)) continue;
        // +90° so the barrier's long side is parallel to the track edge
        const b = this.props.make(name, { rotY: info.angle + Math.PI / 2 });
        b.position.set(p.x, 0, p.z);
        group.add(b);
        if (!first[side]) first[side] = p;
        last[side] = p; cnt[side]++;
      }
    }
    scene.add(group);
    this.barriers = group;
  }

  _buildCheckpointGates(scene) {
    this.gateGroup = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.85, roughness: 0.35 });
    const H = 5.4, span = HALF_W + 1.1;
    for (const cp of this.checkpoints) {
      const gate = new THREE.Group();
      const r = new THREE.Vector3(Math.cos(cp.angle), 0, -Math.sin(cp.angle));
      // per-checkpoint material: red until passed, then green — the base COLOUR
      // changes (not just the emissive) so it reads clearly in daylight too.
      const glow = new THREE.MeshStandardMaterial({ color: 0xff5a3c, emissive: 0x4a1608, emissiveIntensity: 1.5, roughness: 0.3 });
      cp.mat = glow;

      for (const side of [-1, 1]) {
        const b = cp.pos.clone().addScaledVector(r, side * span);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 0.7, 14), metal);
        foot.position.set(b.x, 0.35, b.z); foot.castShadow = true; gate.add(foot);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, H, 14), metal);
        pole.position.set(b.x, H / 2, b.z); pole.castShadow = true; gate.add(pole);
        // glowing light strip up the inner face of the pole
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, H * 0.8, 0.14), glow);
        const inn = b.clone().addScaledVector(r, -side * 0.24);
        strip.position.set(inn.x, H * 0.52, inn.z); strip.rotation.y = cp.angle; gate.add(strip);
        // glowing orb cap
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), glow);
        orb.position.set(b.x, H + 0.2, b.z); gate.add(orb);
      }

      // overhead beam (dark metal) with a glowing bar on the underside
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 0.5, 0.55), metal);
      beam.position.copy(cp.pos); beam.position.y = H + 0.15; beam.rotation.y = cp.angle;
      beam.castShadow = true; gate.add(beam);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(span * 2, 0.16, 0.62), glow);
      bar.position.copy(cp.pos); bar.position.y = H - 0.18; bar.rotation.y = cp.angle; gate.add(bar);

      // central double downward-chevron "pass through here" indicator
      const chev = new THREE.Group();
      chev.position.copy(cp.pos); chev.position.y = H - 1.2; chev.rotation.y = cp.angle;
      for (let k = 0; k < 2; k++) {
        const yo = -k * 0.62;
        const l = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.17, 0.17), glow);
        l.position.set(-0.44, 0.12 + yo, 0); l.rotation.z = 0.52; chev.add(l);
        const rr = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.17, 0.17), glow);
        rr.position.set(0.44, 0.12 + yo, 0); rr.rotation.z = -0.52; chev.add(rr);
      }
      gate.add(chev);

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

  // a tiny spectator built from primitives (body + head)
  _makeOmino(color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.34, 0.8, 8),
      new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
    );
    body.position.y = 0.4; body.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xf0b088, roughness: 0.7 })
    );
    head.position.y = 1.0; head.castShadow = true;
    g.add(body, head);
    return g;
  }

  // fill a grandstand (at world pos, facing rotY) with tiered rows of spectators
  // that jump with a sinusoidal hop (animated in update()).
  _buildCrowd(pos, rotY, group) {
    const faceDir = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));   // toward the track
    const widthDir = new THREE.Vector3(Math.cos(rotY), 0, -Math.sin(rotY)); // along the stand
    const shirts = [0xff5a3c, 0x3c8bff, 0xffd23c, 0x54d66a, 0xb45cff, 0xff8fc4, 0xffffff, 0x33e0e0];
    for (let r = 0; r < 3; r++) {          // tiers rising toward the back
      for (let c = 0; c < 4; c++) {        // columns across the stand
        const across = (c - 1.5) * 1.15;
        const depth = (1 - r) * 1.5;       // front rows nearer the track
        const h = 1.1 + r * 1.15;          // seat height per tier
        const sc = 1 - r * 0.18;           // higher (back) rows sit smaller
        const o = this._makeOmino(shirts[(Math.random() * shirts.length) | 0]);
        o.scale.setScalar(sc);
        const wp = pos.clone().addScaledVector(widthDir, across).addScaledVector(faceDir, depth);
        o.position.set(wp.x, h, wp.z);
        o.rotation.y = rotY;
        group.add(o);
        this.crowd.push({ obj: o, sc, baseY: h, phase: Math.random() * Math.PI * 2, spd: 2.2 + Math.random() * 2.2, amp: 0.24 + Math.random() * 0.3 });
      }
    }
  }

  // Scatter grandstands, tents, trees, billboards on the grass around the loop.
  _buildScenery(scene) {
    if (!this.props) return;
    const group = new THREE.Group();
    this.crowd = [];

    // Place a structure so its long side is PARALLEL to the track and it faces
    // inward (toward the tarmac). Kenney grandstands/billboards seat/panel along
    // local X and look toward local +Z, so rotY = angle - sign*(pi/2) turns the
    // row parallel to the edge and points the front at the track. Returns the
    // world position + rotation so callers (grandstands) can dress it with a crowd.
    const place = (name, d, offset, { scale = 1, jitter = 0 } = {}) => {
      if (!this.props.has(name)) return null;
      const info = this.at(((d % this.length) + this.length) % this.length);
      const { right, fwd } = this._basis(info.angle);
      const sign = Math.sign(offset) || 1;
      const rotY = info.angle - sign * (Math.PI / 2);
      const m = this.props.make(name, { scale, rotY });
      const p = info.point.clone()
        .addScaledVector(right, offset)
        .addScaledVector(fwd, (Math.random() - 0.5) * jitter);
      m.position.set(p.x, 0, p.z);
      group.add(m);
      return { pos: p.clone().setY(0), rotY };
    };

    // grandstands lining the start/finish straight (both sides, facing the track),
    // each packed with animated spectators
    const gsW = this.props.size('grandStand').x || 6;
    for (let k = 0; k < 5; k++) {
      const a = place('grandStandCovered', 8 + k * gsW, -(HALF_W + 9));
      const b = place('grandStand', 8 + k * gsW, (HALF_W + 9));
      if (a) this._buildCrowd(a.pos, a.rotY, group);
      if (b) this._buildCrowd(b.pos, b.rotY, group);
    }

    // pit tents cluster
    const tW = this.props.size('tent').x || 6;
    for (let k = 0; k < 3; k++) place('tent', 0.30 * this.length + k * tW, (HALF_W + 10));

    // billboards on the outside of a couple of corners
    place('billboard', 0.22 * this.length, -(HALF_W + 12));
    place('billboard', 0.55 * this.length, (HALF_W + 13));

  // trees scattered on the grass — each gets a leaf texture on its foliage and a
  // per-tree wind-sway phase, so the trees are animated (see update()).
  const treeNames = ['treeLarge', 'treeSmall'];
  const CLEAR = HALF_W + 12;
  const leafTex = TEX.leaves();
  leafTex.repeat.set(0.12, 0.12);          // tame the trees' large UVs
  const texturedMats = new Set();
  this.trees = [];
  let placed = 0, attempts = 0;
  while (placed < 130 && attempts < 1400) {
    attempts++;
    const info = this.at(Math.random() * this.length);
    const { right, fwd } = this._basis(info.angle);
    const side = Math.random() < 0.5 ? -1 : 1;
    const off = side * (HALF_W + 16 + Math.random() * 95);
    const p = info.point.clone()
      .addScaledVector(right, off)
      .addScaledVector(fwd, (Math.random() - 0.5) * 30);
    if (this._distToTrack(p.x, p.z) < CLEAR) continue;   // would sit on/near the road
    if (this.lake && p.distanceTo(this.lakeCenter) < this.lakeRadius + 3) continue; // would sit in the water
    const name = treeNames[Math.random() < 0.6 ? 1 : 0];
    const tree = this.props.make(name, { scale: 0.8 + Math.random() * 0.7, rotY: Math.random() * Math.PI * 2 });
    tree.position.set(p.x, 0, p.z);
    // apply the leaf texture to the foliage material (shared per tree type)
    tree.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.name === 'grass' && !texturedMats.has(m)) {
          m.map = leafTex; m.color.setHex(0xffffff); m.needsUpdate = true;
          texturedMats.add(m);
        }
      }
    });
    group.add(tree);
    this.trees.push({ obj: tree, phase: Math.random() * Math.PI * 2, amp: 0.03 + Math.random() * 0.035, spd: 0.8 + Math.random() * 0.7 });
    placed++;
  }

    scene.add(group);
    this.scenery = group;
  }


  // Laghetto al centro dell'infield
  _buildLake(scene) {
    let cx = 0, cz = 0;
    for (const p of this.pts) { cx += p.x; cz += p.z; }
    cx /= this.pts.length; cz /= this.pts.length;

    const clearance = this._distToTrack(cx, cz) - 6;
    const radius = THREE.MathUtils.clamp(clearance, 8, 34);
    this.lakeCenter = new THREE.Vector3(cx, 0, cz);
    this.lakeRadius = radius;

    // OPAQUE bed sitting just ABOVE the grass plane (grass is at y=-0.02): it
    // hides the grass so, looking through the water, you only ever see water —
    // never the lawn. Same dark bed colour as the on-track water strips.
    const bed = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 56),
      new THREE.MeshStandardMaterial({ color: 0x0c3a4c, roughness: 0.8, metalness: 0.1 })
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(cx, 0.0, cz);
    scene.add(bed);

    // animated, light-reflecting water surface just above the bed, sitting ~flush
    // with the grass. Same colour/opacity as the on-track water for consistency.
    const lake = new Water({
      shape: 'disc', radius, grid: 52,
      color: 0x2f6f8f, opacity: 0.92, repeat: Math.max(3, radius / 4), amplitude: 0.035,
    });
    lake.mesh.position.set(cx, 0.03, cz);
    scene.add(lake.mesh);
    this.lake = lake;
    this.waters = [lake];

    // sandy shore ring covering the water/grass edge
    const shore = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.3, radius + 2.0, 48),
      new THREE.MeshStandardMaterial({ color: 0xc2b280, roughness: 0.95 })
    );
    shore.rotation.x = -Math.PI / 2;
    shore.position.set(cx, 0.005, cz);
    shore.receiveShadow = true;
    scene.add(shore);
  }

  _checkerMat(rep = 4) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#111' : '#eee';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, 1);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  }

  // Track-side light posts (Kenney) with real point lights; toggled day/night.
  // a modern stadium-style lamp post built from primitives: tapered pole, base,
  // horizontal arm and a tilted head with an emissive lens (arm along local +X)
  _makeLampPost(height, armLen, metalMat, lensMat) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 0.5, 14), metalMat);
    base.position.y = 0.25; base.castShadow = true;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, height, 14), metalMat);
    pole.position.y = height / 2; pole.castShadow = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.17, 0.17), metalMat);
    arm.position.set(armLen / 2, height - 0.25, 0); arm.castShadow = true;
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.3, 0.6), metalMat);
    head.position.set(armLen, height - 0.42, 0); head.rotation.z = -0.16; head.castShadow = true;
    const lens = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.09, 0.46), lensMat);
    lens.position.set(armLen, height - 0.57, 0); lens.rotation.z = -0.16;
    g.add(base, pole, arm, head, lens);
    return g;
  }

  _buildLamps(scene) {
    this.lamps = [];
    const H = 9, ARM = 1.8;
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3f47, metalness: 0.9, roughness: 0.35 });
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, emissive: 0xffe0b0, emissiveIntensity: 1.6 });
    for (let d = 20; d < this.length; d += 60) {
      const info = this.at(d);
      const { right } = this._basis(info.angle);
      const base = info.point.clone().addScaledVector(right, -(HALF_W + 2.6));
      // arm (local +X) points toward the track when rotY = info.angle
      const post = this._makeLampPost(H, ARM, metal, lensMat);
      post.position.set(base.x, 0, base.z);
      post.rotation.y = info.angle;
      scene.add(post);
      // point light just under the lens (head is ARM out along +right)
      const head = base.clone().addScaledVector(right, ARM);
      const lamp = new THREE.PointLight(0xffe0b0, 24, 30, 2);
      lamp.position.set(head.x, H - 0.7, head.z);
      scene.add(lamp);
      this.lamps.push({ light: lamp });
    }
    this.lampLens = lensMat;   // shared lens material (toggled day/night)
  }

  setNightLamps(on) {
    if (this.lampLens) this.lampLens.emissiveIntensity = on ? 1.6 : 0.25;
    for (const l of this.lamps) l.light.intensity = on ? 24 : 0;
  }
}
