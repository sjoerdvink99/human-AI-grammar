// Application state (tool_1: authoring + artboard management). Every action names the process it implements.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  Artboard,
  ChartSettings,
  Constraints,
  Dataset,
  Design,
  Device,
  EditRequest,
  Rule,
  Suggestion,
  Trace,
} from '../types';
import { settingsToDesign } from '../authoring/settings';
import { composeWorkingDesign } from '../authoring/artboards';
import { editRequestToRule } from '../authoring/edits';
import { applyRule } from '../grammar/compile';
import { runAlteration, runExploration } from '../recommender/pipeline';
import { httpSolver, type Solver } from '../recommender/solver';
import { matchQuickEdits, type QuickEdit } from '../recommender/quickEdits';
import { addExclusion, extractUniqueRules, removeExclusion } from '../recommender/hide';
import { DESKTOP } from '../data/devices';
import { formatRule } from '../grammar/format';

const id = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

export const DEFAULT_CONSTRAINTS: Constraints = {
  allowTranspose: true,
  allowDataReduction: true,
  allowRemoveAnnotations: true,
  allowRemoveLegend: true,
  allowChartTypeChange: true,
  maxTransformations: 3,
  excluded: [],
};

export interface ExplorationState {
  artboardId: string;
  suggestions: Suggestion[];
  hidden: string[]; // suggestion ids hidden in this round
  loading: boolean;
  error: string | null;
}

export interface AlterationState {
  focus: Suggestion; // exploration_focus
  artboardId: string;
  rounds: Suggestion[][];
  loading: boolean;
  error: string | null;
  exhausted: boolean;
}

export interface EditLogEntry {
  rule: Rule;
  artboards: string[];
  at: number;
  source: 'manual' | 'quick-edit';
}

interface State {
  dataset: Dataset | null;
  settings: ChartSettings | null;
  artboards: Artboard[];
  activeId: string | null;
  constraints: Constraints;
  propagate: boolean;
  exploration: ExplorationState | null;
  alteration: AlterationState | null;
  quickEdits: { artboardId: string; editRule: Rule; items: QuickEdit[] } | null;
  editLog: EditLogEntry[];
  traces: Trace[];
  solver: Solver;

  setDataset(d: Dataset): void;
  setSettings(s: ChartSettings): void;
  createSource(): void;
  createArtboard(device: Device): Promise<void>;
  explore(artboardId: string): Promise<void>;
  seeSimilar(s: Suggestion): Promise<void>;
  moreSimilar(): Promise<void>;
  closeAlteration(): void;
  applySuggestion(s: Suggestion): void;
  branchSuggestion(s: Suggestion): void;
  manualEdit(req: EditRequest): void;
  acceptQuickEdit(q: QuickEdit, scope: 'active' | 'unlocked'): void;
  dismissQuickEdit(qid: string): void;
  hideSuggestion(s: Suggestion): void;
  unhide(entryId: string): void;
  setConstraints(c: Partial<Constraints>): void;
  setPropagate(v: boolean): void;
  toggleLock(id: string): void;
  setActive(id: string): void;
  revert(artboardId: string, index: number): void;
  removeArtboard(id: string): void;
  reset(): void;
}

