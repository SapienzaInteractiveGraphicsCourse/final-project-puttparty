// obstacles.js
// Procedurally animated hazards. Every obstacle:
//   - builds its meshes from primitives and adds them to the scene,
//   - animates itself each frame in update(dt, t) (hand-written, no clips),
//   - reports collisions through check(pos, radius) -> null | {kind, ...},
//   - may provide a walkable surface through support(x, z) -> y | null.


import * as THREE from 'three';
import * as TEX from './textures.js';
import { Water } from './water.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Kart } from './kart.js';

const UP = new THREE.Vector3(0, 1, 0);

function fwd(a) { return new THREE.Vector3(Math.sin(a), 0, Math.cos(a)); }
function right(a) { return new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)); }

// signed local coords of world (x,z) in an oriented frame centred at c
function toLocal(x, z, c, a) {
  const rx = x - c.x, rz = z - c.z;
  const r = right(a), f = fwd(a);
  return { lx: rx * r.x + rz * r.z, lz: rx * f.x + rz * f.z };
}

// circle (px,pz,rad) vs oriented box (half extents hx,hz) at centre c angle a
function circleBox(px, pz, rad, c, a, hx, hz) {
  const { lx, lz } = toLocal(px, pz, c, a);
  const cx = THREE.MathUtils.clamp(lx, -hx, hx);
  const cz = THREE.MathUtils.clamp(lz, -hz, hz);
  const dx = lx - cx, dz = lz - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > rad * rad) return null;
  // outward normal in world space
  const nlx = (lx === cx) ? (lx >= 0 ? 1 : -1) : dx;
  const nlz = (lz === cz) ? 0 : dz;
  const r = right(a), f = fwd(a);
  const n = new THREE.Vector3(r.x * nlx + f.x * nlz, 0, r.z * nlx + f.z * nlz);
  if (n.lengthSq() < 1e-6) n.copy(right(a));
  n.normalize();
  return n;
}

class Base {
  constructor(scene, track, dist, opts = {}) {
    this.scene = scene;
    this.track = track;
    this.dist = dist;
    const b = track.at(dist);
    this.pos = b.point.clone();
    this.angle = b.angle;
    this.opts = opts;
    this.group = new THREE.Group();
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.angle;
    scene.add(this.group);
  }
  update() {}
  check() { return null; }
  support() { return null; }
  _shadow() { this.group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); }
}

// ---------- 1. Rotating arm (sweeps across the road) ----------
export class RotatingArm extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    const barLen = track.halfWidth * 2 - 1;
    const woodTex = TEX.wood();
    const mat = new THREE.MeshStandardMaterial({ map: woodTex.map, normalMap: woodTex.normalMap, roughness: 0.9, metalness: 0.0 });
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 1.2, 12),
      new THREE.MeshStandardMaterial({color: 0x333, metalness: 0.9, roughness: 0.3}));
    hub.position.y = 0.6; this.group.add(hub);
    this.arm = new THREE.Group();
    this.arm.position.y = 1.0;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(barLen, 0.6, 0.6), mat);
    this.arm.add(bar);
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.9), new THREE.MeshStandardMaterial({color: 0x333, metalness: 0.9, roughness: 0.3}));
      w.position.x = s * (barLen / 2 - 0.5); this.arm.add(w);
    }
    this.group.add(this.arm);
    this.speed = opts.speed || 1.4;
    this.half = barLen / 2;
    this._shadow();
  }
  update(dt, t) { this.arm.rotation.y = t * this.speed; }
  check(pos, rad) {
    const a = this.angle + this.arm.rotation.y;
    const n = circleBox(pos.x, pos.z, rad, this.pos, a, this.half, 0.5);
    return n ? { kind: 'bounce', normal: n, strength: 16 } : null;
  }
}

