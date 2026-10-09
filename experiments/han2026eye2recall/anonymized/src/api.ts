// Client side of the model steps.
import type { PromptRecord, SessionSummary } from "./types.ts";
import { promptText } from "./tools/compose.ts";

/** model_1 generate~ */
export async function generate(rec: PromptRecord): Promise<{ text: string; json?: unknown }> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: rec.system, prompt: promptText(rec), json: rec.json }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `generate failed (${res.status})`);
  const text = String(body.text ?? "").trim();
  if (!rec.json && !text) throw new Error("model returned empty text");
  return { text: stripMarkdown(text), json: body.json };
}

export function stripMarkdown(t: string): string {
  return t.replace(/[*_#`>]+/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** validate r22 */
export function parseSummary(json: unknown): SessionSummary {
  const o = (json ?? {}) as Record<string, unknown>;
  if (typeof o.summary !== "string" || !o.summary.trim()) throw new Error("summary missing in model output");
  return {
    summary: stripMarkdown(o.summary),
    nextImageId: typeof o.nextImageId === "string" ? o.nextImageId : "",
    reason: typeof o.reason === "string" ? stripMarkdown(o.reason) : "",
  };
}

/** model_2 translate: text -> audio. Returns an object URL, or null when server TTS is unavailable. */
export async function speak(text: string): Promise<string | null> {
  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw new Error("tts unavailable");
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

/** play an audio artifact; falls back to browser speech synthesis when there is no audio file */
export function play(audioUrl: string | null, text: string): Promise<void> {
  return new Promise((resolve) => {
    if (audioUrl) {
      const a = new Audio(audioUrl);
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.play().catch(() => resolve());
    } else if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = () => resolve();
      u.onerror = () => resolve();
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } else resolve();
  });
}
