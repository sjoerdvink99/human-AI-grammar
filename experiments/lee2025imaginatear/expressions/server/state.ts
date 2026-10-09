// Persistent application state (JSON files in data/).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Enhancement } from "./pipeline/models.ts";
import type { BrainstormIdea, CameraPose, Instance3D, Mask2D, Mesh, PointCloud, SceneGraph } from "../shared/types.ts";

const DIR = join(process.cwd(), "data");
mkdirSync(DIR, { recursive: true });

/** Everything process 1 produced, kept for inspection in the Scan view. */
export interface ScanArtifacts {
  createdAt: string;
  frames: {
    pose: CameraPose;
    rgbRaw: string; // rgb_frames_1 (png b64)
    rgbEnhanced: string; // rgb_frames_2
    enhancement: Enhancement; // model_1 parameters
    sensorDepth: string; // depth_maps_1 (f32 b64)
    inferredDepth: number[][]; // inferred_depth_1 grid
    completedDepth: string; // depth_maps_2
    fill: { scale: number; filled: number };
  }[];
  rawMaskCount: number; // |masks_1|
  masks: Mask2D[]; // masks_2 with semantic_labels_1
  crops: { id: string; objectCrop: string; contextCrop: string }[]; // object_crops_1, context_crops_1
  pointCloud: PointCloud; // point_cloud_2 (labels + instances)
  instances: Instance3D[]; // masks_3
}

export interface Session {
  sceneGraphs: SceneGraph[]; // every version, last = current
  generatedMeshes: Mesh[];
  manualIdeas: string[]; // manual_ideas_1
  brainstorm: { request: string; mode: "idea" | "suggestions"; idea?: BrainstormIdea; suggestions?: string[]; at: string }[];
  selectedIdea: string | null; // selected_idea_1
}

const empty = (): Session => ({ sceneGraphs: [], generatedMeshes: [], manualIdeas: [], brainstorm: [], selectedIdea: null });

function load<T>(file: string, fallback: T): T {
  const p = join(DIR, file);
  if (!existsSync(p)) return fallback;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export const store = {
  session: load<Session>("session.json", empty()),
  scan: load<ScanArtifacts | null>("scan.json", null),
  saveSession() {
    writeFileSync(join(DIR, "session.json"), JSON.stringify(this.session));
  },
  saveScan() {
    writeFileSync(join(DIR, "scan.json"), JSON.stringify(this.scan));
  },
  reset() {
    this.session = empty();
    this.scan = null;
    this.saveSession();
    this.saveScan();
  },
  currentGraph(): SceneGraph | null {
    return this.session.sceneGraphs.at(-1) ?? null;
  },
};
