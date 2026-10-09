import type {
  Assessment,
  AssessmentModel,
  Dimension,
  Exercise,
  FeatureFeedback,
  FeatureTable,
  PatientSession,
  QualityPrediction,
  RulesVersion,
  Side,
  TherapistAssessment,
  TrainingAnnotation,
} from "../../server/src/types.ts";

export * from "../../server/src/types.ts";

export interface SessionSummary {
  id: string;
  patient: string;
  exercise: Exercise;
  side: Side;
  createdAt: string;
  hasVideo: boolean;
  assessed: boolean;
  rulesVersion: number | null;
  predictions: QualityPrediction | null;
  therapistDone: boolean;
}

export interface AppState {
  exercises: Record<Exercise, string>;
  training: {
    source: "demo" | "upload";
    sessions: { session_id: string; exercise: Exercise; side: Side; frames: number }[];
    training_annotations: TrainingAnnotation[];
    training_features: FeatureTable | null;
  } | null;
  assessment_model: AssessmentModel | null;
  assessment_rules: RulesVersion[];
  sessions: SessionSummary[];
}

export interface Job {
  id: string;
  status: "running" | "done" | "error";
  steps: string[];
  error?: string;
  result?: unknown;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body as T;
}
const post = <T,>(url: string, body?: unknown) =>
  req<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

export const api = {
  state: () => req<AppState>("/api/state"),
  demoTraining: (n: number) => post("/api/training/demo", { n }),
  uploadTraining: (form: FormData) => req("/api/training/upload", { method: "POST", body: form }),
  train: () => post<Job>("/api/training/train"),
  job: (id: string) => req<Job>(`/api/jobs/${id}`),
  demoSessions: () => post("/api/sessions/demo"),
  uploadSession: (form: FormData) => req<SessionSummary>("/api/sessions/upload", { method: "POST", body: form }),
  uploadVideo: (id: string, form: FormData) => req<SessionSummary>(`/api/sessions/${id}/video`, { method: "POST", body: form }),
  session: (id: string) =>
    req<{ session: PatientSession; summary: SessionSummary; assessment: Assessment | null; currentRulesVersion: number }>(`/api/sessions/${id}`),
  assess: (id: string) => post<Job>(`/api/sessions/${id}/assess`),
  therapistAssessment: (id: string, body: { labels: Record<Dimension, string | null>; notes: string }) =>
    post<TherapistAssessment>(`/api/sessions/${id}/therapist-assessment`, body),
  feedback: (id: string, fb: FeatureFeedback) => post<Assessment>(`/api/sessions/${id}/feedback`, fb),
  reset: () => post("/api/reset"),
};

/** Poll a background job until it finishes, reporting progress. */
export async function waitForJob(job: Job, onProgress: (j: Job) => void): Promise<Job> {
  let j = job;
  onProgress(j);
  while (j.status === "running") {
    await new Promise((r) => setTimeout(r, 800));
    j = await api.job(j.id);
    onProgress(j);
  }
  if (j.status === "error") throw new Error(j.error);
  return j;
}
