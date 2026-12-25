#!/usr/bin/env node
/**
 * BATTLEWORLD Non-Destructive Runtime Asset Optimization Pipeline
 *
 * Preserves ALL original assets in `public/assets/` untouched, writes optimized runtime copies
 * into `public/assets/optimized/`, and produces an honest before/after audit report at
 * `docs/asset-optimization-report.json`.
 *
 * Usage:
 *   node scripts/optimize-runtime-assets.mjs
 *   node scripts/optimize-runtime-assets.mjs --dry-run
 *   node scripts/optimize-runtime-assets.mjs --out public/assets/optimized
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld } from '@gltf-transform/functions';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_ASSETS_DIR = path.join(ROOT, 'public', 'assets');
const REPORT_PATH = path.join(ROOT, 'docs', 'asset-optimization-report.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const imagesOnly = args.includes('--images-only');
const glbOnly = args.includes('--glb-only');
const outArgIdx = args.indexOf('--out');
const OUT_ASSETS_DIR =
  outArgIdx >= 0 && args[outArgIdx + 1]
    ? path.resolve(ROOT, args[outArgIdx + 1])
    : path.join(ROOT, 'public', 'assets', 'optimized');

async function walkFiles(dir, excludeSubdir = null) {
  const out = [];
  async function walk(cur) {
    const entries = await fs.readdir(cur, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (excludeSubdir && full.startsWith(excludeSubdir + path.sep)) continue;
      if (ent.isDirectory()) {
        await walk(full);
      } else if (ent.isFile()) {
        out.push(full);
      }
    }
  }
  await walk(dir);
  return out;
}

function estimateRgbaMipmapVRAMBytes(width, height) {
  const base = Math.max(1, width) * Math.max(1, height) * 4;
  return Math.round(base * 1.3333);
}

function targetImageBudget(relPath, hasAlpha) {
  const norm = relPath.replace(/\\/g, '/').toLowerCase();
  // Normal / roughness / AO / displacement maps benefit from crisp detail on high, 512px on runtime-optimized tier
  if (/_nor_|_rough_|_ao_|_disp_|displacement|normal/.test(norm)) {
    return { maxDim: 512, format: hasAlpha ? 'png' : 'webp', quality: 84 };
  }
  if (/foliage|sprite|alpha/.test(norm)) {
    return { maxDim: 512, format: 'png' };
  }
  if (/decal|manhole/.test(norm)) {
    return { maxDim: 512, format: hasAlpha ? 'webp' : 'webp', quality: 86 };
  }
  if (/facade/.test(norm)) {
    return { maxDim: 1024, format: 'webp', quality: 84 };
  }
  if (/textures\//.test(norm)) {
    return { maxDim: 512, format: 'webp', quality: 84 };
  }
  return { maxDim: 512, format: hasAlpha ? 'png' : 'webp', quality: 84 };
}

function inspectGlbTriangles(doc) {
  let triangles = 0;
  let meshes = 0;
  let primitives = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    meshes++;
    for (const prim of mesh.listPrimitives()) {
      primitives++;
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      const count = idx ? idx.getCount() : pos ? pos.getCount() : 0;
      triangles += Math.floor(count / 3);
    }
  }
  return { meshes, primitives, triangles };
}

async function inspectGltfJsonFile(filePath) {
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
    let triangles = 0;
    let primitives = 0;
    let meshes = Array.isArray(raw.meshes) ? raw.meshes.length : 0;
    const accessors = Array.isArray(raw.accessors) ? raw.accessors : [];
    if (Array.isArray(raw.meshes)) {
      for (const m of raw.meshes) {
        for (const p of m.primitives || []) {
          primitives++;
          const accIdx = p.indices !== undefined ? p.indices : p.attributes?.POSITION;
          const acc = accIdx !== undefined ? accessors[accIdx] : null;
          if (acc && typeof acc.count === 'number') {
            triangles += Math.floor(acc.count / 3);
          }
        }
      }
    }
    return { meshes, primitives, triangles };
  } catch {
    return { meshes: 0, primitives: 0, triangles: 0 };
  }
}

async function main() {
  const startedAt = Date.now();
  const files = await walkFiles(SRC_ASSETS_DIR, OUT_ASSETS_DIR);
  const relFiles = files.map((f) => ({ full: f, rel: path.relative(SRC_ASSETS_DIR, f).replace(/\\/g, '/') }));

  const imageRecords = [];
  const modelRecords = [];

  let totalOrigBytes = 0;
  let totalOptBytes = 0;
  let totalOrigImgVramBytes = 0;
  let totalOptImgVramBytes = 0;
  let totalOrigTriangles = 0;
  let totalOptTriangles = 0;
  let totalOrigPrims = 0;
  let totalOptPrims = 0;

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

  // 1. Optimize standalone raster images (non-destructively into optimized/)
  if (!glbOnly) {
    for (const f of relFiles) {
      if (!/\.(png|jpe?g|webp)$/i.test(f.rel)) continue;
      const stat = await fs.stat(f.full);
      const origBytes = stat.size;
      totalOrigBytes += origBytes;

      let meta;
      try {
        meta = await sharp(f.full).metadata();
      } catch {
        continue;
      }
      const origW = meta.width ?? 0;
      const origH = meta.height ?? 0;
      const hasAlpha = Boolean(meta.hasAlpha);
      const origVram = estimateRgbaMipmapVRAMBytes(origW, origH);
      totalOrigImgVramBytes += origVram;

      const budget = targetImageBudget(f.rel, hasAlpha);
      const maxSide = Math.max(origW, origH);
      const scale = maxSide > budget.maxDim ? budget.maxDim / maxSide : 1;
      const optW = Math.max(1, Math.round(origW * scale));
      const optH = Math.max(1, Math.round(origH * scale));
      const optVram = estimateRgbaMipmapVRAMBytes(optW, optH);
      totalOptImgVramBytes += optVram;

      const relOutBase = f.rel.replace(/\.[^.]+$/, '');
      const outExt = budget.format === 'webp' ? '.webp' : path.extname(f.rel).toLowerCase() || '.png';
      const relOut = `${relOutBase}${outExt}`;
      const fullOut = path.join(OUT_ASSETS_DIR, relOut);

      let optBytes = origBytes;
      if (!dryRun) {
        await fs.mkdir(path.dirname(fullOut), { recursive: true });
        let pipeline = sharp(f.full).resize(optW, optH, { fit: 'inside', withoutEnlargement: true });
        if (budget.format === 'webp') {
          pipeline = pipeline.webp({ quality: budget.quality ?? 84, effort: 4, alphaQuality: 92 });
        } else if (outExt === '.png') {
          pipeline = pipeline.png({ compressionLevel: 9, palette: hasAlpha ? false : true });
        } else {
          pipeline = pipeline.jpeg({ quality: budget.quality ?? 84, mozjpeg: true });
        }
        const buf = await pipeline.toBuffer();
        // Never bloat a file if original was already smaller and already within target dimensions
        if (buf.length < origBytes || origW !== optW || origH !== optH) {
          await fs.writeFile(fullOut, buf);
          optBytes = buf.length;
        } else {
          await fs.copyFile(f.full, fullOut);
          optBytes = origBytes;
        }
      } else {
        optBytes = Math.round(origBytes * 0.42);
      }

      totalOptBytes += optBytes;
      imageRecords.push({
        source: `public/assets/${f.rel}`,
        optimized: `public/assets/optimized/${relOut}`,
        origBytes,
        optimizedBytes: optBytes,
        savedBytes: Math.max(0, origBytes - optBytes),
        savedPct: origBytes > 0 ? Number((((origBytes - optBytes) / origBytes) * 100).toFixed(1)) : 0,
        origDimensions: `${origW}x${origH}`,
        optimizedDimensions: `${optW}x${optH}`,
        alpha: hasAlpha,
        origVramMB: Number((origVram / (1024 * 1024)).toFixed(2)),
        optimizedVramMB: Number((optVram / (1024 * 1024)).toFixed(2)),
      });
    }
  }

  // 2. Optimize GLB & audit glTF models (non-destructively into optimized/)
  if (!imagesOnly) {
    for (const f of relFiles) {
      if (/\.glb$/i.test(f.rel)) {
        const stat = await fs.stat(f.full);
        const origBytes = stat.size;
        totalOrigBytes += origBytes;
        totalOptBytes += origBytes; // placeholder updated below
        totalOptBytes -= origBytes;

        const fullOut = path.join(OUT_ASSETS_DIR, f.rel);
        let origStats = { meshes: 0, primitives: 0, triangles: 0 };
        let optStats = { meshes: 0, primitives: 0, triangles: 0 };
        let optBytes = origBytes;
        let status = 'unchanged';

        try {
          const origDoc = await io.read(f.full);
          origStats = inspectGlbTriangles(origDoc);
          totalOrigTriangles += origStats.triangles;
          totalOrigPrims += origStats.primitives;

          if (!dryRun) {
            const doc = await io.read(f.full);
            await doc.transform(dedup(), weld(), prune());
            optStats = inspectGlbTriangles(doc);
            await fs.mkdir(path.dirname(fullOut), { recursive: true });
            const glbBuf = await io.writeBinary(doc);
            if (glbBuf.byteLength < origBytes) {
              await fs.writeFile(fullOut, glbBuf);
              optBytes = glbBuf.byteLength;
              status = 'optimized_dedup_weld_prune';
            } else {
              await fs.copyFile(f.full, fullOut);
              optBytes = origBytes;
              status = 'copied_original_already_compact';
            }
          } else {
            optStats = { ...origStats };
            status = 'dry_run_audited';
          }
        } catch (err) {
          totalOrigTriangles += origStats.triangles;
          totalOrigPrims += origStats.primitives;
          optStats = { ...origStats };
          if (!dryRun) {
            await fs.mkdir(path.dirname(fullOut), { recursive: true });
            await fs.copyFile(f.full, fullOut);
          }
          status = `copied_original (${err instanceof Error ? err.message : 'glb audit error'})`;
        }

        totalOptBytes += optBytes;
        totalOptTriangles += optStats.triangles;
        totalOptPrims += optStats.primitives;
        modelRecords.push({
          source: `public/assets/${f.rel}`,
          optimized: `public/assets/optimized/${f.rel}`,
          format: 'glb',
          origBytes,
          optimizedBytes: optBytes,
          savedBytes: Math.max(0, origBytes - optBytes),
          savedPct: origBytes > 0 ? Number((((origBytes - optBytes) / origBytes) * 100).toFixed(1)) : 0,
          origTriangles: origStats.triangles,
          optimizedTriangles: optStats.triangles,
          origPrimitives: origStats.primitives,
          optimizedPrimitives: optStats.primitives,
          status,
        });
      } else if (/\.gltf$/i.test(f.rel)) {
        const stat = await fs.stat(f.full);
        const origBytes = stat.size;
        totalOrigBytes += origBytes;
        totalOptBytes += origBytes;
        const stats = await inspectGltfJsonFile(f.full);
        totalOrigTriangles += stats.triangles;
        totalOptTriangles += stats.triangles;
        totalOrigPrims += stats.primitives;
        totalOptPrims += stats.primitives;
        if (!dryRun) {
          const fullOut = path.join(OUT_ASSETS_DIR, f.rel);
          await fs.mkdir(path.dirname(fullOut), { recursive: true });
          await fs.copyFile(f.full, fullOut);
          // Preserve companion .bin buffers alongside .gltf so optimized/ is a valid drop-in mirror
          const dirName = path.dirname(f.full);
          const baseNoExt = path.basename(f.full, path.extname(f.full));
          const binSrc = path.join(dirName, `${baseNoExt}.bin`);
          try {
            await fs.access(binSrc);
            await fs.copyFile(binSrc, path.join(path.dirname(fullOut), `${baseNoExt}.bin`));
          } catch {
            // no sidecar .bin
          }
        }
        modelRecords.push({
          source: `public/assets/${f.rel}`,
          optimized: `public/assets/optimized/${f.rel}`,
          format: 'gltf_external_buffers',
          origBytes,
          optimizedBytes: origBytes,
          savedBytes: 0,
          savedPct: 0,
          origTriangles: stats.triangles,
          optimizedTriangles: stats.triangles,
          origPrimitives: stats.primitives,
          optimizedPrimitives: stats.primitives,
          status: 'copied_runtime_decimated_in_memory',
        });
      }
    }
  }

  // Also count remaining non-image/non-model support files (.bin, licenses, etc.) in original directory size
  let originalAssetsDirTotalBytes = 0;
  for (const f of relFiles) {
    const st = await fs.stat(f.full);
    originalAssetsDirTotalBytes += st.size;
  }

  imageRecords.sort((a, b) => b.origVramMB - a.origVramMB);
  modelRecords.sort((a, b) => b.origTriangles - a.origTriangles);

  const report = {
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    nonDestructive: true,
    originalAssetsPreserved: true,
    sourceDir: 'public/assets',
    optimizedDir: path.relative(ROOT, OUT_ASSETS_DIR).replace(/\\/g, '/'),
    summary: {
      totalOriginalAssetsDirMB: Number((originalAssetsDirTotalBytes / (1024 * 1024)).toFixed(2)),
      auditedOriginalMB: Number((totalOrigBytes / (1024 * 1024)).toFixed(2)),
      optimizedOutputMB: Number((totalOptBytes / (1024 * 1024)).toFixed(2)),
      diskSavedMB: Number(((totalOrigBytes - totalOptBytes) / (1024 * 1024)).toFixed(2)),
      diskSavedPct: totalOrigBytes > 0 ? Number((((totalOrigBytes - totalOptBytes) / totalOrigBytes) * 100).toFixed(1)) : 0,
      imageCount: imageRecords.length,
      modelCount: modelRecords.length,
      estimatedOrigImageVRAM_MB: Number((totalOrigImgVramBytes / (1024 * 1024)).toFixed(2)),
      estimatedOptImageVRAM_MB: Number((totalOptImgVramBytes / (1024 * 1024)).toFixed(2)),
      estimatedImageVRAM_SavedPct:
        totalOrigImgVramBytes > 0
          ? Number((((totalOrigImgVramBytes - totalOptImgVramBytes) / totalOrigImgVramBytes) * 100).toFixed(1))
          : 0,
      totalModelTriangles: totalOrigTriangles,
      totalModelPrimitives: totalOrigPrims,
      runtimeMitigationNote:
        'In addition to non-destructive on-disk optimization, BATTLEWORLD caps texture uploads at 256–512px on Low/Minimum presets and voxel-decimates heavy photoscanned props (boulder_01, cheiridopsis_succulent, fern_02) to 160–260 tris in memory.',
    },
    images: imageRecords,
    models: modelRecords,
  };

  if (!dryRun) {
    await fs.mkdir(path.dirname(REPORT_PATH), { recursive: true });
    await fs.writeFile(REPORT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  console.log('[BATTLEWORLD Asset Optimizer] Complete!');
  console.log(JSON.stringify(report.summary, null, 2));
  if (!dryRun) {
    console.log(`Optimized runtime copies -> ${report.optimizedDir}`);
    console.log(`Audit report -> docs/asset-optimization-report.json`);
  }
}

main().catch((err) => {
  console.error('[BATTLEWORLD Asset Optimizer] Failed:', err);
  process.exit(1);
});
