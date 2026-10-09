import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BranchOperation, History, HistoryNode, NodeKind, Operation, SemanticDimension } from './types';
import {
  addVersion,
  composeNode,
  deleteNode,
  descendants,
  emptyHistory,
  getNode,
  lineage,
  moveNode,
  nodeCode,
  nodeRendering,
  setCurrentVersion,
  uid,
  updateCurrent,
} from './history';
import { executeSketch } from './execute';
import { extractGlobals, readSemanticValues, setGlobalValues, setSemanticValues } from './params';
import * as api from './api';
import HistoryView, { type PendingJob } from './components/HistoryView';
import CodeEditor from './components/CodeEditor';
import LivePreview from './components/LivePreview';
import PromptInput from './components/PromptInput';
import { GlobalControls, SemanticControls } from './components/ParamControls';
import ComparisonPanel, { type ComparisonState } from './components/ComparisonPanel';

const STORAGE_KEY = 'systemx.history.v1';

const STARTER = `let numCircles = 12;
let radius = 140;
let speed = 0.01;

function setup() {
  createCanvas(400, 400);
}

function draw() {
  background(245, 240, 230);
  translate(width / 2, height / 2);
  noStroke();
  for (let i = 0; i < numCircles; i++) {
    let a = TWO_PI * i / numCircles + frameCount * speed;
    fill(40 + i * 15, 90, 160, 200);
    circle(cos(a) * radius, sin(a) * radius, 40);
  }
}
`;

const short = (s: string, n = 42) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function loadHistory(): History {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return emptyHistory();
}

