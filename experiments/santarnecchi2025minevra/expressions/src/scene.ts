// vr_scene state with version history. genai_scene / sketchfab_scene are versions of this same document:
// tool_3 compose adds an object (…_scene_1), human modify edits it (…_scene_2), and the result is the
// vr_scene for the next request.
import type { Asset, Environment, ObjectSource, SceneDoc, SceneObject, Vec3 } from "../shared/types.ts";
import { isEnvironment } from "../shared/types.ts";

const KEY = "systemx.vr_scene";
const MAX_HISTORY = 50;

type Listener = (doc: SceneDoc, reason: string) => void;

export class SceneStore {
  doc: SceneDoc;
  private history: SceneDoc[] = [];
  private listeners: Listener[] = [];

  constructor() {
    this.doc = load() ?? { environment: "forest", objects: [] };
  }

  onChange(fn: Listener) {
    this.listeners.push(fn);
  }

  get canUndo() {
    return this.history.length > 0;
  }

  private commit(next: SceneDoc, reason: string) {
    this.history.push(this.doc);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.doc = next;
    save(next);
    for (const l of this.listeners) l(next, reason);
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return;
    this.doc = prev;
    save(prev);
    for (const l of this.listeners) l(prev, "undo");
  }

  setEnvironment(environment: Environment) {
    if (environment === this.doc.environment) return;
    this.commit({ ...this.doc, environment }, "environment");
  }

  /** [tool_3 compose]: generated_model / retrieved_model + vr_scene -> genai_scene / sketchfab_scene. */
  addObject(asset: Asset, name: string, source: ObjectSource, position: Vec3, scale: number): SceneObject {
    const obj: SceneObject = {
      id: crypto.randomUUID(),
      name,
      source,
      asset,
      position,
      rotation: [0, 0, 0],
      scale: [scale, scale, scale],
    };
    this.commit({ ...this.doc, objects: [...this.doc.objects, obj] }, "add");
    return obj;
  }

  /** [human modify]: move / rotate / scale an object. */
  updateTransform(id: string, t: Pick<SceneObject, "position" | "rotation" | "scale">) {
    this.commit(
      { ...this.doc, objects: this.doc.objects.map((o) => (o.id === id ? { ...o, ...t } : o)) },
      "transform",
    );
  }

  /** [human modify]: remove an object. */
  remove(id: string) {
    this.commit({ ...this.doc, objects: this.doc.objects.filter((o) => o.id !== id) }, "remove");
  }

  replace(doc: SceneDoc) {
    this.commit(doc, "import");
  }
}

function load(): SceneDoc | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return parseSceneDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

function save(doc: SceneDoc) {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc));
  } catch {
    /* quota: ignore */
  }
}

export function parseSceneDoc(raw: unknown): SceneDoc {
  const r = raw as SceneDoc;
  if (!r || !isEnvironment(r.environment) || !Array.isArray(r.objects)) throw new Error("not a scene file");
  return r;
}
