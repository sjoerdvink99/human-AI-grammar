import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls as FlowControls,
  MiniMap,
  applyNodeChanges,
  type Edge,
  type Node,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './styles.css';
import type { History, OperatorKind } from './types.ts';
import {
  addDerived,
  addRoot,
  deleteSketch,
  duplicateSketch,
  emptyHistory,
  updateOperator,
  updateSketch,
} from './history.ts';
import { api } from './api.ts';
import { EXAMPLES, BLANK_SKETCH } from './examples.ts';
import { SketchNodeView, OperatorNodeView, type SketchNodeData, type OperatorNodeData } from './components/GraphNodes.tsx';
import { Inspector } from './components/Inspector.tsx';
import { ComparePanel, type Comparison } from './components/ComparePanel.tsx';
import type { PromptMode } from './components/PromptBox.tsx';

const STORAGE_KEY = 'sketch-graph-history-v1';
const nodeTypes = { sketch: SketchNodeView, operator: OperatorNodeView };

function loadHistory(): History {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyHistory();
    const h = JSON.parse(raw) as History;
    // Generations interrupted by a reload cannot resume.
    for (const s of Object.values(h.sketches)) {
      if (s.status === 'generating') {
        if (s.code) s.status = 'ready';
        else Object.assign(s, { status: 'failed', error: 'Interrupted by page reload' });
      }
    }
    return h;
  } catch {
    return emptyHistory();
  }
}

