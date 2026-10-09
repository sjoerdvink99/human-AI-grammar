import { useMemo, useState } from 'react';
import { SAMPLE_DOCS } from './data/sample';
import { applyClusterEdit, assignClusters, buildTrainingSet, relabel } from './lib/cluster';
import { projectDocs, relayout } from './lib/layout';
import { disagreement, makeSuggestions } from './lib/suggest';
import { evaluateConcepts, expandConcepts, extractPhrases, weightedMatrix } from './lib/text';
import { accuracy, trainTree } from './lib/tree';
import type { ClusterEditOp, ClusterTree, Concept, ConceptFeatures, DTNode, Doc, LayoutMode, Phrase, Point, TrainingSet } from './lib/types';
import { CorpusPanel } from './components/CorpusPanel';
import { ConceptPanel } from './components/ConceptPanel';
import { ClusterMap } from './components/ClusterMap';
import { TreeView } from './components/TreeView';
import { NodeDocs } from './components/NodeDocs';
import { SuggestionPanel } from './components/SuggestionPanel';
import { EditBar } from './components/EditBar';
import { fetchConcepts } from './api';

interface Built {
  r7: Point[]; // r7_1 base layout
  r9: TrainingSet;
  r10: DTNode;
  /** r8 version the tree was trained on — r10 is stale when r8 has changed since */
  trainedOn: number;
}

