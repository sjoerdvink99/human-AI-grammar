// Application state: one typed field per design representation (identifier without its version).
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Blueprint,
  ChartSpec,
  Highlight,
  Icon,
  IconKeyword,
  Infographic,
  LayoutRanking,
  Palette,
  StoryLink,
  StoryPiece,
  StoryUnit,
  Style,
} from '../shared/types.ts';

export interface Project {
  sourceText: string; // source_text
  sourceName: string;
  storyGoal: string; // story_goal
  storyPieces: StoryPiece[]; // story_pieces (_1 from model, _2 after human modify)
  storyLinks: StoryLink[]; // story_links
  storyUnits: StoryUnit[]; // story_units + insight_labels (unit.label)
  /** story_pieces_1 / story_units_1 as extracted, kept so the user can revert their edits */
  extractedStory: { pieces: StoryPiece[]; units: StoryUnit[] } | null;
  storyConfirmed: boolean;
  /** fingerprint of the story the visual encodings were generated from */
  encodedFrom: string;
  highlights: Highlight[]; // highlights
  iconKeywords: IconKeyword[]; // icon_keywords
  charts: ChartSpec[]; // charts
  style: Style | null; // style
  /** earlier rounds of the refresh-colors loop (process 4) */
  paletteHistory: Palette[];
  icons: Icon[]; // icons
  /** fingerprint of style+keywords the icons were generated from */
  iconsFrom: string;
  layoutRankings: LayoutRanking[]; // layout_rankings
  layoutBlueprints: Blueprint[]; // layout_blueprints
  layoutBlueprint: Blueprint | null; // layout_blueprint
  infographic: Infographic | null; // infographic (_1 composed, _2 after edits)
}

export const emptyProject = (): Project => ({
  sourceText: '',
  sourceName: '',
  storyGoal: '',
  storyPieces: [],
  storyLinks: [],
  storyUnits: [],
  extractedStory: null,
  storyConfirmed: false,
  encodedFrom: '',
  highlights: [],
  iconKeywords: [],
  charts: [],
  style: null,
  paletteHistory: [],
  icons: [],
  iconsFrom: '',
  layoutRankings: [],
  layoutBlueprints: [],
  layoutBlueprint: null,
  infographic: null,
});

export const iconFingerprint = (style: Style | null, kws: IconKeyword[]) =>
  JSON.stringify([style?.palette.primary, style?.palette.secondary, style?.palette.accent, kws]);

const KEY = 'system-x-project-v1';

export function useProject() {
  const [project, setProject] = useState<Project>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return { ...emptyProject(), ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return emptyProject();
  });
  const latest = useRef(project);
  latest.current = project;

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(project)), 300);
    return () => clearTimeout(t);
  }, [project]);

  const update = useCallback((patch: Partial<Project> | ((p: Project) => Partial<Project>)) => {
    setProject((p) => ({ ...p, ...(typeof patch === 'function' ? patch(p) : patch) }));
  }, []);

  /** read the latest state from async callbacks */
  const get = useCallback(() => latest.current, []);

  return { project, update, get, replace: setProject };
}

export type Update = ReturnType<typeof useProject>['update'];
