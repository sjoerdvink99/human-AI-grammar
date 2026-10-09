// tool_2: interactive tree visualization — the server side keeps the thinking_map tree.
// Every compose returns a new version (thinking_map_1 → _2 → …); earlier versions are kept.
import type { Feature, MapNode, ThinkingMap } from "../../shared/types.ts";
import { newId, state } from "../store.ts";

function commit(nodes: MapNode[]): ThinkingMap {
  state.mapHistory.push(state.map);
  if (state.mapHistory.length > 50) state.mapHistory.shift();
  state.map = { version: state.map.version + 1, nodes };
  return state.map;
}

const children = (parentId: string | null) => state.map.nodes.filter((n) => n.parentId === parentId);

/** P2 [tool_2 compose]: kansei_word → thinking_map with a root word node (= initial focus_word) */
export function mapStart(word: string): { map: ThinkingMap; rootId: string } {
  const existing = state.map.nodes.find((n) => n.parentId === null && n.type === "word" && n.label === word);
  if (existing) return { map: state.map, rootId: existing.id };
  const node: MapNode = { id: newId("n"), parentId: null, type: "word", label: word, role: "root" };
  return { map: commit([...state.map.nodes, node]), rootId: node.id };
}

/** P2 [tool_2 compose]: suggested_words → children of the focus word */
export function mapAddWords(parentId: string, words: { word: string; rationale: string }[]): ThinkingMap {
  const nodes = words.map<MapNode>((w) => ({ id: newId("n"), parentId, type: "word", label: w.word, rationale: w.rationale, role: "suggested" }));
  return commit([...state.map.nodes, ...nodes]);
}

/** P3/P4/P5 [tool_2 compose]: images → children of a node */
export function mapAddImages(parentId: string | null, images: { imageId: string; label: string }[], role: MapNode["role"]): ThinkingMap {
  const present = new Set(children(parentId).map((n) => n.imageId));
  const nodes = images
    .filter((i) => !present.has(i.imageId))
    .map<MapNode>((i) => ({ id: newId("n"), parentId, type: "image", label: i.label, imageId: i.imageId, role }));
  return commit([...state.map.nodes, ...nodes]);
}

/** P3/P5 [tool_2 compose]: reference_features / imported_features → children of the image node */
export function mapAddFeatures(imageNodeId: string, features: Feature[]): ThinkingMap {
  const kept = state.map.nodes.filter((n) => !(n.parentId === imageNodeId && n.type === "feature"));
  const nodes = features.map<MapNode>((f) => ({ id: newId("n"), parentId: imageNodeId, type: "feature", label: f.component, feature: f }));
  state.mapHistory.push(state.map);
  state.map = { version: state.map.version + 1, nodes: [...kept, ...nodes] };
  return state.map;
}

/** P5: group node holding external (uploaded) references */
export function externalGroupId(): string {
  let g = state.map.nodes.find((n) => n.type === "group" && n.role === "uploaded");
  if (!g) {
    g = { id: newId("n"), parentId: null, type: "group", label: "External references", role: "uploaded" };
    commit([...state.map.nodes, g]);
  }
  return g.id;
}

/** root → node chain of word labels (kansei_path) */
export function wordPath(nodeId: string): string[] {
  const out: string[] = [];
  let n = state.map.nodes.find((x) => x.id === nodeId);
  while (n) {
    if (n.type === "word") out.unshift(n.label);
    const pid: string | null = n.parentId;
    n = pid ? state.map.nodes.find((x) => x.id === pid) : undefined;
  }
  return out;
}
