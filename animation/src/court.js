import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { COLORS, NET_TOP, NET_Z_NEAR, NET_Z_FAR, W, H } from './config.js';
import { createStripeTexture } from './textures.js';

// Piso: espelho em baixa resolução por baixo de uma camada fosca semitransparente.
// O resultado é um reflexo difuso do neon, sem custo de SSR.
export function createFloor(scene, pixelRatio) {
  const mirror = new Reflector(new THREE.PlaneGeometry(140, 90), {
    textureWidth: W * pixelRatio * 0.5,
    textureHeight: H * pixelRatio * 0.5,
    color: 0x454b55,
    clipBias: 0.002,
  });
  mirror.rotation.x = -Math.PI / 2;
  scene.add(mirror);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 90),
    new THREE.MeshStandardMaterial({
      color: 0x0b0f16,
      roughness: 0.5,
      metalness: 0.0,
      transparent: true,
      opacity: 0.86,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.001;
  floor.receiveShadow = true;
  scene.add(floor);

  // Linhas da quadra desenhadas no shader: nítidas em qualquer distância e reveladas
  // pela varredura de luz da abertura.
  const lines = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 90),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSweep: { value: -10 },
        uLevel: { value: 0 },
        uCam: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uSweep, uLevel; uniform vec3 uCam;
        varying vec3 vW;
        float line(float d, float w){ float f = fwidth(d); return 1.0 - smoothstep(w - f, w + f, abs(d)); }
        void main(){
          float x = vW.x, z = vW.z;
          float court = step(z, 0.62) * step(-12.0, z);
          float l = 0.0;
          l = max(l, line(z - 0.6, 0.025) * step(abs(x), 9.0));
          l = max(l, line(x, 0.025) * court);
          l = max(l, line(abs(x) - 3.0, 0.02) * court * 0.35);
          l = max(l, line(abs(x) - 9.0, 0.025) * court);
          // grade pontilhada técnica fora da quadra
          vec2 g = abs(fract(vec2(x, z) * 2.0) - 0.5);
          float dots = (1.0 - smoothstep(0.03, 0.06, length(g))) * step(0.62, z) * 0.35;
          float reveal = smoothstep(uSweep + 0.2, uSweep - 1.6, x);
          float band = exp(-pow(x - uSweep, 2.0) * 3.0) * step(-9.5, uSweep) * step(uSweep, 9.5);
          float dist = length(vW - uCam);
          float fade = smoothstep(26.0, 9.0, dist);
          vec3 lineCol = vec3(0.36, 0.45, 0.6);
          vec3 col = lineCol * (l * 0.55 + dots * 0.5) * reveal * uLevel;
          col += vec3(0.35, 0.6, 1.0) * band * 0.55 * (0.4 + l * 2.0 + dots);
          gl_FragColor = vec4(col * fade, 1.0);
        }`,
    })
  );
  lines.rotation.x = -Math.PI / 2;
  lines.position.y = 0.003;
  lines.renderOrder = 2;
  scene.add(lines);

  return { mirror, floor, lines };
}

// Brilho de fundo e um cone de luz de ginásio sobre o personagem.
export function createAtmosphere(scene) {
  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 70),
    new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      uniforms: { uLevel: { value: 0 }, uWarm: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uLevel, uWarm; varying vec2 vUv;
        void main(){
          vec2 p = (vUv - vec2(0.5, 0.42)) * vec2(2.6, 1.0);
          float g = exp(-dot(p, p) * 7.0);
          vec2 q = (vUv - vec2(0.6, 0.36)) * vec2(3.2, 1.2);
          float w = exp(-dot(q, q) * 12.0);
          // valores lineares: #0d1117 = (0.0040, 0.0056, 0.0086)
          vec3 base = vec3(0.0040, 0.0056, 0.0086);
          vec3 col = base + vec3(0.004, 0.011, 0.03) * g * (0.3 + 0.7 * uLevel) + vec3(0.05, 0.016, 0.003) * w * uWarm;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  bg.position.set(0, 6, -26);
  scene.add(bg);

  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uLevel: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uLevel; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float rim = pow(1.0 - abs(dot(vN, vV)), 1.5); float fall = pow(vUv.y, 1.6);
        float a = (1.0 - rim) * fall * 0.022 * uLevel; gl_FragColor = vec4(vec3(0.55, 0.7, 1.0) * a, 1.0); }`,
  });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 7.5, 48, 1, true), coneMat);
  cone.position.set(-2.8, 3.6, -0.6);
  scene.add(cone);
  return { bg, cone };
}

