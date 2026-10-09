// Typed application state. Names follow the design identifiers (without version suffix).

/** game_id: selection categorical */
export type GameId = string;

export interface GameListing {
  gameId: GameId;
  label: string;
  date: string;
  source: 'nba.com' | 'simulated';
}

/** box_scores: artifact tabular — one row per player and one per team */
export interface BoxScoreRow {
  kind: 'player' | 'team';
  id: string; // personId or team tricode
  name: string;
  team: string; // tricode
  starter?: boolean;
  isHome?: boolean; // team rows: true for the home team
  MIN: number;
  PTS: number;
  REB: number;
  AST: number;
  STL: number;
  BLK: number;
  TOV: number;
  FGM: number;
  FGA: number;
  FG3M: number;
  FG3A: number;
  FTM: number;
  FTA: number;
  PF: number;
  PLUS_MINUS: number;
}

export type EventType =
  | 'period_start'
  | 'period_end'
  | 'shot_made'
  | 'shot_missed'
  | 'free_throw_made'
  | 'free_throw_missed'
  | 'rebound'
  | 'turnover'
  | 'steal'
  | 'block'
  | 'foul'
  | 'timeout';

/** events: artifact tabular — play-by-play rows */
export interface GameEvent {
  id: number;
  period: number;
  clock: string; // "MM:SS" remaining in period
  elapsed: number; // seconds since tip-off
  team: string | null; // tricode
  playerId: string | null;
  playerName: string | null;
  assistId?: string | null;
  assistName?: string | null;
  type: EventType;
  shotValue?: number; // 2 or 3 for shots, 1 for free throws
  points: number; // points scored on this event
  description: string;
  scoreHome: number;
  scoreAway: number;
}

export interface TeamInfo {
  tricode: string;
  name: string;
  city: string;
  color: string;
}

/** metadata: artifact record */
export interface GameMetadata {
  gameId: GameId;
  date: string;
  arena: string;
  home: TeamInfo;
  away: TeamInfo;
  finalHome: number;
  finalAway: number;
  periods: { period: number; home: number; away: number }[];
  source: 'nba.com' | 'simulated';
}

/** video_clips: artifact visual* — a highlight clip, represented by its broadcast frame */
export interface VideoClip {
  clipId: string;
  url: string; // poster frame PNG served under /clips
  caption: string;
}

export interface GameData {
  box_scores: BoxScoreRow[];
  events: GameEvent[];
  metadata: GameMetadata;
  video_clips: VideoClip[];
}

/** entities: artifact record */
export interface Entities {
  players: { id: string; name: string; team: string; mention: string }[];
  teams: { tricode: string; name: string; mention: string }[];
  other: { text: string; kind: string }[];
}

/** propositions: artifact record* */
export interface Proposition {
  subject: string;
  relation: string;
  object: string;
  clause: string;
}

export const TOPICS = ['player_performance', 'team_battle', 'momentum_shift', 'clutch_moment', 'game_recap'] as const;
export type Topic = (typeof TOPICS)[number];
export const TASKS = ['retrieve_value', 'compare', 'trend', 'find_extreme', 'distribution'] as const;
export type Task = (typeof TASKS)[number];

/** clip_times: artifact record* */
export interface ClipTime {
  clipId: string;
  rawText: string;
  period: number | null;
  clock: string | null;
  elapsed: number | null;
  scoreA: number | null;
  scoreB: number | null;
  confidence: number;
}

/** aligned_clips: artifact visual* */
export interface AlignedClip extends VideoClip {
  eventId: number;
  period: number;
  clock: string;
  elapsed: number;
  eventDescription: string;
}

export interface TemplateSlot {
  role: string; // narrative role, e.g. "setup", "turning point"
  rule: 'quarter' | 'run' | 'player_stretch' | 'closing' | 'opening' | 'whole_game' | 'peak';
  focus: 'entity' | 'both_teams' | 'leader';
}

/** story_template: artifact record */
export interface StoryTemplate {
  id: string;
  name: string;
  topic: Topic;
  task: Task;
  slots: TemplateSlot[];
}

/** episode_outlines: artifact record* */
export interface EpisodeOutline {
  episodeId: string;
  index: number;
  role: string;
  startElapsed: number;
  endElapsed: number;
  span: string; // human readable, e.g. "Q3 12:00 – Q3 04:10"
  focusPlayers: string[]; // player ids
  focusTeams: string[];
  keyNumbers: Record<string, number | string>;
  clipIds: string[];
}

export type FactType = 'value' | 'difference' | 'trend' | 'proportion' | 'extreme' | 'rank';
export const FACT_TYPES: FactType[] = ['value', 'difference', 'trend', 'proportion', 'extreme', 'rank'];
export const MEASURES = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'FG3M', 'FGM', 'FTM', 'SCORE_MARGIN'] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABELS: Record<Measure, string> = {
  PTS: 'points',
  REB: 'rebounds',
  AST: 'assists',
  STL: 'steals',
  BLK: 'blocks',
  TOV: 'turnovers',
  FG3M: '3-pointers made',
  FGM: 'field goals made',
  FTM: 'free throws made',
  SCORE_MARGIN: 'score margin',
};

/** data_facts: artifact record* (one per episode) */
export interface DataFact {
  type: FactType;
  measure: Measure;
  subjects: string[]; // player ids or team tricodes
  subjectNames: string[];
  scope: 'episode' | 'game';
  value: string; // the computed headline number(s), e.g. "18 vs 9"
  caption: string; // rule-based sentence
}

export type ChartType = 'bar' | 'line' | 'pie' | 'number' | 'stacked_bar';
export const CHART_TYPES: ChartType[] = ['bar', 'line', 'pie', 'number', 'stacked_bar'];

/** chart_tables: artifact tabular* */
export interface ChartTable {
  columns: string[];
  rows: (string | number)[][];
  chartType: ChartType;
  title: string;
}

/** chart_settings: instruction record */
export interface ChartSettings {
  chartType: ChartType;
  factType: FactType;
  measure: Measure;
  subjects: string[];
  scope: 'episode' | 'game';
}

/** One episode of the news (episodes: artifact record*) */
export interface Episode {
  episodeId: string;
  outline: EpisodeOutline;
  event_sequence: GameEvent[];
  title: string;
  description: string;
  data_fact: DataFact;
  chart_table: ChartTable;
  chart: string; // SVG markup
  text: string;
  clips: AlignedClip[];
  version: number;
}

/** news: artifact multimodal */
export interface News {
  storyId: string;
  version: number;
  headline: string;
  dek: string;
  gameId: GameId;
  insight: string;
  order: string[]; // episodeIds in story order (episodes on the shelf are not in order)
  episodes: Record<string, Episode>;
  updatedAt: string;
  lastChange: string;
}

export interface PipelineTrace {
  step: string;
  actor: string;
  ms: number;
  output: unknown;
}

export interface StoryState {
  news: News;
  selected_stats: BoxScoreRow[];
  entities: Entities;
  propositions: Proposition[];
  topic: Topic;
  task: Task;
  story_template: StoryTemplate;
  clip_times: ClipTime[];
  trace: PipelineTrace[];
  history: { version: number; change: string; at: string }[];
}
