import * as THREE from 'three';
import { gsap } from 'gsap';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { W, H, FPS, DURATION, BALL_R, NET_TOP, COLORS } from './config.js';
import { clamp, lerp, smoothstep, damped, hash } from './math.js';
import { createVolleyballTextures, createRadialTexture } from './textures.js';
import { NeonFigure } from './character.js';
import { createFloor, createNet, createAtmosphere } from './court.js';
import { Particles, Strip, Ring } from './fx.js';
import { T, createState, buildTimeline, buildBallPath, skeletonAt, heldBall, jumpY } from './choreography.js';
import { Hud } from './hud.js';

const params = new URLSearchParams(location.search);
const RENDER_MODE = params.has('render');
if (RENDER_MODE) document.body.classList.add('render');
const dpr = RENDER_MODE ? window.devicePixelRatio : Math.min(2, window.devicePixelRatio);

// --- Renderer / cena -----------------------------------------------------------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(dpr);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.bg);
scene.fog = new THREE.Fog(COLORS.bg, 13, 34);

const FOV = 22;
const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 80);
// câmera orbitando levemente à esquerda: a rede deixa de ser vista de perfil
const camPose = (target, d, yaw, pitch) => ({
  t: target,
  p: target.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d)),
});
const CAM_A = camPose(new THREE.Vector3(0.3, 1.45, 0), 17.5, -0.2, 0.1);
const CAM_B = camPose(new THREE.Vector3(0.25, 1.68, 0), 11.2, -0.3, 0.035);
const DRIFT = new THREE.Vector3(0.5, 0.02, 0);

const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// --- Luzes ---------------------------------------------------------------------------
const hemi = new THREE.HemisphereLight(0x22324d, 0x06080c, 0.0);
scene.add(hemi);
const key = new THREE.SpotLight(0xd8e4ff, 0, 30, 0.42, 0.9, 1.2);
key.position.set(-5.5, 9.5, 6.5);
key.target.position.set(-1.2, 0.8, 0);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.radius = 5;
key.shadow.bias = -0.0004;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x5a96ff, 0);
rim.position.set(3, 5, -7);
scene.add(rim);
const neonLight = new THREE.PointLight(0x3d8bff, 0, 7, 1.5);
scene.add(neonLight);
const tapeLight = new THREE.PointLight(0xf08a3e, 0, 5, 1.6);
tapeLight.position.set(0.05, NET_TOP + 0.1, 0.2);
scene.add(tapeLight);
const hitLight = new THREE.PointLight(0xbfd8ff, 0, 6, 1.8);
scene.add(hitLight);
const landLight = new THREE.PointLight(0xff8a3d, 0, 6, 1.8);
scene.add(landLight);

// --- Objetos -------------------------------------------------------------------------
const floor = createFloor(scene, dpr);
const net = createNet(scene, envMap);
const atmos = createAtmosphere(scene);

const figure = new NeonFigure();
scene.add(figure.group);

const { map, bumpMap } = createVolleyballTextures(1024);
const ballMat = new THREE.MeshPhysicalMaterial({
  map,
  bumpMap,
  bumpScale: 2.2,
  roughness: 0.5,
  clearcoat: 0.45,
  clearcoatRoughness: 0.32,
  sheen: 0.35,
  sheenRoughness: 0.6,
  sheenColor: new THREE.Color(0x8fb0ff),
  envMap,
  envMapIntensity: 0.14,
});
const ballGeo = new THREE.SphereGeometry(BALL_R, 64, 40);
const ball = new THREE.Mesh(ballGeo, ballMat);
ball.castShadow = true;
scene.add(ball);
const SPIN_AXIS = new THREE.Vector3(0.22, 0.35, 1).normalize();

// cópias translúcidas para o motion blur
const ghosts = [0.32, 0.2, 0.12, 0.06].map((o) => {
  const m = new THREE.Mesh(ballGeo, ballMat.clone());
  m.material.transparent = true;
  m.material.opacity = o;
  m.material.depthWrite = false;
  m.userData.base = o;
  scene.add(m);
  return m;
});

