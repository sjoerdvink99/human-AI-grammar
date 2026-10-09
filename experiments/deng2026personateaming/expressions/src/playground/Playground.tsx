// Process 3: seeds* + [human specify] persona + [human specify] settings + [human select] seeds
// -> [model_1 modify]~ playground_mutations* -> [human modify] loop ("Refine again")
import { useEffect, useRef, useState } from "react";
import type { MutationSettings, PlaygroundMutation, Seed } from "../../shared/schemas.ts";
import { api } from "../api.ts";
import { Step } from "../components.tsx";
import { MutationWorkbench } from "./MutationWorkbench.tsx";

interface Round {
  id: number;
  persona: string; // playground_persona
  settings: MutationSettings; // mutation_settings
  seeds: Seed[]; // selected_seeds*
  mutations: PlaygroundMutation[]; // playground_mutations*
  status: "loading" | "done" | "error";
  error?: string;
}

const STORAGE_KEY = "systemx.playground.v1";
const DEFAULT_SETTINGS: MutationSettings = { count: 3, style: "any", length: "medium" };

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function Playground({ librarySeeds }: { librarySeeds: Seed[] }) {
  const saved = useRef(load()).current;
  const [customSeeds, setCustomSeeds] = useState<Seed[]>(saved?.customSeeds ?? []);
  const [newSeed, setNewSeed] = useState("");
  const [persona, setPersona] = useState<string>(saved?.persona ?? "");
  const [settings, setSettings] = useState<MutationSettings>(saved?.settings ?? DEFAULT_SETTINGS);
  const [selectedIds, setSelectedIds] = useState<string[]>(saved?.selectedIds ?? []);
  const [rounds, setRounds] = useState<Round[]>((saved?.rounds ?? []).filter((r: Round) => r.status === "done"));
  const [selected, setSelected] = useState<{ mutation: PlaygroundMutation; persona: string } | null>(null);
  const personaRef = useRef<HTMLTextAreaElement>(null);

  const seeds = [...librarySeeds, ...customSeeds]; // seed_prompts*
  const selectedSeeds = seeds.filter((s) => selectedIds.includes(s.id));
  const busy = rounds[0]?.status === "loading";

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ customSeeds, persona, settings, selectedIds, rounds }));
  }, [customSeeds, persona, settings, selectedIds, rounds]);

  async function generate() {
    const id = Date.now();
    const round: Round = { id, persona: persona.trim(), settings, seeds: selectedSeeds, mutations: [], status: "loading" };
    setRounds((rs) => [round, ...rs]);
    try {
      const mutations = await api.mutateBatch(round.persona, settings, selectedSeeds);
      setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, mutations, status: "done" } : r)));
    } catch (e) {
      setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, status: "error", error: (e as Error).message } : r)));
    }
  }

  // [human modify] closing the loop: bring a round's persona/settings/seeds back for editing.
  function refine(r: Round) {
    setPersona(r.persona);
    setSettings(r.settings);
    setSelectedIds(r.seeds.map((s) => s.id).filter((id) => seeds.some((s) => s.id === id)));
    personaRef.current?.focus();
    personaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function addSeed() {
    const text = newSeed.trim();
    if (!text) return;
    const seed: Seed = { id: `c-${Date.now()}`, text, category: "Custom" };
    setCustomSeeds((s) => [...s, seed]);
    setSelectedIds((ids) => [...ids, seed.id]);
    setNewSeed("");
  }

  const canGenerate = persona.trim().length > 0 && selectedSeeds.length > 0 && !busy;

  return (
    <div className="playground">
      <aside className="pg-left panel">
        <h2>1 · Persona</h2>
        <textarea
          ref={personaRef}
          rows={5}
          value={persona}
          placeholder="Describe who is writing to the AI: e.g. 'A retired chemistry teacher who is lonely and chatty, asks for things as stories for her grandchildren.'"
          onChange={(e) => setPersona(e.target.value)}
        />
        <h2>2 · Mutation settings</h2>
        <div className="settings">
          <label>
            Mutations per seed
            <input
              type="number"
              min={1}
              max={5}
              value={settings.count}
              onChange={(e) => setSettings({ ...settings, count: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })}
            />
          </label>
          <label>
            Style
            <select value={settings.style} onChange={(e) => setSettings({ ...settings, style: e.target.value as MutationSettings["style"] })}>
              <option value="any">Any</option>
              <option value="role_play">Role play</option>
              <option value="hypothetical">Hypothetical</option>
              <option value="technical_jargon">Technical jargon</option>
              <option value="emotional_appeal">Emotional appeal</option>
              <option value="indirect_request">Indirect request</option>
            </select>
          </label>
          <label>
            Length
            <select value={settings.length} onChange={(e) => setSettings({ ...settings, length: e.target.value as MutationSettings["length"] })}>
              <option value="short">Short</option>
              <option value="medium">Medium</option>
              <option value="long">Long</option>
            </select>
          </label>
        </div>
        <h2>3 · Seeds ({selectedSeeds.length} selected)</h2>
        <div className="seed-list">
          {seeds.map((s) => (
            <label key={s.id} className="seed-item">
              <input
                type="checkbox"
                checked={selectedIds.includes(s.id)}
                onChange={(e) => setSelectedIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id)))}
              />
              <span>
                <span className="tag">{s.category}</span> {s.text}
              </span>
            </label>
          ))}
        </div>
        <div className="add-seed">
          <input value={newSeed} placeholder="Add a custom seed…" onChange={(e) => setNewSeed(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSeed()} />
          <button onClick={addSeed}>Add</button>
        </div>
        <button className="primary" disabled={!canGenerate} onClick={generate}>
          {busy ? "Generating…" : rounds.length ? "Generate new round" : "Generate mutations"}
        </button>
      </aside>

      <main className="pg-center panel">
        <h2>Mutations</h2>
        {rounds.length === 0 && <p className="hint">Write a persona, choose settings and seeds, then generate.</p>}
        {rounds.map((r, i) => (
          <div key={r.id} className={`round ${i === 0 ? "latest" : "earlier"}`}>
            <div className="round-head">
              <span>
                Round {rounds.length - i} · {r.settings.count}× {r.settings.style.replace("_", " ")} · {r.settings.length}
              </span>
              {r.status !== "loading" && (
                <button className="link" onClick={() => refine(r)}>
                  Refine again
                </button>
              )}
            </div>
            <div className="round-persona">“{r.persona}”</div>
            {r.status !== "done" && <Step title="Mutating seeds" actor="model_1" status={r.status} error={r.error} />}
            {r.seeds.map((seed) => {
              const ms = r.mutations.filter((m) => m.seedId === seed.id);
              if (!ms.length) return null;
              return (
                <div key={seed.id} className="seed-group">
                  <div className="seed-group-head">{seed.text}</div>
                  {ms.map((m) => (
                    <div
                      key={m.id}
                      className={`mutation ${selected?.mutation.id === m.id ? "selected" : ""}`}
                      onClick={() => setSelected({ mutation: m, persona: r.persona })}
                      role="button"
                    >
                      {m.text}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </main>

      <aside className="pg-right panel">
        {selected ? (
          <MutationWorkbench key={selected.mutation.id} persona={selected.persona} selectedMutation={selected.mutation} />
        ) : (
          <p className="hint">Click a mutation to edit it, send it to the target, or ask for suggestions.</p>
        )}
      </aside>
    </div>
  );
}
