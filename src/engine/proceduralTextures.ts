import * as THREE from 'three';

function hash2(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function noise2D(x: number, y: number, seed = 1337): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2D(x: number, y: number, octaves = 4, seed = 1337): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2D(x * freq, y * freq, seed + i * 71);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return value / norm;
}

function periodicNoise(x: number, y: number, period: number, seed = 101): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % period) + period) % period;
  const x0 = wrap(xi);
  const x1 = wrap(xi + 1);
  const y0 = wrap(yi);
  const y1 = wrap(yi + 1);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function tileableFbm(u: number, v: number, baseFreq = 8, octaves = 4, seed = 101): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u * freq, v * freq, freq, seed + i * 37);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export interface PBRTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
}

function configureTex(tex: THREE.DataTexture): THREE.DataTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const idx = (x: number, y: number) =>
    (((y + size) % size) * size + ((x + size) % size));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = height[idx(x - 1, y - 1)];
      const t = height[idx(x, y - 1)];
      const tr = height[idx(x + 1, y - 1)];
      const l = height[idx(x - 1, y)];
      const r = height[idx(x + 1, y)];
      const bl = height[idx(x - 1, y + 1)];
      const b = height[idx(x, y + 1)];
      const br = height[idx(x + 1, y + 1)];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const p = (y * size + x) * 4;
      data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  return configureTex(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

function makeRepeatTex(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace = THREE.NoColorSpace
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  return configureTex(tex);
}

export function createAsphaltPBR(size = 512): PBRTextureSet {
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const aoData = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const aggregate = tileableFbm(u, v, 48, 3, 512);
      const micro = hash2(x, y, 77);
      const puddleMask = tileableFbm(u, v, 4, 3, 991);
      const crack = Math.abs(tileableFbm(u, v, 8, 3, 303) - 0.5);
      const crackFactor = crack < 0.01 ? 0.45 : 1.0;

      // Double yellow center line + crisp white edge shoulders + subtle lane dashes
      const isEdgeLine = (u > 0.035 && u < 0.058) || (u > 0.942 && u < 0.965);
      const isDoubleYellow =
        (Math.abs(u - 0.486) < 0.008 || Math.abs(u - 0.514) < 0.008);
      const isLaneDash =
        (Math.abs(u - 0.26) < 0.009 || Math.abs(u - 0.74) < 0.009) && (v * 3) % 1 < 0.42;

      const h = aggregate * 0.55 + micro * 0.45 - (crack < 0.01 ? 0.25 : 0);
      height[y * size + x] = h;

      let base = (44 + aggregate * 22 + micro * 12) * crackFactor;
      let r = base;
      let g = base * 1.02;
      let b = base * 1.06;

      if (isEdgeLine || isLaneDash) {
        r = 235;
        g = 238;
        b = 242;
      } else if (isDoubleYellow) {
        r = 242;
        g = 188;
        b = 42;
      }

      const p = (y * size + x) * 4;
      colorData[p] = Math.min(255, Math.max(0, Math.round(r)));
      colorData[p + 1] = Math.min(255, Math.max(0, Math.round(g)));
      colorData[p + 2] = Math.min(255, Math.max(0, Math.round(b)));
      colorData[p + 3] = 255;

      const wearTrack =
        Math.exp(-Math.pow((u - 0.26) * 8, 2)) +
        Math.exp(-Math.pow((u - 0.74) * 8, 2));
      let rough = 0.78 - wearTrack * 0.16 + (micro - 0.5) * 0.08;
      if (puddleMask > 0.64) rough *= 0.35;
      const roughByte = Math.round(Math.max(0.08, Math.min(0.98, rough)) * 255);
      roughData[p] = roughByte;
      roughData[p + 1] = roughByte;
      roughData[p + 2] = roughByte;
      roughData[p + 3] = 255;

      const curbAO = Math.min(1, Math.min(u, 1 - u) * 16 + 0.5);
      const ao = Math.round(
        Math.max(0.4, Math.min(1, (0.74 + aggregate * 0.26) * crackFactor * curbAO)) * 255
      );
      aoData[p] = ao;
      aoData[p + 1] = ao;
      aoData[p + 2] = ao;
      aoData[p + 3] = 255;
    }
  }

  return {
    map: makeRepeatTex(colorData, size, THREE.SRGBColorSpace),
    normalMap: buildNormalFromHeight(height, size, 1.8),
    roughnessMap: makeRepeatTex(roughData, size),
    aoMap: makeRepeatTex(aoData, size),
  };
}

