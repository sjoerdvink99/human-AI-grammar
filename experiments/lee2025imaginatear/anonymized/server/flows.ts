// Process orchestration. Each flow follows one process of the design step by step.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as M from './models.js';
import * as T from './tools.js';
import { commitGraph, DATA_DIR, fileUrl, save, startJob, state, uid } from './store.js';
import type {
  Asset3D, CameraPose, CommandRecord, DenseDepth, EditOp, Enhancement, ObjectMask, ObjectNode, Placement,
  ScanImage, SceneGraph, SceneOp, SelectionRecord, SparseDepth,
} from './types.js';

// ================= Process 1: scan → scene graph =================

export interface ScanInput {
  images: { file: string; width: number; height: number }[];
  poses: Omit<CameraPose, 'imageId' | 'width' | 'height'>[];
  sparse: SparseDepth['points'][];
}

async function applyEnhancement(src: string, dst: string, e: Enhancement) {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = (((i / 255) ** (1 / e.gamma) * 255 - 128) * e.contrast + 128) * e.brightness;
  for (let i = 0; i < data.length; i++) data[i] = lut[data[i]];
  let img = sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).modulate({ saturation: e.saturation });
  if (e.sharpen) img = img.sharpen();
  await img.png().toFile(dst);
}

export function runProcess1(input: ScanInput) {
  return startJob('P1 reconstruct', async (step) => {
    const dir = path.join(DATA_DIR, 'scan_' + uid());
    fs.mkdirSync(dir, { recursive: true });
    const r1_1: ScanImage[] = input.images.map((im, i) => ({
      id: `img${i + 1}`, file: im.file, url: fileUrl(im.file), width: im.width, height: im.height, version: 1,
    }));
    const r2_1: CameraPose[] = input.poses.map((p, i) => ({ ...p, imageId: r1_1[i].id, width: r1_1[i].width, height: r1_1[i].height, version: 1 }));
    const r3_1: SparseDepth[] = input.sparse.map((pts, i) => ({ imageId: r1_1[i].id, points: pts }));
    state.scan = { r1: r1_1, r2: r2_1 };
    save();

    step('P1 model_1 modify', `enhancing ${r1_1.length} photos`);
    const r1_2: ScanImage[] = await Promise.all(
      r1_1.map(async (im) => {
        const e = await M.model1EnhanceImage(im.file);
        const out = path.join(dir, `${im.id}_r1_2.png`);
        await applyEnhancement(im.file, out, e);
        return { ...im, file: out, url: fileUrl(out), version: 2 as const, enhancement: e };
      }),
    );
    state.scan.r1 = r1_2;
    save();

    step('P1 model_2 extract', 'estimating depth');
    const r4_1: DenseDepth[] = await Promise.all(r1_2.map((im) => M.model2EstimateDepth(im.id, im.file)));
    state.scan.r4 = r4_1;

    step('P1 tool_1 compose', 'fusing depth and poses into a point map');
    const { r5: r5_1, r2: r2_2 } = await T.tool1ComposePointMap(r1_2, r2_1, r4_1, r3_1);
    state.scan.r2 = r2_2;
    save();

    step('P1 model_3 extract', 'segmenting objects');
    const r6_1: ObjectMask[] = (
      await Promise.all(
        r1_2.map(async (im) =>
          (await M.model3DetectObjects(im.file)).map((o, k) => ({ maskId: `${im.id}_m${k + 1}`, imageId: im.id, bbox: o.bbox, confidence: o.confidence, hint: o.name })),
        ),
      )
    ).flat();

    step('P1 tool_2 select', `${r6_1.length} candidate masks`);
    const r6_2 = T.tool2FilterMasks(r6_1);
    state.scan.r6 = r6_2;

    step('P1 tool_3 extract', `${r6_2.length} masks kept; cropping`);
    const { r7, r8 } = await T.tool3ExtractCrops(r6_2, r1_2, path.join(dir, 'crops'));
    state.scan.r7 = r7;
    state.scan.r8 = r8;
    save();

    step('P1 model_4 assign', 'labelling objects');
    const r9 = (
      await Promise.all(
        r1_2.map((im) => {
          const idx = r7.map((c, i) => i).filter((i) => r6_2.find((m) => m.maskId === r7[i].maskId)!.imageId === im.id);
          return M.model4LabelObjects(idx.map((i) => r7[i]), idx.map((i) => r8[i]));
        }),
      )
    ).flat();
    state.scan.r9 = r9;

    step('P1 tool_4 compose', 'attaching labels to 3D points');
    const r5_2 = T.tool4LabelPoints(r5_1, r6_2, r9, r1_2);

    step('P1 tool_5 cluster', 'clustering 3D instances');
    const r6_3 = T.tool5ClusterInstances(r5_2, r9);

    step('P1 tool_6 extract', `${r6_3.length} instances → scene graph`);
    const r10_1 = T.tool6ExtractSceneGraph(r5_2, r6_3, r2_2);
    state.graphHistory = [];
    state.userPose = undefined;
    commitGraph(r10_1);
    return { graphVersion: r10_1.version, objects: r10_1.objects.length };
  });
}

