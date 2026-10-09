import type { Project, SpeechCategory, SpeechLabel, Transcript } from "../shared/types.ts";

/** [model assign] — calls the intent recognition classifier on the backend. */
export async function classifySpeech(transcripts: Transcript[], categories: SpeechCategory[]): Promise<SpeechLabel[]> {
  if (transcripts.length === 0) return [];
  const res = await fetch("/api/classify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcripts, categories }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `classify failed (${res.status})`);
  return body.labels as SpeechLabel[];
}

export async function loadProject(): Promise<Project | null> {
  const res = await fetch("/api/project");
  return res.ok ? res.json() : null;
}

export async function saveProject(p: Project): Promise<void> {
  await fetch("/api/project", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
}