// ---------- 2. Swinging hammer / Wrecking Stone (pendulum) ----------
export class Hammer extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    const hw = track.halfWidth;
    
    const woodTex = TEX.wood();
    const frameMat = new THREE.MeshStandardMaterial({ 
      map: woodTex.map, 
      normalMap: woodTex.normalMap, 
      roughness: 0.85 
    });

    const cableMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.3 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x666a70, roughness: 0.95, metalness: 0.05 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.9, roughness: 0.3 });

    // Telaio di supporto (pali laterali e trave superiore)
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 8.2, 8), frameMat);
      leg.position.set(s * (hw + 0.5), 4.1, 0);
      leg.rotation.z = s * 0.06;
      this.group.add(leg);
    }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, (hw + 0.7) * 2, 8), frameMat);
    top.rotation.z = Math.PI / 2;
    top.position.y = 8.1; 
    this.group.add(top);

    // Perno di rotazione
    this.pivot = new THREE.Group();
    this.pivot.position.y = 8.1;

    // CAVO PIÙ CORTO 
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 5.3, 8), cableMat);
    cable.position.set(0, -2.65, 0);
    this.pivot.add(cable);

    // GANCIO ALZATO 
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.06, 8, 12), ironMat);
    hook.position.set(0, -5.4, 0);
    this.pivot.add(hook);

    // MASSO ALZATO 
    this.head = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25, 1), stoneMat);
    this.head.position.y = -6.5;
    this.pivot.add(this.head);

    this.group.add(this.pivot);
    this.amp = opts.amp || 1.1; 
    this.speed = opts.speed || 1.6;
    this._headWorld = new THREE.Vector3();
    this._shadow();
  }

  update(dt, t) {
    this.pivot.rotation.x = Math.sin(t * this.speed) * this.amp;
    this.head.getWorldPosition(this._headWorld);
  }

  check(pos, rad) {
    if (this._headWorld.y > 2.4) return null;
    const dx = pos.x - this._headWorld.x, dz = pos.z - this._headWorld.z;
    const R = 1.35 + rad;
    if (dx * dx + dz * dz < R * R) {
      return { kind: 'bounce', normal: new THREE.Vector3(dx, 0, dz).normalize(), strength: 22 };
    }
    return null;
  }
}


// ---------- 4. Side piston (rams across the road) ----------
export class Piston extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    
    this.rammer = new THREE.Group();
    this.group.add(this.rammer);

    // Istanziamo il Kart nemico
    this.enemyKart = new Kart();
    this.enemyKart.load('./models/kart2.glb');
    
    // Orientamento fisso di traverso (non si girerà mai più)
    this.enemyKart.root.rotation.y = Math.PI / 2;
    this.rammer.add(this.enemyKart.root);

    this.speed = opts.speed || 1.7;
    this.travelWidth = track.halfWidth - 1.5; 
    this.phaseOffset = (opts.side === -1) ? Math.PI : 0; 
    
    // Vettori temporanei per recuperare la posizione dei due tubi di scarico
    this._noseWorld = new THREE.Vector3();
    this._e0 = new THREE.Vector3();
    this._e1 = new THREE.Vector3();
  }

  update(dt, t, particles) {
    const currentPhase = (t * this.speed) + this.phaseOffset;
    
    // 1. Posizione sull'asse X
    this.rammer.position.x = Math.sin(currentPhase) * this.travelWidth;
    
    // 2. Calcolo di Velocità e Accelerazione reali (moto armonico)
    const velocity = Math.cos(currentPhase) * this.speed;
    const acceleration = -Math.sin(currentPhase) * (this.speed * this.speed);

    // 3. Simulazione dello stato del Kart
    const fakeState = {
      speed: velocity * 15,
      accel: acceleration * 25, // Questa accelerazione innesca il molleggio del telaio!
      steerInput: 0,
      drifting: false,
      airborne: false,
      braking: (velocity * acceleration < 0), // Frena quando sta rallentando prima di invertire la rotta
      boosting: false
    };
    
    // Aggiorniamo le sospensioni e le ruote del kart nemico
    this.enemyKart.update(dt, fakeState);

    // 4. EMISSIONE PARTICELLE DI SCARICO
    if (particles) {
      this.enemyKart.exhaustWorld(this._e0, this._e1);
      particles.exhaust(this._e0);
      particles.exhaust(this._e1);
    }

    this.rammer.getWorldPosition(this._noseWorld);
  }

  check(pos, rad) {
    const dx = pos.x - this._noseWorld.x, dz = pos.z - this._noseWorld.z;
    const R = 1.6 + rad;   // matches the slightly larger obstacle car
    if (dx * dx + dz * dz < R * R) {
      return { kind: 'crush' };
    }
    return null;
  }
}

