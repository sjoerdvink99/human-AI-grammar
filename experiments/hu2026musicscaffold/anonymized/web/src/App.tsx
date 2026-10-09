import { useEffect, useRef, useState } from "react";
import type { LibraryPreset, Phrases, ReferenceStyle, Rendering, Round, SoundSpec, Suggestion } from "../../shared/types.ts";
import { api } from "./api.ts";
import { SpecEditor } from "./SpecEditor.tsx";
import { PatchView } from "./PatchView.tsx";
import { ReferencePanel, type ReferenceState } from "./ReferencePanel.tsx";
import { StepTracker, type Step } from "./StepTracker.tsx";
import { History } from "./History.tsx";
import { Media } from "./Media.tsx";

const STORAGE_KEY = "patchwright.rounds.v1";

const EXAMPLES = [
  "A warm, slowly evolving pad for an ambient intro, a bit dreamy",
  "Punchy, gritty bass for a techno track",
  "A short bright pluck for a fast arpeggio, with some echo",
  "Spooky wind whoosh for a game menu",
];

type ProcessId = 1 | 2 | 3;

const STEP_LABELS: Record<ProcessId, string[]> = {
  1: ["model_1 expand — request → spec + phrases", "model_2 match — pick preset", "model_1 generate — plan edits", "tool_1 modify — apply edits", "tool_2 translate — render audio + spectrogram"],
  2: ["model_1 generate — rewrite phrases", "model_2 match — pick preset", "model_1 generate — plan edits", "tool_1 modify — apply edits", "tool_2 translate — render audio + spectrogram"],
  3: ["model_1 generate — rewrite phrases with feedback", "model_2 match — pick preset", "model_1 generate — plan edits with feedback", "tool_1 modify — apply edits", "tool_2 translate — render audio + spectrogram"],
};

