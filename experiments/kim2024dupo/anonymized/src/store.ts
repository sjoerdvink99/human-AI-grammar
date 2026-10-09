// Application state. Every field is named after the design's representation it holds.
import { create } from 'zustand';
import {
  CHANNELS,
  MARKS,
  type ChartRequest,
  type Composition,
  type DataSchema,
  type EditRequest,
  type EditScope,
  type ExecutedChart,
  type PreferencePair,
  type ProfileOptions,
  type Query,
  type SoftConstraint,
  type Table,
  type Versioned,
  type Weights,
} from './types';
import { sampleHousing } from './data/sample';
import { composeQuery, composeViews, editRequestToScript, profileTable, queryFromChart } from './tools/tool1_spec';
import {
  ALL_HARD,
  DEFAULT_WEIGHTS,
  composeAnchoredProgram,
  composeProgram,
  extractFeatures,
  matchAdjustments,
  updateWeights,
  type Adjustment,
} from './tools/tool2_recommender';
import { runEditScript } from './tools/tool4_vegalite';
import { runPipeline, type PipelineRun } from './pipeline';

export interface AppState {
  // process 1
  r1_table: Table;
  r2_profileOptions: ProfileOptions;
  r3_schema: DataSchema | null;
  // process 2
  r5_request: ChartRequest;
  r6_weights: Versioned<Weights>[]; // r6_1, r6_2, …
  r7_query: Versioned<Query>[]; // r7_1, r7_2, r7_3, …
  recommend: PipelineRun | null; // r8 … r13
  // process 3
  r15_anchor: ExecutedChart | null;
  related: PipelineRun | null; // r16 … r21
  // process 5
  r25_related: ExecutedChart | null;
  r26_composition: Versioned<Composition>[];
  // process 6
  r28_edit: EditRequest;
  r29_scope: EditScope;
  r30_script: string | null;
  r31_ready: boolean;
  // process 7
  r32_adjustments: { problem: string | null; adjustments: Adjustment[] } | null;
  r33_adjustment: string | null;
  // process 8
  r34_pair: Partial<PreferencePair>;
  r35_features: string[] | null;
  lastLearned: SoftConstraint[] | null;
  error: string | null;
  inspector: string;

  setTable(t: Table): void;
  setProfileOptions(o: Partial<ProfileOptions>): void;
  p1_profile(): void;
  setRequest(r: Partial<ChartRequest>): void;
  setWeight(k: SoftConstraint, v: number): void;
  revertWeights(version: number): void;
  p2_recommend(): void;
  p3_exploreRelated(chart: ExecutedChart): void;
  p4_specify(chart: ExecutedChart): void;
  p5_compose(chart: ExecutedChart): void;
  setEdit(e: Partial<EditRequest>): void;
  setScope(s: Partial<EditScope>): void;
  p6_edit(): void;
  p7_apply(script: string): void;
  revertQuery(version: number): void;
  p8_mark(role: 'better' | 'worse', id: string): void;
  p8_learn(): void;
  setInspector(tab: string): void;
}

const initialTable = sampleHousing();
const defaultOptions = (t: Table): ProfileOptions => ({ includedColumns: [...t.columns], rowLimit: 0, typeOverrides: {} });
export const current = <T,>(h: Versioned<T>[]) => (h.length ? h[h.length - 1] : null);

