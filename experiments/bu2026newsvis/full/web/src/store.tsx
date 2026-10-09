// Application state: one field per representation of design.json (identifier without version).
// Versioned representations keep the earlier version (e.g. scriptOriginal = script_1, script = script_2).
import React, { createContext, useContext, useEffect, useState } from 'react';
import type {
  AnimationPlan, AttributeLabel, ChartSettings, Illustration, ImageSettings, KnowledgeMatch,
  NarrationSegment, NarrativeSection, Script, SemanticChunk, SpecCheck, Table, TimeRange,
} from '../../shared/types';
import type { NarrativeLayout, AnnotationBox, Region } from './lib/layout';

export interface ChartState {
  spec: any; // vega_spec
  check: SpecCheck; // spec_check
  settings: ChartSettings; // chart_settings
  revised: boolean; // chart_2 exists
}
export interface AnimationState {
  plansOriginal: AnimationPlan[]; // animation_plans_1
  plans: AnimationPlan[]; // animation_plans_2 after human modify
  segments: NarrationSegment[]; // narration_segments + word_timings
}

export interface Project {
  fragments: string[]; // source_fragments
  chunks: SemanticChunk[]; // semantic_chunks
  matches: KnowledgeMatch[]; // knowledge_matches
  labels: AttributeLabel[]; // attribute_labels
  sections: NarrativeSection[]; // narrative_sections
  scriptOriginal: Script | null; // script_1
  script: Script | null; // script_2 (current)
  imageSettings: ImageSettings; // image_settings
  metaphor: string; // visual_metaphor
  imagePrompts: Record<string, string>; // image_prompts (by clip id)
  illustrations: Record<string, Illustration>; // illustrations
  timeRange: TimeRange; // time_range
  uploadedTable: Table | null; // uploaded_table
  chartDataOriginal: Record<string, Table>; // chart_data_1 (by clip id)
  chartData: Record<string, Table>; // chart_data_2 (current)
  charts: Record<string, ChartState>;
  animations: Record<string, AnimationState>;
  narrativeNarration: Record<string, NarrationSegment>; // narration for narrative clips (tool_7 compose)
  salientRegions: Record<string, Region>; // salient_regions
  narrativeLayouts: Record<string, NarrativeLayout>; // narrative_layouts
  annotationLayouts: Record<string, AnnotationBox[]>; // annotation_layouts
}

export const defaultProject = (): Project => ({
  fragments: [''],
  chunks: [], matches: [], labels: [], sections: [],
  scriptOriginal: null, script: null,
  imageSettings: { style: 'flat illustration', palette: 'deep navy, teal and warm gold', mood: 'neutral', aspect: '16:9', extra: '' },
  metaphor: '', imagePrompts: {}, illustrations: {},
  timeRange: { start: new Date().getFullYear() - 5, end: new Date().getFullYear() },
  uploadedTable: null, chartDataOriginal: {}, chartData: {},
  charts: {}, animations: {}, narrativeNarration: {},
  salientRegions: {}, narrativeLayouts: {}, annotationLayouts: {},
});

const KEY = 'systemx-project-v1';
type Ctx = { project: Project; update: (fn: (p: Project) => Partial<Project>) => void; reset: () => void };
const ProjectContext = createContext<Ctx | null>(null);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [project, setProject] = useState<Project>(() => {
    try {
      const s = localStorage.getItem(KEY);
      return s ? { ...defaultProject(), ...JSON.parse(s) } : defaultProject();
    } catch {
      return defaultProject();
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(project));
  }, [project]);
  const update: Ctx['update'] = (fn) => setProject((p) => ({ ...p, ...fn(p) }));
  const reset = () => setProject(defaultProject());
  return <ProjectContext.Provider value={{ project, update, reset }}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const c = useContext(ProjectContext);
  if (!c) throw new Error('useProject outside provider');
  return c;
}

/** Tracks a running async step: loading state + error for generative (~) operations. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(label: string, fn: (step: (l: string) => void) => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn(setBusy);
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run, setError };
}
