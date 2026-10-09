import { useState } from 'react';
import type { KnowledgeGraph, PromptDyad, ScaffoldingPrompt, SinglePrompt, TraversalPath } from '../types.ts';
import { composeDyads, composeScaffolding, generateSinglePrompts, selectTraversalPaths } from '../tools/tool2.ts';

export interface PromptRun {
  traversal_paths: TraversalPath[];
  single_prompts: SinglePrompt[];
  prompt_dyads: PromptDyad[];
  scaffolding_prompts: ScaffoldingPrompt[];
}

/** Process 5 pipeline: [tool_2 select] → [tool_2 generate] → [tool_2 compose] → [tool_2 compose]. */
export function runPromptPipeline(kg: KnowledgeGraph): PromptRun {
  const traversal_paths = selectTraversalPaths(kg);
  const single_prompts = generateSinglePrompts(kg, traversal_paths);
  const prompt_dyads = composeDyads(traversal_paths, single_prompts);
  const scaffolding_prompts = composeScaffolding(kg, traversal_paths, prompt_dyads);
  return { traversal_paths, single_prompts, prompt_dyads, scaffolding_prompts };
}

interface Props {
  kg: KnowledgeGraph;
  run: PromptRun | null;
  onRun: () => void;
  onHoverPath: (p: TraversalPath | null) => void;
}

export function PromptsPanel({ kg, run, onRun, onHoverPath }: Props) {
  const [tab, setTab] = useState<'scaffolding' | 'dyads' | 'single' | 'paths'>('scaffolding');
  const name = (id: string) => kg.nodes.find((n) => n.id === id)?.name ?? id;
  const pathOf = (id: string) => run?.traversal_paths.find((p) => p.id === id) ?? null;

  const download = () => {
    if (!run) return;
    const blob = new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'prompts.json';
    a.click();
  };

  return (
    <div className="panel">
      <h2>5 · Generate prompts</h2>
      <p className="hint">Traverses the graph and turns its paths into single prompts, prompt dyads and scaffolding prompt sequences.</p>
      <div className="row">
        <button className="primary" disabled={kg.edges.length === 0} onClick={onRun}>
          {run ? 'Regenerate from current graph' : 'Generate prompts'}
        </button>
        {run && <button onClick={download}>Export JSON</button>}
      </div>
      {kg.edges.length === 0 && <div className="muted">Add relations first.</div>}
      {run && (
        <>
          <div className="tabs small-tabs">
            {([
              ['scaffolding', `Scaffolding (${run.scaffolding_prompts.length})`],
              ['dyads', `Dyads (${run.prompt_dyads.length})`],
              ['single', `Single (${run.single_prompts.length})`],
              ['paths', `Paths (${run.traversal_paths.length})`],
            ] as const).map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          {tab === 'scaffolding' && (
            <>
              {run.scaffolding_prompts.length === 0 && <div className="muted">Scaffolding needs a path of at least two relations.</div>}
              {run.scaffolding_prompts.map((s) => (
                <div key={s.id} className="card" onMouseEnter={() => onHoverPath(pathOf(s.pathId))} onMouseLeave={() => onHoverPath(null)}>
                  <div className="card-title">{s.title}</div>
                  <ol>{s.steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
                  <button className="link" onClick={() => navigator.clipboard?.writeText(s.text)}>copy</button>
                </div>
              ))}
            </>
          )}
          {tab === 'dyads' &&
            run.prompt_dyads.map((d) => (
              <div key={d.id} className="card" onMouseEnter={() => onHoverPath(pathOf(d.pathId))} onMouseLeave={() => onHoverPath(null)}>
                <div>① {d.first.text}</div>
                <div>② {d.second.text}</div>
              </div>
            ))}
          {tab === 'single' &&
            run.single_prompts.map((s) => (
              <div key={s.id} className="card">{s.text}</div>
            ))}
          {tab === 'paths' &&
            run.traversal_paths.map((p) => (
              <div key={p.id} className="card" onMouseEnter={() => onHoverPath(p)} onMouseLeave={() => onHoverPath(null)}>
                {p.nodeIds.map(name).join(' → ')}
              </div>
            ))}
        </>
      )}
    </div>
  );
}