// ================= Processes 8–14: spoken commands =================

export interface FlowView {
  id: string;
  process: string; // "P8" … "P14"
  status: 'running' | 'awaiting' | 'done' | 'error';
  steps: { id: string; status: 'running' | 'done' | 'error'; detail?: string }[];
  awaiting?: 'asset' | 'placement' | 'edit' | 'selection';
  error?: string;
  transcript: string;
  record?: CommandRecord;
  description?: string; // r26
  prompt?: string; // r27
  images?: { svgUrl: string; pngUrl: string }[]; // r28 / r32*
  foregrounds?: { svgUrl: string; pngUrl: string }[]; // r29 / r33*
  assets?: Asset3D[]; // r30 / r34*
  chosenAsset?: Asset3D; // r35
  matchedObject?: ObjectNode; // r41
  placements?: Placement[]; // r31 / r36* / r42*
  edits?: EditOp[]; // r47 / r48*
  selections?: SelectionRecord[]; // r53* / r54*
  graphVersion?: number;
}

export const flows = new Map<string, FlowView>();

function graph(): SceneGraph {
  if (!state.graph) throw new Error('No scene graph yet — run the scan (process 1) first.');
  return state.graph;
}

function stepper(f: FlowView) {
  return (id: string, detail?: string) => {
    f.steps.forEach((s) => s.status === 'running' && (s.status = 'done'));
    f.steps.push({ id, status: 'running', detail });
  };
}

function run(f: FlowView, body: (step: ReturnType<typeof stepper>) => Promise<void>) {
  f.status = 'running';
  f.awaiting = undefined;
  const step = stepper(f);
  body(step)
    .then(() => {
      f.steps.forEach((s) => s.status === 'running' && (s.status = 'done'));
      if (f.status === 'running') f.status = 'done';
    })
    .catch((e) => {
      f.steps.forEach((s) => s.status === 'running' && (s.status = 'error'));
      f.status = 'error';
      f.error = String(e?.message ?? e);
      console.error(`[flow ${f.process}]`, e);
    });
}

function await_(f: FlowView, what: FlowView['awaiting']) {
  f.steps.forEach((s) => s.status === 'running' && (s.status = 'done'));
  f.status = 'awaiting';
  f.awaiting = what;
}

export function execute(op: SceneOp): SceneGraph {
  const g = T.tool9Execute(graph(), op);
  commitGraph(g);
  return g;
}

