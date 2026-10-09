import { useState } from "react";
import { BriefFlow } from "./flows/BriefFlow";
import { RemixFlow } from "./flows/RemixFlow";
import { ProfileFlow } from "./flows/ProfileFlow";

const MODES = [
  { key: "brief", label: "Brief → Image", hint: "processes 1–4" },
  { key: "remix", label: "Remix an image", hint: "process 5" },
  { key: "profile", label: "Profile ideas", hint: "processes 6–7" },
] as const;
type Mode = (typeof MODES)[number]["key"];

export function App() {
  const [mode, setMode] = useState<Mode>("brief");
  return (
    <div className="app">
      <header className="top">
        <div className="brand">System X <span>visual concept studio</span></div>
        <nav>
          {MODES.map((m) => (
            <button key={m.key} className={mode === m.key ? "tab on" : "tab"} onClick={() => setMode(m.key)}>
              {m.label} <small>{m.hint}</small>
            </button>
          ))}
        </nav>
      </header>
      <main>
        {/* flows stay mounted so switching tabs keeps their state */}
        <div hidden={mode !== "brief"}><BriefFlow /></div>
        <div hidden={mode !== "remix"}><RemixFlow /></div>
        <div hidden={mode !== "profile"}><ProfileFlow /></div>
      </main>
    </div>
  );
}
