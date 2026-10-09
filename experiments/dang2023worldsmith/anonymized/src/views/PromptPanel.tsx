// Process 1: (r1 prompt) -> [model generate]~ -> (r2 generations)* -> [human select] -> (r3 working image)
// Process 5 runs right after each generation: (r1 + r2*) -> [tool compose] -> (r12 graph)
import { useState } from 'react';
import { useCollection, type Slot } from '../api.ts';
import { CandidateGrid, CountPicker } from '../components/CandidateGrid.tsx';
import { setWorking, useApp } from '../state.tsx';
import { composeGraph } from '../tools/graph.ts';

export function PromptPanel() {
  const { state, update } = useApp();
  const gen = useCollection();
  const [n, setN] = useState(3);

  const generate = async () => {
    const prompt = state.prompt.trim();
    if (!prompt) return;
    update((s) => ({ ...s, promptHistory: [...s.promptHistory.filter((p) => p !== prompt), prompt] }));
    const r2 = await gen.run({ op: 'generateFromPrompt', prompt }, n);
    if (!r2.length) return;
    // P5 [tool compose]
    update((s) => ({ ...s, generations: r2, graph: composeGraph(s.graph, prompt, r2) }));
  };

  const slots: Slot[] = gen.slots.length ? gen.slots : state.generations.map((visual) => ({ status: 'done', visual }));

  return (
    <section className="panel">
      <h2>
        <span className="tag">P1</span> Prompt
      </h2>
      <textarea
        value={state.prompt}
        placeholder="Describe the image you want, e.g. “a lighthouse on a cliff at dusk, flat poster style”"
        rows={4}
        onChange={(e) => update((s) => ({ ...s, prompt: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate();
        }}
      />
      <div className="row">
        <button className="primary" onClick={generate} disabled={gen.busy || !state.prompt.trim()}>
          {gen.busy ? 'Generating…' : 'Generate'}
        </button>
        <CountPicker n={n} setN={setN} />
      </div>
      {state.promptHistory.length > 0 && (
        <details className="history">
          <summary>Earlier prompts ({state.promptHistory.length})</summary>
          {state.promptHistory
            .slice()
            .reverse()
            .map((p, i) => (
              <button key={i} className="linkish" onClick={() => update((s) => ({ ...s, prompt: p }))}>
                {p}
              </button>
            ))}
        </details>
      )}
      <h3>Generations</h3>
      {slots.length === 0 && <p className="hint">Generated candidates appear here. Pick one to make it the working image.</p>}
      <CandidateGrid
        slots={slots}
        columns={2}
        chosenId={state.working?.id}
        chooseLabel="Make working image"
        onChoose={(v) => update((s) => setWorking(s, v, 'P1 select from generations'))}
      />
    </section>
  );
}