// ---------- 5. Conveyor belt ----------
export class Conveyor extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.len = opts.len || 12;
    this.dir = opts.dir || 1; // +1 pushes right, -1 left
    this.beltTex = TEX.belt();
    this.beltTex.center.set(0.5, 0.5);
    this.beltTex.rotation = Math.PI / 2;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(track.halfWidth * 2 - 0.4, 0.2, this.len),
      new THREE.MeshStandardMaterial({ map: this.beltTex, metalness: 0.3, roughness: 0.8 }));
    belt.position.y = 0.12; this.belt = belt; this.group.add(belt);
    // rollers at the ends
    for (const s of [-1, 1]) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, track.halfWidth * 2 - 0.4, 12),
        new THREE.MeshStandardMaterial({ color: 0x555, metalness: 0.9, roughness: 0.3 }));
      roller.rotation.z = Math.PI / 2; roller.position.set(0, 0.12, s * this.len / 2);
      this.group.add(roller);
    }
    this.half = this.len / 2;
    this.force = opts.force || 14;
    this._shadow();
  }
  update(dt) { this.beltTex.offset.y += this.dir * dt * 1.6; }
  check(pos, rad) {
    const { lx, lz } = toLocal(pos.x, pos.z, this.pos, this.angle);
    if (Math.abs(lz) < this.half + rad + 0.5 && Math.abs(lx) < this.track.halfWidth + rad + 0.5) {
      const f = right(this.angle).multiplyScalar(this.dir * this.force);
      return { kind: 'push', force: f };
    }
    return null;
  }
}

// ---------- 6. Moving platform (crosses a pit) ----------
export class MovingPlatform extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.sizeX = opts.sizeX || 6;
    this.sizeZ = opts.sizeZ || 7;
    const { map, normalMap } = TEX.metalPlate('#6a7480');
    map.repeat.set(2, 2); normalMap.repeat.set(2, 2);
    this.plate = new THREE.Mesh(new THREE.BoxGeometry(this.sizeX, 0.5, this.sizeZ),
      new THREE.MeshStandardMaterial({ map, normalMap, metalness: 0.7, roughness: 0.5 }));
    this.plate.position.y = -0.25;
    this.group.add(this.plate);
    // hazard skirt
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(this.sizeX + 0.2, 0.3, this.sizeZ + 0.2),
      new THREE.MeshStandardMaterial({ map: TEX.hazard(), roughness: 0.6 }));
    skirt.position.y = -0.5; this.group.add(skirt);
    this.travel = opts.travel || 6;
    this.speed = opts.speed || 0.9;
    this.rightVec = right(this.angle);
    this.offset = 0;
    this._cx = this.pos.x; this._cz = this.pos.z;
    this.delta = new THREE.Vector3();
    this._shadow();
  }
  update(dt, t) {
    const prevX = this._cx, prevZ = this._cz;
    this.offset = Math.sin(t * this.speed) * this.travel;
    this.plate.position.x = this.offset;
    this.group.children[1].position.x = this.offset; // hazard skirt
    this._cx = this.pos.x + this.rightVec.x * this.offset;
    this._cz = this.pos.z + this.rightVec.z * this.offset;
    this.delta.set(this._cx - prevX, 0, this._cz - prevZ);
  }
  support(x, z) {
    const { lx, lz } = toLocal(x, z, { x: this._cx, z: this._cz }, this.angle);
    if (Math.abs(lx) < this.sizeX / 2 && Math.abs(lz) < this.sizeZ / 2) return 0;
    return null;
  }
}

