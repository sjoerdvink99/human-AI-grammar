// Runs process 1 (Offline scene understanding) end to end and writes data/scene/.
//   npm run prepare-scene
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { captureScan, LOCATION, BOUNDS, FRAME_W, FRAME_H } from './scan.js';
import * as S from './steps.js';
import { writeDepthPng, writeRgbPng } from './png.js';

const OUT = resolve(process.env.HAI_DATA ?? 'data', 'scene');

export async function runPipeline(log: (s: string) => void = console.log) {
  rmSync(OUT, { recursive: true, force: true });
  for (const d of ['frames', 'crops']) mkdirSync(`${OUT}/${d}`, { recursive: true });
  const report: { key: string; title: string; summary: string; images?: string[] }[] = [];
  const step = (key: string, title: string, summary: string, images?: string[]) => { report.push({ key, title, summary, images }); log(`${key.padEnd(16)} ${summary}`); };
  const show = [0, 5, 10, 20, 26];

  // rgb_frames_1 + depth_maps_1 + camera_poses_1
  const raw = captureScan();
  raw.forEach((f) => { writeRgbPng(`${OUT}/frames/rgb1_${f.index}.png`, f.rgb, FRAME_W, FRAME_H); writeDepthPng(`${OUT}/frames/depth1_${f.index}.png`, f.depth, FRAME_W, FRAME_H); });
  step('scan', 'Scan input', `${raw.length} RGB-D frames ${FRAME_W}×${FRAME_H}, sensor depth ≤ 6 m, camera poses`, show.flatMap((i) => [`frames/rgb1_${i}.png`, `frames/depth1_${i}.png`]));

  const blurred = S.blurFrames(raw);
  blurred.frames.forEach((f) => writeRgbPng(`${OUT}/frames/rgb2_${f.index}.png`, f.rgb, FRAME_W, FRAME_H));
  step('model_1 modify', 'Privacy blurring', `${blurred.blurredPixels} pixels blurred`, [3, 8, 12].map((i) => `frames/rgb2_${i}.png`));

  const inferred = S.inferDepth(blurred.frames);
  inferred.forEach((d, i) => writeDepthPng(`${OUT}/frames/inferred_${i}.png`, d, FRAME_W, FRAME_H));
  step('model_2 extract', 'Monocular depth', `${inferred.length} inferred depth maps`, show.map((i) => `frames/inferred_${i}.png`));

  const { cloud, fusedDepth } = S.fuseAndReconstruct(blurred.frames, raw.map((f) => f.depth), inferred);
  fusedDepth.forEach((d, i) => writeDepthPng(`${OUT}/frames/depth2_${i}.png`, d, FRAME_W, FRAME_H));
  step('tool_1 compose', 'Reconstruction & depth fusion', `${cloud.xyz.length / 3} points (10 cm voxels)`, show.map((i) => `frames/depth2_${i}.png`));

  const masks1 = S.proposeMasks(cloud);
  step('model_3 extract', 'Instance mask proposals', `${masks1.length} proposals`);

  const masks2 = S.filterMergeMasks(masks1);
  step('tool_2 select', 'Filter & merge masks', `${masks2.length} masks after filtering/merging`);

  const crops = S.extractCrops(cloud, masks2, blurred.frames, fusedDepth, `${OUT}/crops`);
  step('tool_3 extract', 'Object & context crops', `${crops.length * 2} crops`, crops.flatMap((c) => [`crops/object_${c.maskId}.png`, `crops/context_${c.maskId}.png`]));

  const labels = await S.labelObjects(crops, resolve(OUT, '..', 'cache', 'labels'));
  step('model_4 assign', 'Semantic labels (VLM)', labels.map((l, i) => `#${i}: ${l.label} (${l.confidence.toFixed(2)})`).join(', '));

  const cloud2 = S.propagateLabels(cloud, masks2, labels.map((l) => l.label));
  step('tool_4 compose', 'Label propagation', `${cloud2.labels!.length} distinct labels on the point cloud`);

  const masks3 = S.dbscanInstances(cloud2);
  step('tool_5 cluster', 'DBSCAN instances', `${masks3.length} instances`);

  const sceneGraph = S.buildSceneGraph(cloud2, masks3, LOCATION, BOUNDS);
  step('tool_6 extract', 'Scene graph', `${sceneGraph.nodes.length} nodes, ${sceneGraph.edges.length} relations`);

  // persist point_cloud_2 (binary) and scene_graph_1
  const n = cloud2.xyz.length / 3;
  const buf = Buffer.alloc(n * 12 + n * 3 + n * 2);
  Buffer.from(cloud2.xyz.buffer).copy(buf, 0);
  Buffer.from(cloud2.rgb.buffer).copy(buf, n * 12);
  Buffer.from(cloud2.label!.buffer).copy(buf, n * 15);
  writeFileSync(`${OUT}/points.bin`, buf);
  writeFileSync(`${OUT}/points.json`, JSON.stringify({ count: n, labels: cloud2.labels, layout: 'float32 xyz[n*3], uint8 rgb[n*3], int16 label[n]' }));
  writeFileSync(`${OUT}/scene_graph.json`, JSON.stringify(sceneGraph, null, 2));
  writeFileSync(`${OUT}/camera_poses.json`, JSON.stringify(raw.map((f) => f.pose)));
  writeFileSync(`${OUT}/pipeline.json`, JSON.stringify({ location: LOCATION, createdAt: new Date().toISOString(), steps: report }, null, 2));
  return sceneGraph;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runPipeline().then((g) => console.log(`\nScene graph: ${g.nodes.map((n) => n.id).join(', ')}`)).catch((e) => { console.error(e); process.exit(1); });
}
