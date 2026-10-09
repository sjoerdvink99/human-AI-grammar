// Processes 2–5 around the thinking map:
// P2 Diverge Kansei words · P3 Translate a direction into features · P4 Suggest prompts and generate · P5 Import an external reference
import { useEffect, useMemo, useState } from "react";
import type { Feature, ImageItem, MapNode } from "../../../shared/types";
import type { Ctx } from "../App";
import { api, imgUrl } from "../api";
import ThinkingMapView from "../components/ThinkingMapView";

interface DivergeResult {
  focusWord: string;
  focusEmbedding: number[];
  related: { word: string; score: number }[];
  suggestions: { word: string; rationale: string }[];
}

export default function IdeateView({ ctx }: { ctx: Ctx }) {
  const { state, run, busy } = ctx;
  const nodes = state.map.nodes;
  const [kanseiWord, setKanseiWord] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null); // focus_word / end of kansei_path
  const [checked, setChecked] = useState<Set<string>>(new Set()); // chosen references / selected features / imported reference
  const [edits, setEdits] = useState<Record<string, Feature>>({}); // human modify of selected features
  const [diverge, setDiverge] = useState<DivergeResult | null>(null);
  const [prompt, setPrompt] = useState(state.prompts.at(-1)?.text ?? "");
  const [lastRound, setLastRound] = useState<ImageItem[]>([]);
  const [chosenImage, setChosenImage] = useState<string | null>(null);

  useEffect(() => {
    if (state.suggestedPrompt && !prompt) setPrompt(state.suggestedPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.suggestedPrompt]);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const pathOf = (id: string | null) => {
    const out: string[] = [];
    let n = id ? byId.get(id) : undefined;
    while (n) {
      if (n.type === "word") out.unshift(n.label);
      n = n.parentId ? byId.get(n.parentId) : undefined;
    }
    return out;
  };

  const toggle = (n: MapNode) => {
    if (n.type === "word") return setSelectedId(n.id);
    if (n.type === "group") return;
    const next = new Set(checked);
    if (next.has(n.id)) next.delete(n.id);
    else next.add(n.id);
    setChecked(next);
  };

  const imageNodes = (role: MapNode["role"]) => nodes.filter((n) => n.type === "image" && n.role === role);
  const featureNodesUnder = (role: MapNode["role"]) =>
    nodes.filter((n) => n.type === "feature" && n.parentId && byId.get(n.parentId)?.role === role);

  const recNodes = imageNodes("recommended");
  const upNodes = imageNodes("uploaded");
  const refFeatNodes = featureNodesUnder("recommended");
  const impFeatNodes = featureNodesUnder("uploaded");
  const checkedRefs = recNodes.filter((n) => checked.has(n.id));
  const checkedUploads = upNodes.filter((n) => checked.has(n.id));
  const selFeat = refFeatNodes.filter((n) => checked.has(n.id));
  const selImpFeat = impFeatNodes.filter((n) => checked.has(n.id));
  const featOf = (n: MapNode): Feature => edits[n.feature!.id] ?? n.feature!;

  // ---- P2
  const start = async () => {
    const r = await run("tool_2 adding the word to the map…", () => api<{ rootId: string }>("/api/map/start", { word: kanseiWord }));
    if (r) {
      setSelectedId(r.rootId);
      setKanseiWord("");
      doDiverge(r.rootId);
    }
  };
  const doDiverge = async (nodeId: string) => {
    const r = await run("model_2 + tool_1 + model_3 diverging the word…", () => api<DivergeResult>("/api/diverge", { nodeId }));
    if (r) setDiverge(r);
  };
  // ---- P3
  const recommend = () => selectedId && run("tool_1 matching reference cars…", () => api("/api/recommend", { nodeId: selectedId }));
  const extract = (ns: MapNode[]) =>
    run(`model_4 describing ${ns.length} image(s)…`, () => api("/api/extract-features", { nodeIds: ns.map((n) => n.id) }));
  const useFeatures = () => run("Saving candidate features", () => api("/api/candidate-features", { features: selFeat.map(featOf) }));
  // ---- P4
  const suggest = async () => {
    const r = await run("model_3 composing a prompt…", () => api<{ suggestedPrompt: string }>("/api/prompt/suggest", {}));
    if (r) setPrompt(r.suggestedPrompt);
  };
  const generate = async () => {
    const r = await run("model_5 generating 3 designs (this can take a minute)…", () =>
      api<{ images: ImageItem[]; failed: number }>("/api/generate", { prompt, n: 3 }),
    );
    if (r) {
      setLastRound(r.images);
      setChosenImage(null);
    }
  };
  const addChosen = () => {
    const parent = selectedId ?? nodes.find((n) => n.parentId === null && n.type === "word")?.id;
    return run("tool_2 adding design to the map…", () => api("/api/map/add-generated", { imageId: chosenImage, parentId: parent }));
  };
  // ---- P5
  const uploadFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("images", f));
    run("Uploading references…", () => api("/api/upload", fd));
  };
  const keepImported = () => run("Saving imported features", () => api("/api/imported-selection", { features: selImpFeat.map(featOf) }));

  const latestImages = lastRound.length
    ? lastRound
    : state.images.filter((i) => i.kind === "generated" && i.round === state.round);

  return (
    <div className="ideate">
      <div className="map-pane">
        <ThinkingMapView map={state.map} selectedId={selectedId} checked={checked} onSelect={(n) => n.type === "word" && setSelectedId(n.id)} onToggle={toggle} />
        <div className="legend">
          <span className="lg word">word</span>
          <span className="lg recommended">reference</span>
          <span className="lg generated">generated</span>
          <span className="lg uploaded">uploaded</span>
          <span className="lg feature">feature</span>
          <span className="muted">click a word to focus it · click images/features to choose them · drag to pan, scroll to zoom</span>
        </div>
      </div>

      <aside className="panel">
        {/* ------------------------------------------------ P2 */}
        <section>
          <h3>Diverge Kansei words</h3>
          <div className="row">
            <input
              list="kansei-words"
              placeholder="Start from a Kansei word, e.g. elegant"
              value={kanseiWord}
              onChange={(e) => setKanseiWord(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && kanseiWord.trim() && start()}
            />
            <datalist id="kansei-words">
              {state.network?.words.map((w) => <option key={w.word} value={w.word} />)}
            </datalist>
            <button className="primary" disabled={!kanseiWord.trim() || !!busy || !state.network} onClick={start}>
              Start
            </button>
          </div>
          {!state.network && <p className="warn">Build the semantic network in tab 1 first.</p>}
          {selected?.type === "word" && (
            <div className="focus">
              <div>
                Focus word: <b>{selected.label}</b>
              </div>
              <div className="muted">Path: {pathOf(selectedId).join(" → ")}</div>
              {selected.rationale && <div className="muted small">{selected.rationale}</div>}
              <div className="row">
                <button disabled={!!busy} onClick={() => doDiverge(selected.id)}>
                  Diverge into 5 directions
                </button>
                <button disabled={!!busy} onClick={recommend}>
                  Find reference cars for this path
                </button>
              </div>
            </div>
          )}
          {diverge && (
            <details className="small" open>
              <summary>
                Last divergence of “{diverge.focusWord}”
              </summary>
              <div className="muted">
                Related in network: {diverge.related.map((r) => `${r.word} (${r.score.toFixed(2)})`).join(", ")}
              </div>
              <ul className="suggestions">
                {diverge.suggestions.map((s) => (
                  <li key={s.word}>
                    <b>{s.word}</b> — {s.rationale}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        {/* ------------------------------------------------ P3 */}
        <section>
          <h3>Reference cars & features</h3>
          {recNodes.length === 0 ? (
            <p className="muted small">Focus a word and press “Find reference cars”.</p>
          ) : (
            <>
              <p className="muted small">Path used: {state.kanseiPath.join(" → ")}. Choose references in the map or here:</p>
              <div className="thumbs">
                {recNodes.map((n) => (
                  <figure key={n.id} className={checked.has(n.id) ? "on" : ""} onClick={() => toggle(n)}>
                    <img src={imgUrl(n.imageId!)} alt={n.label} />
                    <figcaption>{n.label}</figcaption>
                  </figure>
                ))}
              </div>
              <button disabled={!checkedRefs.length || !!busy} onClick={() => extract(checkedRefs)}>
                Describe {checkedRefs.length || ""} chosen reference(s)
              </button>
            </>
          )}
          {refFeatNodes.length > 0 && (
            <FeatureList nodes={refFeatNodes} checked={checked} toggle={toggle} featOf={featOf} setEdit={(f) => setEdits({ ...edits, [f.id]: f })} byId={byId} />
          )}
          {selFeat.length > 0 && (
            <button className="primary" disabled={!!busy} onClick={useFeatures}>
              Use {selFeat.length} feature(s) for generation
            </button>
          )}
        </section>

        {/* ------------------------------------------------ P4 */}
        <section>
          <h3>Prompt & generate</h3>
          <div className="small">
            Candidate features:{" "}
            {state.candidateFeatures.length + state.importedFeatureSelection.length === 0 ? (
              <span className="muted">none yet</span>
            ) : (
              <ul className="cands">
                {[...state.candidateFeatures, ...state.importedFeatureSelection].map((f) => (
                  <li key={f.id}>
                    <b>{f.component}</b>: {[f.shape, f.color, f.texture].filter(Boolean).join("; ")}
                    {state.importedFeatureSelection.includes(f) && <span className="tag">imported</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            disabled={!!busy || state.candidateFeatures.length + state.importedFeatureSelection.length === 0}
            onClick={suggest}
          >
            {state.suggestedPrompt ? "Suggest another prompt" : "Suggest prompt"}
          </button>
          <textarea rows={5} value={prompt} placeholder="Image prompt (editable)" onChange={(e) => setPrompt(e.target.value)} />
          <button className="primary" disabled={!prompt.trim() || !!busy} onClick={generate}>
            Generate 3 designs
          </button>
          {latestImages.length > 0 && (
            <>
              <p className="muted small">Round {latestImages[0].round}: choose one to add to the map.</p>
              <div className="thumbs big">
                {latestImages.map((i) => (
                  <figure key={i.id} className={chosenImage === i.id ? "on" : ""} onClick={() => setChosenImage(i.id)}>
                    <img src={imgUrl(i.id)} alt={i.name} />
                    <figcaption>{i.name}</figcaption>
                  </figure>
                ))}
              </div>
              <button disabled={!chosenImage || !!busy} onClick={addChosen}>
                Add chosen design to map{selected?.type === "word" ? ` under “${selected.label}”` : ""}
              </button>
            </>
          )}
        </section>

        {/* ------------------------------------------------ P5 */}
        <section>
          <h3>Import an external reference</h3>
          <input type="file" accept="image/png,image/jpeg" multiple onChange={(e) => uploadFiles(e.target.files)} disabled={!!busy} />
          {upNodes.length > 0 && (
            <>
              <div className="thumbs">
                {upNodes.map((n) => (
                  <figure key={n.id} className={checked.has(n.id) ? "on" : ""} onClick={() => toggle(n)}>
                    <img src={imgUrl(n.imageId!)} alt={n.label} />
                    <figcaption>{n.label}</figcaption>
                  </figure>
                ))}
              </div>
              <button disabled={checkedUploads.length !== 1 || !!busy} onClick={() => extract(checkedUploads)}>
                Describe the chosen upload
              </button>
            </>
          )}
          {impFeatNodes.length > 0 && (
            <>
              <FeatureList nodes={impFeatNodes} checked={checked} toggle={toggle} featOf={featOf} setEdit={(f) => setEdits({ ...edits, [f.id]: f })} byId={byId} />
              <button disabled={!!busy} onClick={keepImported}>
                Keep {selImpFeat.length} description(s) for later prompts
              </button>
            </>
          )}
        </section>
      </aside>
    </div>
  );
}

function FeatureList({
  nodes,
  checked,
  toggle,
  featOf,
  setEdit,
  byId,
}: {
  nodes: MapNode[];
  checked: Set<string>;
  toggle: (n: MapNode) => void;
  featOf: (n: MapNode) => Feature;
  setEdit: (f: Feature) => void;
  byId: Map<string, MapNode>;
}) {
  return (
    <div className="features">
      {nodes.map((n) => {
        const f = featOf(n);
        const on = checked.has(n.id);
        return (
          <div key={n.id} className={on ? "feature on" : "feature"}>
            <label>
              <input type="checkbox" checked={on} onChange={() => toggle(n)} /> <b>{f.component}</b>{" "}
              <span className="muted small">from {byId.get(n.parentId!)?.label}</span>
            </label>
            {on ? (
              <div className="feature-edit">
                {(["shape", "color", "texture"] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input value={f[k]} onChange={(e) => setEdit({ ...f, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
            ) : (
              <div className="muted small">{[f.shape, f.color, f.texture].filter(Boolean).join(" · ")}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
