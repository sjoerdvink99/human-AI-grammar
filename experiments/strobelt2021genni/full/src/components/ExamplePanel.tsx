import { useEffect, useMemo, useState } from 'react';
import type { Row } from '../../shared/dataset.ts';
import type { ConstraintGraph } from '../../shared/constraints.ts';
import { accepts, collapse } from '../../shared/constraints.ts';
import { extractBeamTree, type BeamNode } from '../../shared/tools.ts';
import { words, type BeamPath, type Example, type Generation } from '../../shared/types.ts';
import type { StateId } from '../../shared/states.ts';
import * as api from '../api.ts';
import { RecordCard } from './DatasetTable.tsx';
import { BeamTree } from './BeamTree.tsx';
import { StateSeq, StateText, wordsToSegments } from './StateText.tsx';

interface Props {
  input: Row;
  generated: Generation | null;
  generating: boolean;
  genError: string;
  onRegenerate: () => void;
  graph: ConstraintGraph;
  examples: Example[];
  /** [human select] selected_example / selected_alternative → [tool compose] */
  onAddExample: (e: Example) => void;
}

/** Processes 1–3 for the selected record. */
export function ExamplePanel(p: Props) {
  const { input, generated, graph } = p;

  // ---- process 2: manual_text → [model_2 assign] → inferred_states
  const [manual, setManual] = useState('');
  const [inferred, setInferred] = useState<{ tokens: string[]; states: StateId[]; text: string } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignErr, setAssignErr] = useState('');

  // ---- process 3: beam_tree, beam_path, alternative
  const [picked, setPicked] = useState<BeamNode | null>(null);
  const [alternative, setAlternative] = useState<Generation | null>(null);
  const [altLoading, setAltLoading] = useState(false);
  const [altErr, setAltErr] = useState('');

  useEffect(() => {
    setManual('');
    setInferred(null);
    setAssignErr('');
  }, [input.id]);
  useEffect(() => {
    setPicked(null);
    setAlternative(null);
    setAltErr('');
  }, [generated]);

  /** [tool extract] beam_tree from the generated text and states */
  const beamTree = useMemo(
    () => (generated && generated.segments.length ? extractBeamTree(input, generated.segments, graph) : null),
    [generated, input, graph],
  );

  async function runAssign() {
    setAssigning(true);
    setAssignErr('');
    try {
      const r = await api.assign(input, manual);
      setInferred({ ...r, text: manual });
    } catch (e) {
      setAssignErr((e as Error).message);
    } finally {
      setAssigning(false);
    }
  }

  async function pickBranch(n: BeamNode) {
    setPicked(n);
    setAlternative(null);
    setAltErr('');
    setAltLoading(true);
    const path: BeamPath = { prefix: n.prefix, state: n.state, token: n.token };
    try {
      setAlternative(await api.generate(input, null, path));
    } catch (e) {
      setAltErr((e as Error).message);
    } finally {
      setAltLoading(false);
    }
  }

  const isExample = (text: string) => p.examples.some((e) => e.input.id === input.id && e.text === text);
  const manualStale = inferred && inferred.text !== manual;

  return (
    <div className="panel-stack">
      <section>
        <h3>Selected record</h3>
        <RecordCard row={input} />
      </section>

      <section>
        <h3>
          Free generation <span className="muted small">model_1, no constraints</span>
        </h3>
        {p.generating && <p className="loading">Generating description and control states…</p>}
        {p.genError && <p className="error">{p.genError}</p>}
        {generated && !p.generating && (
          <>
            <StateText segments={generated.segments} />
            <div className="row small">
              states <StateSeq states={generated.states} />
              {!generated.valid && <span className="badge bad">{generated.issues.join('; ')}</span>}
              <span className={accepts(graph, generated.states) ? 'badge ok' : 'badge warn'}>
                {accepts(graph, generated.states) ? 'fits current constraints' : 'outside current constraints'}
              </span>
            </div>
          </>
        )}
        <button onClick={p.onRegenerate} disabled={p.generating}>
          Regenerate
        </button>
      </section>

      <section>
        <h3>
          Write a preferred description <span className="muted small">model_2 infers its control states</span>
        </h3>
        <textarea
          rows={3}
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder={`e.g. ${input.name} is a ${input.eatType || 'place'} …`}
        />
        <div className="row">
          <button onClick={runAssign} disabled={assigning || words(manual).length === 0}>
            {assigning ? 'Inferring states…' : 'Infer control states'}
          </button>
          {assignErr && <span className="error">{assignErr}</span>}
        </div>
        {inferred && (
          <div className={manualStale ? 'stale' : ''}>
            <StateText segments={wordsToSegments(inferred.tokens, inferred.states)} />
            <div className="row small">
              states <StateSeq states={collapse(inferred.states)} />
              {manualStale && <span className="badge warn">text changed — infer again</span>}
            </div>
            <button
              disabled={!!manualStale || isExample(inferred.text)}
              onClick={() =>
                p.onAddExample({ id: crypto.randomUUID(), input, text: inferred.text, states: inferred.states, source: 'manual' })
              }
            >
              {isExample(inferred.text) ? 'Added ✓' : 'Add as example → constraint graph'}
            </button>
          </div>
        )}
      </section>

      {beamTree && (
        <section>
          <h3>
            Explore alternatives <span className="muted small">beam tree of the generation — click a grey branch</span>
          </h3>
          <BeamTree root={beamTree} selectedId={picked?.id} onPick={pickBranch} />
          <p className="muted small">Top row: generated path. Below: other control states the decoder could take at each step. Dashed: outside the current constraint graph.</p>
          {altLoading && <p className="loading">Generating along branch (state {picked?.state})…</p>}
          {altErr && <p className="error">{altErr}</p>}
          {alternative && !altLoading && (
            <div>
              <StateText segments={alternative.segments} />
              <div className="row small">
                states <StateSeq states={alternative.states} />
                {!alternative.valid && <span className="badge bad">{alternative.issues.join('; ')}</span>}
              </div>
              <div className="row">
                <button
                  disabled={isExample(alternative.segments.map((s) => s.text).join(' '))}
                  onClick={() => {
                    const toks = alternative.segments.flatMap((s) => words(s.text).map((w) => ({ w, s: s.state })));
                    p.onAddExample({
                      id: crypto.randomUUID(),
                      input,
                      text: alternative.segments.map((s) => s.text).join(' '),
                      states: toks.map((t) => t.s),
                      source: 'alternative',
                    });
                  }}
                >
                  {isExample(alternative.segments.map((s) => s.text).join(' ')) ? 'Added ✓' : 'Add alternative as example → merge into graph'}
                </button>
                <button onClick={() => picked && pickBranch(picked)}>Regenerate branch</button>
              </div>
            </div>
          )}
        </section>
      )}

      <section>
        <h3>Preferred examples ({p.examples.length})</h3>
        {p.examples.length === 0 && <p className="muted">None yet.</p>}
        <ul className="examples">
          {p.examples.map((e) => (
            <li key={e.id}>
              <span className="muted small">
                #{e.input.id} · {e.source}
              </span>{' '}
              <StateSeq states={collapse(e.states)} />
              <div>{e.text}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
