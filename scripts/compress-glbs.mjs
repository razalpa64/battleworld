import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

const targets = [
  { rel: 'assets/vehicles/ferrari.glb', ratio: 0.48, error: 0.002 },
  { rel: 'assets/vehicles/bmw_m4.glb', ratio: 0.55, error: 0.002 },
  { rel: 'assets/vehicles/ford_focus_sedan.glb', ratio: 0.65, error: 0.002 },
  { rel: 'assets/vehicles/american_pickup_truck.glb', ratio: 0.55, error: 0.002 },
  { rel: 'assets/vehicles/chevrolet_express_van.glb', ratio: 0.55, error: 0.002 },
  { rel: 'assets/vehicles/fadeswat_suv.glb', ratio: 0.55, error: 0.002 },
  { rel: 'assets/characters/Xbot.glb', ratio: 0.25, error: 0.004 },
  { rel: 'assets/vegetation/tree_london_plane.glb', ratio: 0.45, error: 0.005 },
  { rel: 'assets/vegetation/tree_monterey_pine.glb', ratio: 0.45, error: 0.005 },
  { rel: 'assets/vegetation/tree_magnolia.glb', ratio: 0.45, error: 0.005 },
  { rel: 'assets/vegetation/tree_coastal.glb', ratio: 0.45, error: 0.005 },
];

let before = 0;
let after = 0;

for (const t of targets) {
  const full = path.join('public', t.rel);
  const origSize = fs.statSync(full).size;
  before += origSize;
  try {
    const doc = await io.read(full);
    // Snapshot original node names so we verify nothing critical was dropped
    const origNames = doc.getRoot().listNodes().map((n) => n.getName()).filter(Boolean);
    await doc.transform(
      dedup(),
      weld(),
      simplify({ simplifier: MeshoptSimplifier, ratio: t.ratio, error: t.error }),
      prune({ keepAttributes: false, keepLeaves: true }),
      meshopt({
        encoder: MeshoptEncoder,
        level: 'medium',
      })
    );
    const outBuf = await io.writeBinary(doc);
    if (outBuf.byteLength < origSize) {
      fs.writeFileSync(full, outBuf);
      after += outBuf.byteLength;
      const savedPct = ((1 - outBuf.byteLength / origSize) * 100).toFixed(1);
      console.log(
        `${t.rel.padEnd(46)} ${(origSize / 1024).toFixed(0).padStart(5)}KB -> ${(outBuf.byteLength / 1024)
          .toFixed(0)
          .padStart(5)}KB (-${savedPct}%) nodes=${origNames.length}->${doc.getRoot().listNodes().length}`
      );
    } else {
      after += origSize;
      console.log(`${t.rel.padEnd(46)} kept original (${(origSize / 1024).toFixed(0)}KB)`);
    }
  } catch (e) {
    console.warn('Skip', t.rel, e.message);
    after += origSize;
  }
}

console.log(
  `GLB meshopt+simplify total: ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB (-${(
    (1 - after / before) *
    100
  ).toFixed(1)}%)`
);