const blobTex = createRadialTexture([
  [0, 'rgba(0,0,0,0.9)'],
  [0.5, 'rgba(0,0,0,0.45)'],
  [1, 'rgba(0,0,0,0)'],
]);
const mkBlob = () => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 3;
  scene.add(m);
  return m;
};
const ballBlob = mkBlob();
const figBlob = mkBlob();
const glowTex = createRadialTexture([
  [0, 'rgba(255,255,255,1)'],
  [0.35, 'rgba(255,255,255,0.35)'],
  [1, 'rgba(255,255,255,0)'],
]);
const figGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: glowTex, color: 0x2f6fe0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
);
figGlow.rotation.x = -Math.PI / 2;
figGlow.renderOrder = 4;
scene.add(figGlow);

const pxScale = (H * dpr) / (2 * Math.tan((FOV * Math.PI) / 360));
const particles = new Particles(scene, 1200, pxScale);
const ballTrail = new Strip(scene, 16, [1.0, 0.68, 0.38]);
const armSmear = new Strip(scene, 12, [0.35, 0.62, 1.0]);
const shock = new Ring(scene, [0.75, 0.88, 1.0]);
const ripple = new Ring(scene, [1.0, 0.5, 0.18], { flat: true });
const ripple2 = new Ring(scene, [1.0, 0.62, 0.3], { flat: true });

// --- Coreografia ----------------------------------------------------------------------
const state = createState();
const tl = buildTimeline(state);
const path = buildBallPath(tl, state);
const fx = state.fx;
const ev = { immediateRender: false };
tl.fromTo(fx, { contactFlash: 1 }, { contactFlash: 0, duration: 0.5, ease: 'power2.out', ...ev }, T.contact);
tl.fromTo(fx, { netFlash: 1 }, { netFlash: 0, duration: 0.65, ease: 'power2.out', ...ev }, path.tNet);
tl.fromTo(fx, { landFlash: 1 }, { landFlash: 0, duration: 0.9, ease: 'power2.out', ...ev }, path.landT);
tl.to(fx, { tag: 1, duration: 0.18, ease: 'power2.out' }, T.contact + 0.03);
tl.to(fx, { tag: 0, duration: 0.35, ease: 'power2.in' }, T.contact + 1.0);
tl.to(fx, { reticle: 1, duration: 0.25, ease: 'power2.out' }, path.landT);
tl.to(fx, { reticle: 0, duration: 0.4, ease: 'power2.in' }, path.landT + 1.2);
tl.to(fx, { code: 1, duration: 0.75, ease: 'none' }, path.landT + 0.08);
tl.to(fx, { code: 0, duration: 0.5, ease: 'power1.in' }, path.landT + 1.35);
tl.progress(1, true);
tl.progress(0, true);

const vHit = path.velocity(T.contact + 0.001);
const deg = Math.atan2(vHit.y, vHit.x);
const burst = (o) =>
  particles.addBurst({
    zSpread: 2,
    drag: 3,
    gravity: 4,
    mix: 0.3,
    alpha: 1,
    streak: false,
    maxLife: o.life[1],
    ...o,
  });
