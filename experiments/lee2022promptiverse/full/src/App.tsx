import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RelationClass } from '../shared/relations';
import type { Annotation, KnowledgeGraph, Project, RecommendedClass } from '../shared/types';
import {
  addEntity,
  addRelation,
  composeInitialGraph,
  findNodeByLabel,
  matchEntitySuggestions,
  matchRelatedEntities,
  removeEdge,
  removeNode,
  renameNode,
  reverseEdge,
  setEdgeRelation,
} from '../shared/tool1';
import { generatePromptPreview, runScaffoldingPipeline } from '../shared/tool2';
import { slug } from '../shared/text';
import { classify, extract } from './api';
import { GraphView } from './components/GraphView';
import { TranscriptView, type TranscriptItem } from './components/TranscriptView';
import { EntitiesPanel } from './panels/EntitiesPanel';
import { GeneratePanel } from './panels/GeneratePanel';
import { InitializePanel } from './panels/InitializePanel';
import { RelationsPanel } from './panels/RelationsPanel';
import { RevisePanel } from './panels/RevisePanel';
import { SAMPLE_TRANSCRIPT } from './sample';

type Mode = 'initialize' | 'entities' | 'relations' | 'revise' | 'generate';
const STORAGE_KEY = 'system-x-project-v1';
const INITIAL_COUNT = 5;

const EMPTY: Project = { transcript: '', candidateEntities: null, candidateRelations: null, knowledgeGraph: null };

function loadProject(): Project {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...EMPTY, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return EMPTY;
}

