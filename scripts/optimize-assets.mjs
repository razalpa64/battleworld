import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.join(process.cwd(), 'public', 'assets');

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

let beforeBytes = 0;
let afterBytes = 0;

// 1. Optimize all .jpg textures in textures/ and prop folders
const jpgFiles = walk(root).filter((f) => f.endsWith('.jpg') || f.endsWith('.jpeg'));
for (const file of jpgFiles) {
  const orig = fs.statSync(file).size;
  beforeBytes += orig;
  const rel = path.relative(root, file);
  const isFacade = rel.includes('facade');
  const isHeroVehicleTex = rel.includes('vehicles');
  const maxDim = isFacade ? 1024 : isHeroVehicleTex ? 512 : 512;
  const quality = isFacade ? 82 : 80;
  try {
    const img = sharp(file);
    const meta = await img.metadata();
    const buf = await img
      .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, progressive: true, mozjpeg: true })
      .toBuffer();
    if (buf.length < orig) {
      fs.writeFileSync(file, buf);
      afterBytes += buf.length;
    } else {
      afterBytes += orig;
    }
    void meta;
  } catch (e) {
    console.warn('Skip jpg:', rel, e.message);
    afterBytes += orig;
  }
}

// 2. Optimize PNG foliage sprites (keep alpha!)
const pngFiles = walk(root).filter((f) => f.endsWith('.png'));
for (const file of pngFiles) {
  const orig = fs.statSync(file).size;
  beforeBytes += orig;
  const rel = path.relative(root, file);
  try {
    const buf = await sharp(file)
      .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality: 88, colours: 256 })
      .toBuffer();
    if (buf.length < orig) {
      fs.writeFileSync(file, buf);
      afterBytes += buf.length;
    } else {
      afterBytes += orig;
    }
  } catch (e) {
    console.warn('Skip png:', rel, e.message);
    afterBytes += orig;
  }
}

// 3. Optimize embedded images inside GLB files WITHOUT touching node names, animations, or binary bufferViews!
// Strategy: rebuild GLB binary chunk by recompressing only embedded image bufferViews (PNG/JPG -> JPEG/WebP or smaller JPEG/PNG)
// Wait: to keep 100% GLTF spec compliance without breaking bufferView byteOffsets, let's build a clean re-packer for GLBs with embedded PNG/JPG images!
async function optimizeGLB(file) {
  const buf = fs.readFileSync(file);
  beforeBytes += buf.length;
  if (buf.readUInt32LE(0) !== 0x46546c67) {
    afterBytes += buf.length;
    return;
  }
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8').trim());
  const binHeaderOffset = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeaderOffset);
  const binChunk = buf.subarray(binHeaderOffset + 8, binHeaderOffset + 8 + binLen);

  const images = gltf.images || [];
  const bufferViews = gltf.bufferViews || [];
  const imageBVMap = new Map();
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (img.bufferView !== undefined) {
      imageBVMap.set(img.bufferView, i);
    }
  }
  if (imageBVMap.size === 0) {
    afterBytes += buf.length;
    return;
  }

  // Extract and recompress each image bufferView
  const replacementByBV = new Map();
  for (const [bvIdx, imgIdx] of imageBVMap.entries()) {
    const bv = bufferViews[bvIdx];
    const start = bv.byteOffset || 0;
    const end = start + bv.byteLength;
    const rawImg = binChunk.subarray(start, end);
    const imgMeta = images[imgIdx];
    try {
      const parsed = sharp(rawImg);
      const meta = await parsed.metadata();
      const hasAlpha = meta.hasAlpha && (imgMeta.mimeType === 'image/png');
      const maxDim = file.includes('tree_') ? 512 : 512;
      let newBuf;
      let newMime = imgMeta.mimeType;
      if (hasAlpha) {
        // Check if alpha is actually non-opaque
        const stats = await parsed.stats();
        const alphaMin = stats.channels[3]?.min ?? 255;
        if (alphaMin >= 250) {
          newBuf = await parsed
            .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 82, mozjpeg: true })
            .toBuffer();
          newMime = 'image/jpeg';
        } else {
          newBuf = await parsed
            .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
            .png({ compressionLevel: 9, palette: true, quality: 86, colours: 256 })
            .toBuffer();
          newMime = 'image/png';
        }
      } else {
        newBuf = await parsed
          .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82, mozjpeg: true })
          .toBuffer();
        newMime = 'image/jpeg';
      }
      if (newBuf.length < rawImg.length) {
        replacementByBV.set(bvIdx, { buf: newBuf, mime: newMime, imgIdx });
      }
    } catch {
      // Keep original bytes if sharp cannot parse
    }
  }

  if (replacementByBV.size === 0) {
    afterBytes += buf.length;
    return;
  }

  // Rebuild binary chunk with 4-byte alignment per bufferView
  const chunks = [];
  let offset = 0;
  for (let i = 0; i < bufferViews.length; i++) {
    const bv = bufferViews[i];
    const repl = replacementByBV.get(i);
    let slice;
    if (repl) {
      slice = repl.buf;
      bv.byteOffset = offset;
      bv.byteLength = slice.length;
      images[repl.imgIdx].mimeType = repl.mime;
    } else {
      const start = bv.byteOffset || 0;
      slice = binChunk.subarray(start, start + bv.byteLength);
      bv.byteOffset = offset;
    }
    chunks.push(slice);
    const pad = (4 - (slice.length % 4)) % 4;
    if (pad > 0) chunks.push(Buffer.alloc(pad));
    offset += slice.length + pad;
  }
  const newBin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = newBin.length;

  let newJsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (newJsonBuf.length % 4)) % 4;
  if (jsonPad > 0) newJsonBuf = Buffer.concat([newJsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + newJsonBuf.length + 8 + newBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(newJsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(newBin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  const out = Buffer.concat([header, jsonHeader, newJsonBuf, binHeader, newBin]);
  if (out.length < buf.length) {
    fs.writeFileSync(file, out);
    afterBytes += out.length;
  } else {
    afterBytes += buf.length;
  }
}

const glbFiles = walk(root).filter((f) => f.endsWith('.glb'));
for (const file of glbFiles) {
  await optimizeGLB(file);
}

console.log(
  `Asset optimization complete: ${(beforeBytes / 1048576).toFixed(2)} MB -> ${(afterBytes / 1048576).toFixed(2)} MB (${(
    (1 - afterBytes / beforeBytes) *
    100
  ).toFixed(1)}% saved)`
);
