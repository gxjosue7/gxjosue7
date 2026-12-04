import { gsap } from 'gsap';
import * as THREE from 'three';
import { POSES, solveSkeleton } from './character.js';
import { BALL_R, DURATION, G, NET_TOP } from './config.js';

// Marcos da sequência (segundos). Os demais tempos (rede, pouso) saem da física.
export const T = {
  ignite: 0.45,
  ready: 1.15,
  toss: 1.95,
  takeoff: 2.32,
  contact: 2.68,
  touchdown: 3.02,
  returnLaunch: 4.72,
  catch: 6.0,
  dimDown: 6.3,
};

const AIR_TIME = T.touchdown - T.takeoff;
const V_JUMP = (G * AIR_TIME) / 2;

export function jumpY(t) {
  const tau = t - T.takeoff;
  if (tau <= 0 || tau >= AIR_TIME) return 0;
  return V_JUMP * tau - 0.5 * G * tau * tau;
}

export function createState() {
  return {
    pose: { ...POSES.idle },
    rootX: -3.12,
    air: 0,
    hold: 0, // 0 = bola na mão direita, 1 = entre as duas mãos
    scene: { cam: 0, level: 0, sweep: -10, ignite: 0, tape: 0, drift: 0 },
    fx: { contactFlash: 0, netFlash: 0, landFlash: 0, tag: 0, reticle: 0, code: 0 },
  };
}

// Timeline principal. Fica pausada: o tempo é sempre definido por seek, tanto no
// preview em tempo real quanto no export quadro a quadro.
export function buildTimeline(state) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' } });
  const S = state.scene;
  const pose = (name, at, duration, ease = 'power2.inOut') => tl.to(state.pose, { ...POSES[name], duration, ease }, at);

  // 1. Entrada cinematográfica: câmera aproxima, varredura de luz pelo piso
  tl.to(S, { cam: 1, duration: 1.45, ease: 'power3.inOut' }, 0);
  tl.to(S, { level: 1, duration: 1.0, ease: 'power2.inOut' }, 0.1);
  tl.to(S, { sweep: 10, duration: 1.15, ease: 'power1.inOut' }, 0.1);
  tl.to(S, { tape: 1, duration: 0.4, ease: 'expo.out' }, 0.66);
  // 2. Personagem acende (o tremulado de neon é calculado a partir de `ignite`)
  tl.to(S, { ignite: 1, duration: 0.75, ease: 'none' }, T.ignite);

  // 3. Preparação: passo à frente, bola nas duas mãos, lançamento
  tl.to(state, { rootX: -2.98, duration: 0.8 }, T.ready);
  tl.to(state, { hold: 1, duration: 0.35 }, T.ready);
  pose('ready', T.ready, 0.45);
  pose('toss', 1.68, T.toss - 1.68, 'power2.out');

  // 4. Movimento: carga, impulsão, armada do braço, golpe, finalização
  pose('load', T.toss + 0.02, 0.25);
  pose('push', 2.22, T.takeoff - 2.22, 'power2.in');
  tl.to(state, { air: 1, duration: 0.04, ease: 'none' }, T.takeoff - 0.02);
  tl.to(state, { rootX: -2.7, duration: AIR_TIME, ease: 'none' }, T.takeoff);
  pose('cock', T.takeoff, 0.22, 'power2.out');
  pose('contact', T.takeoff + 0.22, T.contact - T.takeoff - 0.22, 'power3.in');
  pose('follow', T.contact, 0.24, 'power2.out');
  pose('touch', T.contact + 0.24, T.touchdown - T.contact - 0.24, 'sine.inOut');
  tl.to(state, { air: 0, duration: 0.04, ease: 'none' }, T.touchdown - 0.02);
  pose('land', T.touchdown, 0.14, 'power2.out');
  pose('stand', 3.28, 0.5);
  tl.to(S, { drift: 1, duration: 0.9, ease: 'sine.inOut' }, 2.6);

  // recua para a posição inicial
  pose('stepA', 3.9, 0.28, 'sine.inOut');
  tl.to(state, { rootX: -3.0, duration: 0.6, ease: 'sine.inOut' }, 3.9);
  pose('stand', 4.18, 0.3, 'sine.inOut');
  tl.to(S, { drift: 0, duration: 1.2, ease: 'sine.inOut' }, 4.6);

  // 8. Retorno: recebe a bola devolvida e volta ao estado inicial
  pose('receive', 5.15, 0.6);
  pose('catch', T.catch - 0.05, 0.22, 'power2.out');
  pose('idle', T.dimDown, 0.75);
  tl.to(state, { hold: 0, duration: 0.6 }, T.dimDown + 0.05);
  tl.to(state, { rootX: -3.12, duration: 0.75 }, T.dimDown);
  tl.to(S, { cam: 0, duration: 1.1, ease: 'power2.inOut' }, DURATION - 1.1);
  tl.to(S, { level: 0, ignite: 0, tape: 0, duration: 0.8, ease: 'power2.inOut' }, T.dimDown + 0.05);
  tl.set(S, { sweep: -10 }, DURATION - 0.05);
  tl.set({}, {}, DURATION);

  // inicializa todos os tweens em ordem cronológica
  tl.progress(1, true);
  tl.progress(0, true);
  return tl;
}

// --- Bola --------------------------------------------------------------------
const breath = (t) => Math.sin((2 * Math.PI * 3 * t) / DURATION);

export function skeletonAt(tl, state, t) {
  tl.time(t, true);
  return solveSkeleton(state.pose, state.rootX, jumpY(t), state.air, breath(t));
}