export default function App() {
  const [history, setHistory] = useState<History>(loadHistory);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingJob[]>([]);
  const [toasts, setToasts] = useState<{ id: string; text: string }[]>([]);
  const [comparison, setComparison] = useState<ComparisonState | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);

  // persistence
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
        setStorageWarning(false);
      } catch {
        setStorageWarning(true);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [history]);

  const toast = (text: string) => {
    const id = uid();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 12000);
  };

  /** Wraps every generative step: pending node in the graph, error reporting. */
  const runJob = useCallback(async (label: string, parents: string[], fn: () => Promise<void>) => {
    const id = uid();
    setPending((p) => [...p, { id, label, parents, startedAt: Date.now() }]);
    try {
      await fn();
    } catch (e) {
      toast(`${label} failed: ${(e as Error).message}`);
    } finally {
      setPending((p) => p.filter((j) => j.id !== id));
    }
  }, []);

  /** [tool_2 execute] then [tool_1 compose]: run the code and add it to the history as a new node. */
  const executeAndCompose = async (args: {
    kind: NodeKind;
    title: string;
    code: string;
    parents: string[];
    operation?: Operation;
    prompt?: string;
    semanticMap?: SemanticDimension[];
    siblingOf?: string;
  }) => {
    const rendering = await executeSketch(args.code);
    const id = uid();
    setHistory((h) => composeNode(h, { ...args, rendering, id }).history);
    setSelectedIds([id]);
    setSelectedEdgeId(null);
    return id;
  };

  // ---------- P1: source_code → execute → compose history ----------
  const addSource = (code: string) =>
    runJob('Run new sketch', [], async () => {
      const n = history.nodes.filter((x) => x.kind === 'source').length + 1;
      await executeAndCompose({ kind: 'source', title: `Sketch ${n}`, code, parents: [] });
    });

  // ---------- P2: select → extract → specify → compose → model modify → execute → compose ----------
  const modifyNode = (node: HistoryNode, prompt: string) =>
    runJob(`Modify: ${short(prompt, 24)}`, [node.id], async () => {
      const { code } = await api.modify({ code: nodeCode(node), prompt, lineage: lineage(history, node.id) });
      await executeAndCompose({ kind: 'modify', title: short(prompt), code, parents: [node.id], operation: 'modify', prompt });
    });

  // ---------- P4: model generate semantic_map → compose → model generate parameterized_code → execute → translate → compose ----------
  const semanticNode = (node: HistoryNode, prompt: string) =>
    runJob(`Semantic: ${short(prompt, 22)}`, [node.id], async () => {
      const req = { code: nodeCode(node), prompt, lineage: lineage(history, node.id) };
      const { semanticMap } = await api.semanticMap(req);
      const { code } = await api.semanticCode({ code: req.code, prompt, semanticMap });
      await executeAndCompose({
        kind: 'semantic',
        title: short(prompt),
        code,
        parents: [node.id],
        operation: 'semantic',
        prompt,
        semanticMap,
      });
    });

  // ---------- P5 / P7 / P9 loops: tool modify → execute, updating the node in place ----------
  const reexecuteInPlace = async (id: string, code: string) => {
    setHistory((h) => {
      const n = getNode(h, id);
      return n ? updateCurrent(h, id, code, nodeRendering(n)) : h;
    });
    const rendering = await executeSketch(code);
    setHistory((h) => {
      const n = getNode(h, id);
      // only apply if the code was not changed again meanwhile
      return n && nodeCode(n) === code ? updateCurrent(h, id, code, rendering) : h;
    });
  };

  // ---------- P8: select → specify branch_operation → extract → execute → compose ----------
  const branchNode = (node: HistoryNode, op: BranchOperation) =>
    runJob(op === 'duplicate' ? 'Duplicate' : 'Branch', [node.id], async () => {
      const code = nodeCode(node);
      if (op === 'duplicate') {
        await executeAndCompose({ kind: 'duplicate', title: `Copy of ${short(node.title, 30)}`, code, parents: [node.id], operation: 'duplicate' });
      } else {
        const parents = history.edges.filter((e) => e.target === node.id).map((e) => e.source);
        await executeAndCompose({
          kind: 'duplicate',
          title: `Branch of ${short(node.title, 28)}`,
          code,
          parents,
          operation: 'branch',
          siblingOf: node.id,
        });
      }
    });

  // ---------- P10: select* → extract* → compose → model generate merge_prompt → model generate merged_code → execute → compose ----------
  const mergeNodes = (ids: string[]) =>
    runJob('Merge', ids, async () => {
      const codes = ids.map((id) => nodeCode(getNode(history, id)!));
      const { mergePrompt } = await api.mergePrompt({ codes });
      const { code } = await api.mergeCode({ codes, mergePrompt });
      const titles = ids.map((id) => short(getNode(history, id)!.title, 14));
      await executeAndCompose({ kind: 'merge', title: `Merge: ${titles.join(' + ')}`, code, parents: ids, operation: 'merge', prompt: mergePrompt });
    });

  // ---------- P11: select → extract → specify → compose → model extract → execute → compose ----------
  const extractFromNode = (node: HistoryNode, prompt: string) =>
    runJob(`Extract: ${short(prompt, 22)}`, [node.id], async () => {
      const { code } = await api.extract({ code: nodeCode(node), prompt });
      await executeAndCompose({ kind: 'extract', title: `Extracted: ${short(prompt, 30)}`, code, parents: [node.id], operation: 'extract', prompt });
    });

  // ---------- P12: select* → extract* → compose → model extract comparison_summary ----------
  const compareNodes = async (ids: string[]) => {
    setComparison({ ids, summary: null, loading: true, error: null });
    try {
      const { summary } = await api.compare({ codes: ids.map((id) => nodeCode(getNode(history, id)!)) });
      setComparison((c) => (c && c.ids === ids ? { ...c, summary, loading: false } : c));
    } catch (e) {
      setComparison((c) => (c && c.ids === ids ? { ...c, error: (e as Error).message, loading: false } : c));
    }
  };

  // ---------- P13: select target → extract → specify → compose → model modify → execute → compose ----------
  const comparisonModify = (targetId: string, prompt: string) => {
    const node = getNode(history, targetId);
    if (!node) return;
    runJob(`Modify: ${short(prompt, 24)}`, [node.id], async () => {
      const { code } = await api.modify({ code: nodeCode(node), prompt, lineage: lineage(history, node.id) });
      await executeAndCompose({ kind: 'comparison-modify', title: short(prompt), code, parents: [node.id], operation: 'comparison-modify', prompt });
    });
  };

  // ---------- P14: select operator → extract source_code + prompt → compose → model modify → execute → tool modify ----------
  const regenerate = (edgeId: string) => {
    const edge = history.edges.find((e) => e.id === edgeId);
    if (!edge || edge.operation !== 'modify' || !edge.label) return;
    const source = getNode(history, edge.source);
    if (!source) return;
    runJob('Regenerate', [edge.source], async () => {
      const { code } = await api.modify({ code: nodeCode(source), prompt: edge.label!, lineage: lineage(history, source.id) });
      const rendering = await executeSketch(code);
      setHistory((h) => (getNode(h, edge.target) ? addVersion(h, edge.target, code, rendering) : h));
    });
  };

  // ---------- P15: select → tool modify (delete) ----------
  const removeNode = (id: string) => {
    const count = descendants(history, id).size;
    if (!confirm(count > 1 ? `Delete this sketch and the ${count - 1} sketch(es) derived from it?` : 'Delete this sketch?')) return;
    setHistory((h) => deleteNode(h, id));
    setSelectedIds([]);
  };

  const selectNode = (id: string, additive: boolean) => {
    setSelectedEdgeId(null);
    setSelectedIds((s) => (additive ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]));
  };

  const selectedNodes = selectedIds.map((id) => getNode(history, id)).filter(Boolean) as HistoryNode[];
  const selectedEdge = selectedEdgeId ? history.edges.find((e) => e.id === selectedEdgeId) : undefined;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted small">p5.js sketch history · click to select · shift/⌘-click to multi-select · click an edge to inspect an operation</span>
        <div className="spacer" />
        {pending.length > 0 && (
          <span className="small">
            <span className="spinner" /> {pending.length} running
          </span>
        )}
        {storageWarning && <span className="small err">History too large to save locally</span>}
        <button
          onClick={() => {
            setSelectedIds([]);
            setSelectedEdgeId(null);
          }}
        >
          + New sketch
        </button>
        <button
          className="danger-link"
          onClick={() => {
            if (confirm('Clear the whole history?')) {
              setHistory(emptyHistory());
              setSelectedIds([]);
              setComparison(null);
            }
          }}
        >
          Clear
        </button>
      </header>
      <main>
        <section className="graph">
          {history.nodes.length === 0 && pending.length === 0 && (
            <div className="empty-hint">Your history is empty. Write or paste a p5.js sketch on the right and press “Run &amp; add”.</div>
          )}
          <HistoryView
            history={history}
            pending={pending}
            selectedIds={selectedIds}
            selectedEdgeId={selectedEdgeId}
            onSelectNode={selectNode}
            onSelectEdge={(id) => {
              setSelectedIds([]);
              setSelectedEdgeId(id);
            }}
            onClear={() => {
              setSelectedIds([]);
              setSelectedEdgeId(null);
            }}
            onMove={(id, pos) => setHistory((h) => moveNode(h, id, pos))}
          />
          {comparison && (
            <ComparisonPanel
              key={comparison.ids.join(',')}
              history={history}
              comparison={comparison}
              onClose={() => setComparison(null)}
              onModify={comparisonModify}
            />
          )}
        </section>
        <aside className="inspector">
          {selectedEdge ? (
            <OperatorInspector history={history} edgeId={selectedEdge.id} onRegenerate={regenerate} onSelectNode={(id) => selectNode(id, false)} />
          ) : selectedNodes.length > 1 ? (
            <MultiInspector nodes={selectedNodes} onMerge={() => mergeNodes(selectedIds)} onCompare={() => compareNodes(selectedIds)} />
          ) : selectedNodes.length === 1 ? (
            <NodeInspector
              key={selectedNodes[0].id}
              history={history}
              node={selectedNodes[0]}
              onModify={modifyNode}
              onSemantic={semanticNode}
              onExtract={extractFromNode}
              onBranch={branchNode}
              onDelete={removeNode}
              onReexecute={reexecuteInPlace}
              onVersion={(i) => setHistory((h) => setCurrentVersion(h, selectedNodes[0].id, i))}
            />
          ) : (
            <SourceComposer onAdd={addSource} />
          )}
        </aside>
      </main>
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- P1 input ----------
function SourceComposer({ onAdd }: { onAdd: (code: string) => void }) {
  const [code, setCode] = useState(STARTER);
  return (
    <div className="inspector-body">
      <h2>New sketch</h2>
      <p className="small muted">Write or paste p5.js code. Running it adds a new root to the history.</p>
      <LivePreview code={code} />
      <CodeEditor value={code} onChange={setCode} minHeight={260} />
      <button className="primary" onClick={() => onAdd(code)}>
        ▶ Run &amp; add to history
      </button>
    </div>
  );
}

