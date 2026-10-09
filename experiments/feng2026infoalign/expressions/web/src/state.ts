import type {
  Blueprint,
  ChartSpec,
  Highlight,
  Icon,
  IconKeyword,
  Infographic,
  InsightLabel,
  LayoutRanking,
  Style,
  StoryLinks,
  StoryPiece,
  StoryUnit,
} from '../../shared/types';

/** All representations of design.json, held together in one application state. */
export interface AppState {
  // process 1
  source_text: string;
  story_goal: string;
  story_pieces: StoryPiece[];
  story_links: StoryLinks;
  story_units: StoryUnit[];
  insight_labels: InsightLabel[];
  storyRev: number; // bumps on every human modify of pieces/units
  // process 2
  highlights: Highlight[];
  icon_keywords: IconKeyword[];
  charts: ChartSpec[];
  visualsRev: number | null; // storyRev the visuals were generated from
  // process 3 / 4
  style: Style | null; // style_2: the (human-modified) current style
  styleHistory: Style[]; // style_1 suggestions, kept across refresh loop rounds
  icons: Icon[];
  // process 5
  layout_rankings: LayoutRanking[];
  layout_blueprints: Blueprint[];
  layout_blueprint: Blueprint | null;
  // process 6
  infographic: Infographic | null; // infographic_2 after human edits
}

export const initialState: AppState = {
  source_text: '',
  story_goal: '',
  story_pieces: [],
  story_links: { edges: [] },
  story_units: [],
  insight_labels: [],
  storyRev: 0,
  highlights: [],
  icon_keywords: [],
  charts: [],
  visualsRev: null,
  style: null,
  styleHistory: [],
  icons: [],
  layout_rankings: [],
  layout_blueprints: [],
  layout_blueprint: null,
  infographic: null,
};

export type Action =
  | { type: 'set'; patch: Partial<AppState> }
  | { type: 'editPiece'; id: string; patch: Partial<StoryPiece> }
  | { type: 'deletePiece'; id: string }
  | { type: 'editUnit'; id: string; text: string }
  | { type: 'deleteUnit'; id: string }
  | { type: 'reset' };

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'set':
      return { ...s, ...a.patch };
    case 'editPiece':
      return { ...s, storyRev: s.storyRev + 1, story_pieces: s.story_pieces.map((p) => (p.id === a.id ? { ...p, ...a.patch } : p)) };
    case 'deletePiece': {
      const gone = new Set(s.story_units.filter((u) => u.pieceId === a.id).map((u) => u.id));
      return {
        ...s,
        storyRev: s.storyRev + 1,
        story_pieces: s.story_pieces.filter((p) => p.id !== a.id),
        story_links: { edges: s.story_links.edges.filter((e) => e.from !== a.id && e.to !== a.id) },
        story_units: s.story_units.filter((u) => !gone.has(u.id)),
        insight_labels: s.insight_labels.filter((l) => !gone.has(l.unitId)),
      };
    }
    case 'editUnit':
      return { ...s, storyRev: s.storyRev + 1, story_units: s.story_units.map((u) => (u.id === a.id ? { ...u, text: a.text } : u)) };
    case 'deleteUnit':
      return {
        ...s,
        storyRev: s.storyRev + 1,
        story_units: s.story_units.filter((u) => u.id !== a.id),
        insight_labels: s.insight_labels.filter((l) => l.unitId !== a.id),
      };
    case 'reset':
      return initialState;
  }
}

const KEY = 'systemx-state-v1';
export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...initialState, ...JSON.parse(raw) } : initialState;
  } catch {
    return initialState;
  }
}
export function saveState(s: AppState) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
