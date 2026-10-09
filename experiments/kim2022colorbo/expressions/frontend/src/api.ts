import type { ColorEmbedding, Layer, LayerChoice, Request, Round, TrainingPalette, CaptureSource } from "./types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).detail ?? msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  trainingPalettes: () => req<TrainingPalette[]>("/api/training_palettes"),
  colorEmbedding: () => req<ColorEmbedding>("/api/color_embedding"),
  /** Process 1: [model train] */
  train: (file?: File) => {
    const fd = new FormData();
    if (file) fd.append("file", file);
    return req<ColorEmbedding>("/api/color_embedding/train", { method: "POST", body: fd });
  },
  /** Process 2: [tool_2 modify] -> [tool_2 extract] -> [tool_2 compose] */
  startRound: (capture: string, request: Request, source: CaptureSource) =>
    req<Round>("/api/rounds", json({ capture, request, source })),
  /** Process 2: [model match] -> [tool_2 select] -> [tool_2 modify] */
  match: (id: string) => req<Round>(`/api/rounds/${id}/match`, { method: "POST" }),
  /** Process 3: [tool_2 select] */
  selectCompletion: (id: string, index: number) =>
    req<{ selected_completion: string; projected_view: string }>(`/api/rounds/${id}/select_completion`, json({ index })),
  /** Process 4: [tool_2 decompose] -> [tool_2 select] */
  layer: (id: string, choice: LayerChoice) =>
    req<{ layers: Layer[]; selected_index: number | null; selected_layer: string | null; projected_view: string | null }>(
      `/api/rounds/${id}/layer`,
      json(choice),
    ),
};
