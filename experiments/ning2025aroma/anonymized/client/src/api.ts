// Typed client for the backend. Types mirror server/types.ts (imported type-only).
import type {
  ClipSelection,
  DialogueEntry,
  Evaluation,
  FrameCaption,
  Keyframe,
  MatchedContext,
  PipelineStatus,
  QuestionType,
  RefinementType,
  Session,
  SpeechSegment,
  VideoAsset,
  VideoIndex,
} from "../../server/types";
import type { HistoryMatch } from "../../server/tools/tool6";

export type { ClipSelection, DialogueEntry, Evaluation, HistoryMatch, MatchedContext, PipelineStatus, QuestionType, RefinementType, Session, VideoAsset, VideoIndex };

export interface VideoDetail {
  asset?: VideoAsset;
  index?: VideoIndex;
  status?: PipelineStatus;
  artifacts?: { r2: string; r4: Keyframe[]; r5: FrameCaption[]; r6: SpeechSegment[] };
}

async function j<T>(res: Promise<Response>): Promise<T> {
  const r = await res;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body as T;
}
const post = <T>(url: string, body: unknown) =>
  j<T>(fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

export const api = {
  listVideos: () => j<{ asset: VideoAsset; status?: PipelineStatus }[]>(fetch("/api/videos")),
  getVideo: (id: string) => j<VideoDetail>(fetch(`/api/videos/${id}`)),
  uploadVideo: (video: File, subtitles?: File) => {
    const fd = new FormData();
    fd.append("video", video);
    if (subtitles) fd.append("subtitles", subtitles);
    return j<{ asset: VideoAsset }>(fetch("/api/videos", { method: "POST", body: fd }));
  },
  createSession: (videoId: string) => post<Session>("/api/sessions", { videoId }),
  transcribe: (audio: Blob) => {
    const fd = new FormData();
    fd.append("audio", audio, "command.webm");
    return j<{ text: string }>(fetch("/api/transcribe", { method: "POST", body: fd }));
  },
  checkin: (sessionId: string, snapshot: Blob, note?: string) => {
    const fd = new FormData();
    fd.append("snapshot", snapshot, "snapshot.jpg");
    if (note) fd.append("note", note);
    return j<{ r10: string; r11: Evaluation; r12: string; session: Session }>(fetch(`/api/sessions/${sessionId}/checkin`, { method: "POST", body: fd }));
  },
  ask: (sessionId: string, question: string) =>
    post<{ r15: string; r16: QuestionType; r17: MatchedContext; r18: string; r19: string; entry: DialogueEntry; session: Session }>(`/api/sessions/${sessionId}/ask`, { question }),
  refine: (sessionId: string, entryId: string, instruction: string) =>
    post<{ r22: string; r23: RefinementType; r19: string; entry: DialogueEntry; session: Session }>(`/api/sessions/${sessionId}/refine`, { entryId, instruction }),
  history: (sessionId: string, question: string) => post<{ r26: string; r27: HistoryMatch; r28: string }>(`/api/sessions/${sessionId}/history`, { question }),
  locate: (sessionId: string, request: string) => post<{ r31: string; r32: ClipSelection }>(`/api/sessions/${sessionId}/locate`, { request }),
};
