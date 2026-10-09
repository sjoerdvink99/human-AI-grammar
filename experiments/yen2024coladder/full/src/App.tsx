import { useMemo } from 'react';
import { useStore } from './store.ts';
import { PromptTree } from './components/PromptTree.tsx';
import { CodeEditor, type CodeDecoSpec } from './components/CodeEditor.tsx';
import { Recommendations } from './components/Recommendations.tsx';
import { OutputPanel } from './components/OutputPanel.tsx';
import { HistoryPanel } from './components/HistoryPanel.tsx';
import { hasCode, programText } from './tool1/program.ts';

export default function App() {
  const task = useStore((s) => s.task);
  const tree = useStore((s) => s.tree);
  const code = useStore((s) => s.code);
  const busy = useStore((s) => s.busy);
  const error = useStore((s) => s.error);
  const activeId = useStore((s) => s.activeBlockId);
  const highlight = useStore((s) => s.highlight);
  const matching = useStore((s) => s.matching);
  const runStatus = useStore((s) => s.runStatus);
  const generationPrompt = useStore((s) => s.generationPrompt);
  const pendingChanges = useStore((s) => Object.values(s.tree.blocks).some((b) => b.flag) || s.deletedPrompts.length > 0);
  const st = useStore.getState();

  const program = useMemo(() => programText(tree, code), [tree, code]);
  const generated = hasCode(code);
  const spec: CodeDecoSpec = useMemo(
    () => ({ active: activeId ? program.ranges[activeId] ?? null : null, scored: highlight?.codeLines ?? [] }),
    [activeId, program, highlight],
  );
  const anyText = Object.values(tree.blocks).some((b) => b.text.trim());

  return (
    <div className="app">
      <header>
        <div className="brand">System&nbsp;X</div>
        <label className="task">
          <span>Task</span>
          <input
            value={task}
            placeholder="What do you want to program? Then break it into prompt blocks below."
            onChange={(e) => st.setTask(e.target.value)}
          />
        </label>
        <button
          className={`primary ${pendingChanges && generated ? 'attention' : ''}`}
          disabled={!!busy || !anyText}
          onClick={() => (generated ? st.updateCode() : st.generate())}
          title="Ctrl/Cmd+Enter in a block"
        >
          {busy ?? (generated ? (pendingChanges ? 'Update code ●' : 'Update code') : 'Generate code')}
        </button>
        <button disabled={!generated || !!runStatus} onClick={() => st.runProgram()}>
          {runStatus ? 'Running…' : '▶ Run'}
        </button>
        <button className="ghost-btn" onClick={() => { if (confirm('Start a new project? This clears the prompt tree, code and history.')) st.resetProject(); }}>
          New
        </button>
      </header>

      {error && (
        <div className="error-bar">
          {error}
          <button className="link" onClick={st.dismissError}>dismiss</button>
        </div>
      )}

      <main>
        <section className="pane left">
          <div className="pane-title">
            Prompt tree
            <span className="muted small">select a phrase to highlight related prompts &amp; code</span>
          </div>
          {task && <div className="task-echo">Task: {task}</div>}
          <PromptTree />
          <Recommendations />
        </section>

        <section className="pane center">
          <div className="pane-title">
            Code
            {busy && <span className="shimmer small">{busy}</span>}
            <span className="spacer" />
            {(highlight || matching) && (
              <span className="hl-status">
                {matching ? `Finding what relates to “${matching}”…` : `Related to “${highlight!.phrase}”: ${highlight!.codeLines.length} code lines`}
                <button className="link" onClick={st.clearHighlight}>clear</button>
              </span>
            )}
          </div>
          {!generated && !busy && (
            <div className="empty-hint">
              Write prompt blocks on the left (use <b>+↳</b> for sub-steps), then press <b>Generate code</b>.
              Each block gets its own code segment, marked <code># @block n</code>. You can edit code directly; add a
              <code># @block new: …</code> line to create a new prompt block from code.
            </div>
          )}
          <CodeEditor value={generated ? program.text : ''} onChange={st.editProgram} spec={spec} readOnly={!!busy || !generated} />
          {generationPrompt && (
            <details className="gen-prompt">
              <summary>Serialized prompt tree sent to the model</summary>
              <pre>{generationPrompt}</pre>
            </details>
          )}
        </section>

        <section className="pane right">
          <div className="pane-title">Output</div>
          <OutputPanel />
        </section>
      </main>
      <HistoryPanel />
    </div>
  );
}