// ---------- 7. Collapsing bridge (planks fall after you roll on) ----------
export class CollapsingBridge extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.span = opts.span || 14;
    this.n = opts.planks || 8;
    this.planks = [];
    const plankLen = this.span / this.n;
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b5638, metalness: 0.2, roughness: 0.9 });
    for (let i = 0; i < this.n; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(track.halfWidth * 2 - 0.6, 0.35, plankLen - 0.1), mat.clone());
      const lz = -this.span / 2 + plankLen * (i + 0.5);
      p.position.set(0, 0, lz);
      p.castShadow = p.receiveShadow = true;
      this.group.add(p);
      // world centre for support tests
      const f = fwd(this.angle);
      this.planks.push({
        mesh: p, lz, plankLen,
        cx: this.pos.x + f.x * lz, cz: this.pos.z + f.z * lz,
        state: 'solid', timer: 0, vy: 0, rot: 0,
      });
    }
    this.rebuildTime = opts.rebuild || 6;
    this._elapsed = 0;
  }
  update(dt) {
    this._elapsed += dt;
    for (const pk of this.planks) {
      if (pk.state === 'shaking') {
        pk.timer -= dt;
        pk.mesh.position.x = Math.sin(this._elapsed * 40) * 0.06;
        if (pk.timer <= 0) { pk.state = 'falling'; pk.vy = 0; }
      } else if (pk.state === 'falling') {
        pk.vy -= 22 * dt;
        pk.mesh.position.y += pk.vy * dt;
        pk.rot += dt * 2;
        pk.mesh.rotation.x = pk.rot;
        pk.timer -= dt;
        if (pk.mesh.position.y < -12) { pk.state = 'gone'; pk.regrow = this.rebuildTime; }
      } else if (pk.state === 'gone') {
        pk.regrow -= dt;
        if (pk.regrow <= 0) {
          pk.state = 'solid'; pk.mesh.position.set(0, 0, pk.lz);
          pk.mesh.rotation.x = 0; pk.rot = 0;
        }
      }
    }
  }
  support(x, z) {
    for (const pk of this.planks) {
      if (pk.state === 'gone' || pk.state === 'falling') continue;
      const { lx, lz } = toLocal(x, z, { x: pk.cx, z: pk.cz }, this.angle);
      if (Math.abs(lx) < this.track.halfWidth && Math.abs(lz) < pk.plankLen / 2) {
        if (pk.state === 'solid') { pk.state = 'shaking'; pk.timer = 0.9; }
        return 0;
      }
    }
    return null;
  }
}