const short = (t: string, n = 42) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [history, setHistory] = useState<History>(loadHistory);
  const historyRef = useRef(history);
  historyRef.current = history;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedOperatorId, setSelectedOperatorId] = useState<string | null>(null);
  const [runtimeErrors, setRuntimeErrors] = useState<Record<string, string | null>>({});
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const flow = useRef<ReactFlowInstance | null>(null);
  const jsInput = useRef<HTMLInputElement>(null);
  const graphInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(history)), 300);
    return () => clearTimeout(t);
  }, [history]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const onRuntimeError = useCallback((id: string, err: string | null) => {
    setRuntimeErrors((r) => (r[id] === err ? r : { ...r, [id]: err }));
  }, []);

  // ---- history → graph view -------------------------------------------------------------
  useEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      const sketchNodes: Node[] = Object.values(history.sketches).map((s) => ({
        id: s.id,
        type: 'sketch',
        position: { x: s.x, y: s.y },
        measured: measured.get(s.id),
        data: {
          sketch: s,
          selected: selectedIds.includes(s.id),
          runtimeError: runtimeErrors[s.id],
          onRuntimeError,
        } satisfies SketchNodeData,
      }));
      const opNodes: Node[] = Object.values(history.operators).map((o) => ({
        id: o.id,
        type: 'operator',
        position: { x: o.x, y: o.y },
        measured: measured.get(o.id),
        data: {
          op: o,
          selected: selectedOperatorId === o.id,
          resultStatus: history.sketches[o.resultId]?.status ?? 'ready',
        } satisfies OperatorNodeData,
      }));
      return [...sketchNodes, ...opNodes];
    });
  }, [history, selectedIds, selectedOperatorId, runtimeErrors, onRuntimeError]);

  // Keep new sketches in view: refit when the number of sketches grows.
  const sketchCount = Object.keys(history.sketches).length;
  const lastCount = useRef(sketchCount);
  useEffect(() => {
    if (sketchCount > lastCount.current) {
      const t = setTimeout(() => flow.current?.fitView({ duration: 300, maxZoom: 1, padding: 0.15 }), 80);
      lastCount.current = sketchCount;
      return () => clearTimeout(t);
    }
    lastCount.current = sketchCount;
  }, [sketchCount]);

  const edges: Edge[] = Object.values(history.operators).flatMap((o) => {
    const animated = history.sketches[o.resultId]?.status === 'generating';
    return [
      ...o.sourceIds.map((s) => ({ id: `${s}->${o.id}`, source: s, target: o.id, animated })),
      { id: `${o.id}->${o.resultId}`, source: o.id, target: o.resultId, animated },
    ];
  });

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
    for (const c of changes) {
      if (c.type === 'position' && c.position && !c.dragging) {
        const { x, y } = c.position;
        setHistory((h) =>
          h.sketches[c.id]
            ? updateSketch(h, c.id, { x, y })
            : h.operators[c.id]
              ? updateOperator(h, c.id, { x, y })
              : h,
        );
      }
    }
  }, []);

  // ---- process 1: initialize ----------------------------------------------------------
  const initSketch = (code: string, title: string) => {
    const r = addRoot(historyRef.current, code, title);
    setHistory(r.history);
    setSelectedIds([r.id]);
    setSelectedOperatorId(null);
  };

  // ---- model-backed operators (processes 2, 4, 10, 11, 13; rerun by 14) ----------------
  const executeOperator = useCallback(async (operatorId: string) => {
    const h = historyRef.current;
    const op = h.operators[operatorId];
    if (!op) return;
    const sources = op.sourceIds.map((id) => h.sketches[id]).filter(Boolean);
    const previous = h.sketches[op.resultId];
    const hadCode = !!previous?.code;
    setHistory((x) => updateSketch(x, op.resultId, { status: 'generating', error: undefined }));
    try {
      let code: string;
      let patch: Partial<History['sketches'][string]> = {};
      let opPatch: Partial<History['operators'][string]> = {};
      switch (op.kind as OperatorKind) {
        case 'modify':
        case 'compare-modify':
          ({ code } = await api.modify(sources[0].code, op.prompt ?? ''));
          break;
        case 'semantic': {
          const r = await api.semantic(sources[0].code, op.prompt ?? '');
          code = r.code;
          patch = { semanticMap: r.semanticMap };
          break;
        }
        case 'extract':
          ({ code } = await api.extract(sources[0].code, op.prompt ?? ''));
          break;
        case 'merge': {
          const r = await api.merge(
            sources.map((s) => s.code),
            sources.map((s) => s.title),
          );
          code = r.code;
          opPatch = { prompt: r.mergePrompt };
          break;
        }
        default:
          return;
      }
      setHistory((x) => {
        let next = updateSketch(x, op.resultId, { ...patch, code, status: 'ready', error: undefined });
        if (opPatch.prompt) next = updateOperator(next, op.id, opPatch);
        return next;
      });
      setRuntimeErrors((r) => ({ ...r, [op.resultId]: null }));
    } catch (e) {
      const msg = (e as Error).message;
      setHistory((x) =>
        updateSketch(x, op.resultId, hadCode ? { status: 'ready' } : { status: 'failed', error: msg }),
      );
      setNotice(hadCode ? `Regeneration failed (previous version kept): ${msg}` : `Generation failed: ${msg}`);
    }
  }, []);

  const createOperator = (kind: OperatorKind, sourceIds: string[], title: string, prompt?: string) => {
    const r = addDerived(historyRef.current, { kind, sourceIds, prompt, title });
    historyRef.current = r.history;
    setHistory(r.history);
    void executeOperator(r.operatorId);
    return r;
  };

  // Process 2 (modify), 4 (semantic), 11 (extract)
  const onPrompt = (sourceId: string, mode: PromptMode, prompt: string) => {
    const kind: OperatorKind = mode === 'modify' ? 'modify' : mode === 'semantic' ? 'semantic' : 'extract';
    createOperator(kind, [sourceId], short(mode === 'extract' ? `Extract: ${prompt}` : prompt), prompt);
  };

  // Process 10
  const onMerge = (ids: string[]) => {
    const titles = ids.map((id) => historyRef.current.sketches[id].title);
    const r = createOperator('merge', ids, short(`Merge: ${titles.join(' + ')}`));
    setSelectedIds([]);
    setSelectedOperatorId(r.operatorId);
  };

  // Process 12
  const runCompare = async (ids: string[]) => {
    const sketches = ids.map((id) => historyRef.current.sketches[id]);
    const base: Comparison = { sketchIds: ids, titles: sketches.map((s) => s.title), status: 'loading' };
    setComparison(base);
    try {
      const { summary } = await api.compare(
        sketches.map((s) => s.code),
        sketches.map((s) => s.title),
      );
      setComparison((c) => (c?.sketchIds === ids ? { ...base, status: 'done', summary } : c));
    } catch (e) {
      setComparison((c) => (c?.sketchIds === ids ? { ...base, status: 'failed', error: (e as Error).message } : c));
    }
  };

  // Process 13
  const onApplyComparison = (targetId: string, prompt: string) => {
    createOperator('compare-modify', [targetId], short(prompt), prompt);
  };

  // Process 8
  const onDuplicate = (id: string, mode: 'duplicate' | 'branch') => {
    const r = duplicateSketch(historyRef.current, id, mode);
    setHistory(r.history);
    setSelectedIds([r.id]);
  };

  // Process 15
  const onDelete = (id: string) => {
    setHistory((h) => deleteSketch(h, id));
    setSelectedIds((s) => s.filter((x) => x !== id));
    setSelectedOperatorId(null);
  };

  const onNodeClick = (e: React.MouseEvent, node: Node) => {
    if (node.type === 'operator') {
      setSelectedOperatorId(node.id);
      setSelectedIds([]);
      return;
    }
    setSelectedOperatorId(null);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      setSelectedIds((s) => (s.includes(node.id) ? s.filter((x) => x !== node.id) : [...s, node.id]));
    } else {
      setSelectedIds([node.id]);
    }
  };

  const onSelect = (ids: string[]) => {
    setSelectedIds(ids);
    setSelectedOperatorId(null);
  };

  const empty = Object.keys(history.sketches).length === 0;

  return (
    <div className="app">
      <header className="toolbar">
        <strong className="brand">Sketch Graph</strong>
        <button onClick={() => initSketch(BLANK_SKETCH, 'Untitled sketch')}>+ Blank sketch</button>
        <select
          value=""
          onChange={(e) => {
            const ex = EXAMPLES[Number(e.target.value)];
            if (ex) initSketch(ex.code, ex.title);
          }}
        >
          <option value="">+ Example…</option>
          {EXAMPLES.map((ex, i) => (
            <option key={ex.title} value={i}>
              {ex.title}
            </option>
          ))}
        </select>
        <button onClick={() => jsInput.current?.click()}>Import .js</button>
        <input
          ref={jsInput}
          type="file"
          accept=".js,text/javascript"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) initSketch(await f.text(), f.name.replace(/\.js$/, ''));
            e.target.value = '';
          }}
        />
        <span className="spacer" />
        {selectedIds.length === 1 && history.sketches[selectedIds[0]]?.status === 'ready' && (
          <button
            onClick={() => {
              const s = history.sketches[selectedIds[0]];
              download(`${s.title.replace(/[^\w-]+/g, '_')}.js`, s.code, 'text/javascript');
            }}
          >
            Download sketch
          </button>
        )}
        <button onClick={() => download('sketch-graph.json', JSON.stringify(history, null, 2), 'application/json')}>
          Export graph
        </button>
        <button onClick={() => graphInput.current?.click()}>Import graph</button>
        <input
          ref={graphInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const h = JSON.parse(await f.text()) as History;
              if (!h.sketches || !h.operators) throw new Error('not a sketch graph');
              setHistory(h);
              setSelectedIds([]);
              setSelectedOperatorId(null);
            } catch (err) {
              setNotice(`Import failed: ${(err as Error).message}`);
            }
          }}
        />
        <button
          className="danger"
          onClick={() => {
            if (confirm('Clear the whole exploration graph?')) {
              setHistory(emptyHistory());
              setSelectedIds([]);
              setSelectedOperatorId(null);
              setComparison(null);
            }
          }}
        >
          Clear
        </button>
      </header>
      <main className="workspace">
        <div className="canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onInit={(inst) => (flow.current = inst as unknown as ReactFlowInstance)}
            onNodeClick={onNodeClick}
            onPaneClick={() => onSelect([])}
            deleteKeyCode={null}
            elementsSelectable={false}
            nodesConnectable={false}
            fitView
            fitViewOptions={{ maxZoom: 1 }}
            minZoom={0.15}
          >
            <Background />
            <FlowControls showInteractive={false} />
            <MiniMap pannable zoomable />
          </ReactFlow>
          {empty && (
            <div className="empty-state">
              <h2>Start a sketch</h2>
              <p>Create a blank p5.js sketch, pick an example, or import a .js file from the toolbar.</p>
              <div className="button-row">
                {EXAMPLES.map((ex) => (
                  <button key={ex.title} onClick={() => initSketch(ex.code, ex.title)}>
                    {ex.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          {comparison && (
            <ComparePanel
              key={comparison.sketchIds.join()}
              comparison={comparison}
              sketches={history.sketches}
              onApply={onApplyComparison}
              onRetry={() => runCompare(comparison.sketchIds)}
              onClose={() => setComparison(null)}
            />
          )}
          {notice && (
            <div className="notice" onClick={() => setNotice(null)}>
              {notice}
            </div>
          )}
        </div>
        <Inspector
          history={history}
          selectedIds={selectedIds}
          selectedOperatorId={selectedOperatorId}
          runtimeErrors={runtimeErrors}
          onRuntimeError={onRuntimeError}
          onPrompt={onPrompt}
          onCodeChange={(id, code) => setHistory((h) => updateSketch(h, id, { code }))}
          onRename={(id, title) => setHistory((h) => updateSketch(h, id, { title }))}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onMerge={onMerge}
          onCompare={runCompare}
          onRegenerate={(opId) => void executeOperator(opId)}
          onSelect={onSelect}
        />
      </main>
    </div>
  );
}
