import { useState } from "react";
import { ChainView } from "./views/ChainView";
import { AssistantView } from "./views/AssistantView";
import { PRESETS } from "./chain/presets";

const TABS: { id: string; label: string }[] = [
  { id: "review_chain", label: "Peer review" },
  { id: "flashcard_chain", label: "Travel flashcards" },
  { id: "metaphor_chain", label: "Metaphors (tutorial)" },
  { id: "vega_chain", label: "Vega-Lite debugger" },
  { id: "assistant", label: "Shorthand assistant" },
];

export default function App() {
  const [tab, setTab] = useState(() => localStorage.getItem("systemx:tab") || "review_chain");
  const select = (t: string) => { setTab(t); localStorage.setItem("systemx:tab", t); };
  const valid = tab === "assistant" || PRESETS.some((p) => p.id === tab) ? tab : "review_chain";
  return (
    <div className="app">
      <header className="top">
        <h1>System X <small>chains of prompted language-model steps</small></h1>
        <nav>
          {TABS.map((t) => <button key={t.id} className={valid === t.id ? "tab on" : "tab"} onClick={() => select(t.id)}>{t.label}</button>)}
        </nav>
      </header>
      <main>{valid === "assistant" ? <AssistantView /> : <ChainView key={valid} presetId={valid} />}</main>
    </div>
  );
}