burst({ t0: T.contact, p: path.pHit, seed: 1, count: 54, dir: deg, spread: 2.0, speed: [2, 8], life: [0.18, 0.55], size: [0.025, 0.055], c1: [0.55, 0.78, 1], c2: [1, 1, 1], alpha: 1.6, streak: true, zSpread: 3, drag: 5 });
burst({ t0: path.tNet, p: path.pNet, seed: 2, count: 44, dir: Math.PI / 2, spread: 2.8, speed: [1.2, 4.2], life: [0.25, 0.7], size: [0.022, 0.05], c1: [1, 0.5, 0.15], c2: [1, 0.85, 0.55], alpha: 1.5, gravity: 7, streak: true });
const pL = path.pLand.clone().setY(0.03);
burst({ t0: path.landT, p: pL, seed: 3, count: 64, dir: Math.PI / 2, spread: 2.5, speed: [1.2, 4.4], life: [0.25, 0.8], size: [0.022, 0.05], c1: [1, 0.48, 0.14], c2: [1, 0.9, 0.7], alpha: 1.5, gravity: 8, streak: true });
burst({ t0: path.landT, p: pL, seed: 4, count: 40, dir: Math.PI / 2, spread: 3.0, speed: [0.3, 1.3], life: [0.6, 1.2], size: [0.07, 0.15], c1: [0.4, 0.45, 0.55], c2: [0.6, 0.45, 0.35], alpha: 0.35, gravity: 0.2, drag: 2.5 });
if (path.bounces[1]) {
  const b = path.bounces[1];
  burst({ t0: b.t, p: b.p.clone().setY(0.03), seed: 5, count: 18, dir: Math.PI / 2, spread: 2.4, speed: [0.8, 2.4], life: [0.2, 0.5], size: [0.02, 0.04], c1: [1, 0.5, 0.2], c2: [1, 0.85, 0.6], alpha: 0.9, gravity: 6 });
}

if (!RENDER_MODE) {
  console.table({
    contactSpeedKmh: (path.contactSpeed * 3.6).toFixed(1),
    tNet: path.tNet.toFixed(3),
    landT: path.landT.toFixed(3),
    landX: path.pLand.x.toFixed(2),
  });
}

// --- Render de um instante ------------------------------------------------------------
const hud = new Hud(document.getElementById('hud'));
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const toScreen = (p) => {
  tmpV.copy(p).project(camera);
  return { x: ((tmpV.x + 1) / 2) * W, y: ((1 - tmpV.y) / 2) * H };
};

function ballPosAt(t, j) {
  if (t < T.toss || t >= T.catch) return heldBall(j, state.hold);
  return path.position(t);
}

