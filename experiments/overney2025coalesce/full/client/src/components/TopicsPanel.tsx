// Processes 8 (analyze topics), 9 (edit detected topics), 10 (topic additions), 11 (topic deletions).
import { useState } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import * as Q from "../qops";
import type { EditorApi } from "./Editor";
import { TopicChart } from "./TopicChart";
import {
  RESPONSE_FORMATS,
  assignmentSignature,
  locateCell,
  questionCells,
  type AdditionSuggestion,
  type CellRef,
  type DeletionSuggestion,
  type Project,
  type ResponseFormat,
  type TopicAssignment,
} from "../../../shared/schemas";

export function TopicsPanel({ ed, onHighlight, onReveal }: { ed: EditorApi; onHighlight: (ids: Set<string>) => void; onReveal: (ref: CellRef) => void }) {
  const { project: p, questionnaire: q } = ed;
  const topics = p.topics;
  const assignments = p.topic_assignments;
  const stale = !!assignments && p.assignmentsSignature !== assignmentSignature(q, topics);
  // keep only assignments for questions that still exist
  const liveIds = new Set(questionCells(q).map((x) => x.cell.id));
  const liveAssignments = (assignments ?? []).filter((a) => liveIds.has(a.cellId));

  // ---- process 8 step 1: [model_1 generate]~ topics (runs at project creation; retry/regenerate here)
  const identify = useAsync(() => api<{ topics: string[] }>("/api/ai/topics", { project_context: p.project_context }));
  // ---- process 8 step 2: [model_1 assign] topic_assignments
  const assign = useAsync(() => api<{ topic_assignments: TopicAssignment[] }>("/api/ai/topic-assignments", { questionnaire: q, topics }));

  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);

  // ---- process 9: [human modify] topics_1 -> topics_2
  const [newTopic, setNewTopic] = useState("");
  const editTopics = (next: string[], remap?: (t: string) => string | null) =>
    ed.update((pp): Project => {
      const wasFresh = !!pp.topic_assignments && pp.assignmentsSignature === assignmentSignature(pp.questionnaireHistory.at(-1)!, pp.topics);
      const ta = remap && pp.topic_assignments
        ? pp.topic_assignments.map((a) => ({ ...a, topics: a.topics.map(remap).filter((t): t is string => !!t) }))
        : pp.topic_assignments;
      return {
        ...pp,
        topics: next,
        topicsEditedByUser: true,
        topic_assignments: ta,
        // renames/removals are applied to the assignments directly; additions need a new analysis
        assignmentsSignature: remap && wasFresh ? assignmentSignature(pp.questionnaireHistory.at(-1)!, next) : pp.assignmentsSignature,
      };
    });

  const renameTopic = (old: string, name: string) => {
    if (!name.trim() || (name !== old && topics.includes(name))) return;
    editTopics(topics.map((t) => (t === old ? name : t)), (t) => (t === old ? name : t));
    if (selectedTopic === old) setSelectedTopic(name);
  };
  const removeTopic = (t: string) => {
    editTopics(topics.filter((x) => x !== t), (x) => (x === t ? null : x));
    if (selectedTopic === t) setSelectedTopic(null);
  };
  const addTopic = () => {
    const t = newTopic.trim();
    if (!t || topics.includes(t)) return;
    editTopics([...topics, t]);
    setNewTopic("");
  };

  async function runIdentify() {
    if (p.topicsEditedByUser && !confirm("Replace your edited topics with new suggestions?")) return;
    const out = await identify.run();
    if (out) ed.update((pp) => ({ ...pp, topics: out.topics, topicsEditedByUser: false, topic_assignments: null, assignmentsSignature: null }));
  }
  async function runAssign() {
    const out = await assign.run();
    if (out) ed.update((pp) => ({ ...pp, topic_assignments: out.topic_assignments, assignmentsSignature: assignmentSignature(q, topics) }));
  }

  const topicCellIds = (t: string) => liveAssignments.filter((a) => a.topics.includes(t)).map((a) => a.cellId);
  const unassigned = liveAssignments.filter((a) => a.topics.length === 0).length;

  return (
    <div className="topics">
      {/* ---------------- topics (process 8 step 1, process 9) ---------------- */}
      <div className="panel-block">
        <div className="block-head">
          <h3>Topics {p.topicsEditedByUser && <span className="tag">edited</span>}</h3>
          <button className="small ghost" disabled={identify.loading} onClick={runIdentify}>
            {identify.loading ? "Identifying…" : topics.length ? "↻ Re-identify" : "✦ Identify topics"}
          </button>
        </div>
        <p className="muted small">Topics potentially relevant to your project. Rename, remove, or add your own.</p>
        {identify.error && <p className="error small">{identify.error}</p>}
        <ul className="topic-list">
          {topics.map((t) => (
            <TopicItem key={t} topic={t} selected={selectedTopic === t} onSelect={() => setSelectedTopic(t)} onRename={(n) => renameTopic(t, n)} onRemove={() => removeTopic(t)} />
          ))}
        </ul>
        <div className="row gap-s">
          <input value={newTopic} placeholder="Add a topic" onChange={(e) => setNewTopic(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTopic()} />
          <button className="small" onClick={addTopic} disabled={!newTopic.trim()}>Add</button>
        </div>
      </div>

      {/* ---------------- analysis (process 8 step 2 + 3) ---------------- */}
      <div className="panel-block">
        <div className="block-head">
          <h3>Topic coverage</h3>
          <button className="small" disabled={assign.loading || !topics.length} onClick={runAssign}>
            {assign.loading ? "Analyzing…" : assignments ? "↻ Re-analyze" : "Analyze topics"}
          </button>
        </div>
        {assign.error && <p className="error small">{assign.error}</p>}
        {stale && !assign.loading && <p className="note small">Questions or topics changed since the last analysis. Re-analyze to update.</p>}
        {assign.loading && <div className="skeleton tall" />}
        {assignments && !assign.loading && (
          <>
            <TopicChart
              questionnaire={q}
              topics={topics}
              assignments={liveAssignments}
              selectedTopic={selectedTopic}
              onSelectTopic={setSelectedTopic}
              onHighlight={onHighlight}
            />
            {unassigned > 0 && <p className="muted small">{unassigned} question{unassigned > 1 ? "s" : ""} not matched to any topic.</p>}
            <p className="muted small">Hover a segment to highlight its questions; click a bar to work on that topic.</p>
          </>
        )}
        {!assignments && !assign.loading && <p className="muted small">Classify each question into topics to see how well each topic is covered.</p>}
      </div>

      {selectedTopic && assignments && (
        <TopicWork
          key={selectedTopic}
          ed={ed}
          topic={selectedTopic}
          cellIds={topicCellIds(selectedTopic)}
          assignments={liveAssignments}
          onHighlight={onHighlight}
          onReveal={onReveal}
        />
      )}
      {selectedTopic && !assignments && <p className="muted small">Run the topic analysis to get addition and deletion suggestions for “{selectedTopic}”.</p>}
    </div>
  );
}

