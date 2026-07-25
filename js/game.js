// game controller: arcade kart physics, collision resolution
// against the track and obstacles, checkpoints, timer, lives, win / lose, HUD.

import * as THREE from 'three';
import { Track } from './track.js';
import { Kart } from './kart.js';
import { Environment } from './environment.js';
import { CameraRig } from './camera.js';
import { Particles } from './particles.js';
import { Props } from './props.js';
import * as OB from './obstacles.js';

// Kenney "Racing Kit" (CC0) pieces used to dress the circuit + scenery.
const KENNEY_PROPS = [
  'barrierRed', 'barrierWhite', 'fenceStraight',
  'flagCheckers', 'treeLarge', 'treeSmall', 'grandStand', 'grandStandCovered',
  'tent', 'lightPostModern', 'billboard', 'bannerTowerRed', 'bannerTowerGreen',
];

const DIFF = {
  easy: { time: 240, lives: 5, obSpeed: 0.8 },
  normal: { time: 180, lives: 3, obSpeed: 1.0 },
  hard: { time: 130, lives: 2, obSpeed: 1.25 },
};

// physics constants (arcade, deliberately not realistic)
const ENGINE = 26, REVERSE = 14, BRAKE = 46;
const MAX_SPEED = 20, BOOST_SPEED = 29;
const TURN = 2.5, GRAVITY = 28, KART_R = 1.1;

