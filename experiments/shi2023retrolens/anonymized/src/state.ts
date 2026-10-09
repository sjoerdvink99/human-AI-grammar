// Application state, named after the design identifiers (version suffixes dropped).
import { useEffect, useMemo, useState } from "react";
import { analyzeCode } from "./shared/tools/analyze";
import {
  defaultGenConfig,
  defaultGroupQuery,
  emptyFlowchart,
  type Flowchart,
  type GenConfig,
  type GroupQuery,
} from "./shared/types";
import { SAMPLE_CODE } from "./sample";

/** One version of r5 (flowchart). `tag` names its design version: r5_1, r5_2, r5_3. */
export interface FlowchartVersion {
  tag: "r5_1" | "r5_2" | "r5_3";
  note: string;
  flowchart: Flowchart;
  at: number;
}

export interface Generation {
  candidates: Flowchart[]; // r7*
  scores: number[]; // r8*
  rationales: string[];
  warnings: string[];
  autoSelected: number; // index chosen by [tool_3 select]
  at: number;
}

interface Persisted {
  code: string; // r1
  startFlowchart: Flowchart; // r5_1
  versions: FlowchartVersion[]; // r5 history (r5_2, r5_3, loop rounds of process 5)
  currentVersion: number; // -1 → r5_1
  genConfig: GenConfig; // r6
  generations: Generation[]; // rounds of process 2 (latest last)
  groupQuery: GroupQuery; // r12
}

const KEY = "code-flowchart-workspace-v1";

function load(): Persisted {
  const fallback: Persisted = {
    code: SAMPLE_CODE,
    startFlowchart: emptyFlowchart(),
    versions: [],
    currentVersion: -1,
    genConfig: defaultGenConfig,
    generations: [],
    groupQuery: defaultGroupQuery,
  };
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

export function useAppState() {
  const [s, setS] = useState<Persisted>(load);
  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(s)), 300);
    return () => clearTimeout(t);
  }, [s]);

  // Process 1 runs automatically (debounced) whenever r1 changes.
  const [analysedCode, setAnalysedCode] = useState(s.code);
  useEffect(() => {
    const t = setTimeout(() => setAnalysedCode(s.code), 250);
    return () => clearTimeout(t);
  }, [s.code]);
  const analysis = useMemo(() => analyzeCode(analysedCode), [analysedCode]); // r2, r3, r4

  const flowchart: Flowchart = s.currentVersion < 0 ? s.startFlowchart : s.versions[s.currentVersion].flowchart; // r5 (current)
  const currentTag = s.currentVersion < 0 ? "r5_1" : s.versions[s.currentVersion].tag;

  const pushVersion = (v: Omit<FlowchartVersion, "at">) =>
    setS((p) => {
      const versions = [...p.versions.slice(0, p.currentVersion + 1), { ...v, at: Date.now() }];
      return { ...p, versions, currentVersion: versions.length - 1 };
    });

  return {
    ...s,
    analysis,
    flowchart,
    currentTag,
    setCode: (code: string) => setS((p) => ({ ...p, code })),
    setStartFlowchart: (fc: Flowchart) => setS((p) => ({ ...p, startFlowchart: fc, versions: [], currentVersion: -1, generations: [] })),
    setGenConfig: (genConfig: GenConfig) => setS((p) => ({ ...p, genConfig })),
    setGroupQuery: (groupQuery: GroupQuery) => setS((p) => ({ ...p, groupQuery })),
    addGeneration: (g: Generation) => setS((p) => ({ ...p, generations: [...p.generations, g].slice(-10) })),
    pushVersion,
    gotoVersion: (i: number) => setS((p) => ({ ...p, currentVersion: Math.max(-1, Math.min(p.versions.length - 1, i)) })),
    reset: () => {
      localStorage.removeItem(KEY);
      setS({ ...load(), code: s.code });
    },
  };
}

export type AppState = ReturnType<typeof useAppState>;
