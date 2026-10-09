// Process 3 (loop):
// model_data_1 + prototype_1 -> [tool translate] previews_1* -> [tool assign] error_tags_1
// -> [human evaluate] diagnosis_1 -> [human specify] condition_1 -> [tool execute] model_data_2
// -> [human modify] -> model_data_1 + prototype_1 (next round)
import { useMemo, useState } from 'react';
import type { Condition, ConditionOp, ErrorTag, ErrorTagKind, ModelData, Prototype, Round, Table } from '../types';
import { assignErrorTags, describeCondition, executeCondition } from '../tools';
import { PrototypeView } from '../prototype';
import { PrototypeEditor } from './PrototypeEditor';

export interface RoundDraft {
  diagnosis: string;
  condition: Condition;
  conditioned: ModelData | null;
  affected: string[];
}

export const emptyDraft = (field = ''): RoundDraft => ({
  diagnosis: '',
  condition: { field, op: '<', value: '0.6', action: 'set', target: field, newValue: '' },
  conditioned: null,
  affected: [],
});

interface Props {
  modelData: ModelData | null;
  setModelData: (d: ModelData) => void;
  prototype: Prototype;
  setPrototype: (p: Prototype) => void;
  desired: Table;
  draft: RoundDraft;
  setDraft: (d: RoundDraft) => void;
  rounds: Round[];
  setRounds: (r: Round[]) => void;
}

const TAG_LABEL: Record<ErrorTagKind, string> = {
  mismatch: 'mismatch', low_confidence: 'low confidence', empty_output: 'empty', overflow: 'overflow', model_error: 'model error',
};
const OPS: ConditionOp[] = ['<', '<=', '>', '>=', '=', '!=', 'contains', 'is empty', 'is not empty', 'has tag'];

