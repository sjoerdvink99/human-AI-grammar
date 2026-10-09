import { useCallback, useEffect, useState } from "react";
import { extractAttention } from "../../shared/attention.ts";
import type { Generation, VersionKind, VersionRecord } from "../../shared/types.ts";

const KEY = "systemx.v1";

interface Persisted {
  versionRecords: VersionRecord[];
  currentId: string | null;
  prompt: string;
  initialPrompt: string;
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { versionRecords: [], currentId: null, prompt: "", initialPrompt: "" };
}

/**
 * tool_3 extract + tool_1 compose / expand: turn a model_2 generation into a version record.
 * (tool_1 translate — the saliency view — is rendered from the record by <SaliencyView>.)
 */
export function composeVersionRecord(
  prompt: string,
  gen: Generation,
  kind: VersionKind,
  parentId: string | null,
  extra: Partial<VersionRecord> = {},
): VersionRecord {
  const { attentionMaps, tokenSaliency } = extractAttention(gen.crossAttention);
  return {
    id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    parentId,
    kind,
    createdAt: Date.now(),
    prompt,
    svg: gen.svg,
    crossAttention: gen.crossAttention,
    attentionMaps,
    tokenSaliency,
    ...extra,
  };
}

export function useAppState() {
  const [s, setS] = useState<Persisted>(load);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* quota: keep in memory */ }
  }, [s]);

  const current = s.versionRecords.find((v) => v.id === s.currentId) ?? null;

  /** tool_1 expand / compose: add a version and make it the current image. */
  const addVersion = useCallback((v: VersionRecord) => {
    setS((p) => ({ ...p, versionRecords: [...p.versionRecords, v], currentId: v.id, prompt: v.prompt }));
  }, []);

  const setPrompt = useCallback((prompt: string) => setS((p) => ({ ...p, prompt })), []);
  const setInitialPrompt = useCallback((initialPrompt: string) => setS((p) => ({ ...p, initialPrompt })), []);
  const setCurrent = useCallback((id: string) => setS((p) => ({ ...p, currentId: id, prompt: p.versionRecords.find((v) => v.id === id)?.prompt ?? p.prompt })), []);
  const reset = useCallback(() => setS({ versionRecords: [], currentId: null, prompt: "", initialPrompt: "" }), []);

  return { ...s, current, addVersion, setPrompt, setInitialPrompt, setCurrent, reset };
}

export type AppState = ReturnType<typeof useAppState>;
