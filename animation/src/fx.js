import * as THREE from 'three';
import { DURATION } from './config.js';
import { rng, hash, clamp } from './math.js';

// Partículas sem estado: cada partícula é função de (evento, índice, tempo).
// Nada acumula entre quadros, então qualquer quadro pode ser renderizado isoladamente.
export class Particles {
  constructor(scene, capacity, pxScale) {
    this.cap = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: pxScale } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.0, aSize * uScale / -mv.z); vC = aColor; }`,
      fragmentShader: /* glsl */ `
        varying vec4 vC;
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = exp(-d * d * 4.0) * (1.0 - smoothstep(0.85, 1.0, d));
          gl_FragColor = vec4(vC.rgb * vC.a * a, 1.0); }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.events = [];
  }

  // kind: 'spark' | 'dust' — parâmetros de cada explosão
  addBurst(o) {
    this.events.push(o);
  }

  update(t, ambient, dustLevel) {
    let n = 0;
    const put = (x, y, z, r, g, b, a, s) => {
      if (n >= this.cap || a <= 0.002) return;
      this.pos.set([x, y, z], n * 3);
      this.col.set([r, g, b, a], n * 4);
      this.size[n] = s;
      n++;
    };

    // Poeira ambiente: frequências inteiras sobre DURATION -> loop perfeito.
    const TAU = (2 * Math.PI) / DURATION;
    for (let i = 0; i < ambient.count; i++) {
      const R = rng(1000 + i);
      const bx = -7 + R() * 14;
      const by = 0.2 + R() * 3.8;
      const bz = -6 + R() * 5.5;
      const k1 = 1 + Math.floor(R() * 2);
      const k2 = 1 + Math.floor(R() * 3);
      const ph = R() * 6.283;
      const x = bx + 0.35 * Math.sin(TAU * k1 * t + ph);
      const y = by + 0.25 * Math.sin(TAU * k2 * t + ph * 1.7);
      const z = bz + 0.2 * Math.cos(TAU * k1 * t + ph);
      const tw = 0.5 + 0.5 * Math.sin(TAU * (k2 + 1) * t + ph * 3.1);
      const warm = R() < 0.18;
      const a = dustLevel * (0.12 + 0.3 * tw) * ambient.alpha;
      if (warm) put(x, y, z, 1.0, 0.6, 0.3, a, 0.03 + R() * 0.02);
      else put(x, y, z, 0.55, 0.75, 1.0, a, 0.025 + R() * 0.025);
    }

    for (const e of this.events) {
      const tau = t - e.t0;
      if (tau < 0 || tau > e.maxLife) continue;
      for (let i = 0; i < e.count; i++) {
        const R = rng(e.seed * 977 + i);
        const life = e.life[0] + R() * (e.life[1] - e.life[0]);
        if (tau > life) continue;
        const ang = e.dir + (R() - 0.5) * e.spread;
        const sp = e.speed[0] + R() * (e.speed[1] - e.speed[0]);
        const vz = (R() - 0.5) * e.zSpread;
        const vx = Math.cos(ang) * sp;
        const vy = Math.sin(ang) * sp;
        // arrasto exponencial + gravidade
        const k = e.drag;
        const f = (1 - Math.exp(-k * tau)) / k;
        let x = e.p.x + vx * f;
        let y = e.p.y + vy * f - 0.5 * e.gravity * tau * tau;
        const z = e.p.z + vz * f;
        if (y < 0.01) y = 0.01 + Math.abs(y) * 0.15;
        const life01 = tau / life;
        const a = Math.pow(1 - life01, 1.6) * e.alpha * (0.6 + 0.4 * R());
        const c = R() < e.mix ? e.c2 : e.c1;
        const s = (e.size[0] + R() * (e.size[1] - e.size[0])) * (1 - 0.5 * life01);
        put(x, y, z, c[0], c[1], c[2], a, s);
        // rastro curto: um segundo ponto atrás na direção da velocidade
        if (e.streak) {
          const tb = Math.max(0, tau - 0.018);
          const fb = (1 - Math.exp(-k * tb)) / k;
          put(e.p.x + vx * fb, e.p.y + vy * fb - 0.5 * e.gravity * tb * tb, e.p.z + vz * fb, c[0], c[1], c[2], a * 0.5, s * 0.7);
        }
      }
    }
    for (let i = n; i < this.cap; i++) this.col[i * 4 + 3] = 0;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

// Faixa de triângulos entre pares de pontos (a_k, b_k) com alfa por par.
// Usada para o rastro da bola e para o "smear" do braço durante o ataque.
export class Strip {
  constructor(scene, maxPairs, color, { additive = true } = {}) {
    this.max = maxPairs;
    this.pos = new Float32Array(maxPairs * 2 * 3);
    this.alpha = new Float32Array(maxPairs * 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const index = [];
    for (let k = 0; k < maxPairs - 1; k++) {
      const a = k * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uColor: { value: new THREE.Color(...color) } },
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor * vA, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  set(pairs) {
    const n = Math.min(pairs.length, this.max);
    for (let k = 0; k < this.max; k++) {
      const p = pairs[Math.min(k, n - 1)];
      if (!p || n < 2) {
        this.alpha[k * 2] = this.alpha[k * 2 + 1] = 0;
        continue;
      }
      this.pos.set([p.a.x, p.a.y, p.a.z, p.b.x, p.b.y, p.b.z], k * 6);
      const al = k < n ? p.alpha : 0;
      this.alpha[k * 2] = al * (p.aw ?? 1);
      this.alpha[k * 2 + 1] = al;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

// Anel de choque (contato) e ondulação no piso (pouso da bola).
export class Ring {
  constructor(scene, color, { flat = false } = {}) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(...color) }, uA: { value: 0 }, uW: { value: 0.1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uA, uW; varying vec2 vUv;
        void main(){ float r = length(vUv - 0.5) * 2.0; float d = abs(r - (1.0 - uW));
          float a = exp(-d * d / (uW * uW * 0.25)) * step(r, 1.0); gl_FragColor = vec4(uColor * a * uA, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    if (flat) this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(p, radius, alpha, width = 0.12) {
    this.mesh.visible = alpha > 0.002;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(p);
    this.mesh.scale.setScalar(radius);
    this.mat.uniforms.uA.value = alpha;
    this.mat.uniforms.uW.value = clamp(width, 0.02, 0.9);
  }
}

export { hash };
