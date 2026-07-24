// game.js — the game controller: arcade kart physics, collision resolution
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