// ---------- 8. Jump ramp ----------
export class Ramp extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.len = opts.len || 6;
    this.height = opts.height || 1.8;
    const w = track.halfWidth * 1.6;

    const geo = new THREE.BufferGeometry();
    const h = this.height, hl = this.len / 2, hw = w / 2;
    const v = [
      -hw, 0, -hl, hw, 0, -hl, hw, 0, hl, -hw, 0, hl,   // base
      -hw, h, hl, hw, h, hl,                             // top edge (raised at the forward exit)
    ];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    // planar UVs (u across the width, v along the ramp) so the diamond-plate
    // colour + normal maps tile properly across the wedge
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 1, 1, 0, 1,   // base corners
      0, 1, 1, 1,               // raised front edge
    ], 2));
    geo.setIndex([0, 2, 1, 0, 3, 2, 3, 5, 2, 3, 4, 5, 0, 5, 4, 0, 1, 5, 0, 4, 3, 1, 2, 5]);
    geo.computeVertexNormals();
    const { map, normalMap } = TEX.metalPlate('#8f949c');
    map.repeat.set(2, 3); normalMap.repeat.set(2, 3);
    const mat = new THREE.MeshStandardMaterial({
      map, normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
      metalness: 0.75, roughness: 0.45, side: THREE.DoubleSide,
    });
    this.wedge = new THREE.Mesh(geo, mat);
    this.wedge.castShadow = this.wedge.receiveShadow = true;
    this.group.add(this.wedge);
    this.half = this.len / 2;
    this.hw = w / 2;
  }
  support(x, z) {
    const { lx, lz } = toLocal(x, z, this.pos, this.angle);
    if (Math.abs(lx) < this.hw && Math.abs(lz) < this.half) {
      const t = (lz + this.half) / this.len; // 0 at entry (-half), 1 at exit (+half)
      return this.height * t;                // rises toward the forward exit
    }
    return null;
  }
  check(pos, rad, vel) {
    const { lx, lz } = toLocal(pos.x, pos.z, this.pos, this.angle);
    if (Math.abs(lx) > this.hw) return null;            // only around the ramp
    if (lz < -this.half - rad || lz > this.half + 1.2) return null; // and only within its footprint
    const f = fwd(this.angle);
    const vDir = vel ? (vel.x * f.x + vel.z * f.z) : 1; // >0 = travelling the right way
    // the raised exit end is a solid wall from the wrong side: block backward entry
    if (lz > this.half - 0.4 && vDir < 1.5) {
      return { kind: 'wall', normal: f };               // shove back the way it came
    }
    // launch off the top only when travelling forward fast enough
    if (vDir > 3 && lz > this.half - 0.6 && lz < this.half + 0.6) {
      return { kind: 'ramp', boost: 7 };
    }
    return null;
  }
}

