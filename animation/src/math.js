// Funções puras e determinísticas: o mesmo t sempre produz o mesmo quadro.
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Hash inteiro -> [0, 1). Substitui Math.random para manter os quadros reproduzíveis.
export function hash(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function rng(seed) {
  let i = 0;
  return () => hash(seed * 7919 + i++ * 104729);
}

// Oscilação amortecida a partir de um evento (rede vibrando, tremor de câmera).
export function damped(tau, freq, decay) {
  if (tau < 0) return 0;
  return Math.exp(-decay * tau) * Math.sin(2 * Math.PI * freq * tau);
}