function TopicItem(props: { topic: string; selected: boolean; onSelect: () => void; onRename: (n: string) => void; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(props.topic);
  return (
    <li className={props.selected ? "sel" : ""}>
      {editing ? (
        <input
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={() => { props.onRename(val.trim()); setEditing(false); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { props.onRename(val.trim()); setEditing(false); }
            if (e.key === "Escape") { setVal(props.topic); setEditing(false); }
          }}
        />
      ) : (
        <button className="topic-name" onClick={props.onSelect} onDoubleClick={() => setEditing(true)} title="Click to select, double-click to rename">
          {props.topic}
        </button>
      )}
      <button className="icon" title="Rename" onClick={() => setEditing(true)}>✎</button>
      <button className="icon danger" title="Remove topic" onClick={props.onRemove}>✕</button>
    </li>
  );
}

/** Work on one selected topic: addition_topic_1 / deletion_topic_1. */
function TopicWork(props: {
  ed: EditorApi;
  topic: string;
  cellIds: string[];
  assignments: TopicAssignment[];
  onHighlight: (ids: Set<string>) => void;
  onReveal: (ref: CellRef) => void;
}) {
  const { ed, topic } = props;
  const q = ed.questionnaire;
  const ctx = ed.project.project_context;
  const cells = questionCells(q).filter((x) => props.cellIds.includes(x.cell.id));
  const body = { project_context: ctx, questionnaire: q, topic_assignments: props.assignments, topic };

  // ---- process 10
  const [additions, setAdditions] = useState<AdditionSuggestion[] | null>(null);
  const add = useAsync(() => api<{ addition_suggestions: AdditionSuggestion[] }>("/api/ai/addition-suggestions", body));
  // ---- process 11
  const [deletions, setDeletions] = useState<DeletionSuggestion[] | null>(null);
  const del = useAsync(() => api<{ deletion_suggestions: DeletionSuggestion[] }>("/api/ai/deletion-suggestions", body));

  /** [human modify]: add the chosen (edited) suggestion; we know its topic, so record that assignment too. */
  function acceptAddition(s: AdditionSuggestion, idx: number) {
    const sectionId = q.sections.some((x) => x.id === s.sectionId) ? s.sectionId : q.sections.at(-1)!.id;
    const { q: nq, id } = Q.addCell(q, sectionId, {
      kind: "question",
      text: s.text,
      format: s.format,
      options: s.options ?? [],
      timeEstimateSec: s.timeEstimateSec,
      explanation: s.explanation,
    });
    ed.update((pp) => {
      const fresh = pp.assignmentsSignature === assignmentSignature(q, pp.topics);
      return {
        ...pp,
        questionnaireHistory: [...pp.questionnaireHistory, nq],
        topic_assignments: [...(pp.topic_assignments ?? []), { cellId: id, topics: [topic] }],
        assignmentsSignature: fresh ? assignmentSignature(nq, pp.topics) : pp.assignmentsSignature,
      };
    });
    setAdditions((a) => a?.filter((_, i) => i !== idx) ?? null);
    props.onReveal({ sectionId, cellId: id });
  }

  /** [human modify]: delete the chosen question. */
  function acceptDeletion(d: DeletionSuggestion) {
    const ref = locateCell(q, d.cellId);
    if (!ref) return;
    const nq = Q.deleteCell(q, ref);
    ed.update((pp) => {
      const fresh = pp.assignmentsSignature === assignmentSignature(q, pp.topics);
      return {
        ...pp,
        questionnaireHistory: [...pp.questionnaireHistory, nq],
        topic_assignments: (pp.topic_assignments ?? []).filter((a) => a.cellId !== d.cellId),
        assignmentsSignature: fresh ? assignmentSignature(nq, pp.topics) : pp.assignmentsSignature,
      };
    });
    setDeletions((x) => x?.filter((y) => y.cellId !== d.cellId) ?? null);
    props.onHighlight(new Set());
  }

  return (
    <div className="panel-block topic-work">
      <div className="block-head">
        <h3>“{topic}”</h3>
        <span className="muted small">{cells.length} question{cells.length === 1 ? "" : "s"}</span>
      </div>
      <ul className="topic-questions">
        {cells.map(({ cell, section }) => (
          <li key={cell.id} onMouseEnter={() => props.onHighlight(new Set([cell.id]))} onMouseLeave={() => props.onHighlight(new Set())}>
            <button className="link" onClick={() => props.onReveal({ sectionId: section.id, cellId: cell.id })}>{cell.text}</button>
          </li>
        ))}
        {cells.length === 0 && <li className="muted small">No questions cover this topic yet.</li>}
      </ul>
      <div className="row gap">
        <button
          className="small"
          disabled={add.loading}
          onClick={async () => {
            const out = await add.run();
            if (out) setAdditions(out.addition_suggestions);
          }}
        >
          {add.loading ? "Generating…" : additions ? "↻ More additions" : "✦ Suggest additions"}
        </button>
        <button
          className="small"
          disabled={del.loading || cells.length < 2}
          title={cells.length < 2 ? "Needs a topic with at least two questions" : ""}
          onClick={async () => {
            const out = await del.run();
            if (out) setDeletions(out.deletion_suggestions);
          }}
        >
          {del.loading ? "Evaluating…" : "✂ Suggest deletions"}
        </button>
      </div>
      {add.error && <p className="error small">{add.error}</p>}
      {del.error && <p className="error small">{del.error}</p>}

      {(add.loading || additions) && <h4>Suggested additions</h4>}
      {add.loading && <div className="skeleton" />}
      {additions && !add.loading && (
        <div className="suggestion-cards">
          {additions.length === 0 && <p className="muted small">No more suggestions.</p>}
          {additions.map((s, i) => (
            <AdditionCard key={s.text} s={s} sections={q.sections.map((x) => ({ id: x.id, title: x.title }))} onAccept={(edited) => acceptAddition(edited, i)} />
          ))}
        </div>
      )}

      {(del.loading || deletions) && <h4>Suggested deletions</h4>}
      {del.loading && <div className="skeleton" />}
      {deletions && !del.loading && (
        <div className="suggestion-cards">
          {deletions.length === 0 && <p className="muted small">No question in this topic looks safe to remove.</p>}
          {deletions.map((d) => {
            const ref = locateCell(q, d.cellId);
            const cell = ref && q.sections.find((s) => s.id === ref.sectionId)?.cells.find((c) => c.id === d.cellId);
            if (!cell) return null;
            return (
              <div key={d.cellId} className="s-card" onMouseEnter={() => props.onHighlight(new Set([d.cellId]))} onMouseLeave={() => props.onHighlight(new Set())}>
                <p className="s-text">“{cell.text}”</p>
                <p className="small">{d.reason}</p>
                <div className="row space">
                  <span className="pill">saves ~{d.timeSavedSec}s</span>
                  <button
                    className="small danger"
                    onClick={() => {
                      if (confirm(`Delete this question?\n\n“${cell.text}”`)) acceptDeletion(d);
                    }}
                  >
                    Delete question
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** [human select] a suggestion, [human modify] its text/format/time/section, then accept. */
function AdditionCard({ s, sections, onAccept }: { s: AdditionSuggestion; sections: { id: string; title: string }[]; onAccept: (s: AdditionSuggestion) => void }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<AdditionSuggestion>(s);
  const sectionTitle = sections.find((x) => x.id === s.sectionId)?.title ?? "last section";
  if (!open)
    return (
      <div className="s-card">
        <p className="s-text">“{s.text}”</p>
        <p className="small">{s.explanation}</p>
        <div className="row space">
          <span className="muted small">{s.format} · ~{s.timeEstimateSec}s · → {sectionTitle}</span>
          <button className="small" onClick={() => setOpen(true)}>Choose…</button>
        </div>
      </div>
    );
  return (
    <div className="s-card chosen">
      <textarea rows={3} value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} aria-label="Question wording" />
      <div className="row gap-s wrap">
        <select value={d.format} onChange={(e) => setD({ ...d, format: e.target.value as ResponseFormat })}>
          {RESPONSE_FORMATS.map((f) => <option key={f}>{f}</option>)}
        </select>
        <label className="time-input">
          ⏱<input type="number" min={0} step={5} value={d.timeEstimateSec} onChange={(e) => setD({ ...d, timeEstimateSec: Math.max(0, Number(e.target.value) || 0) })} />s
        </label>
        <select value={d.sectionId} onChange={(e) => setD({ ...d, sectionId: e.target.value })} aria-label="Section">
          {sections.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
      </div>
      {d.options && d.options.length > 0 && <p className="muted small">Options: {d.options.join(" · ")}</p>}
      <div className="row gap">
        <button className="primary small" disabled={!d.text.trim()} onClick={() => onAccept({ ...d, text: d.text.trim() })}>Add to questionnaire</button>
        <button className="ghost small" onClick={() => { setD(s); setOpen(false); }}>Cancel</button>
      </div>
    </div>
  );
}
