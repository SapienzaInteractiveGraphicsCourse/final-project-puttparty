import * as THREE from 'three';

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function noiseFill(ctx, size, base, amp, cell) {
  const img = ctx.createImageData(size, size);
  const grid = Math.ceil(size / cell) + 2;
  const rnd = [];
  for (let i = 0; i < grid * grid; i++) rnd.push(Math.random());
  const at = (gx, gy) => rnd[(gy % grid) * grid + (gx % grid)];
  const lerp = (a, b, t) => a + (b - a) * (t * t * (3 - 2 * t));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = x / cell, fy = y / cell;
      const gx = Math.floor(fx), gy = Math.floor(fy);
      const tx = fx - gx, ty = fy - gy;
      const top = lerp(at(gx, gy), at(gx + 1, gy), tx);
      const bot = lerp(at(gx, gy + 1), at(gx + 1, gy + 1), tx);
      const n = lerp(top, bot, ty);
      const v = Math.max(0, Math.min(255, base + (n - 0.5) * 2 * amp));
      const idx = (y * size + x) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  return img;
}

function heightToNormal(heightCanvas, strength = 2.0) {
  const size = heightCanvas.width;
  const hctx = heightCanvas.getContext('2d');
  const h = hctx.getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const nimg = octx.createImageData(size, size);
  const H = (x, y) => {
    x = (x + size) % size; y = (y + size) % size;
    return h[(y * size + x) * 4] / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
      const dy = (H(x, y - 1) - H(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const idx = (y * size + x) * 4;
      nimg.data[idx] = (dx / len * 0.5 + 0.5) * 255;
      nimg.data[idx + 1] = (dy / len * 0.5 + 0.5) * 255;
      nimg.data[idx + 2] = (1 / len * 0.5 + 0.5) * 255;
      nimg.data[idx + 3] = 255;
    }
  }
  octx.putImageData(nimg, 0, 0);
  return new THREE.CanvasTexture(out);
}

function tex(canvas, repeat = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

export function asphalt() {
  const size = 512;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a2d33';
  ctx.fillRect(0, 0, size, size);
  ctx.putImageData(noiseFill(ctx, size, 60, 34, 5), 0, 0);

  for (let i = 0; i < 1400; i++) {
    const g = 30 + Math.random() * 90;
    ctx.fillStyle = `rgba(${g},${g},${g + 4},${0.3 + Math.random() * 0.4})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const map = tex(c, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const normal = tex(makeNormalCanvas(size, 30, 5, 1.6), 1);
  return { map, normalMap: normal };
}

function makeNormalCanvas(size, amp, cell, strength) {
  const h = makeCanvas(size);
  const hctx = h.getContext('2d');
  hctx.putImageData(noiseFill(hctx, size, 128, amp, cell), 0, 0);
  const n = heightToNormal(h, strength);
  return n.image;
}

export function metalPlate(color = '#7d8794') {
  const size = 256;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 400; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
    ctx.beginPath();
    const y = Math.random() * size;
    ctx.moveTo(0, y); ctx.lineTo(size, y + (Math.random() - 0.5) * 6);
    ctx.stroke();
  }

  const h = makeCanvas(size);
  const hctx = h.getContext('2d');
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#ffffff';
  const step = 32;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const ox = (Math.floor(y / step) % 2) * step / 2;
      drawDiamond(hctx, x + ox + step / 2, y + step / 2, 7);
      drawDiamond(ctx, x + ox + step / 2, y + step / 2, 7, 'rgba(255,255,255,.10)', 'rgba(0,0,0,.25)');
    }
  }
  const map = tex(c, 6); map.colorSpace = THREE.SRGBColorSpace;
  const normal = tex(heightToNormal(h, 3.0).image, 6);
  return { map, normalMap: normal };
}

function drawDiamond(ctx, cx, cy, r, fill, stroke) {
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(Math.PI / 4);
  if (fill) ctx.fillStyle = fill;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  if (stroke) { ctx.strokeStyle = stroke; ctx.strokeRect(-r, -r, r * 2, r * 2); }
  ctx.restore();
}

export function belt() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1c1e22';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#33373f';
  for (let y = 0; y < size; y += 16) ctx.fillRect(0, y, size, 8);
  const map = tex(c, 1); map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(1, 4);
  return map;
}

export function kerb() {
  const w = 128, h = 32;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#d63a2f' : '#f2f2f2';
    ctx.fillRect((i * w) / 8, 0, w / 8, h);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export function grass() {
  const size = 512;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#4f8a34';
  ctx.fillRect(0, 0, size, size);

  const noiseCanvas = makeCanvas(size);
  const nctx = noiseCanvas.getContext('2d');
  nctx.putImageData(noiseFill(nctx, size, 128, 46, 6), 0, 0);
  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas, 0, 0);
  ctx.restore();

  for (let i = 0; i < 3400; i++) {
    const g = 65 + Math.random() * 80;
    ctx.fillStyle = `rgba(${g * 0.45},${g},${g * 0.38},${0.25 + Math.random() * 0.45})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 2 + Math.random() * 2);
  }
  const map = tex(c, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = tex(makeNormalCanvas(size, 24, 6, 1.2), 1);
  return { map, normalMap };
}

export function leaves() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3f7a4e';
  ctx.fillRect(0, 0, size, size);

  const tones = ['#356b42', '#4c8a55', '#5fa768', '#2c5c39', '#6fbf78'];
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 2 + Math.random() * 4;
    ctx.fillStyle = tones[(Math.random() * tones.length) | 0];
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(Math.random() * Math.PI);
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

export function radialSprite(inner = '#fff2c0', outer = 'rgba(255,150,40,0)') {
  const size = 64;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

export function wood() {
  const size = 512;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#4a2f1d';
  ctx.fillRect(0, 0, size, size);

  const noiseCanvas = makeCanvas(size);
  const nctx = noiseCanvas.getContext('2d');
  nctx.putImageData(noiseFill(nctx, size, 128, 50, 4), 0, 0);

  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas, 0, 0, size * 4, size);
  ctx.restore();

  for (let y = 0; y < size; y += 2 + Math.random() * 6) {
    ctx.fillStyle = `rgba(0, 0, 0, ${0.05 + Math.random() * 0.15})`;
    ctx.fillRect(0, y, size, 1 + Math.random() * 3);
  }

  const map = tex(c, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = tex(makeNormalCanvas(size, 30, 4, 1.5), 1);
  return { map, normalMap };
}

export function waterSpecular() {
  const size = 256;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c1bdbd';
  ctx.putImageData(noiseFill(ctx, size, 180, 130, 14), 0, 0);
  return tex(c, 1);
}
