// Thin client for the per-transformation endpoints in server/index.ts.
import type {
  ContextRecord,
  ContextSelection,
  EditingMethod,
  ImageArtifact,
  Preferences,
  RelevanceVector,
} from '../../shared/types.ts';
import type { SensorReadings } from '../../server/contextTool.ts';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  extractContext: (sensors: SensorReadings) => post<{ context: ContextRecord }>('/api/context/extract', { sensors }),
  assign: (b: { request?: string; context: ContextRecord; photo_description?: string }) =>
    post<{ standard_vector: RelevanceVector; vice_vector: RelevanceVector }>('/api/context/assign', b),
  select: (b: {
    kind: 'default' | 'photo' | 'future';
    request?: string;
    context: ContextRecord;
    standard_vector?: RelevanceVector;
    vice_vector?: RelevanceVector;
    photo_description?: string;
    preferences?: Preferences;
  }) => post<{ selected_context: ContextSelection; alternate_context?: ContextSelection }>('/api/context/select', b),
  themes: (b: {
    kind: 'default' | 'photo' | 'future';
    request?: string;
    selected_context: ContextSelection;
    alternate_context?: ContextSelection;
    photo_description?: string;
    preferences?: Preferences;
  }) => post<{ themes: string[] }>('/api/themes', b),
  expandTopic: (topic: string) => post<{ topic_idea: string }>('/api/topic/expand', { topic }),
  ideation: (b: Record<string, unknown> & { kind: 'image' | 'revision' | 'photo' | 'future' }) => post<{ text: string }>('/api/ideation', b),
  diffusionPrompts: (b: { image_ideation: string; paint_request: string }) =>
    post<{ positive_prompt: string; negative_prompt: string }>('/api/prompts/diffusion', b),
  generateImage: (b: { positive_prompt: string; negative_prompt: string }) => post<{ image: ImageArtifact }>('/api/image/generate', b),
  describe: (b: { svg?: string; photo?: string }) => post<{ text: string }>('/api/vision/describe', b),
  editMethod: (b: { idea: string; image_kind: 'generated' | 'photo' }) => post<{ editing_model: EditingMethod }>('/api/edit/method', b),
  editPrompt: (b: { idea: string; editing_model: EditingMethod }) => post<{ edit_prompt: string }>('/api/edit/prompt', b),
  editImage: (b: Record<string, unknown>) => post<{ image: ImageArtifact }>('/api/image/edit', b),
  advice: (b: { svg: string; image_caption?: string; advice_request: string }) => post<{ suggestions: string[] }>('/api/advice', b),
  extractPreferences: (conversation_history: string) =>
    post<{ preferences: Preferences }>('/api/preferences/extract', { conversation_history }),
  getPreferences: async () => (await (await fetch('/api/preferences')).json()) as { preferences: Preferences | null },
  clearPreferences: async () => (await (await fetch('/api/preferences', { method: 'DELETE' })).json()) as { preferences: null },
};

export const svgToDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