// ---------- single node: P2, P3, P4, P5, P6, P7, P8, P9, P11, P15 ----------
interface NodeInspectorProps {
  history: History;
  node: HistoryNode;
  onModify: (n: HistoryNode, prompt: string) => void;
  onSemantic: (n: HistoryNode, prompt: string) => void;
  onExtract: (n: HistoryNode, prompt: string) => void;
  onBranch: (n: HistoryNode, op: BranchOperation) => void;
  onDelete: (id: string) => void;
  onReexecute: (id: string, code: string) => Promise<void>;
  onVersion: (i: number) => void;
}

function NodeInspector({ history, node, onModify, onSemantic, onExtract, onBranch, onDelete, onReexecute, onVersion }: NodeInspectorProps) {
  const code = nodeCode(node);
  const rendering = nodeRendering(node);
  const [prompt, setPrompt] = useState('');
  const [extractPrompt, setExtractPrompt] = useState('');
  const [draft, setDraft] = useState(code);
  const [running, setRunning] = useState(false);
  const [showCode, setShowCode] = useState(node.kind === 'duplicate');
  const editable = node.kind === 'duplicate'; // P9: human modify on duplicate_code
  const lastCode = useRef(code);
  useEffect(() => {
    if (code !== lastCode.current) {
      lastCode.current = code;
      setDraft(code);
    }
  }, [code]);

  const semanticValues = useMemo(() => readSemanticValues(code), [code]);
  const globals = useMemo(() => (node.kind === 'semantic' ? extractGlobals(code) : []), [code, node.kind]);
  const parents = history.edges.filter((e) => e.target === node.id);

  return (
    <div className="inspector-body">
      <div className="node-head">
        <span className={`badge badge-${node.kind}`}>{node.kind}</span>
        <h2 title={node.title}>{node.title}</h2>
      </div>
      {node.prompt && (
        <div className="node-prompt">
          <span className="small muted">{node.kind === 'merge' ? 'Merge plan (model)' : 'Prompt'}</span>
          <div>{node.prompt}</div>
        </div>
      )}
      {parents.length > 0 && <div className="small muted">from {parents.map((e) => getNode(history, e.source)?.title).join(' + ')}</div>}
      {node.versions.length > 1 && (
        <div className="versions-bar">
          <span className="small">Versions:</span>
          {node.versions.map((v, i) => (
            <button key={i} className={i === node.current ? 'chip active' : 'chip'} onClick={() => onVersion(i)} title={new Date(v.createdAt).toLocaleTimeString()}>
              {v.rendering.image ? <img src={v.rendering.image} alt="" /> : null}v{i + 1}
            </button>
          ))}
        </div>
      )}

      <LivePreview code={code} />
      {rendering.error && <div className="error-box">Execution error: {rendering.error}</div>}

      {node.semanticMap && semanticValues && (
        <details open className="section">
          <summary>Semantic sliders</summary>
          <SemanticControls map={node.semanticMap} values={semanticValues} onCommit={(v) => onReexecute(node.id, setSemanticValues(code, v))} />
        </details>
      )}
      {node.kind === 'semantic' && (
        <details open className="section">
          <summary>Global variables</summary>
          <GlobalControls vars={globals} onCommit={(v) => onReexecute(node.id, setGlobalValues(code, v))} />
        </details>
      )}

      <details open={showCode} className="section" onToggle={(e) => setShowCode((e.target as HTMLDetailsElement).open)}>
        <summary>Code {editable ? '(editable)' : '(read-only — duplicate to edit by hand)'}</summary>
        {editable ? (
          <>
            <CodeEditor value={draft} onChange={setDraft} minHeight={220} />
            <button
              className="primary"
              disabled={running || draft === code}
              onClick={async () => {
                setRunning(true);
                await onReexecute(node.id, draft);
                setRunning(false);
              }}
            >
              {running ? 'Running…' : '▶ Run'}
            </button>
          </>
        ) : (
          <CodeEditor value={code} readOnly minHeight={120} />
        )}
      </details>

      <div className="section action">
        <h3>Modify with a prompt</h3>
        <PromptInput
          value={prompt}
          onChange={setPrompt}
          code={code}
          autocomplete
          placeholder="Describe a change, e.g. make the circles pulse like a heartbeat"
          onSubmit={() => prompt.trim() && onModify(node, prompt.trim())}
        />
        <div className="row">
          <button className="primary" disabled={!prompt.trim()} onClick={() => onModify(node, prompt.trim())}>
            Modify
          </button>
          <button disabled={!prompt.trim()} onClick={() => onSemantic(node, prompt.trim())} title="Generate the change with semantic sliders to explore it">
            ⇋ Modify with sliders
          </button>
        </div>
      </div>

      <div className="section action">
        <h3>Extract an element</h3>
        <PromptInput
          value={extractPrompt}
          onChange={setExtractPrompt}
          code={code}
          placeholder="What to extract, e.g. just the orbiting circles"
          onSubmit={() => extractPrompt.trim() && onExtract(node, extractPrompt.trim())}
        />
        <button disabled={!extractPrompt.trim()} onClick={() => onExtract(node, extractPrompt.trim())}>
          Extract
        </button>
      </div>

      <div className="section action">
        <h3>Branch</h3>
        <div className="row">
          <button onClick={() => onBranch(node, 'duplicate')} title="Copy as a child of this sketch, editable by hand">
            Duplicate
          </button>
          <button onClick={() => onBranch(node, 'branch')} title="Copy as a sibling (same parents), editable by hand">
            Branch as sibling
          </button>
          <div className="spacer" />
          <button className="danger" onClick={() => onDelete(node.id)}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- multiple nodes: P10, P12 ----------
function MultiInspector({ nodes, onMerge, onCompare }: { nodes: HistoryNode[]; onMerge: () => void; onCompare: () => void }) {
  return (
    <div className="inspector-body">
      <h2>{nodes.length} sketches selected</h2>
      <div className="multi-grid">
        {nodes.map((n, i) => {
          const r = nodeRendering(n);
          return (
            <div key={n.id} className="multi-item">
              <span className="compare-letter">Sketch {String.fromCharCode(65 + i)}</span>
              {r.image ? <img src={r.image} alt="" /> : <div className="thumb-empty">—</div>}
              <span className="small">{n.title}</span>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button className="primary" onClick={onMerge}>
          Merge into a new sketch
        </button>
        <button onClick={onCompare}>Compare</button>
      </div>
      <p className="small muted">Merge asks the model to plan and write a combined sketch. Compare explains how the sketches differ.</p>
    </div>
  );
}

// ---------- operator (edge): P14 ----------
function OperatorInspector({
  history,
  edgeId,
  onRegenerate,
  onSelectNode,
}: {
  history: History;
  edgeId: string;
  onRegenerate: (id: string) => void;
  onSelectNode: (id: string) => void;
}) {
  const edge = history.edges.find((e) => e.id === edgeId)!;
  const src = getNode(history, edge.source);
  const tgt = getNode(history, edge.target);
  return (
    <div className="inspector-body">
      <h2>Operation: {edge.operation}</h2>
      {edge.label && (
        <div className="node-prompt">
          <span className="small muted">Prompt</span>
          <div>{edge.label}</div>
        </div>
      )}
      <div className="edge-pair">
        {[src, tgt].map((n, i) =>
          n ? (
            <button key={n.id} className="multi-item" onClick={() => onSelectNode(n.id)}>
              <span className="compare-letter">{i === 0 ? 'input' : 'output'}</span>
              {nodeRendering(n).image ? <img src={nodeRendering(n).image!} alt="" /> : <div className="thumb-empty">—</div>}
              <span className="small">{n.title}</span>
            </button>
          ) : null,
        )}
      </div>
      {edge.operation === 'modify' ? (
        <>
          <button className="primary" onClick={() => onRegenerate(edge.id)}>
            ↻ Regenerate output
          </button>
          <p className="small muted">Runs the same prompt on the input sketch again. The output sketch gets a new version; earlier versions stay available on the node.</p>
        </>
      ) : (
        <p className="small muted">Only prompt modifications can be regenerated.</p>
      )}
    </div>
  );
}
