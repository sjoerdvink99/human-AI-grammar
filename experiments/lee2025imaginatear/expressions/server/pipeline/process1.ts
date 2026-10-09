// Process 1: rgb_frames_1 + depth_maps_1 + camera_poses_1 → … → scene_graph_1
import type { CaptureFrame, ProgressEvent, SceneGraph } from "../../shared/types.ts";
import { decodeDepth, decodePng, encodeDepth, encodePng } from "./image.ts";
import { model1Modify, model2Extract, model3Extract, model4Assign } from "./models.ts";
import { tool1Compose, tool2Select, tool3Extract, tool4Compose, tool5Cluster, tool6Extract } from "./tools.ts";
import type { ScanArtifacts } from "../state.ts";

export async function runProcess1(input: CaptureFrame[], emit: (e: ProgressEvent) => void): Promise<{ scan: ScanArtifacts; sceneGraph: SceneGraph }> {
  if (!input.length) throw new Error("no frames");
  const step = async <T>(name: string, fn: () => Promise<T> | T, summary: (r: T) => string): Promise<T> => {
    emit({ step: name, status: "start" });
    try {
      const r = await fn();
      emit({ step: name, status: "done", detail: summary(r) });
      return r;
    } catch (e) {
      emit({ step: name, status: "error", detail: String(e) });
      throw e;
    }
  };
  const rgb1 = input.map((f) => decodePng(f.rgbPng));
  const depth1 = input.map((f) => decodeDepth(f.depth));
  const poses = input.map((f) => f.pose);
  const { width: w, height: h } = rgb1[0];
  const vfov = (2 * Math.atan(h / 2 / poses[0].fy) * 180) / Math.PI;
  const camHeight = poses.reduce((s, p) => s + p.position[1], 0) / poses.length;

  const m1 = await step("model_1 modify", () => model1Modify(rgb1), (r) => `enhanced ${r.enhanced.length} frames (mean exposure ×${(r.params.reduce((s, p) => s + p.exposure, 0) / r.params.length).toFixed(2)})`);
  const rgb2 = m1.enhanced;
  const inferred = await step("model_2 extract", () => model2Extract(rgb2, vfov, camHeight), (r) => `${r.length} coarse depth maps`);
  const t1 = await step("tool_1 compose", () => tool1Compose(rgb2, depth1, inferred, poses), (r) => `${r.pointCloud.positions.length / 3} points; filled ${r.fillStats.reduce((s, f) => s + f.filled, 0)} missing depth pixels`);
  const masks1 = await step("model_3 extract", () => model3Extract(rgb2), (r) => `${r.length} object masks`);
  const masks2 = await step("tool_2 select", () => tool2Select(masks1, t1.completedDepth, w, h), (r) => `kept ${r.length} of ${masks1.length} masks`);
  const crops = await step("tool_3 extract", () => tool3Extract(masks2, rgb2), (r) => `${r.length} object + context crops`);
  const labels = await step("model_4 assign", () => model4Assign(crops.map((c) => ({ id: c.id, image: c.modelImage }))), (r) => `labels: ${[...new Set(r.values())].join(", ")}`);
  for (const m of masks2) m.label = labels.get(m.id);
  const cloud2 = await step("tool_4 compose", () => tool4Compose(t1.pointCloud, masks2, poses, t1.completedDepth, w, h), (r) => `${r.labels!.filter((l) => l >= 0).length} labelled points`);
  const t5 = await step("tool_5 cluster", () => tool5Cluster(cloud2), (r) => `${r.instances.length} object instances`);
  cloud2.instances = t5.pointInstances;
  const sceneGraph = await step("tool_6 extract", () => tool6Extract(cloud2, t5.instances), (r) => `${r.nodes.length} nodes, ${r.edges.length} edges`);

  const scan: ScanArtifacts = {
    createdAt: new Date().toISOString(),
    frames: input.map((f, k) => ({
      pose: f.pose,
      rgbRaw: f.rgbPng,
      rgbEnhanced: encodePng(rgb2[k]).toString("base64"),
      enhancement: m1.params[k],
      sensorDepth: f.depth,
      inferredDepth: inferred[k],
      completedDepth: encodeDepth(t1.completedDepth[k]),
      fill: t1.fillStats[k],
    })),
    rawMaskCount: masks1.length,
    masks: masks2,
    crops: crops.map((c) => ({ id: c.id, objectCrop: c.objectCrop.toString("base64"), contextCrop: c.contextCrop.toString("base64") })),
    pointCloud: { ...cloud2, positions: cloud2.positions.map((v) => +v.toFixed(3)), colors: cloud2.colors.map((v) => +v.toFixed(3)) },
    instances: t5.instances,
  };
  return { scan, sceneGraph };
}
