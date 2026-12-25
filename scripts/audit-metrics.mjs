import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function listFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

function totalBytes(dir) {
  return listFiles(dir).reduce((s, f) => s + fs.statSync(f).size, 0);
}

function parseGltfOrGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const rel = path.relative(path.join(root, 'public'), filePath);
  let gltf;
  let totalSize = buf.length;
  if (filePath.endsWith('.glb')) {
    const jsonLen = buf.readUInt32LE(12);
    gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8').trim());
  } else {
    gltf = JSON.parse(buf.toString('utf8').trim());
    const dir = path.dirname(filePath);
    for (const b of gltf.buffers || []) {
      if (b.uri && !b.uri.startsWith('data:')) {
        const bp = path.join(dir, b.uri);
        if (fs.existsSync(bp)) totalSize += fs.statSync(bp).size;
      }
    }
    for (const im of gltf.images || []) {
      if (im.uri && !im.uri.startsWith('data:')) {
        const ip = path.join(dir, im.uri);
        if (fs.existsSync(ip)) totalSize += fs.statSync(ip).size;
      }
    }
  }
  let meshes = (gltf.meshes || []).length;
  let prims = 0;
  let tris = 0;
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives || []) {
      prims++;
      if (p.indices !== undefined) {
        tris += Math.floor((gltf.accessors[p.indices]?.count || 0) / 3);
      } else if (p.attributes?.POSITION !== undefined) {
        tris += Math.floor((gltf.accessors[p.attributes.POSITION]?.count || 0) / 3);
      }
    }
  }
  return { rel, sizeBytes: totalSize, meshes, prims, tris, imgs: (gltf.images || []).length };
}

function inspectDirByExt(dir) {
  const counts = {};
  for (const f of listFiles(dir)) {
    const ext = path.extname(f).toLowerCase() || 'none';
    counts[ext] = counts[ext] || { count: 0, bytes: 0 };
    counts[ext].count++;
    counts[ext].bytes += fs.statSync(f).size;
  }
  return counts;
}

const publicDir = path.join(root, 'public');
const assetsDir = path.join(publicDir, 'assets');
const gltfFiles = listFiles(assetsDir).filter((f) => f.endsWith('.glb') || f.endsWith('.gltf'));
const models = gltfFiles.map(parseGltfOrGlb).sort((a, b) => b.sizeBytes - a.sizeBytes);

const distDir = path.join(root, 'dist');
const distJs = fs.existsSync(distDir)
  ? fs
      .readdirSync(path.join(distDir, 'assets'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => ({
        file: f,
        bytes: fs.statSync(path.join(distDir, 'assets', f)).size,
      }))
  : [];

const report = {
  timestamp: new Date().toISOString(),
  publicTotalMB: +(totalBytes(publicDir) / 1048576).toFixed(2),
  assetsTotalMB: +(totalBytes(assetsDir) / 1048576).toFixed(2),
  assetsByExt: Object.fromEntries(
    Object.entries(inspectDirByExt(assetsDir)).map(([k, v]) => [
      k,
      { count: v.count, mb: +(v.bytes / 1048576).toFixed(2) },
    ])
  ),
  distJs,
  modelCount: models.length,
  totalModelMB: +(models.reduce((s, m) => s + m.sizeBytes, 0) / 1048576).toFixed(2),
  totalModelPrims: models.reduce((s, m) => s + m.prims, 0),
  totalModelTris: models.reduce((s, m) => s + m.tris, 0),
  topModels: models.slice(0, 12).map((m) => ({
    rel: m.rel,
    kb: +(m.sizeBytes / 1024).toFixed(1),
    prims: m.prims,
    tris: m.tris,
    imgs: m.imgs,
  })),
};

console.log(JSON.stringify(report, null, 2));