export const useApp = create<AppState>((set, get) => ({
  r1_table: initialTable,
  r2_profileOptions: defaultOptions(initialTable),
  r3_schema: null,
  r5_request: {
    fields: [],
    marks: [...MARKS],
    channels: ['x', 'y', 'color', 'size', 'shape', 'column'],
    maxExtraFields: 1,
    hard: { ...ALL_HARD },
    topK: 12,
  },
  r6_weights: [{ version: 1, value: { ...DEFAULT_WEIGHTS }, note: 'defaults' }],
  r7_query: [],
  recommend: null,
  r15_anchor: null,
  related: null,
  r25_related: null,
  r26_composition: [],
  r28_edit: { op: 'add_field', channel: 'color' },
  r29_scope: { target: 'main', layout: 'hconcat' },
  r30_script: null,
  r31_ready: false,
  r32_adjustments: null,
  r33_adjustment: null,
  r34_pair: {},
  r35_features: null,
  lastLearned: null,
  error: null,
  inspector: 'r8',

  setTable: (t) =>
    set({
      r1_table: t,
      r2_profileOptions: defaultOptions(t),
      r3_schema: null,
      recommend: null,
      related: null,
      r7_query: [],
      r26_composition: [],
      r15_anchor: null,
      r25_related: null,
      r30_script: null,
      r32_adjustments: null,
      r5_request: { ...get().r5_request, fields: [] },
    }),
  setProfileOptions: (o) => set({ r2_profileOptions: { ...get().r2_profileOptions, ...o } }),

  // process 1 — [tool_1 execute]: r1 + r2 → r3 (r4 is rendered from r3 by tool_5 in the view)
  p1_profile: () => {
    const { r1_table, r2_profileOptions, r5_request } = get();
    const schema = profileTable(r1_table, r2_profileOptions);
    set({
      r3_schema: schema,
      error: null,
      r5_request: { ...r5_request, fields: r5_request.fields.filter((f) => schema.fields.some((x) => x.name === f)) },
    });
  },

  setRequest: (r) => set({ r5_request: { ...get().r5_request, ...r } }),
  setWeight: (k, v) => {
    // Hand edits are part of the human `specify` step: they change the current r6 in place.
    const h = [...get().r6_weights];
    const cur = h[h.length - 1];
    h[h.length - 1] = { ...cur, value: { ...cur.value, [k]: v }, note: cur.note.includes('edited') ? cur.note : `${cur.note}, edited` };
    set({ r6_weights: h });
  },
  revertWeights: (version) => {
    const h = get().r6_weights;
    const v = h.find((x) => x.version === version);
    if (v) set({ r6_weights: [...h, { version: h.length + 1, value: { ...v.value }, note: `reverted to r6_${version}` }] });
  },

  // process 2 — [tool_1 compose] → [tool_2 compose] → [tool_3 execute] → [tool_4 translate]
  //             → [tool_4 execute] → [tool_2 evaluate] → [tool_2 select] (→ tool_5 renders r14*)
  p2_recommend: () => {
    const { r3_schema, r5_request, r6_weights } = get();
    if (!r3_schema) return;
    try {
      const q = composeQuery(r3_schema, r5_request);
      const program = composeProgram(r3_schema, q, r5_request, current(r6_weights)!.value);
      const run = runPipeline(program, r3_schema.rows, r5_request.topK, 'c');
      set({
        r7_query: [{ version: 1, value: q, note: 'composed from request' }],
        recommend: run,
        related: null,
        r15_anchor: null,
        r25_related: null,
        r26_composition: [],
        r30_script: null,
        r31_ready: false,
        r32_adjustments: null,
        r34_pair: {},
        r35_features: null,
        error: run.selected.length ? null : 'No chart satisfies the request. Relax a hard constraint or allow more marks/channels.',
        inspector: 'r8',
      });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // process 3 — human selects anchor r15; tool_2 compose r16 … tool_2 select r21
  p3_exploreRelated: (chart) => {
    const { r3_schema, r6_weights } = get();
    if (!r3_schema) return;
    try {
      const program = composeAnchoredProgram(r3_schema, chart, current(r6_weights)!.value);
      const run = runPipeline(program, r3_schema.rows, 8, 'n');
      set({ r15_anchor: chart, related: run, error: null, inspector: 'r16' });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // process 4 — human selects r23; [tool_1 modify] r7 → r7_next; tool_5 renders r24
  p4_specify: (chart) => {
    const h = get().r7_query;
    set({
      r7_query: [...h, { version: h.length + 1, value: queryFromChart(chart), note: `specified from ${chart.id}` }],
      r30_script: null,
      r31_ready: false,
      r32_adjustments: null,
    });
  },

  // process 5 — human selects r25; [tool_1 compose] r7 + r25 → r26; tool_5 renders r27
  p5_compose: (chart) => {
    const { r3_schema, r7_query, r26_composition, r29_scope } = get();
    if (!r3_schema || !r7_query.length) return;
    const comp = composeViews(current(r7_query)!.value, chart, r3_schema, r29_scope.layout);
    set({
      r25_related: chart,
      r26_composition: [...r26_composition, { version: r26_composition.length + 1, value: comp, note: `main + ${chart.id}` }],
    });
  },

  setEdit: (e) => set({ r28_edit: { ...get().r28_edit, ...e } }),
  setScope: (s) => set({ r29_scope: { ...get().r29_scope, ...s } }),

  // process 6 — [tool_1 translate] r28 + r29 → r30; [tool_4 execute] → r7_next, r26_next; tool_5 renders r31*
  // process 7 is triggered right after: [tool_2 match] r7 + r30 + r5 → r32*
  p6_edit: () => {
    const { r28_edit, r29_scope, r7_query, r26_composition, r3_schema, r5_request } = get();
    if (!r3_schema || !r7_query.length) return;
    try {
      const script = editRequestToScript(r28_edit, r29_scope);
      const out = runEditScript(script, current(r7_query)!.value, current(r26_composition)?.value ?? null, r3_schema);
      const nq = [...r7_query, { version: r7_query.length + 1, value: out.query, note: `edit: ${script.split('\n').slice(3).join('; ')}` }];
      const nc = out.composition
        ? [...r26_composition, { version: r26_composition.length + 1, value: out.composition, note: 'edited' }]
        : r26_composition;
      const match = matchAdjustments(out.query, script, r5_request, r3_schema);
      set({ r30_script: script, r7_query: nq, r26_composition: nc, r31_ready: true, r32_adjustments: match, r33_adjustment: null, error: null, inspector: 'r30' });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // process 7 — human selects r33; [tool_4 execute] r7 → r7_next; tool_5 renders r24
  p7_apply: (script) => {
    const { r7_query, r3_schema } = get();
    if (!r3_schema) return;
    const out = runEditScript(script, current(r7_query)!.value, null, r3_schema);
    set({
      r33_adjustment: script,
      r7_query: [...r7_query, { version: r7_query.length + 1, value: out.query, note: `adjustment: ${script.split('\n').slice(2).join('; ')}` }],
      r32_adjustments: null,
    });
  },

  revertQuery: (version) => {
    const h = get().r7_query;
    const v = h.find((x) => x.version === version);
    if (v) set({ r7_query: [...h, { version: h.length + 1, value: v.value, note: `reverted to r7_${version}` }] });
  },

  // process 8 — human selects r34; [tool_2 extract] → r35*; [tool_2 modify] r6 → r6_next
  p8_mark: (role, id) => {
    const pair = { ...get().r34_pair, [role]: id };
    if (role === 'better' && pair.worse === id) delete pair.worse;
    if (role === 'worse' && pair.better === id) delete pair.better;
    set({ r34_pair: pair });
  },
  p8_learn: () => {
    const { r34_pair, recommend, r6_weights } = get();
    if (!recommend || !r34_pair.better || !r34_pair.worse) return;
    const features = extractFeatures(r34_pair as PreferencePair, recommend.selected);
    const cur = current(r6_weights)!;
    const { weights, changed } = updateWeights(cur.value, features);
    set({
      r35_features: features,
      lastLearned: changed,
      r34_pair: {},
      r6_weights: changed.length
        ? [...r6_weights, { version: r6_weights.length + 1, value: weights, note: `learned: ${r34_pair.better} ≻ ${r34_pair.worse}` }]
        : r6_weights,
      inspector: 'r35',
    });
  },
  setInspector: (tab) => set({ inspector: tab }),
}));

export { CHANNELS, MARKS };