export function TestView(p: Props) {
  const [view, setView] = useState<'before' | 'after'>('after');
  const [filter, setFilter] = useState<ErrorTagKind | 'all' | 'tagged'>('all');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [keep, setKeep] = useState(true);
  const [openRound, setOpenRound] = useState<number | null>(null);

  const { draft, setDraft } = p;
  const base = p.modelData;
  const shown = view === 'after' && draft.conditioned ? draft.conditioned : base;

  // [tool translate] is the PrototypeView render per row; [tool assign]:
  const baseTags = useMemo(() => (base ? assignErrorTags(base, p.prototype, p.desired) : []), [base, p.prototype, p.desired]);
  const shownTags = useMemo(() => (shown ? assignErrorTags(shown, p.prototype, p.desired) : []), [shown, p.prototype, p.desired]);

  if (!base) return <div className="page"><section className="card"><p>Run a model on the <b>Model</b> tab first.</p></section></div>;
  if (!p.prototype.components.length) return <div className="page"><section className="card"><p>Compose a prototype on the <b>Design</b> tab first.</p></section></div>;

  const tagsFor = (id: string) => shownTags.filter((t) => t.rowId === id);
  const counts = shownTags.reduce<Record<string, number>>((m, t) => ((m[t.tag] = (m[t.tag] ?? 0) + 1), m), {});
  const visibleRows = shown!.rows.filter((r) => {
    const ts = tagsFor(r.id);
    return filter === 'all' || (filter === 'tagged' ? ts.length > 0 : ts.some((t) => t.tag === filter));
  });
  const focusRow = shown!.rows.find((r) => r.id === focusId) ?? shown!.rows[0];
  const fields = shown!.columns.filter((c) => c !== 'id');
  const cond = draft.condition;
  const setCond = (c: Partial<Condition>) => setDraft({ ...draft, condition: { ...cond, ...c } });
  const roundNo = p.rounds.length + 1;

  const mention = (id: string) => {
    const r = shown!.rows.find((x) => x.id === id);
    const ts = tagsFor(id).map((t) => TAG_LABEL[t.tag] + (t.field ? ` (${t.field})` : '')).join(', ');
    setDraft({ ...draft, diagnosis: (draft.diagnosis ? draft.diagnosis.trimEnd() + '\n' : '') + `[${String(r?.name ?? id)}${ts ? ': ' + ts : ''}] ` });
  };

  const apply = () => {
    const { data, affected } = executeCondition(base, cond, baseTags);
    setDraft({ ...draft, conditioned: data, affected });
    setView('after');
  };

  const nextRound = () => {
    if (!draft.conditioned) return;
    const afterTags = assignErrorTags(draft.conditioned, p.prototype, p.desired).length;
    const round: Round = {
      n: roundNo, diagnosis: draft.diagnosis, condition: cond, before: base, after: draft.conditioned, kept: keep,
      prototype: p.prototype, tagCount: { before: baseTags.length, after: afterTags }, at: new Date().toISOString(),
    };
    p.setRounds([...p.rounds, round]);
    if (keep) p.setModelData(draft.conditioned);
    setDraft(emptyDraft(cond.field));
    setView('after');
  };

  const conditionValid = (cond.op === 'has tag' || cond.field !== '') && cond.target.trim() !== '';

  return (
    <div className="page">
      <section className="card">
        <header>
          <h2>Round {roundNo} · Previews <span className="id">previews · error_tags</span></h2>
          <div className="row gap">
            {draft.conditioned && (
              <div className="seg">
                <button className={view === 'before' ? 'on' : ''} onClick={() => setView('before')}>Before (v{base.version})</button>
                <button className={view === 'after' ? 'on' : ''} onClick={() => setView('after')}>After condition (v{draft.conditioned.version})</button>
              </div>
            )}
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="all">All personas ({shown!.rows.length})</option>
              <option value="tagged">With error tags</option>
              {(Object.keys(TAG_LABEL) as ErrorTagKind[]).map((k) => <option key={k} value={k}>{TAG_LABEL[k]} ({counts[k] ?? 0})</option>)}
            </select>
          </div>
        </header>
        <div className="tag-summary">
          {(Object.keys(TAG_LABEL) as ErrorTagKind[]).map((k) => (
            <span key={k} className={'tag t-' + k}>{TAG_LABEL[k]}: {counts[k] ?? 0}</span>
          ))}
          {draft.conditioned && <span className="muted"> · condition affected {draft.affected.length} row(s); tags {baseTags.length} → {assignErrorTags(draft.conditioned, p.prototype, p.desired).length}</span>}
        </div>
        <div className="gallery">
          {visibleRows.map((r) => {
            const ts = tagsFor(r.id);
            return (
              <div key={r.id} className={'preview' + (ts.length ? ' has-tags' : '') + (draft.affected.includes(r.id) && view === 'after' ? ' affected' : '') + (focusRow?.id === r.id ? ' focus' : '')}
                onClick={() => setFocusId(r.id)}>
                <div className="preview-head">
                  <b>{String(r.name ?? r.id)}</b>
                  <button className="link" title="Mention in diagnosis" onClick={(e) => { e.stopPropagation(); mention(r.id); }}>+ note</button>
                </div>
                <PrototypeView prototype={p.prototype} row={r} scale={0.6} />
                <div className="tags">
                  {ts.map((t: ErrorTag, i) => <span key={i} className={'tag t-' + t.tag} title={t.detail}>{TAG_LABEL[t.tag]}{t.field ? ` · ${t.field}` : ''}</span>)}
                  {!ts.length && <span className="tag ok">no issues</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="split">
        <section className="card">
          <header><h2>Diagnosis <span className="id">diagnosis</span></h2></header>
          <p className="muted">What goes wrong in these previews, and why? Use “+ note” on a preview to reference it.</p>
          <textarea rows={6} value={draft.diagnosis} onChange={(e) => setDraft({ ...draft, diagnosis: e.target.value })}
            placeholder="e.g. Low-confidence sentiment is shown as a confident badge; long reasons overflow the card." />
        </section>

        <section className={'card' + (!draft.diagnosis.trim() ? ' disabled' : '')}>
          <header><h2>Condition <span className="id">condition</span></h2></header>
          {!draft.diagnosis.trim() && <p className="muted">Write a diagnosis first.</p>}
          <fieldset disabled={!draft.diagnosis.trim() || !!draft.conditioned}>
            <div className="cond">
              <span className="kw">IF</span>
              <select value={cond.field} onChange={(e) => setCond({ field: e.target.value })}>
                <option value="">{cond.op === 'has tag' ? '(any field)' : '— field —'}</option>
                {fields.map((f) => <option key={f}>{f}</option>)}
              </select>
              <select value={cond.op} onChange={(e) => setCond({ op: e.target.value as ConditionOp, value: e.target.value === 'has tag' ? 'low_confidence' : cond.value })}>
                {OPS.map((o) => <option key={o}>{o}</option>)}
              </select>
              {cond.op === 'has tag' ? (
                <select value={cond.value} onChange={(e) => setCond({ value: e.target.value })}>
                  {(Object.keys(TAG_LABEL) as ErrorTagKind[]).map((k) => <option key={k} value={k}>{TAG_LABEL[k]}</option>)}
                </select>
              ) : cond.op !== 'is empty' && cond.op !== 'is not empty' && (
                <input value={cond.value} onChange={(e) => setCond({ value: e.target.value })} placeholder="value" />
              )}
            </div>
            <div className="cond">
              <span className="kw">THEN</span>
              <select value={cond.action} onChange={(e) => setCond({ action: e.target.value as Condition['action'] })}>
                <option value="set">set</option>
                <option value="clear">clear</option>
              </select>
              <input list="target-fields" value={cond.target} onChange={(e) => setCond({ target: e.target.value })} placeholder="field (new or existing)" />
              <datalist id="target-fields">{fields.map((f) => <option key={f} value={f} />)}</datalist>
              {cond.action === 'set' && <><span className="kw">=</span><input value={cond.newValue} onChange={(e) => setCond({ newValue: e.target.value })} placeholder="value, e.g. Not sure yet" /></>}
            </div>
            <p className="muted small">{describeCondition(cond)}. Setting a new field (e.g. <code>notice</code>) creates a column you can bind in the prototype.</p>
          </fieldset>
          {!draft.conditioned ? (
            <button className="primary" disabled={!draft.diagnosis.trim() || !conditionValid} onClick={apply}>Execute condition on model data</button>
          ) : (
            <button onClick={() => setDraft({ ...draft, conditioned: null, affected: [] })}>Edit condition</button>
          )}
        </section>
      </div>

      {draft.conditioned && (
        <section className="card">
          <header>
            <h2>Modify the design <span className="id">prototype</span></h2>
            <span className="muted">Editing with <b>{String(focusRow?.name ?? '')}</b> (click a preview to switch)</span>
          </header>
          <PrototypeEditor prototype={p.prototype} setPrototype={p.setPrototype} row={focusRow}
            fields={fields} outputFields={draft.conditioned.outputColumns} />
          <div className="row gap end">
            <label className="check"><input type="radio" checked={keep} onChange={() => setKeep(true)} /> Keep conditioned data (v{draft.conditioned.version})</label>
            <label className="check"><input type="radio" checked={!keep} onChange={() => setKeep(false)} /> Revert to v{base.version}</label>
            <button className="primary" onClick={nextRound}>Finish round {roundNo} &amp; start next round</button>
          </div>
        </section>
      )}

      {p.rounds.length > 0 && (
        <section className="card">
          <header><h2>Earlier rounds</h2></header>
          <ul className="rounds">
            {p.rounds.map((r) => (
              <li key={r.n}>
                <button className="link" onClick={() => setOpenRound(openRound === r.n ? null : r.n)}>
                  Round {r.n}: {describeCondition(r.condition)} — tags {r.tagCount.before} → {r.tagCount.after} {r.kept ? '(kept)' : '(reverted)'}
                </button>
                {openRound === r.n && (
                  <div className="round-detail">
                    <p><b>Diagnosis:</b> {r.diagnosis}</p>
                    <div className="row gap">
                      {r.after.rows.slice(0, 4).map((row) => <PrototypeView key={row.id} prototype={r.prototype} row={row} scale={0.4} />)}
                    </div>
                    <div className="row gap">
                      <button onClick={() => p.setPrototype(r.prototype)}>Restore this round's prototype</button>
                      <button onClick={() => p.setModelData(r.before)}>Restore data before this round (v{r.before.version})</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
