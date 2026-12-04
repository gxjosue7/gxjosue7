import * as THREE from 'three';
import { COLORS } from './config.js';

// Esqueleto 2D (plano x/y) com profundidade por lado: o braço/perna direitos ficam
// mais perto da câmera. O personagem olha para +x.
export const BONES = {
  torso: 0.53,
  neck: 0.07,
  headR: 0.115,
  upper: 0.32,
  fore: 0.3,
  thigh: 0.45,
  shin: 0.44,
  foot: 0.12,
};
const Z_ARM = 0.12;
const Z_LEG = 0.08;
const DEG = Math.PI / 180;

// Ângulos em graus. Membros: 0 = apontando para baixo, 90 = para frente, 180 = para cima.
// rEl/lEl dobram o antebraço para frente; rKnee/lKnee dobram a canela para trás.
export const POSES = {
  idle: { lean: 4, head: 0, rSh: 14, rEl: 32, lSh: -8, lEl: 14, rHip: 7, rKnee: 9, lHip: -9, lKnee: 7 },
  ready: { lean: 9, head: -4, rSh: 48, rEl: 74, lSh: 44, lEl: 80, rHip: 9, rKnee: 18, lHip: -10, lKnee: 16 },
  toss: { lean: 4, head: -22, rSh: 150, rEl: 12, lSh: 138, lEl: 18, rHip: 4, rKnee: 6, lHip: -7, lKnee: 6 },
  load: { lean: 34, head: -24, rSh: -62, rEl: 12, lSh: -55, lEl: 12, rHip: 78, rKnee: 104, lHip: 62, lKnee: 98 },
  push: { lean: 10, head: -18, rSh: 125, rEl: 12, lSh: 118, lEl: 12, rHip: 8, rKnee: 4, lHip: -2, lKnee: 6 },
  cock: { lean: -10, head: -20, rSh: 205, rEl: 105, lSh: 162, lEl: 4, rHip: 42, rKnee: 92, lHip: 22, lKnee: 82 },
  contact: { lean: 12, head: -8, rSh: 150, rEl: 14, lSh: 58, lEl: 32, rHip: 16, rKnee: 34, lHip: -10, lKnee: 42 },
  follow: { lean: 26, head: 0, rSh: 38, rEl: 28, lSh: 22, lEl: 40, rHip: 32, rKnee: 52, lHip: 10, lKnee: 46 },
  touch: { lean: 16, head: 0, rSh: 30, rEl: 30, lSh: 38, lEl: 30, rHip: 24, rKnee: 22, lHip: 4, lKnee: 18 },
  land: { lean: 30, head: -6, rSh: 30, rEl: 42, lSh: 24, lEl: 46, rHip: 62, rKnee: 88, lHip: 46, lKnee: 82 },
  stand: { lean: 6, head: -6, rSh: 10, rEl: 22, lSh: -6, lEl: 18, rHip: 5, rKnee: 8, lHip: -6, lKnee: 6 },
  stepA: { lean: 9, head: -6, rSh: 18, rEl: 26, lSh: -16, lEl: 20, rHip: -24, rKnee: 22, lHip: 20, lKnee: 16 },
  receive: { lean: 14, head: -12, rSh: 72, rEl: 58, lSh: 66, lEl: 60, rHip: 18, rKnee: 30, lHip: -4, lKnee: 26 },
  catch: { lean: 18, head: -4, rSh: 54, rEl: 82, lSh: 50, lEl: 86, rHip: 22, rKnee: 38, lHip: -2, lKnee: 32 },
};

const down = (a) => [Math.sin(a), -Math.cos(a)];
const up = (a) => [Math.sin(a), Math.cos(a)];

// Cinemática direta. Retorna as juntas em coordenadas de mundo.
export function solveSkeleton(pose, rootX, jumpY, air, breath = 0) {
  const r = (k) => pose[k] * DEG;
  const lean = r('lean') + breath * 0.02;

  const legs = (hip, knee) => {
    const t = down(hip);
    const s = down(hip - knee);
    const f = down(hip - knee + 92 * DEG);
    const k = [t[0] * BONES.thigh, t[1] * BONES.thigh];
    const a = [k[0] + s[0] * BONES.shin, k[1] + s[1] * BONES.shin];
    const toe = [a[0] + f[0] * BONES.foot, a[1] + f[1] * BONES.foot];
    return { k, a, toe };
  };
  const R = legs(r('rHip'), r('rKnee'));
  const L = legs(r('lHip'), r('lKnee'));
  // apoia o pé mais baixo no chão; no ar, usa a altura de pernas estendidas + salto
  const lowest = Math.min(R.a[1], R.toe[1], L.a[1], L.toe[1]);
  const grounded = -lowest + 0.03;
  const pelvisY = grounded * (1 - air) + 0.93 * air + jumpY;

  const P = [rootX, pelvisY];
  const tor = up(lean);
  const chest = [P[0] + tor[0] * BONES.torso, P[1] + tor[1] * BONES.torso + breath * 0.008];
  const headDir = up(lean + r('head'));
  const head = [
    chest[0] + headDir[0] * (BONES.neck + BONES.headR),
    chest[1] + headDir[1] * (BONES.neck + BONES.headR),
  ];
  const sh = [chest[0] - tor[0] * 0.05, chest[1] - tor[1] * 0.05];

  const arm = (s, e) => {
    const u = down(s);
    const f = down(s + e);
    const el = [sh[0] + u[0] * BONES.upper, sh[1] + u[1] * BONES.upper];
    const ha = [el[0] + f[0] * BONES.fore, el[1] + f[1] * BONES.fore];
    return { el, ha, dir: f };
  };
  const rA = arm(r('rSh') + breath * 0.03, r('rEl'));
  const lA = arm(r('lSh') - breath * 0.03, r('lEl'));

  const v = (p, z) => new THREE.Vector3(p[0], p[1], z);
  const off = (p) => [P[0] + p[0], P[1] + p[1]];
  return {
    pelvis: v(P, 0),
    chest: v(chest, 0),
    head: v(head, 0),
    rSh: v(sh, Z_ARM),
    rEl: v(rA.el, Z_ARM),
    rHand: v(rA.ha, Z_ARM),
    rDir: rA.dir,
    lSh: v(sh, -Z_ARM),
    lEl: v(lA.el, -Z_ARM),
    lHand: v(lA.ha, -Z_ARM),
    lDir: lA.dir,
    rHip: v(P, Z_LEG),
    rKnee: v(off(R.k), Z_LEG),
    rAnkle: v(off(R.a), Z_LEG),
    rToe: v(off(R.toe), Z_LEG),
    lHip: v(P, -Z_LEG),
    lKnee: v(off(L.k), -Z_LEG),
    lAnkle: v(off(L.a), -Z_LEG),
    lToe: v(off(L.toe), -Z_LEG),
  };
}

