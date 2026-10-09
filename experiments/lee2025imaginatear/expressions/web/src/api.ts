import type { ActionPlan, BrainstormIdea, CaptureFrame, Mesh, Placement, Pose, PoseUpdate, ProgressEvent, RemovalTarget, RemoveInstruction, SceneGraph, Vec3 } from "../../shared/types";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

export interface BrainstormEntry { request: string; mode: "idea" | "suggestions"; idea?: BrainstormIdea; suggestions?: string[]; at: string }
export interface AppState {
  sceneGraph: SceneGraph | null;
  versions: number;
  generatedMeshes: Mesh[];
  manualIdeas: string[];
  brainstorm: BrainstormEntry[];
  selectedIdea: string | null;
  hasScan: boolean;
}

export const api = {
  state: () => req<AppState>("GET", "/api/state"),
  scan: () => req<import("./scanTypes").ScanArtifacts | null>("GET", "/api/scan"),
  reset: () => req("POST", "/api/reset"),
  async process1(frames: CaptureFrame[], onEvent: (e: ProgressEvent) => void) {
    const r = await fetch("/api/process1", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frames }) });
    const reader = r.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onEvent(JSON.parse(line));
      }
    }
  },
  setManualIdeas: (ideas: string[]) => req<{ manualIdeas: string[] }>("POST", "/api/ideas/manual", { ideas }),
  selectIdea: (idea: string | null) => req<{ selectedIdea: string | null }>("POST", "/api/ideas/select", { idea }),
  model6: (request: string, mode: "idea" | "suggestions") => req<BrainstormEntry>("POST", "/api/model6/generate", { request, mode }),
  model7: (request: string, userPose: Pose | null) => req<ActionPlan>("POST", "/api/model7/assign", { request, userPose }),
  tool8Execute: () => req<Mesh[]>("GET", "/api/tool8/execute"),
  tool8Match: (plan: ActionPlan) => req<{ mesh: Mesh; score: number }>("POST", "/api/tool8/match", { plan }),
  tool9Extract: (plan: ActionPlan) => req<{ assetPrompt: string }>("POST", "/api/tool9/extract", { plan }),
  model8: (assetPrompt: string) => req<{ boostedPrompt: string }>("POST", "/api/model8/expand", { assetPrompt }),
  model9: (boostedPrompt: string, variant?: { index: number; of: number }) => req<{ svg: string }>("POST", "/api/model9/generate", { boostedPrompt, variant }),
  model10: (svg: string) => req<{ svg: string }>("POST", "/api/model10/extract", { svg }),
  model11: (svg: string, plan: ActionPlan) => req<Mesh>("POST", "/api/model11/translate", { svg, plan }),
  model12Place: (meshId: string, plan: ActionPlan, count: number) => req<Placement[]>("POST", "/api/model12/place", { meshId, plan, count }),
  model12PoseUpdate: (plan: ActionPlan, count: number) => req<PoseUpdate[]>("POST", "/api/model12/pose-update", { plan, count }),
  model12SelectRemoval: (plan: ActionPlan, mode: "targets" | "options") => req<RemovalTarget[]>("POST", "/api/model12/select-removal", { plan, mode }),
  tool9Execute: (op:
    | { type: "add"; meshId: string; placement: { position: Vec3; yawDeg: number; scale: number } }
    | { type: "pose"; objectId: string; position: Vec3; yawDeg: number; scale: number; hidden?: boolean }
    | { type: "remove"; nodeIds: string[]; instruction: RemoveInstruction }) => req<{ sceneGraph: SceneGraph }>("POST", "/api/tool9/execute", op),
};
