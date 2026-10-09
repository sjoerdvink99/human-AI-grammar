// tool_2: rule-based multi-agent conversation orchestrator.
// Framework-independent; the React view subscribes via onChange.
import { sceneParticipants, sceneParties } from '../authoring/compose';
import type {
  AutonomyRules,
  ConversationDesign,
  HumanMode,
  ImpromptuContext,
  InterventionIntent,
  Participant,
  Party,
  TranscriptEntry,
  EntryKind,
} from '../types';
import {
  composeAutonomousPrompt,
  composeImpromptuPrompt,
  composeInterventionPrompt,
  composeTurnPrompt,
} from './prompts';

export interface ModelPort {
  text(op: 'agent_message' | 'impromptu_reply' | 'autonomous_message', prompt: string, speakerName: string): Promise<string>;
  candidates(prompt: string): Promise<string[]>;
}

/** tool_3 port: returns the spoken duration in ms. */
export type SpeakPort = (text: string, speaker: Participant) => Promise<number>;

export type Status =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting_human'
  | 'generating_candidates'
  | 'awaiting_selection'
  | 'finished'
  | 'stopped'
  | 'error';

export interface OrchestratorOptions {
  mode: HumanMode;
  autonomyRules?: AutonomyRules;
  impromptuTurns?: number;
  random?: () => number;
  /** Optional cap on scripted turns (used by headless retests). */
  maxTurns?: number;
}

export interface Activity {
  kind: 'thinking' | 'speaking' | null;
  speakerId?: string;
  label?: string;
}

const GAP_MS = 300;
export const estimateDurationMs = (text: string) => Math.max(800, Math.round(text.split(/\s+/).filter(Boolean).length * 400));

export const GUEST: Participant = {
  id: 'guest-human',
  avatarId: '',
  name: 'Guest',
  kind: 'human',
  persona: 'a curious participant',
  verbosity: 'normal',
  assertiveness: 0.5,
  voice: '',
  pitch: 1,
  rate: 1,
};

