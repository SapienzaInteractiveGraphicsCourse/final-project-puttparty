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

