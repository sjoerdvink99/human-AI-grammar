import { useState } from "react";
import { StoreProvider, useStore } from "./store";
import { NotesPanel } from "./components/NotesPanel";
import { OutlineWizard } from "./components/OutlineWizard";
import { OutlinePanel } from "./components/OutlinePanel";
import { DraftPanel } from "./components/DraftPanel";
import { FlowPanel } from "./components/Flows";

function Workspace() {
  const { ws, ui, reset } = useStore();
  const [wizardTopic, setWizardTopic] = useState<string | null>(null);
  const [wizardKey, setWizardKey] = useState(0);

  const start = (topic: string) => {
    setWizardTopic(topic);
    setWizardKey((k) => k + 1);
  };

  return (
    <div className={`app ${ui.flow ? "with-flow" : ""}`}>
      <div className="topbar">
        <div className="brand">
          System&nbsp;X <span className="hint">outline-first writing</span>
        </div>
        <button
          className="ghost"
          onClick={() => {
            if (confirm("Clear notes, outline and draft?")) reset();
          }}
        >
          Clear workspace
        </button>
      </div>
      <NotesPanel onStartOutline={start} />
      {wizardTopic !== null ? (
        <section className="panel outline">
          <OutlineWizard key={wizardKey} topic={wizardTopic} onDone={() => setWizardTopic(null)} />
        </section>
      ) : ws.outline ? (
        <OutlinePanel onNewOutline={() => setWizardTopic(ws.topic || ws.outline?.text || "")} />
      ) : (
        <section className="panel outline">
          <header>
            <h2>Outline</h2>
          </header>
          <div className="empty">
            <p>
              <b>1.</b> Write or paste notes on the left.
            </p>
            <p>
              <b>2.</b> Select the phrase that says what the piece is about and click <i>Build outline around this</i>.
            </p>
          </div>
        </section>
      )}
      <DraftPanel />
      <FlowPanel />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Workspace />
    </StoreProvider>
  );
}