let idCounter = 0;
const newId = () => `e${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export class Orchestrator {
  readonly design: ConversationDesign;
  readonly opts: OrchestratorOptions;
  transcript: TranscriptEntry[] = [];
  status: Status = 'idle';
  error = '';
  snippetIdx = 0;
  turnInSnippet = 0;
  scriptedTurns = 0;
  impromptu: ImpromptuContext | null = null;
  candidates: string[] = [];
  pendingIntent: InterventionIntent | null = null;
  nextSpeakerId: string | null = null;
  activity: Activity = { kind: null };
  lastAutonomous: { type: InterventionIntent; prompt: string } | null = null;
  lastPrompt = '';

  private listeners = new Set<() => void>();
  private rand: () => number;
  private rotation = new Map<string, number>(); // party id → index
  private partyRotation = 0;
  private lastSpeakerId: string | null = null;
  private turnsSinceAutonomous = 0;
  private wake: (() => void) | null = null;
  private humanResolver: ((text: string | null) => void) | null = null;
  private pauseRequested = false;
  private interventionRequested = false;
  private clock = 0;

  constructor(
    design: ConversationDesign,
    private model: ModelPort,
    private speak: SpeakPort,
    opts: OrchestratorOptions,
  ) {
    this.design = design;
    this.opts = { impromptuTurns: 3, ...opts };
    this.rand = opts.random ?? Math.random;
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }

  get humanParticipant(): Participant {
    return this.design.participants.find((p) => p.kind === 'human') ?? GUEST;
  }
  get currentSnippetId(): string | undefined {
    return this.design.order[this.snippetIdx];
  }
  get currentSnippet() {
    return this.design.flow.nodes.find((n) => n.id === this.currentSnippetId);
  }
  get currentScene() {
    const node = this.currentSnippet;
    return node ? this.design.scenes.find((s) => s.id === node.sceneId) : undefined;
  }
  participant(id: string | null | undefined): Participant | undefined {
    if (!id) return undefined;
    if (id === GUEST.id) return GUEST;
    return this.design.participants.find((p) => p.id === id);
  }

  // ---------- [tool_2 execute] ----------
  async start() {
    if (this.status !== 'idle') return;
    this.status = 'running';
    this.markSnippetStart();
    this.nextSpeakerId = this.scheduleNextSpeaker(false);
    this.emit();
    try {
      await this.loop();
    } catch (err) {
      this.status = 'error';
      this.error = err instanceof Error ? err.message : String(err);
      this.activity = { kind: null };
      this.emit();
    }
  }

  stop() {
    if (this.status === 'finished') return;
    this.status = 'stopped';
    this.humanResolver?.(null);
    this.wake?.();
    this.activity = { kind: null };
    this.emit();
  }

  pause() {
    this.pauseRequested = true;
    if (this.status === 'running') this.status = 'paused';
    this.emit();
  }

  resume() {
    this.pauseRequested = false;
    if (this.status === 'paused') this.status = 'running';
    this.wake?.();
    this.emit();
  }

  private get done() {
    return this.status === 'stopped' || this.status === 'finished' || this.status === 'error';
  }

  private atGate = false;
  private async waitWhilePaused() {
    while ((this.pauseRequested || this.interventionRequested) && !this.done) {
      this.atGate = true;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
    this.atGate = false;
  }

  /** Resolves once the loop has finished its current turn and is waiting at the gate. */
  private async untilAtGate() {
    while (!this.atGate && !this.done) await new Promise((r) => setTimeout(r, 100));
  }

  private async loop() {
    while (!this.done) {
      await this.waitWhilePaused();
      if (this.done) return;
      if (this.snippetIdx >= this.design.order.length || (this.opts.maxTurns && this.scriptedTurns >= this.opts.maxTurns)) {
        this.status = 'finished';
        this.activity = { kind: null };
        this.append({ speakerId: 'system', speakerName: 'System', text: 'Conversation finished.', kind: 'system', durationMs: 0 });
        return;
      }
      if (this.impromptu) {
        await this.impromptuTurn();
        continue;
      }
      if (this.opts.mode === 'autonomous' && this.shouldInterveneAutonomously()) {
        await this.autonomousTurn();
        continue;
      }
      await this.scriptedTurn();
    }
  }

  // ---------- scheduling ----------
  /** Participants eligible for scheduled turns in the current scene. */
  private eligible(): Participant[] {
    const scene = this.currentScene;
    if (!scene) return [];
    return sceneParticipants(this.design, scene).filter((p) => p.kind === 'ai' || (p.kind === 'human' && this.opts.mode === 'real'));
  }

  /** Pick the next speaker by the scene's party turn-taking rules. */
  scheduleNextSpeaker(advance = true): string | null {
    const scene = this.currentScene;
    const pool = this.eligible();
    if (!scene || pool.length === 0) return null;
    const poolIds = new Set(pool.map((p) => p.id));
    const parties: Party[] = sceneParties(this.design, scene)
      .map((pt) => ({ ...pt, memberIds: pt.memberIds.filter((id) => poolIds.has(id)) }))
      .filter((pt) => pt.memberIds.length > 0);
    const inParty = new Set(parties.flatMap((p) => p.memberIds));
    const loose = pool.filter((p) => !inParty.has(p.id)).map((p) => p.id);
    if (loose.length) parties.push({ id: '__default', name: 'Others', memberIds: loose, rule: 'round_robin' });

    const pIdx = this.partyRotation % parties.length;
    const party = parties[pIdx];
    const rot = this.rotation.get(party.id) ?? 0;
    const lastText = [...this.transcript].reverse().find((e) => e.kind !== 'system')?.text ?? '';
    let chosen: string;
    let nextRot = rot + 1;
    const members = party.memberIds;
    const notLast = members.filter((id) => id !== this.lastSpeakerId);
    switch (party.rule) {
      case 'random': {
        const cands = notLast.length ? notLast : members;
        const weights = cands.map((id) => 0.15 + (this.participant(id)?.assertiveness ?? 0.5));
        let r = this.rand() * weights.reduce((a, b) => a + b, 0);
        chosen = cands[cands.length - 1];
        for (let i = 0; i < cands.length; i++) {
          r -= weights[i];
          if (r <= 0) {
            chosen = cands[i];
            break;
          }
        }
        break;
      }
      case 'moderator': {
        const mod = party.moderatorId && members.includes(party.moderatorId) ? party.moderatorId : members[0];
        const others = members.filter((id) => id !== mod);
        if (this.lastSpeakerId !== mod || others.length === 0) {
          chosen = mod;
          nextRot = rot;
        } else {
          chosen = others[rot % others.length];
        }
        break;
      }
      case 'addressed': {
        const addressed = notLast.find((id) => {
          const name = this.participant(id)?.name;
          return name && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lastText);
        });
        chosen = addressed ?? members[rot % members.length];
        if (!addressed && chosen === this.lastSpeakerId && members.length > 1) chosen = members[(rot + 1) % members.length];
        break;
      }
      default:
        chosen = members[rot % members.length];
        if (chosen === this.lastSpeakerId && members.length > 1) {
          chosen = members[(rot + 1) % members.length];
          nextRot = rot + 2;
        }
    }
    if (advance) {
      this.rotation.set(party.id, nextRot);
      this.partyRotation++;
    }
    return chosen;
  }

  /** The upcoming speaker is fixed one turn ahead so the UI can show "your turn is approaching". */
  private takeNextSpeaker(): Participant | undefined {
    const id = this.scheduleNextSpeaker(true);
    return this.participant(id);
  }

  private peekNext() {
    this.nextSpeakerId = this.impromptu ? null : this.scheduleNextSpeaker(false);
  }

  // ---------- process 2: scripted turn ----------
  private async scriptedTurn() {
    const speaker = this.takeNextSpeaker();
    const node = this.currentSnippet!;
    if (!speaker) {
      this.append({ speakerId: 'system', speakerName: 'System', text: 'No eligible speakers in this scene; skipping segment.', kind: 'system', durationMs: 0 });
      this.advanceSnippet(true);
      return;
    }
    let text: string | null;
    let kind: EntryKind = 'scripted';
    if (speaker.kind === 'human') {
      // process 3: wait for the creator playing the human participant
      this.status = 'awaiting_human';
      this.activity = { kind: null, speakerId: speaker.id };
      this.emit();
      text = await new Promise<string | null>((r) => (this.humanResolver = r));
      this.humanResolver = null;
      if (this.done) return;
      this.status = this.pauseRequested ? 'paused' : 'running';
      kind = 'human';
      if (text === null) text = '';
    } else {
      // [tool_2 compose] → turn_prompt
      const prompt = composeTurnPrompt(this.design, this.transcript, speaker, node.id, this.turnInSnippet, node.settings.turns);
      this.lastPrompt = prompt;
      this.activity = { kind: 'thinking', speakerId: speaker.id, label: `${speaker.name} is thinking…` };
      this.emit();
      // [model generate]~ → agent_message
      text = await this.model.text('agent_message', prompt, speaker.name);
      if (this.done) return;
    }
    this.lastSpeakerId = speaker.id;
    this.turnsSinceAutonomous++;
    this.turnInSnippet++;
    this.scriptedTurns++;
    if (text.trim()) await this.speakAndAppend(speaker, text, kind, node.id);
    else this.append({ speakerId: 'system', speakerName: 'System', text: `${speaker.name} passed.`, kind: 'system', durationMs: 0 });
    if (this.turnInSnippet >= node.settings.turns) this.advanceSnippet(false);
    this.peekNext();
    this.emit();
  }

  private advanceSnippet(skip: boolean) {
    this.snippetIdx++;
    this.turnInSnippet = 0;
    if (!skip || this.snippetIdx < this.design.order.length) this.markSnippetStart();
  }

  private markSnippetStart() {
    const node = this.currentSnippet;
    if (!node) return;
    const scene = this.design.scenes.find((s) => s.id === node.sceneId);
    this.append({
      speakerId: 'system',
      speakerName: 'System',
      text: `Segment: ${node.settings.topic || 'untitled'}${scene ? ` — scene "${scene.name}"` : ''}`,
      kind: 'system',
      snippetId: node.id,
      durationMs: 0,
    });
  }

  /** [tool_3 translate] + [tool_2 compose]: speak, then append to transcript. */
  private async speakAndAppend(speaker: Participant, text: string, kind: EntryKind, snippetId?: string, intent?: InterventionIntent) {
    this.activity = { kind: 'speaking', speakerId: speaker.id, label: `${speaker.name} is speaking` };
    const entry = this.append({ speakerId: speaker.id, speakerName: speaker.name, text, kind, snippetId, intent, durationMs: estimateDurationMs(text) });
    let spoken = entry.durationMs;
    if (speaker.kind === 'ai' || kind === 'intervention' || kind === 'autonomous') {
      try {
        spoken = await this.speak(text, speaker);
      } catch {
        /* speech is best effort */
      }
    }
    entry.durationMs = Math.max(400, Math.round(spoken));
    this.clock = entry.t + entry.durationMs + GAP_MS;
    this.activity = { kind: null };
    this.emit();
  }

  private append(e: Omit<TranscriptEntry, 'id' | 't'>): TranscriptEntry {
    const entry: TranscriptEntry = { id: newId(), t: this.clock, ...e };
    if (e.kind !== 'system') this.clock += e.durationMs + GAP_MS;
    this.transcript = [...this.transcript, entry];
    this.emit();
    return entry;
  }

  // ---------- process 3: real human ----------
  get humanTurnApproaching(): boolean {
    return this.opts.mode === 'real' && this.participant(this.nextSpeakerId)?.kind === 'human';
  }

  /** [tool_2 compose] transcript + human_message → transcript */
  submitHumanMessage(text: string) {
    if (this.humanResolver) this.humanResolver(text.trim());
  }

  // ---------- process 4: human-controlled intervention ----------
  /** human specify intent → [tool_2 compose] intervention_prompt → [model generate]~ candidate_messages */
  async requestCandidates(intent: InterventionIntent) {
    if (this.done) return;
    this.interventionRequested = true;
    this.pendingIntent = intent;
    this.candidates = [];
    this.status = 'generating_candidates';
    this.emit();
    const prompt = composeInterventionPrompt(this.design, this.transcript, this.humanParticipant, intent, this.currentSnippetId);
    this.lastPrompt = prompt;
    try {
      this.candidates = await this.model.candidates(prompt);
      if (this.done) return;
      this.status = 'awaiting_selection';
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      this.cancelIntervention();
      return;
    }
    this.emit();
  }

  cancelIntervention() {
    this.interventionRequested = false;
    this.pendingIntent = null;
    this.candidates = [];
    if (!this.done) this.status = this.pauseRequested ? 'paused' : 'running';
    this.wake?.();
    this.emit();
  }

  /** human select chosen_message → [tool_2 compose] impromptu_context */
  async approveCandidate(chosen: string) {
    if (!this.pendingIntent || this.done) return;
    const intent = this.pendingIntent;
    const human = this.humanParticipant;
    this.candidates = [];
    this.status = 'running';
    this.emit();
    await this.untilAtGate(); // never interleave with an in-flight turn
    if (this.done) return;
    this.pendingIntent = null;
    await this.speakAndAppend(human, chosen, 'intervention', this.currentSnippetId, intent);
    const trigger = this.transcript[this.transcript.length - 1];
    const turns = this.opts.impromptuTurns ?? 3;
    this.impromptu = turns > 0 ? { triggerEntryId: trigger.id, triggerText: chosen, intent, remainingTurns: turns, totalTurns: turns } : null;
    this.lastSpeakerId = human.id;
    this.interventionRequested = false;
    this.peekNext();
    this.wake?.();
    this.emit();
  }

  /** [tool_2 compose] impromptu_prompt → [model generate]~ impromptu_reply → [tool_2 compose] */
  private async impromptuTurn() {
    const ctx = this.impromptu!;
    const pool = this.eligible().filter((p) => p.kind === 'ai' && p.id !== this.lastSpeakerId);
    const all = this.eligible().filter((p) => p.kind === 'ai');
    const cands = pool.length ? pool : all;
    if (cands.length === 0) {
      this.impromptu = null;
      return;
    }
    // the most assertive agents react first; ties broken randomly
    const speaker = [...cands].sort((a, b) => b.assertiveness + this.rand() * 0.3 - (a.assertiveness + this.rand() * 0.3))[0];
    const prompt = composeImpromptuPrompt(this.design, this.transcript, speaker, ctx);
    this.lastPrompt = prompt;
    this.activity = { kind: 'thinking', speakerId: speaker.id, label: `${speaker.name} reacts…` };
    this.emit();
    const text = await this.model.text('impromptu_reply', prompt, speaker.name);
    if (this.done) return;
    this.lastSpeakerId = speaker.id;
    await this.speakAndAppend(speaker, text, 'impromptu', this.currentSnippetId);
    ctx.remainingTurns--;
    if (ctx.remainingTurns <= 0) {
      this.impromptu = null;
      this.append({ speakerId: 'system', speakerName: 'System', text: 'Impromptu phase ended; scripted flow resumes.', kind: 'system', durationMs: 0 });
    } else {
      this.impromptu = { ...ctx };
    }
    this.peekNext();
    this.emit();
  }

  // ---------- process 5: autonomous intervention ----------
  private shouldInterveneAutonomously(): boolean {
    const r = this.opts.autonomyRules;
    if (!r || r.allowedTypes.length === 0) return false;
    if (this.turnsSinceAutonomous === 0) return false;
    if (r.mode === 'fixed') return this.turnsSinceAutonomous >= Math.max(1, r.everyNTurns);
    return this.rand() < r.probability;
  }

  /** [tool_2 select] autonomy_rules → intervention_type */
  pickAutonomousIntervention(): InterventionIntent {
    const types = this.opts.autonomyRules!.allowedTypes;
    return types[Math.floor(this.rand() * types.length) % types.length];
  }

  private async autonomousTurn() {
    const type = this.pickAutonomousIntervention();
    const human = this.humanParticipant;
    const prompt = composeAutonomousPrompt(this.design, this.transcript, human, type, this.currentSnippetId);
    this.lastAutonomous = { type, prompt };
    this.lastPrompt = prompt;
    this.activity = { kind: 'thinking', speakerId: human.id, label: `${human.name} (simulated) is about to interject: ${type.replace('_', ' ')}` };
    this.emit();
    const text = await this.model.text('autonomous_message', prompt, human.name);
    if (this.done) return;
    this.turnsSinceAutonomous = 0;
    this.lastSpeakerId = human.id;
    await this.speakAndAppend(human, text, 'autonomous', this.currentSnippetId, type);
    this.peekNext();
    this.emit();
  }
}
