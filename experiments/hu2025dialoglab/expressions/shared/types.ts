// Types named after the design's identifiers (version suffix dropped).

// ---------- Process 1: authoring ----------
/** available_avatars item (artifact visual) */
export interface Avatar {
  id: string;
  name: string;
  color: string;
  svg: string;
}
/** available_content item (artifact visual) */
export interface ContentItem {
  id: string;
  name: string;
  kind: 'background' | 'prop';
  svg: string;
}
/** One item placed in a scene. x/y are fractions (0..1) of the canvas. */
export interface Placement {
  uid: string;
  itemId: string;
  kind: 'avatar' | 'prop';
  x: number;
  y: number;
  scale: number;
}
/** scene (artifact spatial). `version` increments with every human modify (scene_1 -> scene_2). */
export interface Scene {
  id: string;
  name: string;
  backgroundId: string | null;
  placements: Placement[];
  version: number;
}
/** agent_settings item (instruction record): one per avatar that acts as an agent. */
export interface AgentSettings {
  avatarId: string;
  name: string;
  role: string;
  persona: string;
  speakingStyle: string;
  voiceName: string;
  rate: number;
  pitch: number;
}
/** party_settings item (instruction record): the group set-up for one scene. */
export interface PartySettings {
  sceneId: string;
  topic: string;
  groupGoal: string;
  humanRole: string;
  turnTaking: 'round_robin' | 'mention_first';
}
export interface SnippetNode {
  id: string;
  sceneId: string;
  x: number;
  y: number;
}
export interface SnippetEdge {
  id: string;
  from: string;
  to: string;
  /** Keyword condition. Empty = default transition when the snippet's turn budget is used up. */
  condition: string;
}
/** snippet_flow (artifact graph) */
export interface SnippetFlow {
  startNodeId: string | null;
  nodes: SnippetNode[];
  edges: SnippetEdge[];
}
/** snippet_settings item (instruction record) */
export interface SnippetSettings {
  nodeId: string;
  title: string;
  goal: string;
  opening: string;
  maxTurns: number;
  endCondition: string;
}
/** Everything the human authors in process 1 before tool_1 composes it. */
export interface DesignDraft {
  id?: string;
  name: string;
  humanName: string;
  selectedAvatarIds: string[];
  selectedContentIds: string[];
  scenes: Scene[];
  agentSettings: AgentSettings[];
  partySettings: PartySettings[];
  flow: SnippetFlow;
  snippetSettings: SnippetSettings[];
}
/** A compiled snippet inside conversation_design. */
export interface CompiledSnippet {
  nodeId: string;
  sceneId: string;
  title: string;
  agentIds: string[];
  /** conversation_prompts item for this snippet (instruction language). */
  prompt: string;
  maxTurns: number;
  turnTaking: PartySettings['turnTaking'];
  next: { to: string; condition: string }[];
}
/** conversation_design (artifact record) */
export interface ConversationDesign {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
  humanName: string;
  startNodeId: string;
  agents: AgentSettings[];
  snippets: CompiledSnippet[];
  draft: DesignDraft;
}

// ---------- Processes 2–5, 8: runtime ----------
export type TurnKind = 'agent' | 'human' | 'impromptu' | 'autonomous' | 'system';
export interface Turn {
  id: string;
  speakerId: string; // avatarId, 'human' or 'system'
  speakerName: string;
  text: string;
  kind: TurnKind;
  snippetId: string;
  ts: number;
  meta?: Record<string, string>;
}
/** intervention_intent (instruction categorical) */
export const INTERVENTION_INTENTS = ['redirect', 'encourage_human', 'clarify', 'deepen', 'summarize', 'wrap_up'] as const;
export type InterventionIntent = (typeof INTERVENTION_INTENTS)[number];

/** impromptu_context (instruction record) */
export interface ImpromptuContext {
  intent: InterventionIntent;
  chosenMessage: string;
  agentId: string;
  turnsLeft: number;
}
/** autonomy_rules (instruction record) */
export interface AutonomyRules {
  enabled: boolean;
  /** invite the human after this many seconds without a human message */
  silenceSec: number;
  /** balance when one agent holds more than this share of the last `window` agent turns */
  dominanceShare: number;
  window: number;
  /** redirect when none of the last `window` turns mentions any of these keywords */
  topicKeywords: string[];
  /** wrap up after this many turns in total (0 = never) */
  wrapUpAfter: number;
  /** minimum number of turns between two autonomous interventions */
  cooldownTurns: number;
}
/** intervention_type (selection categorical) */
export const INTERVENTION_TYPES = ['none', 'invite_human', 'balance', 'redirect', 'wrap_up'] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number];

export interface Run {
  id: string;
  designId: string;
  designName: string;
  designVersion: number;
  mode: 'live' | 'test';
  status: 'running' | 'ended';
  startedAt: number;
  endedAt?: number;
  currentNodeId: string;
  turnsInSnippet: number;
  /** transcript (artifact language) */
  transcript: Turn[];
  impromptu: ImpromptuContext | null;
  autonomyRules: AutonomyRules;
  lastAutonomousTurnIndex: number;
  lastHumanTs: number;
}

// ---------- Processes 6–8: analytics ----------
/** events item (label record) */
export interface RunEvent {
  runId: string;
  index: number;
  type: TurnKind;
  speakerId: string;
  speakerName: string;
  words: number;
  ts: number;
  gapMs: number;
  snippetId: string;
}
export interface SpeakerStat {
  speakerId: string;
  speakerName: string;
  turns: number;
  words: number;
  share: number;
}
/** metrics / review_metrics (evaluation record) */
export interface Metrics {
  runIds: string[];
  totalTurns: number;
  totalWords: number;
  avgWordsPerTurn: number;
  durationSec: number;
  humanWordShare: number;
  avgGapSec: number;
  speakers: SpeakerStat[];
  kinds: Record<TurnKind, number>;
  snippetsVisited: { snippetId: string; turns: number }[];
  perRun: { runId: string; label: string; turns: number; humanTurns: number; interventions: number; durationSec: number }[];
  /** Gini-like balance of agent turn shares: 1 = perfectly balanced. */
  agentBalance: number;
}
export interface RunSummary {
  id: string;
  designId: string;
  designVersion: number;
  designName: string;
  mode: Run['mode'];
  status: Run['status'];
  startedAt: number;
  turns: number;
}