// Rede: postes metálicos, fita superior laranja emissiva, antena listrada e malha
// cujos vértices vibram quando a bola raspa na fita.
export function createNet(scene, envMap) {
  const group = new THREE.Group();
  scene.add(group);
  const metal = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    metalness: 0.9,
    roughness: 0.32,
    envMap,
    envMapIntensity: 0.6,
  });
  const postGeo = new THREE.CylinderGeometry(0.045, 0.05, 2.55, 20);
  for (const z of [NET_Z_NEAR + 0.55, NET_Z_FAR - 0.6]) {
    const p = new THREE.Mesh(postGeo, metal);
    p.position.set(0, 1.275, z);
    p.castShadow = true;
    group.add(p);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 20), metal);
    cap.position.set(0, 0.02, z);
    group.add(cap);
  }

  const zLen = NET_Z_NEAR - NET_Z_FAR;
  const zMid = (NET_Z_NEAR + NET_Z_FAR) / 2;
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0x3a2412, emissive: COLORS.orange, emissiveIntensity: 0.2, roughness: 0.6 });
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, zLen + 1.1), tapeMat);
  tape.position.set(0, NET_TOP - 0.03, zMid + 0.0);
  group.add(tape);
  const bottom = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, 0.025, zLen + 1.1),
    new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.7 })
  );
  bottom.position.set(0, NET_TOP - 1.0, zMid);
  group.add(bottom);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.011, 1.8, 10),
    new THREE.MeshStandardMaterial({ map: createStripeTexture(), emissive: COLORS.orange, emissiveIntensity: 0.0, roughness: 0.5 })
  );
  antenna.position.set(0, NET_TOP - 1.0 + 0.9 + 0.0, NET_Z_NEAR);
  antenna.material.map.repeat.set(1, 2.8);
  antenna.material.map.wrapT = THREE.RepeatWrapping;
  group.add(antenna);

  // Malha: grade de pontos (y, z) ligados por segmentos.
  const rows = 10;
  const step = 0.1;
  const cols = Math.round(zLen / step);
  const pts = [];
  for (let i = 0; i <= rows; i++) for (let k = 0; k <= cols; k++) pts.push([NET_TOP - 0.06 - i * ((1.0 - 0.08) / rows), NET_Z_NEAR - k * step]);
  const idx = (i, k) => i * (cols + 1) + k;
  const segs = [];
  for (let i = 0; i <= rows; i++)
    for (let k = 0; k <= cols; k++) {
      if (k < cols) segs.push(idx(i, k), idx(i, k + 1));
      if (i < rows) segs.push(idx(i, k), idx(i + 1, k));
    }
  const pos = new Float32Array(segs.length * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0x8592a3, transparent: true, opacity: 0.5, depthWrite: false })
  );
  group.add(mesh);

  const update = ({ tapeLevel, netFlash, wobble }) => {
    tapeMat.emissiveIntensity = 0.12 + tapeLevel * 1.7 + netFlash * 4;
    antenna.material.emissiveIntensity = tapeLevel * 0.25 + netFlash * 0.6;
    // wobble(y, z) -> deslocamento em x
    for (let s = 0; s < segs.length; s++) {
      const [y, z] = pts[segs[s]];
      pos[s * 3] = wobble(y, z);
      pos[s * 3 + 1] = y;
      pos[s * 3 + 2] = z;
    }
    geo.attributes.position.needsUpdate = true;
    tape.position.x = wobble(NET_TOP, 0.15) * 0.8;
    mesh.material.opacity = 0.2 + 0.35 * tapeLevel;
  };
  return { group, update };
}