export function App() {
  const [project, setProject] = useState<Project>(loadProject);
  const [mode, setMode] = useState<Mode>(() => (loadProject().knowledgeGraph ? 'entities' : 'initialize'));
  const [history, setHistory] = useState<KnowledgeGraph[]>([]);

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(project)), [project]);

  const { transcript, candidateEntities, candidateRelations, knowledgeGraph } = project;
  const graph = knowledgeGraph;

  /** every graph change goes through here so it can be undone */
  const updateGraph = useCallback((fn: (g: KnowledgeGraph) => KnowledgeGraph) => {
    setProject((p) => {
      if (!p.knowledgeGraph) return p;
      const next = fn(p.knowledgeGraph);
      if (next === p.knowledgeGraph) return p;
      setHistory((h) => [...h.slice(-49), p.knowledgeGraph!]);
      return { ...p, knowledgeGraph: next };
    });
  }, []);

  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setProject((p) => ({ ...p, knowledgeGraph: prev }));
  };

  // ---------------- process 1 ----------------
  const [initialEntities, setInitialEntities] = useState<string[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const required = Math.min(INITIAL_COUNT, Math.max(1, candidateEntities?.length ?? INITIAL_COUNT));

  const runExtract = async () => {
    setExtracting(true);
    setExtractError(null);
    try {
      const r = await extract(transcript);
      if (r.candidateEntities.length === 0) throw new Error('No concepts found in this transcript. Try a longer transcript.');
      setProject((p) => ({ ...p, ...r }));
      setInitialEntities([]);
    } catch (e) {
      setExtractError((e as Error).message);
    } finally {
      setExtracting(false);
    }
  };

  const toggleInitial = (label: string) =>
    setInitialEntities((cur) => {
      const s = slug(label);
      if (cur.some((l) => slug(l) === s)) return cur.filter((l) => slug(l) !== s);
      if (cur.length >= required) return cur;
      return [...cur, label];
    });

  const composeGraph = () => {
    const g = composeInitialGraph(transcript, initialEntities);
    setHistory([]);
    setProject((p) => ({ ...p, knowledgeGraph: g }));
    setMode('entities');
  };

  const startOver = () => {
    if (!confirm('Discard the knowledge graph and start over?')) return;
    setProject((p) => ({ ...p, candidateEntities: null, candidateRelations: null, knowledgeGraph: null }));
    setInitialEntities([]);
    setHistory([]);
    setMode('initialize');
  };

  // ---------------- process 2 ----------------
  const entitySuggestions = useMemo(
    () => (graph && candidateEntities ? matchEntitySuggestions(candidateEntities, graph) : []),
    [graph, candidateEntities],
  );

  // ---------------- process 3 ----------------
  const [sourceEntity, setSourceEntity] = useState<string | null>(null);
  const [targetEntity, setTargetEntity] = useState<string | null>(null);
  const [recommendedClasses, setRecommendedClasses] = useState<RecommendedClass[] | null>(null);
  const [classifying, setClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [relationClass, setRelationClass] = useState<RelationClass | null>(null);
  const classifyReq = useRef(0);

  const relatedEntities = useMemo(
    () =>
      graph && sourceEntity
        ? matchRelatedEntities(graph, candidateEntities ?? [], candidateRelations ?? { links: [] }, sourceEntity)
        : [],
    [graph, sourceEntity, candidateEntities, candidateRelations],
  );

  const nodeLabel = (id: string | null) => (id && graph?.nodes.find((n) => n.id === id)?.label) || null;
  const entityPair = sourceEntity && targetEntity ? { source: sourceEntity, target: targetEntity } : null;

  const runClassify = useCallback(
    async (head: string, tail: string) => {
      const req = ++classifyReq.current;
      setClassifying(true);
      setClassifyError(null);
      setRecommendedClasses(null);
      setRelationClass(null);
      try {
        const classes = await classify(transcript, head, tail);
        if (req === classifyReq.current) setRecommendedClasses(classes);
      } catch (e) {
        if (req === classifyReq.current) setClassifyError((e as Error).message);
      } finally {
        if (req === classifyReq.current) setClassifying(false);
      }
    },
    [transcript],
  );

  const headLabel = nodeLabel(sourceEntity);
  const tailLabel = nodeLabel(targetEntity);
  useEffect(() => {
    if (headLabel && tailLabel && targetEntity) runClassify(headLabel, tailLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceEntity, targetEntity]);

  const resetRelation = () => {
    classifyReq.current++;
    setSourceEntity(null);
    setTargetEntity(null);
    setRecommendedClasses(null);
    setRelationClass(null);
    setClassifying(false);
    setClassifyError(null);
  };

  const promptPreview = headLabel && tailLabel && relationClass ? generatePromptPreview(headLabel, relationClass, tailLabel) : null;

  const confirmRelation = () => {
    if (!entityPair || !relationClass) return;
    updateGraph((g) => addRelation(g, entityPair, relationClass));
    resetRelation();
  };

  const relationsNodeClick = (id: string) => {
    if (!sourceEntity || id === sourceEntity) {
      if (id === sourceEntity) resetRelation();
      else setSourceEntity(id);
      return;
    }
    if (!targetEntity) setTargetEntity(id);
    else {
      resetRelation();
      setSourceEntity(id);
    }
  };

  // ---------------- process 4 ----------------
  const [annotation, setAnnotation] = useState<Annotation | null>(null);

  // ---------------- process 5 ----------------
  const [scaffoldResult, setScaffoldResult] = useState<ReturnType<typeof runScaffoldingPipeline> | null>(null);

  // ---------------- mode switching ----------------
  const switchMode = (m: Mode) => {
    resetRelation();
    setAnnotation(null);
    setMode(m);
  };

  // ---------------- transcript items per mode ----------------
  const transcriptItems: TranscriptItem[] = useMemo(() => {
    const items: TranscriptItem[] = [];
    const add = (label: string, kind: TranscriptItem['kind']) => {
      const key = slug(label);
      const existing = items.findIndex((i) => i.key === key);
      if (existing >= 0) items[existing] = { key, label, kind };
      else items.push({ key, label, kind });
    };
    if (mode === 'initialize' || !graph) {
      candidateEntities?.forEach((c) => add(c.label, 'candidate'));
      initialEntities.forEach((l) => add(l, 'picked'));
      return items;
    }
    if (mode === 'entities') entitySuggestions.forEach((s) => add(s.label, 'suggestion'));
    graph.nodes.forEach((n) => add(n.label, 'node'));
    const focusIds =
      mode === 'relations'
        ? [sourceEntity, targetEntity]
        : mode === 'revise' && annotation?.kind === 'node'
          ? [annotation.id]
          : mode === 'revise' && annotation?.kind === 'edge'
            ? (() => {
                const e = graph.edges.find((x) => x.id === annotation.id);
                return e ? [e.source, e.target] : [];
              })()
            : [];
    focusIds.forEach((id) => {
      const l = nodeLabel(id);
      if (l) add(l, 'focus');
    });
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, graph, candidateEntities, initialEntities, entitySuggestions, sourceEntity, targetEntity, annotation]);

  const onTranscriptClick = (item: TranscriptItem) => {
    if (mode === 'initialize') return toggleInitial(item.label);
    if (!graph) return;
    if (mode === 'entities') {
      const s = entitySuggestions.find((x) => slug(x.label) === item.key);
      if (s) updateGraph((g) => addEntity(g, s));
      return;
    }
    const node = findNodeByLabel(graph, item.label);
    if (!node) return;
    if (mode === 'relations') relationsNodeClick(node.id);
    if (mode === 'revise') setAnnotation({ kind: 'node', id: node.id });
  };

  const highlightedNodes: Record<string, 'source' | 'target' | 'related' | 'selected'> = {};
  if (mode === 'relations') {
    if (!targetEntity) relatedEntities.forEach((r) => (highlightedNodes[r.nodeId] = 'related'));
    if (sourceEntity) highlightedNodes[sourceEntity] = 'source';
    if (targetEntity) highlightedNodes[targetEntity] = 'target';
  }
  if (mode === 'revise' && annotation?.kind === 'node') highlightedNodes[annotation.id] = 'selected';

  // ---------------- import/export ----------------
  const fileRef = useRef<HTMLInputElement>(null);
  const exportProject = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'knowledge_graph_project.json';
    a.click();
  };
  const importProject = async (f: File) => {
    try {
      const p = JSON.parse(await f.text()) as Project;
      if (typeof p.transcript !== 'string') throw new Error('not a project file');
      setProject({ ...EMPTY, ...p });
      setHistory([]);
      setMode(p.knowledgeGraph ? 'entities' : 'initialize');
    } catch (e) {
      alert(`Could not import: ${(e as Error).message}`);
    }
  };

  const tabs: { id: Mode; label: string; needsGraph: boolean }[] = [
    { id: 'initialize', label: '1 Initialize', needsGraph: false },
    { id: 'entities', label: '2 Entities', needsGraph: true },
    { id: 'relations', label: '3 Relations', needsGraph: true },
    { id: 'revise', label: '4 Revise', needsGraph: true },
    { id: 'generate', label: '5 Generate', needsGraph: true },
  ];

  const transcriptEditable = mode === 'initialize' && !candidateEntities;

  return (
    <div className="app">
      <header>
        <h1>System X <span>knowledge graph → scaffolding prompts</span></h1>
        <nav className="tabs">
          {tabs.map((t) => (
            <button key={t.id} className={mode === t.id ? 'active' : ''} disabled={t.needsGraph && !graph} onClick={() => switchMode(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          {graph && (
            <span className="stat">
              {graph.nodes.length} concepts · {graph.edges.length} relations
            </span>
          )}
          <button disabled={history.length === 0} onClick={undo} title="Undo last graph change">
            ↶ Undo
          </button>
          <button onClick={exportProject}>Export</button>
          <button onClick={() => fileRef.current?.click()}>Import</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importProject(e.target.files[0])} />
        </div>
      </header>

      <main className={`layout layout-${mode}`}>
        <section className="col transcript-col">
          <div className="col-head">
            <h2>Lecture transcript</h2>
            {transcriptEditable && (
              <button className="link" onClick={() => setProject((p) => ({ ...p, transcript: SAMPLE_TRANSCRIPT }))}>
                Load sample
              </button>
            )}
          </div>
          {transcriptEditable ? (
            <textarea
              className="transcript-input"
              placeholder="Paste the lecture transcript here…"
              value={transcript}
              onChange={(e) => setProject((p) => ({ ...p, transcript: e.target.value }))}
            />
          ) : (
            <TranscriptView
              transcript={transcript}
              items={transcriptItems}
              onItemClick={onTranscriptClick}
              onHighlight={mode === 'initialize' && !graph ? (t) => toggleInitial(t) : undefined}
            />
          )}
          {!transcriptEditable && (
            <div className="legend">
              {mode === 'initialize' && !graph && (
                <>
                  <span className="ent ent-candidate">candidate</span> <span className="ent ent-picked">highlighted</span>
                </>
              )}
              {graph && (
                <>
                  <span className="ent ent-node">in graph</span>
                  {mode === 'entities' && <span className="ent ent-suggestion">recommended</span>}
                  {(mode === 'relations' || mode === 'revise') && <span className="ent ent-focus">selected</span>}
                </>
              )}
            </div>
          )}
        </section>

        {mode !== 'generate' && (
          <section className="col graph-col">
            <div className="col-head">
              <h2>Knowledge graph</h2>
            </div>
            {graph ? (
              <GraphView
                graph={graph}
                highlightedNodes={highlightedNodes}
                selectedEdge={mode === 'revise' && annotation?.kind === 'edge' ? annotation.id : null}
                pendingEdge={mode === 'relations' ? entityPair : null}
                onNodeClick={(id) => {
                  if (mode === 'relations') relationsNodeClick(id);
                  else if (mode === 'revise') setAnnotation({ kind: 'node', id });
                }}
                onEdgeClick={(id) => mode === 'revise' && setAnnotation({ kind: 'edge', id })}
                onBackgroundClick={() => {
                  if (mode === 'relations') resetRelation();
                  if (mode === 'revise') setAnnotation(null);
                }}
              />
            ) : (
              <div className="placeholder">The graph is created from the concepts you highlight.</div>
            )}
          </section>
        )}

        <section className="col side-col">
          {mode === 'initialize' &&
            (graph ? (
              <div className="panel">
                <h3>1 · Initialize knowledge graph</h3>
                <p className="hint">A knowledge graph already exists for this transcript.</p>
                <button className="danger" onClick={startOver}>
                  Start over with a new transcript
                </button>
              </div>
            ) : (
              <InitializePanel
                transcript={transcript}
                candidateEntities={candidateEntities}
                candidateRelations={candidateRelations}
                initialEntities={initialEntities}
                required={required}
                extracting={extracting}
                error={extractError}
                onExtract={runExtract}
                onToggle={toggleInitial}
                onCompose={composeGraph}
                onResetExtraction={() => {
                  setProject((p) => ({ ...p, candidateEntities: null, candidateRelations: null }));
                  setInitialEntities([]);
                }}
              />
            ))}
          {mode === 'entities' && graph && (
            <EntitiesPanel
              suggestions={entitySuggestions}
              nodeCount={graph.nodes.length}
              onAdd={(s) => updateGraph((g) => addEntity(g, s))}
              onDone={() => switchMode('relations')}
            />
          )}
          {mode === 'relations' && graph && (
            <RelationsPanel
              nodes={graph.nodes}
              source={graph.nodes.find((n) => n.id === sourceEntity) ?? null}
              target={graph.nodes.find((n) => n.id === targetEntity) ?? null}
              related={relatedEntities}
              recommended={recommendedClasses}
              classifying={classifying}
              classifyError={classifyError}
              relationClass={relationClass}
              preview={promptPreview}
              onPickTarget={setTargetEntity}
              onSwap={() => {
                setSourceEntity(targetEntity);
                setTargetEntity(sourceEntity);
              }}
              onRetryClassify={() => headLabel && tailLabel && runClassify(headLabel, tailLabel)}
              onPickClass={setRelationClass}
              onConfirm={confirmRelation}
              onCancel={resetRelation}
            />
          )}
          {mode === 'revise' && graph && (
            <RevisePanel
              graph={graph}
              annotation={annotation}
              onRename={(id, l) => updateGraph((g) => renameNode(g, id, l))}
              onRemoveNode={(id) => {
                updateGraph((g) => removeNode(g, id));
                setAnnotation(null);
              }}
              onSetRelation={(id, r) => updateGraph((g) => setEdgeRelation(g, id, r))}
              onReverse={(id) => updateGraph((g) => reverseEdge(g, id))}
              onRemoveEdge={(id) => {
                updateGraph((g) => removeEdge(g, id));
                setAnnotation(null);
              }}
              onClear={() => setAnnotation(null)}
            />
          )}
          {mode === 'generate' && graph && (
            <GeneratePanel result={scaffoldResult} edgeCount={graph.edges.length} onGenerate={() => setScaffoldResult(runScaffoldingPipeline(graph))} />
          )}
        </section>
      </main>
    </div>
  );
}
