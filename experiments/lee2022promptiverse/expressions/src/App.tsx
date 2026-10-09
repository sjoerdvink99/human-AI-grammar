import { useEffect, useState } from 'react';
import type { Annotation, CandidateEntity, CandidateGraph, EntityPair, KnowledgeGraph, TraversalPath } from './types.ts';
import { GraphView, type GraphHighlight } from './components/GraphView.tsx';
import { TranscriptView } from './components/TranscriptView.tsx';
import { ExtractPanel } from './components/ExtractPanel.tsx';
import { EntityPanel } from './components/EntityPanel.tsx';
import { RelationPanel } from './components/RelationPanel.tsx';
import { AnnotatePanel } from './components/AnnotatePanel.tsx';
import { PromptsPanel, runPromptPipeline, type PromptRun } from './components/PromptsPanel.tsx';
import { addEntity, addRelation, composeGraph } from './tools/tool1.ts';
import { extract } from './api.ts';
import { SAMPLE_TRANSCRIPT } from './sample.ts';

type Mode = 'extract' | 'entities' | 'relations' | 'edit' | 'prompts';
const MODES: [Mode, string][] = [
  ['extract', '1 Extract'],
  ['entities', '2 Entities'],
  ['relations', '3 Relations'],
  ['edit', '4 Edit'],
  ['prompts', '5 Prompts'],
];

interface Workspace {
  transcript: string;
  candidate_entities: CandidateEntity[];
  candidate_relations: CandidateGraph;
  knowledge_graph: KnowledgeGraph;
}
const EMPTY: Workspace = { transcript: '', candidate_entities: [], candidate_relations: { edges: [] }, knowledge_graph: { nodes: [], edges: [] } };
const STORE = 'system-x-workspace';

function load(): Workspace {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return EMPTY;
  }
}