function renderAt(tIn) {
  const t = ((tIn % DURATION) + DURATION) % DURATION;

  // smear do braço: poses de instantes anteriores (seek na mesma timeline)
  const smearEnv = smoothstep(2.5, 2.6, t) * (1 - smoothstep(2.74, 2.88, t));
  const smearPairs = [];
  if (smearEnv > 0) {
    for (let k = 0; k <= 10; k++) {
      const jk = skeletonAt(tl, state, t - k * 0.013);
      smearPairs.push({ a: jk.rEl.clone().lerp(jk.rHand, 0.45), b: jk.rHand.clone().add(new THREE.Vector3(0, 0, 0)), alpha: Math.pow(1 - k / 10, 2) * 0.32 * smearEnv, aw: 0.0 });
    }
  }
  armSmear.set(smearPairs);

  const j = skeletonAt(tl, state, t);
  const S = state.scene;

  // câmera: interpolação A->B, deslocamento lateral e tremor no impacto
  const shake = {
    x: damped(t - path.landT, 11, 7) * 0.028 + damped(t - T.contact, 15, 12) * 0.01,
    y: damped(t - path.landT, 8, 6) * 0.03,
  };
  camera.position.lerpVectors(CAM_A.p, CAM_B.p, S.cam).addScaledVector(DRIFT, S.drift * 0.6);
  camera.position.x += shake.x;
  camera.position.y += shake.y;
  const look = tmpV.lerpVectors(CAM_A.t, CAM_B.t, S.cam).addScaledVector(DRIFT, S.drift);
  look.x += shake.x;
  look.y += shake.y;
  camera.lookAt(look);
  camera.updateMatrixWorld();

  // personagem neon
  const flickering = S.ignite > 0.001 && S.ignite < 0.999;
  const level = (order) => {
    const on = smoothstep(order * 0.6, order * 0.6 + 0.4, S.ignite);
    let f = 1;
    if (flickering && on > 0.02 && on < 0.98) f = hash(Math.floor(t * 30) * 31 + Math.floor(order * 50)) > 0.35 ? 1 : 0.3;
    return 0.1 + 0.9 * on * f + fx.contactFlash * 0.25 * on;
  };
  figure.update(j, level);
  const neonAvg = 0.1 + 0.9 * S.ignite;
  neonLight.position.copy(j.chest).add(new THREE.Vector3(-0.1, -0.2, 0.9));
  neonLight.intensity = neonAvg * 1.3 + fx.contactFlash * 2;
  figGlow.position.set(j.pelvis.x + 0.05, 0.006, 0.05);
  figGlow.scale.set(2.4, 1.3, 1);
  figGlow.material.opacity = 0.1 + 0.35 * neonAvg;
  figBlob.position.set(j.pelvis.x + 0.05, 0.004, 0);
  const figLift = jumpY(t);
  figBlob.scale.set(1.0 - figLift * 0.6, 0.45, 1);
  figBlob.material.opacity = (0.5 + 0.4 * S.level) * (1 - figLift * 0.8);

  // bola
  const bp = ballPosAt(t, j);
  ball.position.copy(bp);
  ball.quaternion.setFromAxisAngle(SPIN_AXIS, path.angle(t));
  const inFlight = path.inFlight(t);
  const vel = inFlight ? path.velocity(t) : new THREE.Vector3();
  const speed = vel.length();
  const blur = clamp((speed - 4.5) / 8);
  ghosts.forEach((g, k) => {
    const tk = t - (k + 1) * 0.011;
    g.visible = blur > 0.01 && tk >= T.toss;
    if (!g.visible) return;
    g.position.copy(path.position(tk));
    g.quaternion.setFromAxisAngle(SPIN_AXIS, path.angle(tk));
    g.material.opacity = g.userData.base * blur;
  });
  // rastro: fita perpendicular à velocidade, afinando para trás
  const trail = [];
  if (inFlight && blur > 0.01) {
    for (let k = 0; k < 16; k++) {
      const tk = t - k * 0.009;
      if (tk < T.toss) break;
      const p = path.position(tk);
      const v = path.velocity(tk);
      const n = new THREE.Vector3(-v.y, v.x, 0).normalize();
      const w = BALL_R * 0.75 * (1 - k / 16);
      const a = Math.pow(1 - k / 16, 1.4) * 0.5 * blur;
      trail.push({ a: p.clone().addScaledVector(n, w), b: p.clone().addScaledVector(n, -w), alpha: a });
    }
  }
  ballTrail.set(trail);
  ballBlob.position.set(bp.x, 0.005, bp.z);
  const hgt = Math.max(0, bp.y - BALL_R);
  ballBlob.scale.setScalar(BALL_R * 3.2 * (1 + hgt * 0.5));
  ballBlob.material.opacity = 0.75 / (1 + hgt * 1.6);

  // anéis
  const tc = t - T.contact;
  shock.mesh.lookAt(camera.position);
  shock.update(path.pHit, 0.1 + 0.5 * (1 - Math.pow(1 - clamp(tc / 0.28), 3)), tc >= 0 ? Math.pow(1 - clamp(tc / 0.28), 2) * 0.9 : 0, 0.08);
  const tLand = t - path.landT;
  const rp = path.pLand.clone().setY(0.012);
  const u1 = clamp(tLand / 0.9);
  ripple.update(rp, 0.2 + 2.6 * (1 - Math.pow(1 - u1, 3)), tLand >= 0 ? Math.pow(1 - u1, 2) * 1.6 : 0, 0.08);
  const u2 = clamp((tLand - 0.14) / 0.9);
  ripple2.update(rp, 0.1 + 1.6 * (1 - Math.pow(1 - u2, 3)), tLand >= 0.14 ? Math.pow(1 - u2, 2) * 0.9 : 0, 0.12);

  // luzes
  key.intensity = 70 * S.level;
  hemi.intensity = 0.05 + 0.5 * S.level;
  rim.intensity = 0.1 + 0.45 * S.level;
  tapeLight.intensity = S.tape * 1.4 + fx.netFlash * 8;
  hitLight.position.copy(path.pHit);
  hitLight.intensity = fx.contactFlash * 6;
  landLight.position.copy(path.pLand).setY(0.35);
  landLight.intensity = fx.landFlash * 4;

  // rede, piso, atmosfera
  const tn = t - path.tNet;
  const amp = tn >= 0 ? 0.085 * Math.exp(-3.2 * tn) * Math.sin(2 * Math.PI * 4.2 * tn) : 0;
  net.update({
    tapeLevel: S.tape,
    netFlash: fx.netFlash,
    wobble: (y, z) => {
      if (amp === 0) return 0;
      const fz = Math.exp(-((z - path.pNet.z) ** 2) / 1.6);
      const fy = clamp((y - (NET_TOP - 1.0)) / 1.0) ** 1.3;
      return amp * fz * fy;
    },
  });
  floor.lines.material.uniforms.uSweep.value = S.sweep;
  floor.lines.material.uniforms.uLevel.value = S.level;
  floor.lines.material.uniforms.uCam.value.copy(camera.position);
  atmos.bg.material.uniforms.uLevel.value = S.level;
  atmos.bg.material.uniforms.uWarm.value = fx.landFlash * 0.6;
  atmos.cone.material.uniforms.uLevel.value = S.level;

  particles.update(t, { count: 120, alpha: 1 }, 0.25 + 0.75 * S.level);

  hud.update({
    level: S.level,
    tag: fx.tag,
    reticle: fx.reticle,
    code: fx.code,
    contactPx: toScreen(path.pHit),
    landPx: toScreen(path.pLand.clone().setY(0)),
    speed: path.contactSpeed,
    landX: path.pLand.x,
    shake: { x: 0, y: 0 },
  });

  composer.render();
  return t;
}

