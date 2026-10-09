// Shared types. Each type is named after a design identifier (without version suffix).

// ---------- process 1 ----------
/** game_id: selection categorical */
export type GameId = string;

export interface GameSummary { id: GameId; label: string; date: string }

/** box_scores: artifact tabular (one row per player) */
export interface BoxScoreRow {
  player: string;
  team: string; // team abbreviation
  MIN: number;
  PTS: number;
  REB: number;
  AST: number;
  STL: number;
  BLK: number;
  FGM: number;
  FGA: number;
  TPM: number; // 3-pointers made
  TPA: number;
  FTM: number;
  FTA: number;
  TOV: number;
  PF: number;
}

export type EventType =
  | 'two_made' | 'two_missed' | 'three_made' | 'three_missed'
  | 'ft_made' | 'ft_missed' | 'rebound' | 'assist' | 'steal' | 'block' | 'turnover' | 'foul';

/** events: artifact tabular (play-by-play rows) */
export interface GameEvent {
  id: number;
  period: number;
  clock: string; // mm:ss remaining in period
  gameSec: number; // seconds elapsed in game
  team: string;
  player: string;
  type: EventType;
  points: number;
  homeScore: number;
  awayScore: number;
  description: string;
  videoSec: number; // position in the synthetic broadcast video
  x: number; // court position 0..1 (for rendering)
  y: number;
}

export interface Team { abbr: string; name: string; color: string; roster: string[] }

/** metadata: artifact record */
export interface GameMetadata {
  id: GameId;
  date: string;
  venue: string;
  home: Team;
  away: Team;
  finalScore: { home: number; away: number };
  periodScores: { home: number[]; away: number[] };
  videoDuration: number;
}

/** video_clips: artifact visual* — one broadcast segment per period */
export interface VideoClip { id: string; period: number; videoStart: number; videoEnd: number }

export interface GameData {
  box_scores: BoxScoreRow[];
  events: GameEvent[];
  metadata: GameMetadata;
  video_clips: VideoClip[];
}

// ---------- process 2 ----------
export const STAT_KEYS = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'TPM', 'FGM', 'FTM', 'TOV'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const STAT_LABEL: Record<StatKey, string> = {
  PTS: 'points', REB: 'rebounds', AST: 'assists', STL: 'steals', BLK: 'blocks',
  TPM: '3-pointers', FGM: 'field goals', FTM: 'free throws', TOV: 'turnovers',
};

/** entities: artifact record */
export interface Entities {
  players: string[];
  teams: string[];
  periods: number[];
  stats: StatKey[];
}

/** propositions: artifact record* */
export interface Proposition {
  id: string;
  subject: string;
  subjectType: 'player' | 'team';
  measure: StatKey;
  periods: number[];
  text: string;
}

export const TOPICS = ['player_performance', 'team_performance', 'momentum', 'matchup', 'clutch'] as const;
export type Topic = (typeof TOPICS)[number]; // topic: label categorical
export const TASKS = ['trend', 'comparison', 'distribution', 'extreme', 'value'] as const;
export type Task = (typeof TASKS)[number]; // task: label categorical

/** clip_times: artifact record* */
export interface ClipTime { eventIds: number[]; videoStart: number; videoEnd: number; period: number }

/** aligned_clips: artifact visual* — a clip cut to a time window */
export interface AlignedClip { id: string; sourceClipId: string; videoStart: number; videoEnd: number; eventIds: number[] }

export type ChartKind = 'line' | 'bar' | 'number' | 'pie';

export interface TemplateSlot { role: string; goal: string; window: 'early' | 'middle' | 'late' | 'peak' | 'all'; chart: ChartKind }
/** story_template: artifact record */
export interface StoryTemplate { id: string; name: string; slots: TemplateSlot[] }

/** episode_outlines: artifact record* */
export interface EpisodeOutline {
  index: number;
  role: string;
  goal: string;
  chart: ChartKind;
  subjects: string[];
  measures: StatKey[];
  clipId: string;
  gameSecRange: [number, number];
}

/** data_facts: artifact record* */
export interface DataFact {
  episode: number;
  kind: 'trend' | 'comparison' | 'value' | 'proportion';
  subjects: string[];
  measure: StatKey;
  scope: 'episode' | 'game';
  gameSecRange: [number, number];
}

/** chart_tables: artifact tabular* */
export interface ChartTable { episode: number; columns: string[]; rows: (string | number)[][]; kind: ChartKind; title: string }

/** chart_settings: instruction record */
export interface ChartSettings { episode: number; kind?: ChartKind; color?: string; showLabels?: boolean; highlight?: string }

/** charts: artifact visual* — renderable chart spec (drawn as SVG on the client) */
export interface ChartSpec {
  episode: number;
  kind: ChartKind;
  title: string;
  xLabel: string;
  yLabel: string;
  series: { name: string; color: string; points: { x: number | string; y: number }[] }[];
  showLabels: boolean;
  highlight?: string;
}

/** episodes: artifact record* */
export interface Episode {
  id: string;
  index: number; // original slot index (stable identity)
  title: string;
  description: string;
  text: string;
  clip: AlignedClip;
  chart: ChartSpec;
  fact: DataFact;
  table: ChartTable;
  settings: ChartSettings;
  events: GameEvent[]; // the event sequence this episode shows (part of the multimodal news)
  warnings: string[];
}

/** news: artifact multimodal */
export interface News {
  storyId: string; // server-side story context (selected_stats, event_sequences)
  version: string; // design id: news_1, reordered_news_1, ...
  gameId: GameId;
  headline: string;
  insight: string;
  topic: Topic;
  task: Task;
  episodes: Episode[];
  createdAt: string;
}

/** context kept server-side so later processes can reuse unchanged representations */
export interface StoryContext {
  gameId: GameId;
  selected_stats: BoxScoreRow[];
  event_sequences: GameEvent[][];
  episode_outlines: EpisodeOutline[];
}

/** event_detail: artifact record */
export interface EventDetail {
  event: GameEvent;
  margin: number;
  playerToDate: Partial<Record<StatKey, number>>;
  clip: AlignedClip;
  inNews: number[]; // episode indexes of the current news containing this event
}

export interface TraceStep { step: string; actor: string; output: string; data: unknown; ms: number }

export type PipelineMessage =
  | { type: 'step'; trace: TraceStep }
  | { type: 'done'; news: News; context?: StoryContext }
  | { type: 'error'; message: string };

/** gameflow_1: artifact visual — score margin (home − away) after every scoring event */
export interface GameFlowPoint { eventId: number; gameSec: number; margin: number; home: number; away: number; team: string; label: string }