export class Game {
  constructor(renderer, scene, camera, input, hud) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.input = input;
    this.hud = hud;                     // dom refs object
    this.state = 'idle';
    this.onEnd = null;                  // callback(win, timeStr)
  }

  async build(onProgress) {
    const step = async (p) => { onProgress(p); await new Promise(r => requestAnimationFrame(() => r())); };

    await step(0.05);
    this.env = new Environment(this.scene, this.renderer);
    await step(0.2);
    // Kenney racing-kit pieces (static meshes) loaded before dressing the track
    this.props = await new Props().loadAll(KENNEY_PROPS);
    await step(0.35);
    this.track = new Track(this.scene, { props: this.props });
    await step(0.6);

    this.kart = new Kart();
    // imported glТF model (Kenney "Racing Kit", CC0); animations are ours, in JS
    await this.kart.load(new URL('models/kart.glb', document.baseURI).href);
    this.scene.add(this.kart.root);
    await step(0.7);

    this.cam = new CameraRig(this.camera);
    this.particles = new Particles(this.scene);
    await step(0.8);

    this._buildObstacles();
    await step(0.95);

    // planar state
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();     // XZ planar velocity
    this.heading = 0;
    this.vy = 0; this.y = 0; this.airborne = false;
    this._e0 = new THREE.Vector3(); this._e1 = new THREE.Vector3();

    await step(1.0);
  }

  _buildObstacles() {
    const L = this.track.length;
    const s = DIFF[this._diff || 'normal'].obSpeed;
    const o = [];

    o.push(new OB.Ramp(this.scene, this.track, 0.07 * L, { len: 7, height: 1.6 }));
    o.push(new OB.RotatingArm(this.scene, this.track, 0.12 * L, { speed: 1.3 * s }));
    // belt shoves right  ->  piston rams in from the right
    o.push(new OB.Conveyor(this.scene, this.track, 0.19 * L, { dir: 1, len: 12, force: 11 }));
    o.push(new OB.Piston(this.scene, this.track, 0.19 * L, { side: 1, speed: 1.7 * s }));
    o.push(new OB.Hammer(this.scene, this.track, 0.27 * L, { speed: 1.5 * s }));
    // fan blows toward -x  ->  piston rams in from the left
    o.push(new OB.Fan(this.scene, this.track, 0.35 * L, { side: 1, force: 16 }));
    o.push(new OB.Piston(this.scene, this.track, 0.35 * L, { side: -1, speed: 1.9 * s }));
    // belt shoves left while a hammer sweeps the whole width
    o.push(new OB.Conveyor(this.scene, this.track, 0.52 * L, { dir: -1, len: 12, force: 11 }));
    o.push(new OB.Hammer(this.scene, this.track, 0.52 * L, { speed: 1.8 * s, amp: 1.2 }));
    o.push(new OB.RotatingArm(this.scene, this.track, 0.60 * L, { speed: -1.6 * s }));
    o.push(new OB.LavaStrip(this.scene, this.track, 0.68 * L, { width: 6 }));   // jump or die
    // fan blows toward +x  ->  piston rams in from the right
    o.push(new OB.Fan(this.scene, this.track, 0.80 * L, { side: -1, force: 16 }));
    o.push(new OB.Piston(this.scene, this.track, 0.80 * L, { side: 1, speed: 1.8 * s }));
    o.push(new OB.LavaStrip(this.scene, this.track, 0.88 * L, { width: 5 }));   // jump or die
    o.push(new OB.CraneContainer(this.scene, this.track, 0.93 * L, { speed: 0.6 * s }));
    o.push(new OB.Ramp(this.scene, this.track, 0.97 * L, { len: 7, height: 1.4 }));
    this.obstacles = o;
    // obstacles that provide a walkable surface
    this.supporters = o.filter(x => typeof x.support === 'function' &&
      (x instanceof OB.MovingPlatform || x instanceof OB.CollapsingBridge || x instanceof OB.Ramp));
  }

  start(diff) {
    this._diff = diff;
    const cfg = DIFF[diff];
    this.timeLimit = cfg.time;
    this.lives = cfg.lives;
    this.time = 0;
    this.boost = 1;
    this.nextCp = 0;
    this.finished = false;
    this.invuln = 0;
    this.respawn = { pos: this.track.startPos.clone(), angle: this.track.startAngle };
    for (const cp of this.track.checkpoints) { cp.passed = false; cp.mat.emissive.setHex(0x0a4a6a); }

    this._resetKart(this.respawn);
    this.cam.setMode('chase');
    this.cam.snap({ position: this.pos, heading: this.heading });
    this.state = 'playing';
    // 3 2 1 GO! start sequence 
    this.countdown = 3.0;
    this._cdShown = null;
    this._goTimer = 0;
    this._refreshHud(true);
  }

  _resetKart(rp) {
    this.pos.copy(rp.pos); this.pos.y = 0;
    this.heading = rp.angle;
    this.vel.set(0, 0, 0);
    this.vy = 0; this.y = 0; this.airborne = false;
    this.invuln = 1.2;
    this._syncKart();
  }

  _syncKart() {
    this.kart.root.position.set(this.pos.x, this.y, this.pos.z);
    this.kart.root.rotation.y = this.heading + Math.PI;
  }

  respawnKart(message) {
    this.lives--;
    if (this.lives <= 0) { this._end(false, 'You ran out of lives'); return; }
    this.hud.flash(message || 'Wrecked!');
    this._resetKart(this.respawn);
    this._refreshHud();
  }

  pause() { if (this.state === 'playing') this.state = 'paused'; }
  resume() { if (this.state === 'paused') this.state = 'playing'; }

  toggleDay() { const d = this.env.toggle(); this.track.setNightLamps(!d); return d; }
  cycleCam() { return this.cam.cycle(); }

  _end(win, sub) {
    this.state = 'ended';
    if (this.onEnd) this.onEnd(win, this._fmt(this.time), sub);
  }

  // ---------------- main update ----------------
  update(dt, t) {
    if (this.state !== 'playing') {
      // still let the camera settle when paused/orbit? keep static
      return;
    }
    dt = Math.min(dt, 0.05);   // clamp big frames

    // start countdown: freeze the player + race clock, but keep the world alive
    if (this.countdown > 0) {
      this.countdown -= dt;
      const label = this.countdown > 0 ? String(Math.ceil(this.countdown)) : 'GO!';
      if (label !== this._cdShown) {
        this._cdShown = label;
        this.hud.setCountdown(label);
        if (label === 'GO!') this._goTimer = 0.9;
      }
      this._animateWorld(dt, t);
      return;
    }
    if (this._goTimer > 0) {
      this._goTimer -= dt;
      if (this._goTimer <= 0) this.hud.setCountdown('');
    }

    this.time += dt;
    if (this.time >= this.timeLimit) { this._end(false, 'Time up'); return; }
    if (this.invuln > 0) this.invuln -= dt;

    this._readInput(dt);
    this._physics(dt);
    this._collisions(dt);
    this._checkpoints();

    // procedural animations
    this.track.update(t);                 // animated water surfaces (lake)
    for (const o of this.obstacles) o.update(dt, t, this.particles);
    const forwardSpeed = this.vel.dot(this._forward());
    this.kart.update(dt, {
      speed: forwardSpeed,
      steerInput: this._steerVis,
      accel: this._accelVal,
      braking: this._braking,
      drifting: this._drifting,
      airborne: this.airborne,
      boosting: this._boosting,
    });

    // particles
    this.kart.exhaustWorld(this._e0, this._e1);
    this.particles.exhaust(this._e0);
    this.particles.exhaust(this._e1);
    if (this._boosting) {
      const back = this._forward().multiplyScalar(1);
      this.particles.boostFlame(this._e0, back);
      this.particles.boostFlame(this._e1, back);
    }
    this.particles.update(dt);

    this.env.update(this.pos);
    this._refreshHud();
  }

  // world animation only (track water/trees/crowd, obstacles, idle kart) — used
  // during the start countdown while the player and race clock are frozen
  _animateWorld(dt, t) {
    this.track.update(t);
    for (const o of this.obstacles) o.update(dt, t, this.particles);
    this.kart.update(dt, { speed: 0, steerInput: 0, accel: 0, braking: false, drifting: false, airborne: false, boosting: false });
    this.particles.update(dt);
    this.env.update(this.pos);
  }

  updateCamera(dt) {
    if (!this.cam) return;
    const orbit = this.cam.mode === 'orbit' ? this.input : null;
    this._camPos = this._camPos || new THREE.Vector3();
    this._camPos.set(this.pos.x, this.y, this.pos.z);
    this.cam.update(dt, { position: this._camPos, heading: this.heading, speed: this.vel.length() }, orbit,
      this.state !== 'playing');
  }

  _forward() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  _readInput(dt) {
    const inp = this.input;
    const throttle = inp.throttle;
    const steer = inp.steer;
    const forward = this._forward();
    let fSpeed = this.vel.dot(forward);

    // boost meter
    this._boosting = inp.boost && this.boost > 0.02 && fSpeed > 2 && !this.airborne;
    if (this._boosting) this.boost = Math.max(0, this.boost - dt * 0.4);
    else this.boost = Math.min(1, this.boost + dt * 0.12);

    const maxV = this._boosting ? BOOST_SPEED : MAX_SPEED;

    // engine / brake
    this._accelVal = 0; this._braking = false;
    if (!this.airborne) {
      if (throttle > 0) {
        const power = this._boosting ? ENGINE * 1.7 : ENGINE;
        this.vel.addScaledVector(forward, power * dt);
        this._accelVal = power;
      } else if (throttle < 0) {
        if (fSpeed > 0.5) { // brake
          this.vel.addScaledVector(forward, -BRAKE * dt);
          this._braking = true; this._accelVal = -BRAKE;
        } else { // reverse
          this.vel.addScaledVector(forward, -REVERSE * dt);
          this._accelVal = -REVERSE;
        }
      }
    }

    // steering (scaled by speed, reversed when going backwards)
    this._drifting = inp.handbrake && Math.abs(fSpeed) > 4 && !this.airborne;
    const speedFactor = THREE.MathUtils.clamp(Math.abs(fSpeed) / 6, 0, 1);
    const dir = fSpeed >= -0.2 ? 1 : -1;
    const driftMul = this._drifting ? 1.5 : 1;
    this.heading += steer * TURN * speedFactor * dir * driftMul * dt;
    this._steerVis = steer;

    // clamp top speed
    const sp = this.vel.length();
    if (sp > maxV) this.vel.multiplyScalar(maxV / sp);

    // jump
    if ((inp.hit('KeyJ')) && !this.airborne) {
      this.vy = 9; this.airborne = true;
    }
  }

  _physics(dt) {
    const forward = this._forward();
    // grip: decompose velocity into forward + lateral, damp lateral
    const fComp = this.vel.dot(forward);
    const fVec = forward.clone().multiplyScalar(fComp);
    const latVec = this.vel.clone().sub(fVec);
    const latKeep = Math.pow(this._drifting ? 0.55 : 0.03, dt); // drift = slidey
    latVec.multiplyScalar(latKeep);
    // rolling drag on forward
    const drag = this.airborne ? 1 : Math.pow(0.6, dt);
    fVec.multiplyScalar(drag);
    // idle friction so it eventually stops
    this.vel.copy(fVec).add(latVec);
    if (this.vel.lengthSq() < 0.02 && this.input.throttle === 0) this.vel.set(0, 0, 0);

    // integrate planar
    this.pos.addScaledVector(this.vel, dt);

    // vertical + support
    const support = this._supportHeight(this.pos.x, this.pos.z);
    if (this.airborne || this.y > support + 0.05) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (support !== null && this.y <= support) {
        this.y = support; this.vy = 0; this.airborne = false;
      } else {
        this.airborne = true;
      }
    } else if (support !== null && support - this.y > 0.5 && !this.airborne) {
      // too tall a step to climb in one frame (e.g. the vertical back of a ramp
      // approached the wrong way): don't teleport up — the wall collision handles it
      this.vy = 0;
    } else {
      this.y = support === null ? this.y : support;
      this.vy = 0;
    }

    // fell into a pit
    if (this.y < -6) { this.respawnKart('You fell!'); return; }

    // riding a moving platform: carry the kart along
    for (const s of this.supporters) {
      if (s instanceof OB.MovingPlatform && s.support(this.pos.x, this.pos.z) !== null && s.delta) {
        this.pos.add(s.delta);
      }
    }

    this._syncKart();
  }
}