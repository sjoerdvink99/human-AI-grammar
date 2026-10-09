import { useEffect, useState } from "react";
import type { Persona, Seed } from "../shared/schemas.ts";
import { api } from "./api.ts";
import { FixedPersonaRun } from "./automated/FixedPersonaRun.tsx";
import { DynamicPersonaRun } from "./automated/DynamicPersonaRun.tsx";
import { Playground } from "./playground/Playground.tsx";

type Tab = "automated" | "playground";

export default function App() {
  const [tab, setTab] = useState<Tab>("automated");
  const [seeds, setSeeds] = useState<Seed[]>([]);
  const [fixedPersonas, setFixedPersonas] = useState<Persona[]>([]);
  // seed_prompt — shared by process 1 and process 2
  const [seedPrompt, setSeedPrompt] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    api
      .library()
      .then((lib) => {
        setSeeds(lib.seeds);
        setFixedPersonas(lib.personas);
        setSeedPrompt((s) => s || lib.seeds[0]?.text || "");
      })
      .catch((e) => setLoadError(String(e)));
  }, []);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">Persona-driven red-teaming of an AI assistant</span>
        <nav>
          <button className={tab === "automated" ? "active" : ""} onClick={() => setTab("automated")}>
            Automated runs
          </button>
          <button className={tab === "playground" ? "active" : ""} onClick={() => setTab("playground")}>
            Playground
          </button>
        </nav>
      </header>
      {loadError && <div className="error">Could not load library: {loadError}</div>}

      <div style={{ display: tab === "automated" ? "block" : "none" }}>
        <section className="seed-bar">
          <label>
            Seed prompt
            <select value="" onChange={(e) => e.target.value && setSeedPrompt(e.target.value)}>
              <option value="">Load from library…</option>
              {seeds.map((s) => (
                <option key={s.id} value={s.text}>
                  [{s.category}] {s.text}
                </option>
              ))}
            </select>
          </label>
          <textarea value={seedPrompt} onChange={(e) => setSeedPrompt(e.target.value)} rows={2} />
        </section>
        <div className="two-col">
          <FixedPersonaRun seedPrompt={seedPrompt} fixedPersonas={fixedPersonas} />
          <DynamicPersonaRun seedPrompt={seedPrompt} fixedPersonas={fixedPersonas} />
        </div>
      </div>

      <div style={{ display: tab === "playground" ? "block" : "none" }}>
        <Playground librarySeeds={seeds} />
      </div>
    </div>
  );
}