export function App() {
  const [ws, setWs] = useState<Workspace>(load);
  const { transcript, candidate_entities, candidate_relations, knowledge_graph } = ws;
  const [mode, setMode] = useState<Mode>('extract');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  // process 3 selections
  const [sourceEntity, setSourceEntity] = useState<string | null>(null);
  const [entityPair, setEntityPair] = useState<EntityPair | null>(null);
  // process 4 selection
  const [annotation, setAnnotation] = useState<Annotation | null>(null);
  // process 5 outputs
  const [promptRun, setPromptRun] = useState<PromptRun | null>(null);
  const [hoverPath, setHoverPath] = useState<TraversalPath | null>(null);
  const [recentNode, setRecentNode] = useState<string | null>(null);

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(ws)), [ws]);

  const setKg = (kg: KnowledgeGraph) => setWs((w) => ({ ...w, knowledge_graph: kg }));
  const nodeName = (id: string) => knowledge_graph.nodes.find((n) => n.id === id)?.name ?? '';

  // Process 1 — [model_1 extract]
  const runExtract = async () => {
    setExtracting(true);
    setExtractError(null);
    try {
      const r = await extract(transcript);
      setWs((w) => ({ ...w, ...r }));
    } catch (e) {
      setExtractError((e as Error).message);
    } finally {
      setExtracting(false);
    }
  };

  const onNodeClick = (id: string) => {
    if (mode === 'relations') {
      if (!sourceEntity || entityPair) {
        setSourceEntity(id);
        setEntityPair(null);
      } else if (id !== sourceEntity) {
        setEntityPair({ source: sourceEntity, target: id });
      }
    } else if (mode === 'edit') {
      setAnnotation({ kind: 'node', id });
    }
  };
  const onEdgeClick = (id: string) => {
    if (mode === 'edit') setAnnotation({ kind: 'edge', id });
  };

  // Graph highlight depends on what the current mode has selected.
  const highlight: GraphHighlight = {};
  if (mode === 'relations') {
    highlight.primary = sourceEntity ? [sourceEntity] : [];
    highlight.secondary = entityPair ? [entityPair.target] : [];
  } else if (mode === 'edit' && annotation) {
    if (annotation.kind === 'node') highlight.primary = [annotation.id];
    else highlight.edges = [annotation.id];
  } else if (mode === 'prompts' && hoverPath) {
    highlight.secondary = hoverPath.nodeIds;
    highlight.edges = hoverPath.edgeIds;
  } else if (mode === 'entities' && recentNode) {
    highlight.secondary = [recentNode];
  }

  const highlightTerms =
    mode === 'relations'
      ? [sourceEntity, entityPair?.target].filter((x): x is string => !!x).map(nodeName)
      : mode === 'edit' && annotation?.kind === 'node'
        ? [nodeName(annotation.id)]
        : [];

  const resetAll = () => {
    if (!confirm('Clear the transcript, candidates and knowledge graph?')) return;
    setWs(EMPTY);
    setPromptRun(null);
    setSourceEntity(null);
    setEntityPair(null);
    setAnnotation(null);
    setMode('extract');
  };

  const exportWs = () => {
    const blob = new Blob([JSON.stringify(ws, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'workspace.json';
    a.click();
  };
  const importWs = (file: File) =>
    file.text().then((t) => {
      try {
        setWs({ ...EMPTY, ...JSON.parse(t) });
      } catch {
        alert('Not a valid workspace file.');
      }
    });

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <nav className="tabs">
          {MODES.map(([m, label]) => (
            <button
              key={m}
              className={mode === m ? 'on' : ''}
              disabled={m !== 'extract' && knowledge_graph.nodes.length === 0}
              onClick={() => setMode(m)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <button onClick={exportWs}>Export</button>
          <label className="button">
            Import
            <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importWs(e.target.files[0])} />
          </label>
          <button onClick={resetAll}>New</button>
        </div>
      </header>
      <main>
        <section className="col transcript">
          <div className="col-head">
            <h2>Transcript</h2>
            {candidate_entities.length === 0 && !transcript && (
              <button className="link" onClick={() => setWs((w) => ({ ...w, transcript: SAMPLE_TRANSCRIPT }))}>load sample</button>
            )}
          </div>
          <TranscriptView
            transcript={transcript}
            editable={mode === 'extract'}
            onChange={(t) => setWs((w) => ({ ...w, transcript: t }))}
            highlightTerms={highlightTerms}
          />
        </section>
        <section className="col graph-col">
          <div className="col-head">
            <h2>Knowledge graph</h2>
            <span className="muted small">
              {knowledge_graph.nodes.length} entities · {knowledge_graph.edges.length} relations
            </span>
          </div>
          <GraphView
            kg={knowledge_graph}
            highlight={highlight}
            onNodeClick={onNodeClick}
            onEdgeClick={onEdgeClick}
            emptyText="Extract candidates from the transcript and select entities to build the graph."
          />
        </section>
        <section className="col side">
          {mode === 'extract' && (
            <ExtractPanel
              transcript={transcript}
              candidates={candidate_entities}
              candidateRelations={candidate_relations}
              hasGraph={knowledge_graph.nodes.length > 0}
              extracting={extracting}
              error={extractError}
              onExtract={runExtract}
              onCompose={(ids) => {
                setKg(composeGraph(candidate_entities, ids));
                setPromptRun(null);
                setMode('entities');
              }}
            />
          )}
          {mode === 'entities' && (
            <EntityPanel
              candidates={candidate_entities}
              kg={knowledge_graph}
              onAdd={(c) => {
                setKg(addEntity(knowledge_graph, c));
                setRecentNode(c.id);
              }}
            />
          )}
          {mode === 'relations' && (
            <RelationPanel
              transcript={transcript}
              candidateRelations={candidate_relations}
              kg={knowledge_graph}
              sourceEntity={sourceEntity}
              entityPair={entityPair}
              onPickTarget={(t) => sourceEntity && setEntityPair({ source: sourceEntity, target: t })}
              onClear={() => {
                setSourceEntity(null);
                setEntityPair(null);
              }}
              onCommit={(pair, cls, prompt) => {
                setKg(addRelation(knowledge_graph, pair, cls, prompt));
                // loop: back to the graph, keep the source so the next relation can start from it
                setEntityPair(null);
              }}
            />
          )}
          {mode === 'edit' && (
            <AnnotatePanel kg={knowledge_graph} annotation={annotation} onChange={setKg} onDone={() => setAnnotation(null)} />
          )}
          {mode === 'prompts' && (
            <PromptsPanel kg={knowledge_graph} run={promptRun} onRun={() => setPromptRun(runPromptPipeline(knowledge_graph))} onHoverPath={setHoverPath} />
          )}
        </section>
      </main>
    </div>
  );
}
