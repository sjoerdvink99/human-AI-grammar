// [tool_1 compose], [tool_1 select], [tool_1 modify]: scene recordings and speech review.
import type {
  Figurine, GestureLabel, Layout, SceneRecording, SceneRow, SpeechLabel, TrackedPose, Transcript,
} from "../../shared/types.ts";
import { NEAR_DISTANCE } from "./markers.ts";
import { regionAt } from "./projection.ts";

export interface ComposeInput {
  sceneId: string;
  name: string;
  durationMs: number;
  layout: Layout;
  trackedMotions: TrackedPose[];
  gestureLabels: GestureLabel[];
  transcripts: Transcript[];
  speechLabels: SpeechLabel[];
}

const LEAVE_DISTANCE = NEAR_DISTANCE * 1.3;

/** [tool_1 compose]: tracked motions + gestures + transcripts + speech labels → time-ordered scene table. */
export function composeScene(input: ComposeInput): SceneRecording {
  const { layout } = input;
  const poses = [...input.trackedMotions].sort((a, b) => a.t - b.t);
  const cur: Partial<Record<Figurine, TrackedPose>> = {};
  const region: Partial<Record<Figurine, string | null>> = {};
  let near = false;
  const rows: SceneRow[] = [];

  const snapshot = (t: number, actor: Figurine, event: SceneRow["event"], value: string, extra: Partial<SceneRow> = {}): SceneRow => ({
    t, actor, event, value,
    x: cur[actor]?.x ?? 0,
    y: cur[actor]?.y ?? 0,
    humanRegion: region.human ?? null,
    robotRegion: region.robot ?? null,
    near,
    ...extra,
  });

  // Discrete events from the pose stream.
  type Pending = { t: number; make: () => void };
  const events: Pending[] = [];
  let started = false;
  for (const p of poses) {
    events.push({
      t: p.t,
      make: () => {
        const prev = cur[p.figurine];
        cur[p.figurine] = p;
        const r = regionAt(layout, p.x, p.y);
        const changed = region[p.figurine] !== r;
        region[p.figurine] = r;
        if (!started && cur.human && cur.robot) {
          started = true;
          const d = Math.hypot(cur.human.x - cur.robot.x, cur.human.y - cur.robot.y);
          near = d < NEAR_DISTANCE;
          rows.push(snapshot(p.t, p.figurine, "start", `human@${region.human ?? "-"} robot@${region.robot ?? "-"}`));
          return;
        }
        if (!started) return;
        if (changed && prev && r) rows.push(snapshot(p.t, p.figurine, "enter", r));
        if (cur.human && cur.robot) {
          const d = Math.hypot(cur.human.x - cur.robot.x, cur.human.y - cur.robot.y);
          if (!near && d < NEAR_DISTANCE) {
            near = true;
            rows.push(snapshot(p.t, p.figurine, "approach", p.figurine === "human" ? "robot" : "human"));
          } else if (near && d > LEAVE_DISTANCE) {
            near = false;
            rows.push(snapshot(p.t, p.figurine, "leave", p.figurine === "human" ? "robot" : "human"));
          }
        }
      },
    });
  }
  for (const g of input.gestureLabels) events.push({ t: g.t, make: () => rows.push(snapshot(g.t, g.figurine, "gesture", g.gesture)) });
  const labelOf = new Map(input.speechLabels.map((l) => [l.utteranceId, l]));
  for (const tr of input.transcripts) {
    events.push({
      t: tr.t,
      make: () => rows.push(snapshot(tr.t, tr.speaker, "speech", tr.text, { speechLabel: labelOf.get(tr.utteranceId)?.category, utteranceId: tr.utteranceId })),
    });
  }
  // stable: poses before other events at the same timestamp
  events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i).forEach(({ e }) => e.make());

  return { id: input.sceneId, name: input.name, createdAt: Date.now(), durationMs: input.durationMs, rows, version: 1 };
}

/** [tool_1 select]: utterances that were not recognised or were flagged for review. */
export function selectUndefinedUtterances(labels: SpeechLabel[]): string[] {
  return labels.filter((l) => l.needsReview).map((l) => l.utteranceId);
}

/** [tool_1 modify]: writes the human-assigned speech labels into a new version of the scene recording. */
export function applySpeechLabels(scene: SceneRecording, labels: SpeechLabel[]): SceneRecording {
  const byId = new Map(labels.map((l) => [l.utteranceId, l.category]));
  return {
    ...scene,
    version: scene.version + 1,
    rows: scene.rows.map((r) => (r.utteranceId && byId.has(r.utteranceId) ? { ...r, speechLabel: byId.get(r.utteranceId) } : r)),
  };
}
