// Typed client for the per-transformation API.
import type { EditType, ImagePrompts, Profile, TermRecord, TermScores, TermSelection } from "../shared/types";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || json.error) throw new Error(json.error || `HTTP ${res.status}`);
  return json.result as T;
}

export const api = {
  tool1Extract: (text: string, profile?: Profile) => post<TermRecord>("/api/tool1/extract", { text, profile }),
  model1Assign: (b: { instruction: string; record: TermRecord; imageDescription?: string }) => post<TermScores>("/api/model1/assign", b),
  model1SelectPair: (b: { instruction: string; record: TermRecord; scores: TermScores }) =>
    post<{ subject: TermSelection; metaphor: TermSelection }>("/api/model1/select-pair", b),
  model1SelectOne: (b: { record: TermRecord; scores?: TermScores; imageDescription?: string; profile?: Profile; instruction?: string }) =>
    post<TermSelection>("/api/model1/select-one", b),
  model2GenerateIdeas: (b: { subject: TermSelection; metaphor?: TermSelection; profile?: Profile }) => post<string[]>("/api/model2/generate", b),
  model2GenerateEditIdeas: (b: { image: string; imageDescription: string; selection: TermSelection }) =>
    post<string[]>("/api/model2/generate-edit-ideas", b),
  model2Expand: (idea: string) => post<string>("/api/model2/expand", { idea }),
  model3ExpandScene: (concept: string) => post<string>("/api/model3/expand-scene", { concept }),
  model3ExpandEdit: (image: string, request: string) => post<string>("/api/model3/expand-edit", { image, request }),
  model3GenerateCopy: (b: { image: string; caption: string; request: string }) => post<string[]>("/api/model3/generate-copy", b),
  model3ExpandConcept: (profile: Profile, idea: string) => post<string>("/api/model3/expand-concept", { profile, idea }),
  model4TranslatePrompts: (scene: string, styleNotes: string) => post<ImagePrompts>("/api/model4/translate-prompts", { scene, styleNotes }),
  model4SelectEditType: (image: string, edit: string) => post<EditType>("/api/model4/select-edit-type", { image, edit }),
  model4TranslateEdit: (b: { image: string; edit: string; editType: EditType }) => post<string>("/api/model4/translate-edit", b),
  model5ExtractProfile: (document: string) => post<Profile>("/api/model5/extract", { document }),
  model6GenerateImage: (p: ImagePrompts) => post<string>("/api/model6/generate", p),
  model7Modify: (b: { image: string; editType: EditType; instruction: string }) => post<string>("/api/model7/modify", b),
  model8Describe: (image: string) => post<string>("/api/model8/describe", { image }),
};