export function createTerrainDetailPBR(size = 512): PBRTextureSet {
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const aoData = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableFbm(u, v, 12, 4, 211);
      const grain = hash2(x, y, 409) * 0.22;
      const h = n1 * 0.78 + grain;
      height[y * size + x] = h;

      // Crisp micro-contrast (kept subtle so terrain looks sharp without muddy blobs)
      const val = Math.round((0.84 + h * 0.24) * 255);
      const p = (y * size + x) * 4;
      colorData[p] = Math.min(255, val);
      colorData[p + 1] = Math.min(255, val);
      colorData[p + 2] = Math.min(255, val);
      colorData[p + 3] = 255;

      const rough = Math.round((0.74 + (1 - h) * 0.22) * 255);
      roughData[p] = rough;
      roughData[p + 1] = rough;
      roughData[p + 2] = rough;
      roughData[p + 3] = 255;

      const ao = Math.round((0.72 + h * 0.28) * 255);
      aoData[p] = ao;
      aoData[p + 1] = ao;
      aoData[p + 2] = ao;
      aoData[p + 3] = 255;
    }
  }

  return {
    map: makeRepeatTex(colorData, size, THREE.SRGBColorSpace),
    normalMap: buildNormalFromHeight(height, size, 1.5),
    roughnessMap: makeRepeatTex(roughData, size),
    aoMap: makeRepeatTex(aoData, size),
  };
}

export interface BuildingTextures {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  emissiveMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
}

export function createSkyscraperFacade(size = 512, seed = 42): BuildingTextures {
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const emissiveData = new Uint8Array(size * size * 4);
  const aoData = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const cols = 10;
  const rows = 14;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const fy = (v * rows) % 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const col = Math.floor(u * cols);
      const fx = (u * cols) % 1;

      const isMullion = fx < 0.1 || fx > 0.9;
      const isSpandrel = fy < 0.26 || fy > 0.92;
      const isFrame = isMullion || isSpandrel;
      const cellHash = hash2(col, row, seed);
      const isLit = !isFrame && cellHash > 0.56;
      const warmTint = hash2(col + 17, row + 31, seed);
      const metalGrain = tileableFbm(u, v, 24, 2, seed + 9);

      const p = (y * size + x) * 4;
      if (isFrame) {
        height[y * size + x] = 0.85 + metalGrain * 0.15;
        const c = Math.round(38 + metalGrain * 18);
        colorData[p] = c;
        colorData[p + 1] = c + 5;
        colorData[p + 2] = c + 12;
        colorData[p + 3] = 255;

        const r = Math.round(0.45 * 255);
        roughData[p] = r;
        roughData[p + 1] = r;
        roughData[p + 2] = r;
        roughData[p + 3] = 255;

        emissiveData[p] = 0;
        emissiveData[p + 1] = 0;
        emissiveData[p + 2] = 0;
        emissiveData[p + 3] = 255;

        const ao = Math.round((0.8 + metalGrain * 0.2) * 255);
        aoData[p] = ao;
        aoData[p + 1] = ao;
        aoData[p + 2] = ao;
        aoData[p + 3] = 255;
      } else {
        // Sleek dark blue-teal architectural curtain glass with interior blinds gradient
        height[y * size + x] = 0.25;
        const blindGrad = 0.75 + fy * 0.35;
        colorData[p] = Math.round(18 * blindGrad);
        colorData[p + 1] = Math.round(34 * blindGrad);
        colorData[p + 2] = Math.round(54 * blindGrad);
        colorData[p + 3] = 255;

        roughData[p] = 18; // Mirror-like glass reflection
        roughData[p + 1] = 18;
        roughData[p + 2] = 18;
        roughData[p + 3] = 255;

        if (isLit) {
          const er = warmTint > 0.35 ? 255 : 150;
          const eg = warmTint > 0.35 ? 215 : 228;
          const eb = warmTint > 0.35 ? 145 : 255;
          const mul = (0.45 + cellHash * 0.5) * (0.7 + fy * 0.3);
          emissiveData[p] = Math.round(er * mul);
          emissiveData[p + 1] = Math.round(eg * mul);
          emissiveData[p + 2] = Math.round(eb * mul);
        } else {
          emissiveData[p] = 0;
          emissiveData[p + 1] = 0;
          emissiveData[p + 2] = 0;
        }
        emissiveData[p + 3] = 255;

        const sillAO = fy < 0.32 || fy > 0.85 ? 165 : 240;
        aoData[p] = sillAO;
        aoData[p + 1] = sillAO;
        aoData[p + 2] = sillAO;
        aoData[p + 3] = 255;
      }
    }
  }

  return {
    map: makeRepeatTex(colorData, size, THREE.SRGBColorSpace),
    normalMap: buildNormalFromHeight(height, size, 2.2),
    roughnessMap: makeRepeatTex(roughData, size),
    emissiveMap: makeRepeatTex(emissiveData, size, THREE.SRGBColorSpace),
    aoMap: makeRepeatTex(aoData, size),
  };
}

export function createCarCarbonNormal(size = 128): THREE.DataTexture {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? x % 4 : y % 4) / 4;
      const flake = hash2(x, y, 888) * 0.15;
      height[y * size + x] = weave * 0.5 + flake;
    }
  }
  return buildNormalFromHeight(height, size, 0.7);
}

export function createWaterNormalTexture(size = 256): THREE.DataTexture {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const w1 = Math.sin((u * 6 + v * 3) * Math.PI * 2) * 0.25;
      const w2 = Math.cos((u * 4 - v * 7) * Math.PI * 2) * 0.2;
      const rip = tileableFbm(u, v, 12, 3, 555) * 0.55;
      height[y * size + x] = w1 + w2 + rip;
    }
  }
  return buildNormalFromHeight(height, size, 2.4);
}