// ---------- 9. Industrial fan (blows the kart sideways) ----------
export class Fan extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.side = opts.side || 1;
    const hw = track.halfWidth;
    const cx = this.side * (hw + 2.2);

    const { map: plateMap, normalMap: plateNorm } = TEX.metalPlate('#7d8794');
    const housingMat = new THREE.MeshStandardMaterial({ 
      map: plateMap, 
      normalMap: plateNorm, 
      metalness: 0.75, 
      roughness: 0.4, 
      side: THREE.DoubleSide 
    });
    const metalDark = new THREE.MeshStandardMaterial({color: 0x333333, metalness: 0.9, roughness: 0.3});

    // 1. CILINDRO ESTERNO
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 1.4, 24, 1, true), housingMat);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(cx, 2.4, 0);
    this.group.add(drum);

    // 2. COPERTURA POSTERIORE
    const backCover = new THREE.Mesh(new THREE.CircleGeometry(2.3, 24), housingMat);
    backCover.rotation.y = this.side > 0 ? -Math.PI / 2 : Math.PI / 2;
    backCover.position.set(cx + this.side * 0.7, 2.4, 0);
    this.group.add(backCover);

    // Anello decorativo anteriore
    const rimFront = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.12, 10, 24), metalDark);
    rimFront.rotation.y = Math.PI / 2;
    rimFront.position.set(cx - this.side * 0.7, 2.4, 0);
    this.group.add(rimFront);

    // 3. MOZZO CENTRALE + PALE ROTANTI
    this.blades = new THREE.Group();
    this.blades.position.set(cx - this.side * 0.2, 2.4, 0);
    this.blades.rotation.y = Math.PI / 2;

    // Mozzo 
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.6, 16), metalDark);
    hub.rotation.x = Math.PI / 2;
    this.blades.add(hub);

    // 3 Pale 
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide });
    const numBlades = 3;
    for (let i = 0; i < numBlades; i++) {
      const bladeGroup = new THREE.Group();
      bladeGroup.rotation.z = (i / numBlades) * Math.PI * 2;

      const bladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.55, 0.05), bladeMat);
      bladeMesh.position.y = 1.15;
      bladeMesh.rotation.y = 0.35; // Inclinazione della pala dell'elica
      bladeGroup.add(bladeMesh);

      this.blades.add(bladeGroup);
    }
    this.group.add(this.blades);

    // 4. SUPPORTI ESTERNI
    const legMat = new THREE.MeshStandardMaterial({color: 0x333333, metalness: 0.9, roughness: 0.3});
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.2, 0.6), legMat);
      leg.position.set(cx, 0, s * 2.5); 
      leg.rotation.x = s * -0.8; // Inclinati 
      this.group.add(leg);
    }

    this.speed = opts.speed || 16;
    this.force = opts.force || 26;
    this.reach = opts.reach || (hw * 2 + 6);
    this._fanX = cx;
    this._shadow();

    // hand-animated "wind gust" streaks blown from the fan across the road
    // (added after _shadow so they don't cast shadows)
    this.wind = [];
    this._windReach = this.reach * 0.95;
    const windMat = new THREE.MeshBasicMaterial({ color: 0xe4f2ff, transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 18; i++) {
      const len = 2.6 + Math.random() * 2.2;
      const streak = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.09), windMat.clone());
      streak.castShadow = streak.receiveShadow = false;
      this.group.add(streak);
      this.wind.push({ mesh: streak, t: Math.random(), y: 1.0 + Math.random() * 2.8, z: (Math.random() - 0.5) * 8, spd: 0.9 + Math.random() * 0.9 });
    }
  }

  update(dt, t) {
    this.blades.rotation.z = t * this.speed;
    // wind streaks flow from the fan outward across the road (stronger gusts)
    for (const w of this.wind) {
      w.t += dt * w.spd;
      if (w.t > 1) w.t -= 1;
      const x = this._fanX - this.side * (0.6 + w.t * this._windReach);
      w.mesh.position.set(x, w.y + Math.sin((t + w.t * 6) * 2.6) * 0.2, w.z);
      w.mesh.material.opacity = Math.sin(w.t * Math.PI) * 0.62;
    }
  }

  check(pos, rad) {
    const { lx, lz } = toLocal(pos.x, pos.z, this.pos, this.angle);
    const dist = this.side * (this._fanX - lx);
    if (Math.abs(lz) < 4.5 && dist > -1 && dist < this.reach) {
      const falloff = 1 - THREE.MathUtils.clamp(dist, 0, this.reach) / this.reach;
      const f = right(this.angle).multiplyScalar(-this.side * this.force * Math.max(0.35, falloff));
      return { kind: 'push', force: f };
    }
    return null;
  }
}

