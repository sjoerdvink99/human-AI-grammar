import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  KnowledgeEntry, KnowledgeMatch, AttributeLabel, Script, ImageSettings, Illustration, TimeRange, Table, SpecCheck,
  ChartSettings, AnimationPlan, BoundAnimation, NarrationSegment, WordTimings, SaliencyGrid, Rect, TextLayout,
  NarrativeClip, VisualizationClip, Clip, SceneNode,
} from '../../shared/types.ts';

/**
 * Application state. Every field is named after a representation identifier in the design
 * (version suffix dropped). Versioned representations keep their history as arrays.
 */
export interface AppState {
  // Process 1
  source_fragments: string[];
  financial_knowledge: KnowledgeEntry[];
  semantic_chunks: string[];
  knowledge_matches: KnowledgeMatch[];
  attribute_labels: AttributeLabel[];
  narrative_sections: string[];
  /** script_1, script_2, … — the last entry is current */
  script_versions: Script[];
  // Process 3/4
  image_settings: ImageSettings;
  visual_metaphor: string;
  image_prompts: { sectionId: string; prompt: string }[];
  illustrations: Illustration[];
  selected_illustration: string | null;
  // Process 5/6/7/8
  time_range: TimeRange;
  uploaded_table: Table | null;
  /** chart_data_1, chart_data_2, … */
  chart_data_versions: Table[];
  vega_spec: Record<string, unknown> | null;
  spec_check: SpecCheck | null;
  chart_settings: ChartSettings;
  /** chart_1 as rendered SVG markup (used by process 12) */
  chart_svg: string | null;
  // Process 9/10
  /** animation_plans_1, animation_plans_2, … */
  animation_plan_versions: AnimationPlan[][];
  scenegraph: SceneNode | null;
  bound_animations: BoundAnimation[];
  narration_segments: NarrationSegment[];
  word_timings: WordTimings[];
  // Process 11
  saliency_maps: Record<string, SaliencyGrid>;
  salient_regions: Record<string, Rect[]>;
  narrative_layouts: Record<string, TextLayout>;
  narrative_clips: NarrativeClip[];
  // Process 12
  chart_saliency: SaliencyGrid | null;
  annotation_layouts: Record<string, TextLayout>;
  visualization_clips: VisualizationClip[];
  // Process 13
  data_video: Clip[];

  set: (patch: Partial<AppState>) => void;
  reset: () => void;
}

export const DEFAULTS = {
  source_fragments: [''],
  financial_knowledge: [] as KnowledgeEntry[],
  semantic_chunks: [] as string[],
  knowledge_matches: [] as KnowledgeMatch[],
  attribute_labels: [] as AttributeLabel[],
  narrative_sections: [] as string[],
  script_versions: [] as Script[],
  image_settings: { style: 'flat vector illustration', palette: 'deep navy, teal and warm amber', mood: 'calm and informative', aspect: '16:9' } as ImageSettings,
  visual_metaphor: '',
  image_prompts: [] as { sectionId: string; prompt: string }[],
  illustrations: [] as Illustration[],
  selected_illustration: null as string | null,
  time_range: { start: '2019-01', end: '2025-12' },
  uploaded_table: null as Table | null,
  chart_data_versions: [] as Table[],
  vega_spec: null as Record<string, unknown> | null,
  spec_check: null as SpecCheck | null,
  chart_settings: { title: '', width: 640, height: 360, color: '', markType: '' } as ChartSettings,
  chart_svg: null as string | null,
  animation_plan_versions: [] as AnimationPlan[][],
  scenegraph: null as SceneNode | null,
  bound_animations: [] as BoundAnimation[],
  narration_segments: [] as NarrationSegment[],
  word_timings: [] as WordTimings[],
  saliency_maps: {} as Record<string, SaliencyGrid>,
  salient_regions: {} as Record<string, Rect[]>,
  narrative_layouts: {} as Record<string, TextLayout>,
  narrative_clips: [] as NarrativeClip[],
  chart_saliency: null as SaliencyGrid | null,
  annotation_layouts: {} as Record<string, TextLayout>,
  visualization_clips: [] as VisualizationClip[],
  data_video: [] as Clip[],
};

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      reset: () => set({ ...DEFAULTS }),
    }),
    { name: 'system-x-project', partialize: ({ scenegraph: _s, ...rest }) => rest },
  ),
);

// Convenience selectors for current versions.
export const currentScript = (s: AppState) => s.script_versions[s.script_versions.length - 1] ?? null;
export const currentChartData = (s: AppState) => s.chart_data_versions[s.chart_data_versions.length - 1] ?? null;
export const currentPlans = (s: AppState) => s.animation_plan_versions[s.animation_plan_versions.length - 1] ?? [];
