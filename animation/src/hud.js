import { W, H } from './config.js';
import { clamp } from './math.js';

// Camada vetorial (SVG) por cima do WebGL: tipografia nítida, marcadores de câmera,
// telemetria do ataque e os símbolos de código do SVG original.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export class Hud {
  constructor(svg) {
    this.svg = svg;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const defs = el('defs', {}, svg);
    const f = el('filter', { id: 'glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: '2.2', result: 'b' }, f);
    const m = el('feMerge', {}, f);
    el('feMergeNode', { in: 'b' }, m);
    el('feMergeNode', { in: 'SourceGraphic' }, m);

    const mono = "'JetBrains Mono','DejaVu Sans Mono',ui-monospace,monospace";
    // marcas de enquadramento
    this.frame = el('g', { stroke: '#8b949e', 'stroke-width': 1, fill: 'none' }, svg);
    const c = 14;
    const p = 12;
    [
      `M${p} ${p + c}V${p}H${p + c}`,
      `M${W - p - c} ${p}H${W - p}V${p + c}`,
      `M${p} ${H - p - c}V${H - p}H${p + c}`,
      `M${W - p - c} ${H - p}H${W - p}V${H - p - c}`,
    ].forEach((d) => el('path', { d }, this.frame));
    this.label = el('text', { x: p + 8, y: p + 14, fill: '#8b949e', 'font-family': mono, 'font-size': 9.5, 'letter-spacing': 1.6 }, svg);
    this.label.textContent = 'GXJOSUE7 · VOLLEY.JS';

    // telemetria do ataque
    this.tag = el('g', { filter: 'url(#glow)' }, svg);
    this.tagRing = el('circle', { r: 9, fill: 'none', stroke: '#79c0ff', 'stroke-width': 1.2 }, this.tag);
    this.tagLine = el('path', { fill: 'none', stroke: '#79c0ff', 'stroke-width': 1 }, this.tag);
    this.tagText = el('text', { fill: '#cfe6ff', 'font-family': mono, 'font-size': 10.5, 'letter-spacing': 1 }, this.tag);
    this.tagSub = el('text', { fill: '#79c0ff', 'font-family': mono, 'font-size': 9, 'letter-spacing': 1 }, this.tag);

    // marcador do ponto
    this.ret = el('g', { filter: 'url(#glow)' }, svg);
    this.retRing = el('ellipse', { fill: 'none', stroke: '#f0883e', 'stroke-width': 1.3 }, this.ret);
    this.retTicks = el('path', { stroke: '#f0883e', 'stroke-width': 1.2 }, this.ret);
    this.retText = el('text', { fill: '#ffb27a', 'font-family': mono, 'font-size': 10, 'letter-spacing': 1 }, this.ret);

    // símbolos de código (identidade do SVG original)
    this.code = [
      ['{ }', '#7ee787', 21],
      ['</>', '#58a6ff', 19],
      ['( )', '#f0883e', 17],
    ].map(([txt, fill, size]) => {
      const n = el('text', { fill, 'font-family': mono, 'font-size': size, 'font-weight': 700, filter: 'url(#glow)' }, svg);
      n.textContent = txt;
      return n;
    });
  }

  update({ level, tag, reticle, code, contactPx, landPx, speed, landX, shake }) {
    const sx = shake.x;
    const sy = shake.y;
    this.frame.setAttribute('opacity', (0.15 + 0.35 * level).toFixed(3));
    this.label.setAttribute('opacity', (0.15 + 0.5 * level).toFixed(3));

    this.tag.setAttribute('opacity', tag.toFixed(3));
    if (tag > 0.001) {
      const x = contactPx.x + sx;
      const y = contactPx.y + sy;
      const grow = clamp(tag * 1.4);
      this.tagRing.setAttribute('cx', x);
      this.tagRing.setAttribute('cy', y);
      this.tagRing.setAttribute('r', 6 + 6 * grow);
      const lx = x - 26 - 30 * grow;
      const ly = y - 20;
      this.tagLine.setAttribute('d', `M${x - 9} ${y - 5}L${x - 22} ${ly}H${lx}`);
      this.tagText.setAttribute('x', lx);
      this.tagText.setAttribute('y', ly - 5);
      this.tagText.setAttribute('text-anchor', 'start');
      this.tagText.textContent = `SPIKE ${Math.round(speed * 3.6)} km/h`;
      this.tagSub.setAttribute('x', lx);
      this.tagSub.setAttribute('y', ly + 11);
      this.tagSub.textContent = 'ball.hit()';
    }

    this.ret.setAttribute('opacity', reticle.toFixed(3));
    if (reticle > 0.001) {
      const x = landPx.x + sx;
      const y = landPx.y + sy;
      const r = 10 + 8 * (1 - reticle);
      this.retRing.setAttribute('cx', x);
      this.retRing.setAttribute('cy', y);
      this.retRing.setAttribute('rx', r * 1.8);
      this.retRing.setAttribute('ry', r * 0.45);
      this.retTicks.setAttribute('d', `M${x - r * 1.8 - 7} ${y}h6M${x + r * 1.8 + 1} ${y}h6M${x} ${y - r * 0.45 - 8}v6`);
      this.retText.setAttribute('x', x + 26);
      this.retText.setAttribute('y', y - 18);
      this.retText.textContent = `IN · x=${landX.toFixed(2)}m`;
    }

    const pos = [
      [W * 0.86, H * 0.36],
      [W * 0.915, H * 0.52],
      [W * 0.855, H * 0.66],
    ];
    this.code.forEach((n, i) => {
      const k = clamp(code * 1.6 - i * 0.3);
      const e = 1 - Math.pow(1 - k, 3);
      n.setAttribute('x', pos[i][0]);
      n.setAttribute('y', pos[i][1] + 10 * (1 - e));
      n.setAttribute('opacity', (e * Math.min(1, code * 3)).toFixed(3));
    });
  }
}
