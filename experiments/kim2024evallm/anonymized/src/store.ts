// Application state. Each field is named after its design identifier (comment gives the id).
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { SAMPLE_DATASET } from "../shared/library";
import type {
  AlignItem, Criterion, Evaluation, ExperimentSpec, GenConfig, HistoryEntry, HumanGrade, JudgeRequest,
  MetaVerdict, Output, RunSettings, TextItem,
} from "../shared/types";

export interface Progress { label: string; done: number; total: number; errors: number }

export interface AppState {
  prompt: string;                         // r1
  testInputs: TextItem[];                 // r2
  criteria: Criterion[];                  // r3
  configs: GenConfig[];                   // r4
  runSettings: RunSettings;               // r5
  outputs: Output[];                      // r7
  evaluations: Evaluation[];              // r9
  dataset: TextItem[];                    // r12
  features: Record<string, number[]>;     // r13
  clusters: Record<string, string>;       // r14
  history: HistoryEntry[];                // r48
  alignItems: AlignItem[];                // r25
  humanGrades: Record<string, HumanGrade>;// r26
  alignJudge: Evaluation[];               // r28
  experimentSpec: ExperimentSpec;         // r30
  experimentInputs: TextItem[];           // r31
  experimentOutputs: Output[];            // r33
  experimentRequests: JudgeRequest[];     // r34
  experimentEvals: Evaluation[];          // r35
  metaVerdicts: MetaVerdict[];            // r40
  importInputs: TextItem[];               // r52
  importOutputs: Output[];                // r53
  importEvals: Evaluation[];              // r55
  progress: Record<string, Progress | undefined>;
  set: (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;
}

const DEFAULT_PROMPT = `You are a customer support assistant for an online store.
Reply to the customer message below in at most 4 sentences. Be friendly and give a concrete next step.

Customer message: {{input}}`;

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      prompt: DEFAULT_PROMPT,
      testInputs: SAMPLE_DATASET.slice(0, 3),
      criteria: [
        { id: "c_helpful", name: "Helpfulness", description: "The reply gives the customer a concrete, actionable next step that resolves or advances their issue." },
        { id: "c_tone", name: "Empathetic tone", description: "The reply acknowledges the customer's situation and feelings in a friendly, professional way." },
      ],
      configs: [{ id: "cfg_a", name: "Haiku", model: "haiku", system: "You are a helpful assistant." }],
      runSettings: { repetitions: 1, judgeModel: "haiku", concurrency: 4 },
      outputs: [],
      evaluations: [],
      dataset: SAMPLE_DATASET,
      features: {},
      clusters: {},
      history: [],
      alignItems: [],
      humanGrades: {},
      alignJudge: [],
      experimentSpec: { configIds: [], clusterIds: [], perCluster: 2, seed: 1 },
      experimentInputs: [],
      experimentOutputs: [],
      experimentRequests: [],
      experimentEvals: [],
      metaVerdicts: [],
      importInputs: [],
      importOutputs: [],
      importEvals: [],
      progress: {},
      set: (patch) => set(patch as any),
    }),
    {
      name: "system-x-state",
      partialize: ({ progress, set, ...rest }) => rest,
    },
  ),
);

export const setProgress = (key: string, p: Progress | undefined) =>
  useStore.setState((s) => ({ progress: { ...s.progress, [key]: p } }));
