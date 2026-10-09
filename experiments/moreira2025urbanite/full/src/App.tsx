import { useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useWorkspace } from './state';
import { NODE_TYPES, NODE_TYPE_LABEL } from './types';
import { FlowCanvas, TYPE_COLOR } from './components/FlowCanvas';
import { CandidateFlowPanel } from './components/CandidateFlowPanel';
import { ChatPanel, DatasetsPanel, TaskPanel } from './components/LeftPanels';
import { NodeInspector, Explain } from './components/NodeInspector';
import { SuggestPanel } from './components/SuggestPanel';
import { ProvenancePanel } from './components/ProvenancePanel';

export default function App() {
  const ws = useWorkspace();
  const [showSuggest, setShowSuggest] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const selected = ws.dataflow.nodes.find((n) => n.id === ws.selectedNodeId);

  return (
    <div className={`app ${showHistory ? 'with-history' : ''}`}>
      <header>
        <b className="brand">System X</b>
        <span className="muted small">urban visual analytics dataflows</span>
        <span className="spacer" />
        <span className="muted small">add node:</span>
        {NODE_TYPES.map((t) => (
          <button key={t} className="small type-btn" style={{ borderColor: TYPE_COLOR[t], color: TYPE_COLOR[t] }} onClick={() => ws.addManualNode(t)} title={selected ? `connects from ${selected.id}` : ''}>
            + {NODE_TYPE_LABEL[t]}
          </button>
        ))}
        <button onClick={() => setShowSuggest((s) => !s)} disabled={!ws.dataflow.nodes.length}>✦ Suggest next</button>
        <button onClick={() => ws.runAll()} disabled={!ws.dataflow.nodes.length}>▶ Run all</button>
        <button onClick={() => setShowHistory((s) => !s)}>{showHistory ? 'Hide' : 'Show'} history</button>
        <button className="link" onClick={ws.resetWorkspace}>reset</button>
      </header>

      <aside className="left">
        <TaskPanel
          task={ws.task}
          taskSchema={ws.taskSchema}
          schemaCheck={ws.schemaCheck}
          warnings={ws.warnings}
          dataflow={ws.dataflow}
          candidateSubtasks={ws.candidateSubtasks}
          busy={ws.busy}
          onSave={ws.saveTask}
          onApply={ws.applyCandidateSubtasks}
          onDismiss={() => ws.setCandidateSubtasks(null)}
          onDismissWarnings={() => ws.setWarnings([])}
        />
        <ChatPanel chat={ws.chat} busy={ws.busy.p1} onSend={ws.sendGoal} onProceed={ws.proceedAnyway} canProceed={!!ws.task.text} />
        <DatasetsPanel datasets={ws.datasets} busy={ws.busy.upload} onUpload={ws.uploadDataset} onAdd={(name) => ws.addManualNode('data_loading', name)} />
      </aside>

      <main className="canvas">
        <ReactFlowProvider>
          <FlowCanvas
            dataflow={ws.dataflow}
            results={ws.results}
            running={ws.running}
            busy={ws.busy}
            selectedNodeId={ws.selectedNodeId}
            proposedSubtasks={ws.candidateSubtasks}
            onSelect={ws.setSelectedNodeId}
            onConnect={ws.connect}
            onMove={ws.moveNode}
            onDeleteNodes={ws.removeNodes}
            onDeleteEdges={ws.removeEdges}
          />
        </ReactFlowProvider>
        {!ws.dataflow.nodes.length && !ws.candidateFlow && (
          <div className="empty-hint">
            <p>Start by describing a goal in the chat, or add a data-loading node (Datasets panel or the toolbar) and build the dataflow by hand.</p>
          </div>
        )}
        {ws.candidateFlow && (
          <ReactFlowProvider>
            <CandidateFlowPanel
              candidate={ws.candidateFlow}
              replacing={ws.dataflow.nodes.length > 0}
              busy={ws.busy.p1}
              onAccept={ws.acceptCandidateFlow}
              onDiscard={() => ws.setCandidateFlow(null)}
            />
          </ReactFlowProvider>
        )}
        {showSuggest && (
          <SuggestPanel
            candidates={ws.candidateNodes}
            busy={ws.busy.p4}
            onSuggest={ws.suggest}
            onPick={(c) => ws.addSuggestion(c).then(() => setShowSuggest(false))}
            onClose={() => {
              setShowSuggest(false);
              ws.setCandidateNodes(null);
            }}
          />
        )}
        {ws.errors.length > 0 && (
          <div className="toasts">
            {ws.errors.map((e, i) => (
              <div key={i} className="toast" onClick={() => ws.dismissError(i)}>
                {e} <span className="muted">✕</span>
              </div>
            ))}
          </div>
        )}
      </main>

      <aside className="right">
        {selected ? (
          <NodeInspector key={selected.id} ws={ws} node={selected} />
        ) : (
          <section className="panel inspector">
            <h3>Dataflow</h3>
            <p className="muted">Select a node to see its subtask, code, parameters and output.</p>
            <Explain ws={ws} nodeId={null} />
          </section>
        )}
      </aside>

      {showHistory && (
        <footer>
          <h3>Provenance</h3>
          <ProvenancePanel history={ws.history} busy={ws.busy.p12} onRestore={ws.restore} />
        </footer>
      )}
    </div>
  );
}