async function saveSvg(svg: string, name: string) {
  const dir = path.join(DATA_DIR, 'generated');
  fs.mkdirSync(dir, { recursive: true });
  const svgFile = path.join(dir, `${name}.svg`);
  const pngFile = path.join(dir, `${name}.png`);
  fs.writeFileSync(svgFile, svg);
  await sharp(Buffer.from(svg)).resize(512, 512, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toFile(pngFile);
  return { svgFile, pngFile, svgUrl: fileUrl(svgFile), pngUrl: fileUrl(pngFile) };
}

/** P8/P9 shared chain: tool_9 extract → model_8 expand~ → model_9 generate~ → model_10 extract → model_11 translate. */
async function generateAssets(f: FlowView, step: ReturnType<typeof stepper>, n: number) {
  const record = f.record!;
  step('tool_9 extract', 'object description from the command');
  f.description = T.tool9ExtractDescription(record);
  step('model_8 expand~', 'detailed visual prompt');
  f.prompt = await M.model8Expand(f.description);
  step('model_9 generate~', `${n} image${n > 1 ? 's' : ''}`);
  const svgs = await M.model9GenerateImage(f.prompt, n);
  const imgs = await Promise.all(svgs.map((s, i) => saveSvg(s, `${f.id}_r28_${i}`)));
  f.images = imgs.map(({ svgUrl, pngUrl }) => ({ svgUrl, pngUrl }));
  step('model_10 extract', 'foreground object');
  const fgs = await Promise.all(imgs.map(async (im, i) => saveSvg(await M.model10Foreground(im.pngFile, svgs[i]), `${f.id}_r29_${i}`)));
  f.foregrounds = fgs.map(({ svgUrl, pngUrl }) => ({ svgUrl, pngUrl }));
  step('model_11 translate', 'image → 3D');
  f.assets = await Promise.all(
    fgs.map(async (fg) => ({ ...(await M.model11ImageTo3D(fg.pngFile, record)), id: uid('asset_'), sourceImageUrl: fg.pngUrl })),
  );
}

export function startCommand(transcript: string, chooseOptions: boolean): FlowView {
  const f: FlowView = { id: uid('flow_'), process: '…', status: 'running', steps: [], transcript };
  flows.set(f.id, f);
  run(f, async (step) => {
    const g = graph();
    step('model_7 assign', 'interpreting the command');
    f.record = await M.model7Interpret(g, transcript, state.userPose);
    const r = f.record;
    if (r.intent === 'add' && !chooseOptions) {
      f.process = 'P8';
      await generateAssets(f, step, 1);
      step('model_12 generate~', 'placement');
      const a = f.assets![0];
      f.placements = await M.model12Place(graph(), r, a.name, a.dimensions, 1);
      step('tool_9 execute', 'adding the object');
      f.graphVersion = execute({ kind: 'add', asset: a, placement: f.placements[0], label: a.name, description: f.description! }).version;
    } else if (r.intent === 'add') {
      f.process = 'P9';
      await generateAssets(f, step, 3);
      await_(f, 'asset');
    } else if (r.intent === 'move') {
      f.process = 'P10';
      step('tool_8 match', 'finding the object');
      f.matchedObject = T.tool8MatchObject(graph(), r);
      step('model_12 generate~', '3 candidate placements');
      const o = f.matchedObject;
      f.placements = await M.model12Place(graph(), r, `${o.label} (${o.id})`, o.size.map((v) => v * o.scale) as [number, number, number], 3, o.id);
      await_(f, 'placement');
    } else if (r.intent === 'modify') {
      f.process = chooseOptions ? 'P12' : 'P11';
      step('model_12 generate~', chooseOptions ? '3 candidate edits' : 'edit');
      f.edits = await M.model12Edit(graph(), r, chooseOptions ? 3 : 1);
      if (chooseOptions) return await_(f, 'edit');
      step('tool_9 execute', 'applying the edit');
      f.graphVersion = execute({ kind: 'edit', edit: f.edits[0] }).version;
    } else {
      f.process = chooseOptions ? 'P14' : 'P13';
      step('model_12 select', chooseOptions ? 'candidate objects' : 'matching objects');
      f.selections = await M.model12Select(graph(), r, chooseOptions ? 'candidates' : 'all');
      if (!f.selections.length) throw new Error('No objects matched the command.');
      if (chooseOptions) return await_(f, 'selection');
      step('tool_9 execute', `applying to ${f.selections.length} object(s)`);
      for (const s of f.selections) f.graphVersion = applySelection(s).version;
    }
  });
  return f;
}

function applySelection(s: SelectionRecord): SceneGraph {
  if (s.action === 'edit') return execute({ kind: 'edit', edit: s.edit! });
  return execute({ kind: 'action', objectId: s.objectId, action: s.action });
}

/** Human select steps of P9, P10, P12, P14. */
export function chooseOption(id: string, index: number): FlowView {
  const f = flows.get(id);
  if (!f || f.status !== 'awaiting') throw new Error('Flow is not waiting for a choice');
  const pick = <T>(arr: T[] | undefined) => {
    const v = arr?.[index];
    if (v === undefined) throw new Error('Invalid option');
    return v;
  };
  if (f.awaiting === 'asset') {
    f.chosenAsset = pick(f.assets); // r35
    f.steps.push({ id: 'human select', status: 'done', detail: f.chosenAsset.name });
    run(f, async (step) => {
      step('model_12 generate~', '3 candidate placements');
      const a = f.chosenAsset!;
      f.placements = await M.model12Place(graph(), f.record!, a.name, a.dimensions, 3);
      await_(f, 'placement');
    });
  } else if (f.awaiting === 'placement') {
    const p = pick(f.placements); // r37 / r43
    f.steps.push({ id: 'human select', status: 'done', detail: p.rationale });
    f.steps.push({ id: 'tool_9 execute', status: 'done' });
    f.graphVersion = (
      f.process === 'P9'
        ? execute({ kind: 'add', asset: f.chosenAsset!, placement: p, label: f.chosenAsset!.name, description: f.description! })
        : execute({ kind: 'move', objectId: f.matchedObject!.id, placement: p })
    ).version;
    f.status = 'done';
    f.awaiting = undefined;
  } else if (f.awaiting === 'edit') {
    const e = pick(f.edits); // r49
    f.steps.push({ id: 'human select', status: 'done', detail: e.rationale }, { id: 'tool_9 execute', status: 'done' });
    f.graphVersion = execute({ kind: 'edit', edit: e }).version;
    f.status = 'done';
    f.awaiting = undefined;
  } else if (f.awaiting === 'selection') {
    const s = pick(f.selections); // r55
    f.steps.push({ id: 'human select', status: 'done', detail: s.objectId }, { id: 'tool_9 execute', status: 'done' });
    f.graphVersion = applySelection(s).version;
    f.status = 'done';
    f.awaiting = undefined;
  }
  return f;
}
