// Orchestrates the processes: clock/replay, triggers, and the queue of generative steps.
import { createState, setStatus } from './state.js';
import { buildReplay, STUDENTS, CLASS_LENGTH } from './sim.js';
import { exerciseById } from './exercises.js';
import { executeSubmissions, assignMessageCategories, generateGroupSummaries, composeLiveMetrics } from './process1.js';
import { embedMessages, clusterEmbeddings, summarizeClusters, matchTopics } from './process2.js';
import { composeStudentHistories, identifyIssues, rankIssues, selectTopIssues, summarizeCommonIssues, assignIssueAttributes } from './process5.js';
import { composeHistoricSuggestions, composeInteractionSuggestions } from './suggestions.js';
import { activateNotification, createManualNotification, removeNotification, extractTrackerCounts, evaluateAlerts } from './notifications.js';

export const RECLUSTER_EVERY = 12; // new messages before process 2 reruns automatically

export class Engine {
  constructor({ onChange = () => {}, auto = true } = {}) {
    this.onChange = onChange;
    this.auto = auto; // auto-trigger model steps (false in some tests)
    this.reset();
  }

  reset() {
    this.state = createState();
    this.state.clock.end = CLASS_LENGTH;
    this.replay = buildReplay();
    this.cursor = 0;
    this.running = {};
    this.lastClusteredCount = 0;
    this.manualSeq = 0;
    this.refresh();
  }

  changed() { this.onChange(this.state); }

  // ---------- input source ----------
  advance(dt) {
    const s = this.state;
    s.clock.t = Math.min(s.clock.end, Math.round((s.clock.t + dt) * 100) / 100);
    let added = 0;
    while (this.cursor < this.replay.length && this.replay[this.cursor].t <= s.clock.t) {
      this.ingest(this.replay[this.cursor++], false);
      added++;
    }
    if (s.clock.t >= s.clock.end) s.clock.playing = false;
    this.onEvents(added);
  }

  ingest(ev, trigger = true) {
    const s = this.state;
    if (ev.type === 'chat') {
      s.chat_messages.push({ id: ev.id, studentId: ev.studentId, groupId: ev.groupId, text: ev.text, t: ev.t });
    } else if (ev.type === 'submission') {
      s.code_submissions.push({ id: ev.id, studentId: ev.studentId, groupId: ev.groupId, exerciseId: ev.exerciseId, code: ev.code, t: ev.t });
    }
    if (trigger) this.onEvents(1);
  }

  /** Live event from the student page / POST /api/events. */
  addLiveEvent({ type, studentId, text, exerciseId, code }) {
    const st = STUDENTS[studentId];
    if (!st) throw Object.assign(new Error('unknown student'), { status: 400 });
    const base = { studentId, groupId: st.groupId, t: this.state.clock.t, id: `${type === 'chat' ? 'm' : 's'}x${++this.manualSeq}` };
    if (type === 'chat') {
      if (!String(text || '').trim()) throw Object.assign(new Error('empty message'), { status: 400 });
      this.ingest({ ...base, type, text: String(text).trim().slice(0, 1000) });
    } else if (type === 'submission') {
      if (!exerciseById[exerciseId]) throw Object.assign(new Error('unknown exercise'), { status: 400 });
      this.ingest({ ...base, type, exerciseId, code: String(code || '').slice(0, 20000) });
    } else throw Object.assign(new Error('unknown event type'), { status: 400 });
  }

  onEvents(n) {
    // deterministic steps run immediately; metrics are recomposed on every clock tick (idle times move)
    executeSubmissions(this.state);
    this.refresh();
    if (n && this.auto) this.pump();
    this.changed();
  }

  /** P1 compose + P8 extract + P9 evaluate: cheap, deterministic, run on every change. */
  refresh() {
    composeLiveMetrics(this.state);
    extractTrackerCounts(this.state);
    evaluateAlerts(this.state);
  }

  // ---------- generative steps ----------
  async step(key, fn) {
    if (this.running[key]) return this.running[key];
    setStatus(this.state, key, 'running');
    this.changed();
    const p = (async () => {
      try {
        const r = await fn();
        setStatus(this.state, key, 'done');
        return r;
      } catch (e) {
        console.error(`[${key}]`, e.message);
        setStatus(this.state, key, 'error', e);
        throw e;
      } finally {
        delete this.running[key];
        this.refresh();
        this.changed();
      }
    })();
    this.running[key] = p;
    return p;
  }

  /** Auto triggers for processes 1 and 2. */
  pump() {
    const s = this.state;
    const labelled = new Set(s.message_categories.map((c) => c.messageId));
    if (s.chat_messages.some((m) => !labelled.has(m.id)) && !this.running.p1_assign && s.status.p1_assign?.status !== 'error_hold') {
      this.step('p1_assign', () => assignMessageCategories(s))
        .then(() => this.pump())
        .catch(() => setTimeout(() => this.pump(), 5000));
    } else if (!this.running.p1_assign && !this.running.p1_summaries && this.summariesStale()) {
      this.step('p1_summaries', () => generateGroupSummaries(s)).then(() => this.pump()).catch(() => {});
    }
    if (s.chat_messages.length - this.lastClusteredCount >= RECLUSTER_EVERY && !this.running.p2_topics) {
      this.runTopics().catch(() => {});
    }
  }

  summariesStale() {
    const s = this.state;
    return s.meta.groups.some((g) => {
      const n = s.chat_messages.filter((m) => m.groupId === g.id).length;
      const prev = s.group_discussion_summaries.find((x) => x.groupId === g.id);
      return n > 0 && (!prev || prev.basedOn !== n);
    });
  }

  regenerateSummaries(groupIds) {
    return this.step('p1_summaries', () => generateGroupSummaries(this.state, { groupIds, force: true }));
  }

  /** Process 2 end to end. */
  runTopics() {
    const s = this.state;
    const count = s.chat_messages.length;
    return this.step('p2_topics', async () => {
      await embedMessages(s);
      clusterEmbeddings(s);
      await summarizeClusters(s);
      matchTopics(s);
      this.lastClusteredCount = count;
    });
  }

  /** Process 5 end to end (on demand). */
  runHistoricAnalysis() {
    const s = this.state;
    return this.step('p5_history', async () => {
      composeStudentHistories(s);
      this.changed();
      await identifyIssues(s);
      this.changed();
      await rankIssues(s);
      selectTopIssues(s);
      this.changed();
      await summarizeCommonIssues(s);
      await assignIssueAttributes(s);
      composeHistoricSuggestions(s);
    });
  }

  // ---------- processes 4, 6, 7 ----------
  suggestFromInteraction(focus) { const r = composeInteractionSuggestions(this.state, focus); this.changed(); return r; }
  activate(config, suggestionId) { const n = activateNotification(this.state, config, suggestionId); this.changed(); return n; }
  createManual(config) { const n = createManualNotification(this.state, config); this.changed(); return n; }
  remove(id) { removeNotification(this.state, id); this.refresh(); this.changed(); }

  snapshot() {
    const { _alertOpen, ...rest } = this.state;
    return rest;
  }
}
