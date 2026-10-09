// Typed application state. Each type is named after a design identifier (without version).

/** available_avatars item */
export interface Avatar {
  id: string;
  label: string;
  svg: string; // data URL
  color: string;
}

/** available_content item: shared content (slides, images) */
export interface ContentItem {
  id: string;
  label: string;
  description: string; // what the content shows; fed to prompts
  src: string; // data URL
}

export type ParticipantKind = 'ai' | 'human';

/** agent_settings: persona and behaviour per participant */
export interface Participant {
  id: string;
  avatarId: string;
  name: string;
  kind: ParticipantKind; // 'human' = the human participant (real or simulated)
  persona: string;
  verbosity: 'brief' | 'normal' | 'elaborate';
  assertiveness: number; // 0..1, weights random turn-taking
  voice: string; // speechSynthesis voice name ('' = default)
  pitch: number; // 0.5..1.5
  rate: number; // 0.7..1.4
}

export type TurnRule = 'round_robin' | 'random' | 'moderator' | 'addressed';

/** party_settings: groupings of participants and their turn-taking rules */
export interface Party {
  id: string;
  name: string;
  memberIds: string[];
  rule: TurnRule;
  moderatorId?: string;
}

export interface Placement {
  id: string;
  type: 'participant' | 'content';
  refId: string; // participant id or content id
  x: number; // 0..1 of stage
  y: number;
}

/** scene: a conversational scene with placed participants and content */
export interface Scene {
  id: string;
  name: string;
  placements: Placement[];
  partyIds: string[];
}

/** snippet_settings */
export interface SnippetSettings {
  topic: string;
  turns: number;
  style: string;
  goal: string;
}

export interface SnippetNode {
  id: string;
  sceneId: string;
  x: number;
  y: number;
  settings: SnippetSettings;
}

/** snippet_flow: graph connecting conversation segments */
export interface SnippetFlow {
  nodes: SnippetNode[];
  edges: { from: string; to: string }[];
  startId?: string;
}

/** conversation_prompts item */
export interface ConversationPrompt {
  snippetId: string;
  prompt: string;
}

/** Working (editable) authoring state */
export interface DesignDraft {
  id: string;
  title: string;
  selectedAvatarIds: string[]; // selected_avatars
  selectedContentIds: string[]; // selected_content
  participants: Participant[]; // agent_settings
  parties: Party[]; // party_settings
  scenes: Scene[]; // scenes
  flow: SnippetFlow; // snippet_flow (+ snippet_settings on nodes)
  customContent: ContentItem[]; // uploaded content
}

/** conversation_design: the compiled, complete authored design */
export interface ConversationDesign extends DesignDraft {
  version: number;
  compiledAt: string;
  order: string[]; // snippet ids in execution order
  prompts: ConversationPrompt[]; // conversation_prompts
}

export type EntryKind = 'scripted' | 'human' | 'intervention' | 'impromptu' | 'autonomous' | 'system';

/** transcript entry */
export interface TranscriptEntry {
  id: string;
  speakerId: string;
  speakerName: string;
  text: string;
  kind: EntryKind;
  snippetId?: string;
  intent?: InterventionIntent;
  t: number; // ms since run start
  durationMs: number;
}

export const INTERVENTION_INTENTS = [
  'topic_shift',
  'question',
  'agree',
  'disagree',
  'joke',
  'summarize',
] as const;
/** intervention_intent / intervention_type */
export type InterventionIntent = (typeof INTERVENTION_INTENTS)[number];

export const INTENT_LABELS: Record<InterventionIntent, string> = {
  topic_shift: 'Topic shift',
  question: 'Ask a question',
  agree: 'Agree / support',
  disagree: 'Disagree / challenge',
  joke: 'Light joke',
  summarize: 'Summarize so far',
};

/** impromptu_context */
export interface ImpromptuContext {
  triggerEntryId: string;
  triggerText: string;
  intent: InterventionIntent;
  remainingTurns: number;
  totalTurns: number;
}

/** autonomy_rules */
export interface AutonomyRules {
  mode: 'fixed' | 'random';
  everyNTurns: number; // fixed
  probability: number; // random, per scripted turn
  allowedTypes: InterventionIntent[];
}

export type HumanMode = 'none' | 'real' | 'controlled' | 'autonomous';

/** saved_runs item */
export interface SavedRun {
  id: string;
  name: string;
  designId: string;
  designVersion: number;
  designTitle: string;
  mode: HumanMode | 'retest';
  createdAt: string;
  transcript: TranscriptEntry[];
  participants: { id: string; name: string; kind: ParticipantKind; color: string }[];
}

/** events item */
export interface ConvEvent {
  type: 'question' | 'topic_shift' | 'interjection' | 'long_turn' | 'short_reply' | 'snippet_start';
  entryId: string;
  t: number;
  speakerId: string;
  detail: string;
}

/** metrics */
export interface RunMetrics {
  runId: string;
  turns: number;
  durationMs: number;
  perSpeaker: {
    id: string;
    name: string;
    turns: number;
    words: number;
    speakingMs: number;
    share: number;
    sentiment: number;
  }[];
  participationBalance: number; // 0..1, 1 = perfectly equal (normalized entropy)
  sentimentSeries: { t: number; value: number; entryId: string }[];
  meanSentiment: number;
  coherenceSeries: { t: number; value: number; entryId: string }[];
  topicCoherence: number; // mean
  eventCounts: Record<ConvEvent['type'], number>;
}