// --- Pós-processamento -----------------------------------------------------------------
const rt = new THREE.WebGLRenderTarget(W * dpr, H * dpr, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(dpr);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.6, 0.4, 0.8);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// --- Modos: export determinístico ou preview interativo -------------------------------
window.__meta = { W, H, FPS, DURATION, frames: Math.round(FPS * DURATION) };
window.__renderAt = (t) =>
  new Promise((resolve) => {
    renderAt(t);
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
window.__scene = scene;
window.__ready = true;

if (!RENDER_MODE) {
  const ui = {
    playing: true,
    t: 0,
    speed: 1,
    scrub: document.getElementById('scrub'),
    label: document.getElementById('time'),
    btn: document.getElementById('play'),
  };
  ui.scrub.max = DURATION;
  ui.scrub.step = 1 / FPS;
  const setPlaying = (p) => {
    ui.playing = p;
    ui.btn.textContent = p ? 'pause' : 'play';
  };
  ui.btn.onclick = () => setPlaying(!ui.playing);
  ui.scrub.oninput = () => {
    setPlaying(false);
    ui.t = parseFloat(ui.scrub.value);
  };
  document.getElementById('speed').onchange = (e) => (ui.speed = parseFloat(e.target.value));
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      setPlaying(!ui.playing);
    }
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      setPlaying(false);
      ui.t += (e.code === 'ArrowRight' ? 1 : -1) / FPS;
    }
  });
  // gsap.ticker como relógio do preview
  gsap.ticker.add((_, dt) => {
    if (ui.playing) ui.t += (dt / 1000) * ui.speed;
    const t = renderAt(ui.t);
    ui.t = t;
    ui.scrub.value = t;
    ui.label.textContent = `${t.toFixed(2)}s · frame ${Math.round(t * FPS)}`;
  });
}
