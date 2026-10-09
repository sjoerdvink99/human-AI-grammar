import { useState } from 'react';
import { LEARNING_PATTERNS, RELATION_INFO, type LearningPattern } from '../../shared/relations';
import type { runScaffoldingPipeline } from '../../shared/tool2';
import { statement } from '../../shared/tool2';

type Result = ReturnType<typeof runScaffoldingPipeline>;
type Tab = 'scaffolds' | 'dyads' | 'singles' | 'paths';

interface Props {
  result: Result | null;
  edgeCount: number;
  onGenerate: () => void;
}

/** Process 5 view: [tool_2 select] → [tool_2 generate] → [tool_2 compose] → [tool_2 compose] */
export function GeneratePanel({ result, edgeCount, onGenerate }: Props) {
  const [tab, setTab] = useState<Tab>('scaffolds');
  const [pattern, setPattern] = useState<LearningPattern | 'all'>('all');
  const keep = (p: LearningPattern) => pattern === 'all' || pattern === p;

  const download = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'scaffolding_prompts.json';
    a.click();
  };

  return (
    <div className="panel generate">
      <h3>5 · Generate scaffolding prompts</h3>
      <div className="row">
        <button className="primary" disabled={edgeCount < 2} onClick={onGenerate}>
          {result ? 'Regenerate from current graph' : 'Generate scaffolding prompts'}
        </button>
        {result && <button onClick={download}>Export JSON</button>}
      </div>
      {edgeCount < 2 && <p className="hint">The graph needs at least two connected relations to form traversal paths.</p>}
      {result && (
        <>
          <div className="counts">
            {result.traversalPaths.length} paths → {result.singlePrompts.length} single prompts → {result.promptDyads.length} dyads →{' '}
            {result.scaffoldingPrompts.length} scaffolding prompts
          </div>
          {result.traversalPaths.length === 0 && <p className="hint">No two relations share a concept yet — connect more concepts.</p>}
          <div className="tabs small">
            {(['scaffolds', 'dyads', 'singles', 'paths'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {{ scaffolds: 'Scaffolding prompts', dyads: 'Dyads', singles: 'Single prompts', paths: 'Traversal paths' }[t]}
              </button>
            ))}
          </div>
          {tab !== 'singles' && (
            <div className="filters">
              {(['all', ...LEARNING_PATTERNS] as const).map((p) => (
                <button key={p} className={`pill ${pattern === p ? 'active' : ''} ${p !== 'all' ? `pat-${p}` : ''}`} onClick={() => setPattern(p)}>
                  {p}
                </button>
              ))}
            </div>
          )}
          <div className="results">
            {tab === 'paths' &&
              result.traversalPaths.filter((p) => keep(p.pattern)).map((p) => (
                <div key={p.id} className="card">
                  <span className={`pill pat-${p.pattern}`}>{p.pattern}</span> via <b>{p.pivot}</b>
                  <ol>
                    {p.triplets.map((t, i) => (
                      <li key={i}>
                        {t.head} <i>{RELATION_INFO[t.relation].phrase}</i> {t.tail}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            {tab === 'singles' &&
              result.singlePrompts.map((s) => (
                <div key={s.id} className="card">
                  <div className="meta">
                    {statement(s.triplet)} · elicits <b>{s.elicit}</b>
                  </div>
                  <p className="q">Q: {s.question}</p>
                  <p className="a">A: {s.answer}</p>
                </div>
              ))}
            {tab === 'dyads' &&
              result.promptDyads.filter((d) => keep(d.pattern)).map((d) => (
                <div key={d.id} className="card">
                  <span className={`pill pat-${d.pattern}`}>{d.pattern}</span>
                  <p className="q">1. {d.first.question}</p>
                  <p className="a">→ {d.first.answer}</p>
                  <p className="q">2. {d.second.question}</p>
                  <p className="a">→ {d.second.answer}</p>
                </div>
              ))}
            {tab === 'scaffolds' &&
              result.scaffoldingPrompts.filter((s) => keep(s.pattern)).map((s) => (
                <div key={s.id} className="card">
                  <span className={`pill pat-${s.pattern}`}>{s.pattern}</span> <span className="meta">{s.variant}</span>
                  <ol className="turns">
                    {s.turns.map((t, i) => (
                      <li key={i} className={`turn turn-${t.role}`}>
                        <p className="q">{t.question}</p>
                        <p className="a">expected: {t.expected}</p>
                        <p className="meta">
                          {t.provided.length > 0 && <>provided: {t.provided.join(', ')} </>}
                          {t.elicited.length > 0 && <>· elicited: {t.elicited.join(', ')}</>}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
          </div>
        </>
      )}
    </div>
  );
}
