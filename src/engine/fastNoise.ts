/**
 * FastNoise-inspired seeded procedural noise utilities (MIT-style clean TS port).
 * Inspired by Auburn/FastNoiseLite (MIT License) for deterministic, artifact-free
 * terrain elevation, ridged mountains, road wear, puddles, and vegetation density.
 */

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const GRAD2: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [1, 0], [-1, 0],
  [0, 1], [0, -1], [0, 1], [0, -1],
];

function hash2D(seed: number, x: number, y: number): number {
  let h = seed | 0;
  h ^= Math.imul(x | 0, 501125321);
  h ^= Math.imul(y | 0, 1136930381);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * 2D Simplex-style gradient noise returning values in [-1, 1].
 */
export function simplex2D(x: number, y: number, seed = 1337): number {
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);

  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = x - X0;
  const y0 = y - Y0;

  let i1: number;
  let j1: number;
  if (x0 > y0) {
    i1 = 1;
    j1 = 0;
  } else {
    i1 = 0;
    j1 = 1;
  }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;

  let n0 = 0;
  let n1 = 0;
  let n2 = 0;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    t0 *= t0;
    const g = GRAD2[hash2D(seed, i, j) % 12];
    n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
  }

  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    t1 *= t1;
    const g = GRAD2[hash2D(seed, i + i1, j + j1) % 12];
    n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
  }

  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    t2 *= t2;
    const g = GRAD2[hash2D(seed, i + 1, j + 1) % 12];
    n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
  }

  return 45.23065 * (n0 + n1 + n2);
}

/**
 * Fractal Brownian Motion using simplex2D, normalized to [0, 1].
 */
export function fastFbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 1337,
  lacunarity = 2.02,
  gain = 0.5
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * simplex2D(x * freq, y * freq, seed + o * 101);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return Math.max(0, Math.min(1, 0.5 + (sum / norm) * 0.55));
}

/**
 * Ridged multifractal noise for sharp alpine crests and rocky ridges, normalized to [0, 1].
 */
export function ridgedFbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 404,
  lacunarity = 2.1,
  gain = 0.48
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1.0 - Math.abs(simplex2D(x * freq, y * freq, seed + o * 137));
    const ridge = n * n * weight;
    weight = Math.max(0.15, Math.min(1, ridge * 1.8));
    sum += ridge * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return Math.max(0, Math.min(1, sum / norm));
}

/**
 * Domain-warped FBM for organic, non-repetitive biomes & ground blending.
 */
export function warpedFbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 707,
  warpStrength = 0.35
): number {
  const wx = simplex2D(x * 0.75 + 11.4, y * 0.75 - 5.2, seed + 17) * warpStrength;
  const wy = simplex2D(x * 0.75 - 8.1, y * 0.75 + 9.7, seed + 29) * warpStrength;
  return fastFbm2D(x + wx, y + wy, octaves, seed);
}