export default function App() {
  // P1 inputs: r1 + r2
  const [docs, setDocs] = useState<Doc[]>(SAMPLE_DOCS);
  const [r3, setR3] = useState<Phrase[] | null>(null);
  const [r4, setR4] = useState<Concept[] | null>(null);
  const [r5, setR5] = useState<ConceptFeatures | null>(null);
  const [modelState, setModelState] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [built, setBuilt] = useState<Built | null>(null);
  // r8 with its history (P3 / P4 loops keep earlier versions for undo)
  const [r8History, setR8History] = useState<ClusterTree[]>([]);
  const r8 = r8History[r8History.length - 1];
  // P2
  const [r13, setR13] = useState<string | null>(null);
  const [r15, setR15] = useState<string | null>(null);
  // P3
  const [r17, setR17] = useState<string[]>([]);
  // P4
  const [rejected, setRejected] = useState<Set<string>>(new Set());
  // P5
  const [r24, setR24] = useState<LayoutMode>({ kind: 'concepts' });
  // P6
  const [r25, setR25] = useState(3);

  const docById = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const attrNames = useMemo(() => Object.keys(docs[0]?.attrs ?? {}), [docs]);

  // [tool_1 evaluate] r5_2 → r6 (recomputed live while the human tunes weights)
  const r6 = useMemo(() => (r5 ? evaluateConcepts(r5) : null), [r5]);

  // [tool_3 translate] r2 + r7_1 + r24 → r7_2
  const points = useMemo(() => (built ? relayout(docs, built.r7, r24) : []), [built, docs, r24]);

  // [tool_5 evaluate] r8 + r10 → r19 ; [tool_5 assign] → r20 ; [tool_5 select] → r21 + r22
  const r19 = useMemo(() => (built && r8 ? disagreement(r8, built.r10) : new Map<string, number>()), [built, r8]);
  const r20 = useMemo(() => (built && r8 ? makeSuggestions(r8, built.r10, r19, rejected) : []), [built, r8, r19, rejected]);
  const r21 = r20[0] ?? null;

  function resetDownstream() {
    setR3(null);
    setR4(null);
    setR5(null);
    setBuilt(null);
    setR8History([]);
    setR13(null);
    setR15(null);
    setR17([]);
    setRejected(new Set());
    setR24({ kind: 'concepts' });
  }

  function loadCorpus(next: Doc[]) {
    setDocs(next);
    resetDownstream();
  }

  // [tool_1 extract] r1 → r3
  function minePhrases() {
    resetDownstream();
    setR3(extractPhrases(docs));
  }

  // [model_1 extract] r3 → r4, then [tool_2 expand] r4 → r5_1
  async function runConceptModel() {
    if (!r3) return;
    setModelState({ loading: true });
    try {
      const concepts = await fetchConcepts(r3, docs);
      setR4(concepts);
      setR5(expandConcepts(docs, concepts));
      setBuilt(null);
      setR8History([]);
      setModelState({ loading: false });
    } catch (e) {
      setModelState({ loading: false, error: (e as Error).message });
    }
  }

  // r5_2 → r7 → r8 → r9 → r10 → r11 + r12
  function build() {
    if (!r5 || !r4) return;
    const { X } = weightedMatrix(r5);
    const r7 = projectDocs(docs, X); // [tool_3 translate]
    const tree = assignClusters(docs, r5, r4); // [tool_4 assign]
    const r9 = buildTrainingSet(docs, r5, r4, tree); // [tool_4 modify]
    const r10 = trainTree(r9, { maxDepth: r25, minLeaf: 2 }); // [model_2 train]
    setR8History([tree]);
    setBuilt({ r7, r9, r10, trainedOn: 0 }); // [tool_4 translate] → rendered by ClusterMap / TreeView
    setR13(null);
    setR15(null);
    setR17([]);
    setRejected(new Set());
    setR24({ kind: 'concepts' });
  }

  // [tool_4 modify] r8 → r8 (P3 and accept branch of P4)
  function editClusters(ids: string[], op: ClusterEditOp) {
    if (!r8 || !ids.length) return;
    setR8History((h) => [...h, applyClusterEdit(r8, ids, op)]);
  }

  // P6: [tool_4 modify] r9 → r9_2 ; [model_2 train] → r10_2 ; [tool_4 translate] → r12_2
  function retrain() {
    if (!built || !r8) return;
    const r9 = relabel(built.r9, r8);
    const r10 = trainTree(r9, { maxDepth: r25, minLeaf: 2 });
    setBuilt({ ...built, r9, r10, trainedOn: r8History.length - 1 });
    setR13(null);
    setR15(null);
    setRejected(new Set());
  }

  const stale = built ? built.trainedOn !== r8History.length - 1 : false;
  const fidelity = built ? accuracy(built.r10, relabel(built.r9, r8 ?? { clusters: [] })) : 0;

  return (
    <div className="app">
      <header>
        <h1>System X <span>concept cluster workbench</span></h1>
        <ol className="steps">
          <li className={r3 ? 'done' : 'active'}>1 · Corpus</li>
          <li className={r5 ? 'done' : r3 ? 'active' : ''}>2 · Concepts</li>
          <li className={built ? 'active' : ''}>3 · Clusters & explanation</li>
        </ol>
      </header>

      {!built ? (
        <main className="setup">
          <CorpusPanel docs={docs} phrases={r3} onLoad={loadCorpus} onMine={minePhrases} />
          {r3 && (
            <ConceptPanel
              concepts={r4}
              features={r5}
              quality={r6}
              modelState={modelState}
              onExtract={runConceptModel}
              onWeights={(weights) => r5 && setR5({ ...r5, weights })}
              onBuild={build}
            />
          )}
        </main>
      ) : (
        <main className="workspace">
          <section className="left">
            <ConceptPanel
              compact
              concepts={r4}
              features={r5}
              quality={r6}
              modelState={modelState}
              onExtract={runConceptModel}
              onWeights={(weights) => r5 && setR5({ ...r5, weights })}
              onBuild={build}
            />
          </section>
          <section className="center">
            <div className="panel">
              <div className="panel-head">
                <h2>Cluster map</h2>
                <label>
                  Arrange x-axis by{' '}
                  <select
                    value={r24.kind === 'concepts' ? '' : r24.attr}
                    onChange={(e) => setR24(e.target.value ? { kind: 'attr', attr: e.target.value } : { kind: 'concepts' })}
                  >
                    <option value="">concept similarity</option>
                    {attrNames.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </label>
              </div>
              {r8 && (
                <ClusterMap
                  docs={docs}
                  points={points}
                  tree={r8}
                  xLabel={r24.kind === 'attr' ? r24.attr : 'concept component 1'}
                  selection={r17}
                  onSelect={setR17}
                  suggestion={r21}
                />
              )}
              {r8 && (
                <EditBar
                  tree={r8}
                  selection={r17}
                  docById={docById}
                  canUndo={r8History.length > 1}
                  onEdit={(op) => {
                    editClusters(r17, op);
                    setR17([]);
                  }}
                  onUndo={() => setR8History((h) => h.slice(0, -1))}
                  onClear={() => setR17([])}
                />
              )}
            </div>
            {r8 && (
              <SuggestionPanel
                tree={r8}
                suggestions={r20}
                current={r21}
                docById={docById}
                onAccept={(s) => editClusters([s.docId], { kind: 'move', to: s.to })}
                onReject={(s) => setRejected((r) => new Set(r).add(`${s.docId}->${s.to}`))}
              />
            )}
          </section>
          <section className="right">
            <div className="panel">
              <div className="panel-head">
                <h2>Explanation tree</h2>
                <span className={'badge ' + (stale ? 'warn' : '')}>
                  {stale ? 'clusters changed — retrain' : `fidelity ${(fidelity * 100).toFixed(0)}%`}
                </span>
              </div>
              <div className="retrain">
                <label>
                  Max depth{' '}
                  <select value={r25} onChange={(e) => setR25(Number(e.target.value))}>
                    {[1, 2, 3, 4, 5, 6].map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <button onClick={retrain}>Retrain explanation</button>
              </div>
              {r8 && (
                <TreeView
                  root={built.r10}
                  tree={r8}
                  selected={r13}
                  onSelect={(id) => {
                    setR13(id);
                    setR15(null);
                  }}
                />
              )}
            </div>
            {r13 && r8 && r4 && (
              <NodeDocs
                root={built.r10}
                nodeId={r13}
                tree={r8}
                docById={docById}
                concepts={r4}
                selectedDoc={r15}
                onSelectDoc={setR15}
              />
            )}
          </section>
        </main>
      )}
    </div>
  );
}