// ---------- 10. Crane carrying a container across the path ----------
export class CraneContainer extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    const steel = new THREE.MeshStandardMaterial({ color: 0x555b66, metalness: 0.85, roughness: 0.35 });
    const redMetal = new THREE.MeshStandardMaterial({ color: 0x992222, metalness: 0.6, roughness: 0.5 });
    const towerX = -(track.halfWidth + 3);

    // Torre principale
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.2, 14, 1.2), steel);
    tower.position.set(towerX, 7, 0);
    this.group.add(tower);
    
    // Braccio orizzontale
    const jib = new THREE.Mesh(new THREE.BoxGeometry((track.halfWidth + 3) * 2 + 0.5, 0.8, 0.8), steel);
    jib.position.set(0, 13.5, 0);
    this.group.add(jib);

    // NUOVO: Giunto strutturale cubico all'angolo
    const joint = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.6), steel);
    joint.position.set(towerX, 13.5, 0);
    this.group.add(joint);

    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.5, 0.6), steel);
    brace.rotation.z = -Math.PI / 4;
    brace.position.set(towerX + 1.2, 12.3, 0);
    this.group.add(brace);

    const tipX = track.halfWidth + 3;
    const endStop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, 1.0), redMetal);
    endStop.position.set(tipX + 0.1, 13.5, 0);
    this.group.add(endStop);

    this.trolley = new THREE.Group();
    this.trolley.position.y = 13;
    this.group.add(this.trolley);
    
    // Container appeso
    this.container = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 5),
      new THREE.MeshStandardMaterial({ color: opts.color || 0xcc4422, metalness: 0.5, roughness: 0.6 }));
    box.castShadow = box.receiveShadow = true;
    this.container.add(box);
    for (let i = -2; i <= 2; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3, 5.05),
        new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, opacity: 0.15 }));
      rib.position.x = i; this.container.add(rib);
    }
    // CONTAINER pos
    this.container.position.y = -10.5; 
    this.trolley.add(this.container);

    // CAVI 
    const cableGeo = new THREE.CylinderGeometry(0.05, 0.05, 9.5, 6);
    const cableMatMesh = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.3 });
    for (const sx of [-1.5, 1.5]) {
      const cable = new THREE.Mesh(cableGeo, cableMatMesh);
      cable.position.set(sx, -4.75, 0); // Y ricalcolato
      this.trolley.add(cable);
    }

    this.speed = opts.speed || 0.7;
    this.travel = track.halfWidth;
    this._cWorld = new THREE.Vector3();
    this._shadow();
  }
  update(dt, t) {
    const x = Math.sin(t * this.speed) * this.travel;
    this.trolley.position.x = x;
    this.container.rotation.z = -Math.cos(t * this.speed) * this.speed * 0.25;
    this.container.getWorldPosition(this._cWorld);
  }
  check(pos, rad) {
    const cx = this._cWorld.x, cz = this._cWorld.z;
    const { lx, lz } = toLocal(pos.x, pos.z, { x: cx, z: cz }, this.angle);
    if (Math.abs(lx) < 2 + rad && Math.abs(lz) < 2.5 + rad) {
      const dx = pos.x - cx, dz = pos.z - cz;
      return { kind: 'bounce', normal: new THREE.Vector3(dx, 0, dz).normalize(), strength: 18 };
    }
    return null;
  }
}

// ---------- 11. Water puddle strip (slows you down) ----------
export class WaterHazard extends Base {
  constructor(scene, track, dist, opts) {
    super(scene, track, dist, opts);
    this.width = opts.width || 6;          // extent along the track
    this.halfW = track.halfWidth;
    this.half = this.width / 2;
    const w = track.halfWidth * 2 + 0.4;

    // opaque deep-water bed (covers the road + centre line beneath the water)
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.08, this.width),
      new THREE.MeshStandardMaterial({ color: 0x0c3a4c, roughness: 0.8, metalness: 0.1 })
    );
    bed.position.y = 0.055; bed.receiveShadow = true;
    this.group.add(bed);

    // animated water surface just above the bed (small amplitude → stays shallow
    // but always above the bed top ≈0.095 so the troughs don't clip through it)
    this.water = new Water({
      shape: 'rect', width: w, height: this.width, segments: 28,
      color: 0x2f6f8f, opacity: 0.92, repeat: 3, amplitude: 0.03,
    });
    this.water.mesh.position.y = 0.13;
    this.group.add(this.water.mesh);

    // low kerbed rims to frame the puddle (no longer a "danger" hazard)
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x203a44, roughness: 0.8 });
    for (const s of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, 0.3), rimMat);
      rim.position.set(0, 0.07, s * (this.width / 2 + 0.1));
      rim.castShadow = rim.receiveShadow = true;
      this.group.add(rim);
    }
  }
  update(dt, t) {
    this.water.update(t);
  }
  check(pos, rad) {
    const { lx, lz } = toLocal(pos.x, pos.z, this.pos, this.angle);
    if (Math.abs(lz) < this.half && Math.abs(lx) < this.halfW + 0.5) return { kind: 'water' };
    return null;
  }
}

export { WaterHazard as LavaStrip };