const pushVersion = (a: Artboard, design: Design, reason: string): Artboard => ({
  ...a,
  versions: [...a.versions, { design: a.design, reason, at: Date.now() }],
  design,
});

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      dataset: null,
      settings: null,
      artboards: [],
      activeId: null,
      constraints: DEFAULT_CONSTRAINTS,
      propagate: true,
      exploration: null,
      alteration: null,
      quickEdits: null,
      editLog: [],
      traces: [],
      solver: httpSolver,

      setDataset: (dataset) => set({ dataset }),
      setSettings: (settings) => set({ settings }),

      // Process 1: [tool_1 execute] chart_settings + data -> source_design
      createSource() {
        const { settings, dataset } = get();
        if (!settings || !dataset) return;
        const design = settingsToDesign(settings, dataset);
        const device: Device = { ...DESKTOP, width: settings.width, height: settings.height };
        const source: Artboard = { id: 'source', name: 'Source', kind: 'source', device, design, versions: [], locked: false };
        set({
          artboards: [source],
          activeId: 'source',
          exploration: null,
          alteration: null,
          quickEdits: null,
          editLog: [],
        });
      },

      // Process 2: [human specify] target_device -> [tool_1 compose] working_design on a new artboard -> explore
      async createArtboard(device) {
        const src = get().artboards.find((a) => a.kind === 'source');
        if (!src) return;
        const ab: Artboard = {
          id: id('ab'),
          name: device.name,
          kind: 'responsive',
          device,
          design: composeWorkingDesign(src.design, device),
          versions: [],
          locked: false,
        };
        set((s) => ({ artboards: [...s.artboards, ab], activeId: ab.id }));
        await get().explore(ab.id);
      },

      // Process 2: tool_2 compose -> tool_3 execute -> tool_4 translate/execute -> tool_2 evaluate/select -> tool_5
      async explore(artboardId) {
        const { artboards, dataset, constraints, solver } = get();
        const ab = artboards.find((a) => a.id === artboardId);
        const src = artboards.find((a) => a.kind === 'source');
        if (!ab || !src || !dataset) return;
        set({
          activeId: artboardId,
          exploration: { artboardId, suggestions: [], hidden: [], loading: true, error: null },
          alteration: null,
        });
        try {
          const r = await runExploration(src.design, ab.design, dataset, ab.device, constraints, solver);
          set((s) => ({
            exploration: { artboardId, suggestions: r.suggestions, hidden: [], loading: false, error: null },
            traces: [r.trace, ...s.traces].slice(0, 10),
          }));
        } catch (e) {
          set({ exploration: { artboardId, suggestions: [], hidden: [], loading: false, error: String((e as Error).message) } });
        }
      },

      // Process 3: [human select] "See similar" -> alteration search on the focused suggestion
      async seeSimilar(focus) {
        const ex = get().exploration;
        if (!ex) return;
        set({ alteration: { focus, artboardId: ex.artboardId, rounds: [], loading: true, error: null, exhausted: false } });
        await get().moreSimilar();
      },

      async moreSimilar() {
        const { alteration, artboards, dataset, constraints, solver } = get();
        if (!alteration || !dataset) return;
        const ab = artboards.find((a) => a.id === alteration.artboardId);
        const src = artboards.find((a) => a.kind === 'source');
        if (!ab || !src) return;
        set({ alteration: { ...alteration, loading: true, error: null } });
        try {
          const shown = alteration.rounds.flat().map((s) => s.atoms);
          const r = await runAlteration(src.design, alteration.focus, shown, dataset, ab.device, constraints, solver);
          set((s) => ({
            alteration: s.alteration && {
              ...s.alteration,
              rounds: r.suggestions.length ? [...s.alteration.rounds, r.suggestions] : s.alteration.rounds,
              loading: false,
              exhausted: r.suggestions.length === 0,
            },
            traces: [r.trace, ...s.traces].slice(0, 10),
          }));
        } catch (e) {
          set((s) => ({ alteration: s.alteration && { ...s.alteration, loading: false, error: String((e as Error).message) } }));
        }
      },

      closeAlteration: () => set({ alteration: null }),

      // Process 4: [human select] accepted_suggestion -> [tool_1 modify] working_design_1 -> working_design_2
      applySuggestion(sug) {
        const target = get().exploration?.artboardId ?? get().activeId;
        set((s) => ({
          artboards: s.artboards.map((a) =>
            a.id === target ? pushVersion(a, sug.design, `before applying: ${sug.rules.map(formatRule).join('; ')}`) : a,
          ),
          activeId: target,
          quickEdits: null,
        }));
      },

      // Process 5: [human select] chosen suggestion -> [tool_1 compose] branched_design on a new artboard
      branchSuggestion(sug) {
        const base = get().artboards.find((a) => a.id === (get().exploration?.artboardId ?? get().activeId));
        if (!base) return;
        const n = get().artboards.filter((a) => a.kind === 'branch').length + 1;
        const ab: Artboard = {
          id: id('br'),
          name: `${base.device.name} · branch ${n}`,
          kind: 'branch',
          device: base.device,
          design: JSON.parse(JSON.stringify(sug.design)),
          versions: [],
          locked: false,
        };
        set((s) => {
          const i = s.artboards.findIndex((a) => a.id === base.id);
          const arr = [...s.artboards];
          arr.splice(i + 1, 0, ab);
          return { artboards: arr };
        });
      },

      // Process 6: edit_request -> [tool_1 translate] edit_rule -> [tool_4 execute] on active + unlocked artboards
      // Process 7 follows: [tool_2 match] quick edits for the edit.
      manualEdit(req) {
        const { activeId, artboards, propagate, dataset } = get();
        const active = artboards.find((a) => a.id === activeId);
        if (!active || !dataset) return;
        const rule = editRequestToRule(req);
        const touched: string[] = [];
        const next = artboards.map((a) => {
          const isTarget = a.id === activeId || (propagate && !a.locked);
          if (!isTarget) return a;
          try {
            const d = applyRule(a.design, rule);
            if (JSON.stringify(d) === JSON.stringify(a.design)) return a;
            touched.push(a.id);
            return pushVersion(a, d, `before edit: ${formatRule(rule)}`);
          } catch {
            return a;
          }
        });
        const updatedActive = next.find((a) => a.id === activeId)!;
        const items = matchQuickEdits(rule, updatedActive.design, updatedActive.device, dataset);
        set((s) => ({
          artboards: next,
          editLog: [{ rule, artboards: touched, at: Date.now(), source: 'manual' as const }, ...s.editLog].slice(0, 50),
          quickEdits: items.length ? { artboardId: activeId!, editRule: rule, items } : null,
        }));
      },

      // Process 7: [human select] quick_edit_rule -> [tool_4 execute] -> working_design_3
      acceptQuickEdit(q, scope) {
        const qe = get().quickEdits;
        if (!qe) return;
        const touched: string[] = [];
        set((s) => ({
          artboards: s.artboards.map((a) => {
            const isTarget = a.id === qe.artboardId || (scope === 'unlocked' && !a.locked);
            if (!isTarget) return a;
            try {
              const d = applyRule(a.design, q.rule);
              if (JSON.stringify(d) === JSON.stringify(a.design)) return a;
              touched.push(a.id);
              return pushVersion(a, d, `before quick edit: ${formatRule(q.rule)}`);
            } catch {
              return a;
            }
          }),
          editLog: [{ rule: q.rule, artboards: touched, at: Date.now(), source: 'quick-edit' as const }, ...s.editLog],
          quickEdits: (() => {
            const items = qe.items.filter((i) => i.id !== q.id);
            return items.length ? { ...qe, items } : null;
          })(),
        }));
      },

      dismissQuickEdit(qid) {
        const qe = get().quickEdits;
        if (!qe) return;
        const items = qe.items.filter((i) => i.id !== qid);
        set({ quickEdits: items.length ? { ...qe, items } : null });
      },

      // Process 8: [human select] hidden_suggestion -> [tool_2 extract] excluded_rules -> [tool_2 modify] constraints_2
      hideSuggestion(sug) {
        const ex = get().exploration;
        if (!ex) return;
        const visible = ex.suggestions.filter((s) => !ex.hidden.includes(s.id));
        const entry = extractUniqueRules(sug, visible);
        set((s) => ({
          constraints: addExclusion(s.constraints, { ...entry, id: `${entry.id}:${sug.id}` }),
          exploration: s.exploration && { ...s.exploration, hidden: [...s.exploration.hidden, sug.id] },
          alteration: s.alteration?.focus.id === sug.id ? null : s.alteration,
        }));
      },

      unhide(entryId) {
        const sugId = entryId.split(':')[1];
        set((s) => ({
          constraints: removeExclusion(s.constraints, entryId),
          exploration: s.exploration && { ...s.exploration, hidden: s.exploration.hidden.filter((h) => h !== sugId) },
        }));
      },

      setConstraints: (c) => set((s) => ({ constraints: { ...s.constraints, ...c } })),
      setPropagate: (propagate) => set({ propagate }),
      toggleLock: (aid) => set((s) => ({ artboards: s.artboards.map((a) => (a.id === aid ? { ...a, locked: !a.locked } : a)) })),
      setActive: (activeId) => set({ activeId }),
      revert(aid, index) {
        set((s) => ({
          artboards: s.artboards.map((a) => {
            if (a.id !== aid || !a.versions[index]) return a;
            return pushVersion(a, a.versions[index].design, `before revert to v${index + 1}`);
          }),
        }));
      },
      removeArtboard(aid) {
        set((s) => ({
          artboards: s.artboards.filter((a) => a.id !== aid || a.kind === 'source'),
          activeId: s.activeId === aid ? 'source' : s.activeId,
          exploration: s.exploration?.artboardId === aid ? null : s.exploration,
          alteration: s.alteration?.artboardId === aid ? null : s.alteration,
        }));
      },
      reset: () =>
        set({
          settings: null,
          artboards: [],
          activeId: null,
          constraints: DEFAULT_CONSTRAINTS,
          exploration: null,
          alteration: null,
          quickEdits: null,
          editLog: [],
          traces: [],
        }),
    }),
    {
      name: 'system-x',
      partialize: (s) => ({
        dataset: s.dataset,
        settings: s.settings,
        artboards: s.artboards,
        activeId: s.activeId,
        constraints: s.constraints,
        propagate: s.propagate,
      }),
    },
  ),
);