// posição da bola presa às mãos (mistura entre mão direita e as duas mãos)
export function heldBall(j, hold) {
  const right = j.rHand.clone().add(new THREE.Vector3(j.rDir[0] * 0.06 + 0.07, j.rDir[1] * 0.06 + 0.02, 0.1));
  const both = j.rHand.clone().add(j.lHand).multiplyScalar(0.5).add(new THREE.Vector3(BALL_R * 0.85, 0.03, 0));
  return right.lerp(both, hold);
}

// Segmento balístico: p(t) = p0 + v (t - t0) + ½ g (t - t0)²
const seg = (t0, t1, p0, v, spin) => ({ t0, t1, p0: p0.clone(), v: v.clone(), spin });
const at = (s, t) => {
  const d = t - s.t0;
  return new THREE.Vector3(s.p0.x + s.v.x * d, s.p0.y + s.v.y * d - 0.5 * G * d * d, s.p0.z + s.v.z * d);
};
const velAt = (s, t) => new THREE.Vector3(s.v.x, s.v.y - G * (t - s.t0), s.v.z);
const solveV = (p0, p1, dt) =>
  new THREE.Vector3((p1.x - p0.x) / dt, (p1.y - p0.y + 0.5 * G * dt * dt) / dt, (p1.z - p0.z) / dt);

export function buildBallPath(tl, state) {
  // 1) pontos de contato tirados do próprio esqueleto animado
  const jToss = skeletonAt(tl, state, T.toss);
  const pToss = heldBall(jToss, state.hold);
  const jHit = skeletonAt(tl, state, T.contact);
  const pHit = jHit.rHand.clone().add(new THREE.Vector3(jHit.rDir[0] * BALL_R * 1.05, jHit.rDir[1] * BALL_R * 1.05, 0.0));
  const jCatch = skeletonAt(tl, state, T.catch);
  const pCatch = heldBall(jCatch, state.hold);
  tl.time(0, true);

  const segs = [];
  // lançamento (toss) com leve backspin
  segs.push(seg(T.toss, T.contact, pToss, solveV(pToss, pHit, T.contact - T.toss), -4));

  // ataque: cruza a fita da rede raspando
  const vx = 15.5;
  const yNet = NET_TOP + 0.02 + BALL_R * 0.92;
  const t1 = (0 - pHit.x) / vx;
  const vy = (yNet - pHit.y + 0.5 * G * t1 * t1) / t1;
  const spike = seg(T.contact, T.contact + t1, pHit, new THREE.Vector3(vx, vy, -0.05), -95);
  segs.push(spike);
  const tNet = spike.t1;

  // toque na fita: perde velocidade horizontal e "salta" (net cord)
  const pNet = at(spike, tNet);
  let v = new THREE.Vector3(vx * 0.3, 1.5, -0.05);
  let p = pNet;
  let t0 = tNet;
  const bounces = [];
  let spin = -38;
  for (let i = 0; i < 4; i++) {
    // instante em que y = BALL_R
    const a = 0.5 * G;
    const b = -v.y;
    const c = BALL_R - p.y;
    const dt = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
    const s = seg(t0, t0 + dt, p, v, spin);
    segs.push(s);
    const pl = at(s, s.t1);
    bounces.push({ t: s.t1, p: pl, vy: -(v.y - G * dt) });
    v = new THREE.Vector3(v.x * 0.86, (G * dt - v.y) * 0.58, v.z);
    p = pl;
    t0 = s.t1;
    spin = -v.x / BALL_R;
    if (t0 > T.returnLaunch) break;
  }
  segs[segs.length - 1].t1 = Math.max(segs[segs.length - 1].t1, T.returnLaunch);

  // devolução vinda de fora do quadro, por cima da rede, até as mãos
  const pRet = new THREE.Vector3(9.6, 1.9, -0.25);
  segs.push(seg(T.returnLaunch, T.catch, pRet, solveV(pRet, pCatch, T.catch - T.returnLaunch), 9));

  // orientação acumulada por segmento (eixo z = giro no plano da tela)
  let angle = 0;
  for (const s of segs) {
    s.a0 = angle;
    angle += s.spin * (s.t1 - s.t0);
  }
  const catchAngle = angle;

  const flight = (t) => {
    for (let i = segs.length - 1; i >= 0; i--) {
      if (t >= segs[i].t0) return segs[i];
    }
    return null;
  };

  return {
    segs,
    contactSpeed: velAt(spike, T.contact).length(),
    tNet,
    pNet,
    landT: bounces[0].t,
    pLand: bounces[0].p,
    bounces,
    pHit,
    inFlight: (t) => t >= T.toss && t < T.catch,
    position(t) {
      const s = flight(t);
      return s ? at(s, Math.min(t, s.t1)) : null;
    },
    velocity(t) {
      const s = flight(t);
      return s ? velAt(s, Math.min(t, s.t1)) : new THREE.Vector3();
    },
    // ângulo de giro; depois da recepção o jogador gira a bola de volta à posição
    // inicial nas mãos, fechando o loop sem salto de rotação
    angle(t) {
      if (t < T.toss) return 0;
      if (t >= T.catch) {
        const k = Math.min(1, (t - T.catch) / 0.95);
        const target = Math.round(catchAngle / (2 * Math.PI)) * 2 * Math.PI;
        const e = k * k * (3 - 2 * k);
        return catchAngle + (target - catchAngle) * e;
      }
      const s = flight(t);
      return s.a0 + s.spin * (Math.min(t, s.t1) - s.t0);
    },
  };
}
