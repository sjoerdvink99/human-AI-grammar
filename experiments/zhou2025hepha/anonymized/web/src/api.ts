import type { ConditionDiagnostic, Project, Rule } from "../../shared/types.ts";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? res.statusText), { body });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  project: () => req<Project>("/api/project"),
  reset: () => req<Project>("/api/reset", { method: "POST" }),
  demo: () => req<Project>("/api/demo", { method: "POST" }),
  upload: (files: FileList, kind: "dataset" | "reference", label?: string) => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("files", f);
    fd.append("kind", kind);
    if (label) fd.append("label", label);
    return req<Project>("/api/images", { method: "POST", body: fd });
  },
  deleteImage: (id: string) => req<Project>(`/api/images/${id}`, { method: "DELETE" }),
  setLabels: (vocabulary: string[], gold?: Record<string, string>) => req<Project>("/api/labels", json("PUT", { vocabulary, gold })),
  extract: (attributeSpec: Project["attributeSpec"], extractionConfig: Project["extractionConfig"]) =>
    req<Project>("/api/extract", json("POST", { attributeSpec, extractionConfig })),
  assign: (imageIds: string[], label: string | null) => req<Project>("/api/assign", json("POST", { imageIds, label })),
  diagnose: () => req<ConditionDiagnostic[]>("/api/diagnose"),
  checkRules: (source: string) =>
    req<{ rules: Rule[]; errors: { line: number; message: string }[] }>("/api/rules/check", json("POST", { source })),
  applyRules: (source: string) => req<Project>("/api/rules/apply", json("POST", { source })),
  setRound: (n: number) => req<Project>(`/api/rounds/${n}/current`, { method: "POST" }),
};
