import * as THREE from 'three';
import { COLORS } from './config.js';
import { hash, smoothstep } from './math.js';

// Bola de vôlei procedural: 6 faces de cubo projetadas na esfera, cada uma com 3 gomos,
// orientação alternada como numa bola real. Gera mapa de cor e mapa de relevo (costuras).
export function createVolleyballTextures(size = 1024) {
  const w = size;
  const h = size / 2;
  const color = document.createElement('canvas');
  const bump = document.createElement('canvas');
  color.width = bump.width = w;
  color.height = bump.height = h;
  const cctx = color.getContext('2d');
  const bctx = bump.getContext('2d');
  const cimg = cctx.createImageData(w, h);
  const bimg = bctx.createImageData(w, h);

  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const ivory = hex(COLORS.ivory);
  const orange = hex(COLORS.orangeCss);
  const navy = hex(COLORS.navy);
  // gomos por face: [externo, central, externo]
  const faces = [
    [ivory, orange, ivory], // +x
    [ivory, orange, ivory], // -x
    [navy, ivory, navy], // +y
    [navy, ivory, navy], // -y
    [ivory, navy, ivory], // +z
    [ivory, navy, ivory], // -z
  ];

  for (let py = 0; py < h; py++) {
    const lat = (0.5 - (py + 0.5) / h) * Math.PI;
    const cl = Math.cos(lat);
    const sy = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const lon = ((px + 0.5) / w - 0.5) * 2 * Math.PI;
      const d = [cl * Math.sin(lon), sy, cl * Math.cos(lon)];
      const a = d.map(Math.abs);
      let axis = 0;
      if (a[1] > a[axis]) axis = 1;
      if (a[2] > a[axis]) axis = 2;
      const sorted = [...a].sort((x, y) => y - x);
      const faceEdge = (sorted[0] - sorted[1]) / sorted[0];
      // coordenada ao longo da qual os gomos são cortados (gira a cada eixo)
      const across = [d[1], d[2], d[0]][axis] / a[axis];
      const stripPos = (across + 1) * 1.5; // 0..3
      const strip = Math.min(2, Math.max(0, Math.floor(stripPos)));
      const stripEdge = Math.min(Math.abs(stripPos - 1), Math.abs(stripPos - 2)) / 1.5;
      const faceIndex = axis * 2 + (d[axis] < 0 ? 1 : 0);
      const base = faces[faceIndex][strip];

      const seam = Math.min(faceEdge * 2.2, stripEdge * 3.2);
      const groove = smoothstep(0.0, 0.035, seam);
      const grain = 0.94 + 0.06 * hash(px * 7 + py * 13331);
      const shade = (0.55 + 0.45 * groove) * grain;

      const i = (py * w + px) * 4;
      cimg.data[i] = base[0] * shade;
      cimg.data[i + 1] = base[1] * shade;
      cimg.data[i + 2] = base[2] * shade;
      cimg.data[i + 3] = 255;
      const b = 255 * (0.25 + 0.75 * groove) * (0.97 + 0.03 * grain);
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = b;
      bimg.data[i + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);

  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bumpMap = new THREE.CanvasTexture(bump);
  return { map, bumpMap };
}

// Faixas laranja/branco das antenas da rede.
export function createStripeTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#e9edf2' : COLORS.orangeCss;
    ctx.fillRect(0, i * 8, 4, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

// Sprite radial suave: sombra de contato e brilhos.
export function createRadialTexture(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