export default function App() {
  const [library, setLibrary] = useState<LibraryPreset[]>([]);
  const [request, setRequest] = useState(""); // r1
  const [rounds, setRounds] = useState<Round[]>([]); // every completed round (versions of r3..r9)
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [draftSpec, setDraftSpec] = useState<SoundSpec | null>(null); // r3_2 while the human edits it
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<ReferenceState>({ style: "faithful", status: "idle" });
  const [compareId, setCompareId] = useState<number | null>(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const live = useRef<Partial<Round>>({});
  const [, force] = useState(0);

  const current = rounds.find((r) => r.id === currentId) ?? null;
  const preset = current ? library.find((p) => p.id === current.presetId) : undefined;

  // Load library and restore persisted rounds (media is re-rendered deterministically).
  useEffect(() => {
    api.library().then(setLibrary).catch((e) => setError(String(e)));
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as { rounds: Round[]; currentId: number; request: string };
        Promise.all(parsed.rounds.map(async (r) => ({ ...r, rendering: await api.render(r.patch) }))).then((rs) => {
          setRounds(rs);
          setCurrentId(parsed.currentId);
          setRequest(parsed.request ?? "");
          const cur = rs.find((r) => r.id === parsed.currentId);
          if (cur) setDraftSpec(cur.spec);
        });
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
  }, []);

  useEffect(() => {
    if (rounds.length) localStorage.setItem(STORAGE_KEY, JSON.stringify({ rounds, currentId, request }));
  }, [rounds, currentId, request]);

  function setStep(i: number, patch: Partial<Step>) {
    setSteps((s) => s.map((st, j) => (j === i ? { ...st, ...patch } : st)));
  }

  async function runStep<T>(i: number, fn: () => Promise<T>, detail?: (t: T) => string): Promise<T> {
    setStep(i, { status: "running" });
    const t0 = performance.now();
    try {
      const out = await fn();
      setStep(i, { status: "done", ms: performance.now() - t0, detail: detail?.(out) });
      return out;
    } catch (e) {
      setStep(i, { status: "error", detail: (e as Error).message });
      throw e;
    }
  }

  /**
   * Runs one process. The first step differs per process; the remaining four steps are shared:
   * model_2 match → model_1 generate (edits) → tool_1 modify → tool_2 translate.
   */
  async function runProcess(process: ProcessId, spec: SoundSpec | null, suggestions: Suggestion[] = []) {
    setBusy(true);
    setError(null);
    setSteps(STEP_LABELS[process].map((label) => ({ label, status: "pending" })));
    live.current = {};
    try {
      let phrases: Phrases;
      if (process === 1) {
        const out = await runStep(0, () => api.expand(request), (o) => `${o.spec.category}, ${o.phrases.length} phrases`);
        spec = out.spec;
        phrases = out.phrases;
      } else {
        spec = await api.validateSpec(spec!);
        const prev = current?.phrases ?? [];
        phrases = (await runStep(0, () => api.describe(spec!, prev, suggestions), (o) => `${o.phrases.length} phrases`)).phrases;
      }
      live.current = { spec, phrases };
      force((x) => x + 1);
      const m = await runStep(1, () => api.match(spec!, phrases), (o) => o.presetId);
      live.current = { ...live.current, presetId: m.presetId, matchReason: m.reason };
      force((x) => x + 1);
      const { edits } = await runStep(2, () => api.planEdits(spec!, phrases, m.patch, suggestions), (o) => `${o.edits.length} edits`);
      const applied = await runStep(3, () => api.apply(m.patch, edits, spec!.name), (o) => `${o.applied.length} applied, ${o.rejected.length} rejected`);
      const rendering = await runStep(4, () => api.render(applied.patch), (o) => `${o.duration.toFixed(1)} s`);
      const round: Round = {
        id: (rounds.at(-1)?.id ?? 0) + 1,
        process,
        spec: spec!,
        phrases,
        presetId: m.presetId,
        matchReason: m.reason,
        edits: applied.applied,
        rejected: applied.rejected,
        patch: applied.patch,
        rendering,
        createdAt: new Date().toISOString(),
      };
      setRounds((rs) => [...rs, round]);
      setCurrentId(round.id);
      setDraftSpec(round.spec);
      setReference((r) => ({ style: r.style, status: "idle" })); // r10–r13 do not carry past the loop
      live.current = {};
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Process 3, first half: human specify (r10) → model_3 generate (r11) → tool_3 evaluate (r12) → tool_4 compose (r13*)
  async function generateReference(style: ReferenceStyle) {
    if (!current) return;
    setReference({ style, status: "generating" });
    setError(null);
    try {
      const ref = await api.reference(current.spec, style, current.patch);
      setReference({ style, status: "evaluating", rendering: ref });
      const cmp = await api.compare(current.spec, current.rendering.hash, ref.hash, current.patch);
      setReference({ style, status: "ready", rendering: ref, evaluation: cmp.evaluation, suggestions: cmp.suggestions, accepted: {} });
    } catch (e) {
      setReference({ style, status: "idle" });
      setError((e as Error).message);
    }
  }

  // Process 3, human modify: toggling a suggestion edits the draft spec (r3 → r3_2).
  function toggleSuggestion(s: Suggestion, on: boolean) {
    setReference((r) => ({ ...r, accepted: { ...r.accepted, [s.field]: on } }));
    setDraftSpec((d) => (d ? { ...d, [s.field]: on ? s.suggested : s.current } : d));
  }

  function restore(r: Round) {
    setCurrentId(r.id);
    setDraftSpec(r.spec);
    setReference((x) => ({ style: x.style, status: "idle" }));
  }

  const specDirty = !!(current && draftSpec && JSON.stringify(current.spec) !== JSON.stringify(draftSpec));
  const acceptedSuggestions = (reference.suggestions ?? []).filter((s) => reference.accepted?.[s.field]);
  const compareRound = rounds.find((r) => r.id === compareId && r.id !== currentId);
  const shownSpec = draftSpec ?? (live.current.spec as SoundSpec | undefined) ?? null;

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">◐</span> Patchwright
          <span className="sub">describe a sound → get a synth patch</span>
        </div>
        <button className="ghost" onClick={() => setShowLibrary((s) => !s)}>
          Preset library ({library.length})
        </button>
      </header>

      {showLibrary && (
        <div className="library">
          {library.map((p) => (
            <div key={p.id} className={`lib-item ${p.id === current?.presetId ? "active" : ""}`}>
              <b>{p.name}</b>
              <span>{p.description}</span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}

      <main>
        {/* Left column: r1 and r3 */}
        <section className="col left">
          <div className="card">
            <h2>1 · Describe your sound</h2>
            <textarea
              value={request}
              placeholder="e.g. a warm, slowly evolving pad for an ambient intro"
              onChange={(e) => setRequest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && request.trim() && !busy) runProcess(1, null);
              }}
              rows={4}
            />
            <div className="examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="chip" onClick={() => setRequest(ex)}>
                  {ex}
                </button>
              ))}
            </div>
            <button className="primary" disabled={busy || !request.trim()} onClick={() => runProcess(1, null)}>
              {busy ? "Working…" : rounds.length ? "Start over from description" : "Design sound"}
            </button>
          </div>

          {shownSpec && (
            <div className="card">
              <h2>2 · Sound spec</h2>
              <SpecEditor spec={shownSpec} base={current?.spec} disabled={busy || !current} onChange={setDraftSpec} />
              <div className="row">
                <button className="primary" disabled={busy || !specDirty} onClick={() => runProcess(2, draftSpec)}>
                  Regenerate from spec
                </button>
                <button className="ghost" disabled={busy || !specDirty} onClick={() => current && setDraftSpec(current.spec)}>
                  Reset
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Centre column: r4*, r5, r6, r7, r8, r9 */}
        <section className="col center">
          {steps.length > 0 && <StepTracker steps={steps} />}
          {busy && live.current.phrases && (
            <div className="card pending">
              <h3>Description (in progress)</h3>
              <Phrases phrases={live.current.phrases} />
              {live.current.presetId && <p className="muted">Starting from preset “{live.current.presetId}”…</p>}
            </div>
          )}
          {current ? (
            <>
              <div className="card">
                <div className="title-row">
                  <h2>
                    {current.spec.name} <span className="badge">v{current.id}</span>
                  </h2>
                  <span className="muted">
                    {current.spec.category} · {current.spec.note} · {current.spec.duration}s
                  </span>
                </div>
                <Phrases phrases={current.phrases} />
                <Media rendering={current.rendering} label="Your sound" />
                {compareRound && (
                  <div className="compare">
                    <Media rendering={compareRound.rendering} label={`v${compareRound.id} — ${compareRound.spec.name}`} />
                    <button className="ghost small" onClick={() => setCompareId(null)}>
                      Close comparison
                    </button>
                  </div>
                )}
              </div>
              <div className="card">
                <h2>Patch</h2>
                <p className="muted">
                  Started from <b>{preset?.name ?? current.presetId}</b> — {current.matchReason}
                </p>
                <PatchView patch={current.patch} base={preset?.text} edits={current.edits} rejected={current.rejected} />
              </div>
            </>
          ) : (
            !busy && (
              <div className="empty">
                <p>Describe a sound on the left. The assistant will write a spec, pick the closest preset from the library, edit it, and render it.</p>
              </div>
            )
          )}
          {rounds.length > 0 && (
            <History rounds={rounds} currentId={currentId} compareId={compareId} onRestore={restore} onCompare={setCompareId} disabled={busy} />
          )}
        </section>

        {/* Right column: r10, r11, r12, r13* */}
        <section className="col right">
          {current && (
            <ReferencePanel
              state={reference}
              disabled={busy}
              onGenerate={generateReference}
              onToggle={toggleSuggestion}
              onRegenerate={() => draftSpec && runProcess(3, draftSpec, reference.suggestions ?? [])}
              canRegenerate={acceptedSuggestions.length > 0 || specDirty}
            />
          )}
        </section>
      </main>
    </div>
  );
}

function Phrases({ phrases }: { phrases: Phrases }) {
  return (
    <ul className="phrases">
      {phrases.map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  );
}

export type { Rendering };