// Ordem de ignição: dos pés à cabeça, como tubos de neon acendendo em sequência.
const SEGMENTS = [
  ['lAnkle', 'lToe', 0.0, 0.5],
  ['lKnee', 'lAnkle', 0.05, 0.5],
  ['lHip', 'lKnee', 0.12, 0.5],
  ['rAnkle', 'rToe', 0.02, 1],
  ['rKnee', 'rAnkle', 0.08, 1],
  ['rHip', 'rKnee', 0.15, 1],
  ['lHip', 'rHip', 0.22, 0.8],
  ['pelvis', 'chest', 0.3, 0.95],
  ['lSh', 'rSh', 0.38, 0.8],
  ['lSh', 'lEl', 0.44, 0.5],
  ['lEl', 'lHand', 0.5, 0.5],
  ['rSh', 'rEl', 0.46, 1],
  ['rEl', 'rHand', 0.54, 1],
];
const JOINTS = [
  ['lToe', 0.0, 0.5], ['lAnkle', 0.03, 0.5], ['lKnee', 0.1, 0.5], ['rToe', 0.02, 1], ['rAnkle', 0.06, 1],
  ['rKnee', 0.13, 1], ['lHip', 0.2, 0.5], ['rHip', 0.2, 1], ['pelvis', 0.25, 0.95], ['chest', 0.34, 0.95],
  ['lSh', 0.4, 0.5], ['rSh', 0.4, 1], ['lEl', 0.48, 0.5], ['rEl', 0.5, 1], ['lHand', 0.55, 0.5], ['rHand', 0.58, 1],
];

export class NeonFigure {
  constructor() {
    this.group = new THREE.Group();
    this.base = new THREE.Color().setRGB(...COLORS.neon);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    const sph = new THREE.SphereGeometry(1, 12, 8);
    const mk = () => new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.segs = SEGMENTS.map(([a, b, order, depth]) => {
      const m = new THREE.Mesh(cyl, mk());
      m.castShadow = true;
      this.group.add(m);
      return { m, a, b, order, depth, r: depth < 1 ? 0.024 : 0.03 };
    });
    this.joints = JOINTS.map(([k, order, depth]) => {
      const m = new THREE.Mesh(sph, mk());
      m.castShadow = true;
      this.group.add(m);
      return { m, k, order, depth, r: depth < 1 ? 0.026 : 0.032 };
    });
    // Cabeça: anel neon (herança do círculo do SVG original) com núcleo escuro
    this.head = new THREE.Mesh(new THREE.TorusGeometry(BONES.headR, 0.024, 10, 48), mk());
    this.head.castShadow = true;
    this.headFill = new THREE.Mesh(
      new THREE.CircleGeometry(BONES.headR - 0.012, 40),
      new THREE.MeshBasicMaterial({ color: 0x0b1626 })
    );
    this.headFill.position.z = -0.004;
    this.head.add(this.headFill);
    this.group.add(this.head);
    this.tmp = new THREE.Vector3();
    this.yAxis = new THREE.Vector3(0, 1, 0);
  }

  // level(order) devolve a intensidade de cada tubo (0..~1)
  update(j, level) {
    const setColor = (mat, l, depth) => {
      const k = l * (0.4 + 0.6 * depth) * 1.6;
      mat.color.copy(this.base).multiplyScalar(k);
    };
    for (const s of this.segs) {
      const a = j[s.a];
      const b = j[s.b];
      const d = this.tmp.subVectors(b, a);
      const len = d.length();
      s.m.position.addVectors(a, b).multiplyScalar(0.5);
      s.m.quaternion.setFromUnitVectors(this.yAxis, d.divideScalar(len || 1));
      s.m.scale.set(s.r, len, s.r);
      setColor(s.m.material, level(s.order), s.depth);
    }
    for (const q of this.joints) {
      q.m.position.copy(j[q.k]);
      q.m.scale.setScalar(q.r);
      setColor(q.m.material, level(q.order), q.depth);
    }
    this.head.position.copy(j.head);
    setColor(this.head.material, level(0.62), 1);
  }
}
