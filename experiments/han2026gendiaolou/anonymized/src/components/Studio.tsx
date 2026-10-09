// Process 3 (with process 4 and 5 embedded):
// (r1 + r10 + r11) -> [human select] r12 -> [human specify] r13 -> [model_1 match] r14* -> [model_1 expand]~ r15
//   -> [model_1 modify]~ r16 -> [human select] r17 -> [tool_2 compose] r18 -> [model_2 modify]~ r19*
//   -> [human modify] back to the r13 state ("Revise request", earlier rounds kept)
// Process 4: r16 -> [human modify] r16_2 -> [model_1 modify]~ r16
// Process 5: r19* -> [human select] r20
import { useMemo, useState } from "react";
import { BLANK_SVG, EDIT_MODES, type EditMode, type Focus, type Illustration, type Project, type RenderRequest, type StudioRound } from "../../shared/types";
import { post, uid } from "../api";
import type { UpdateProject } from "../App";
import { Spinner, SvgImage } from "./SvgImage";

type Step = "match" | "expand" | "refine" | "realign" | "compose" | "render";
const STEP_LABEL: Record<Step, string> = {
  match: "Matching story passages",
  expand: "Expanding into a detailed prompt",
  refine: "Refining for consistency",
  realign: "Re-aligning your edit",
  compose: "Composing render request",
  render: "Drawing variants (this can take a minute)",
};
const MODE_HELP: Record<EditMode, string> = {
  subtle: "keep composition, change only what's asked",
  moderate: "keep layout recognisable, redraw freely",
  reimagine: "recompose the scene",
};

export function Studio({
  project,
  update,
  sceneId,
  setSceneId,
}: {
  project: Project;
  update: UpdateProject;
  sceneId: string | null;
  setSceneId: (id: string) => void;
}) {
  const { storyGraph, illustrations, artDirection, story } = project;
  const scene = storyGraph.nodes.find((n) => n.id === sceneId) ?? null;

  // Draft inputs for a new round.
  const [focusNames, setFocusNames] = useState<string[]>([]); // r12 (selected from r10's cast)
  const [editRequest, setEditRequest] = useState(""); // r13
  const [lockedBaseId, setLockedBaseId] = useState<string | null | undefined>(undefined); // r11 kept across a loop
  const [activeRoundId, setActiveRoundId] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState<string | null>(null); // r16_2 while being edited
  const [editMode, setEditMode] = useState<EditMode>("moderate"); // r17
  const [variantCount, setVariantCount] = useState(3);
  const [pickedVariantId, setPickedVariantId] = useState<string | null>(null); // r20 before commit
  const [running, setRunning] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sceneRounds = useMemo(() => project.rounds.filter((r) => r.sceneId === scene?.id), [project.rounds, scene?.id]);

  const round = project.rounds.find((r) => r.id === activeRoundId) ?? null;
  const baseId = round ? round.baseIllustrationId : lockedBaseId !== undefined ? lockedBaseId : scene?.illustrationId ?? null;
  const baseIllustration = illustrations.find((i) => i.id === baseId) ?? null; // r11
  const baseSvg = baseIllustration?.svg ?? BLANK_SVG;
  const focus: Focus = round
    ? round.focus
    : { characters: artDirection.characters.filter((c) => focusNames.includes(c.name)) };
  const latestPrompt = round?.refinedPromptVersions.at(-1) ?? "";
  const promptValue = promptDraft ?? latestPrompt;
  const promptEdited = promptDraft !== null && promptDraft.trim() !== latestPrompt.trim();

  const patchRound = (id: string, patch: Partial<StudioRound>) =>
    update((p) => ({ ...p, rounds: p.rounds.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));

  async function step<T>(name: Step, fn: () => Promise<T>): Promise<T> {
    setRunning(name);
    try {
      return await fn();
    } finally {
      setRunning(null);
    }
  }

  // Human steps done → model_1 match → expand → modify, chained.
  const draftPrompt = async () => {
    if (!scene) return;
    setError(null);
    const id = uid("round");
    const newRound: StudioRound = {
      id,
      sceneId: scene.id,
      createdAt: new Date().toISOString(),
      baseIllustrationId: baseId,
      focus,
      editRequest,
      matchedPassages: [],
      expandedPrompt: "",
      refinedPromptVersions: [],
      editMode: null,
      renderRequest: null,
      variants: [],
      chosenVariantId: null,
    };
    update((p) => ({ ...p, rounds: [...p.rounds, newRound] }));
    setActiveRoundId(id);
    setPromptDraft(null);
    setPickedVariantId(null);
    try {
      const common = { story, artDirection, baseSvg, focus };
      const { matchedPassages } = await step("match", () =>
        post<{ matchedPassages: string[] }>("/api/p3/match", { ...common, editRequest }),
      );
      patchRound(id, { matchedPassages });
      const { expandedPrompt } = await step("expand", () =>
        post<{ expandedPrompt: string }>("/api/p3/expand", { ...common, editRequest, matchedPassages }),
      );
      patchRound(id, { expandedPrompt });
      const { refinedPrompt } = await step("refine", () =>
        post<{ refinedPrompt: string }>("/api/p3/refine", { story, artDirection, baseSvg, focus, expandedPrompt }),
      );
      patchRound(id, { refinedPromptVersions: [refinedPrompt] });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Process 4: human edit (r16_2) → model_1 modify → new r16 version.
  const realign = async () => {
    if (!round || promptDraft === null) return;
    setError(null);
    try {
      const { refinedPrompt } = await step("realign", () =>
        post<{ refinedPrompt: string }>("/api/p4/realign", { editedPrompt: promptDraft, focus: round.focus, artDirection }),
      );
      patchRound(round.id, { refinedPromptVersions: [...round.refinedPromptVersions, refinedPrompt] });
      setPromptDraft(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // r17 selected → tool_2 compose → model_2 modify.
  const render = async () => {
    if (!round || !latestPrompt) return;
    setError(null);
    setPickedVariantId(null);
    try {
      const req = await step("compose", () =>
        post<RenderRequest>("/api/p3/compose", { refinedPrompt: latestPrompt, focus: round.focus, artDirection, baseSvg, editMode, variantCount }),
      );
      const { baseSvg: _omit, ...renderRequest } = req;
      patchRound(round.id, { editMode, renderRequest });
      const { variants } = await step("render", () => post<{ variants: string[] }>("/api/p3/render", req));
      const items: Illustration[] = variants.map((svg) => ({
        id: uid("ill"),
        svg,
        sceneId: scene?.id ?? null,
        createdAt: new Date().toISOString(),
        prompt: req.prompt,
      }));
      patchRound(round.id, { variants: items });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Process 5 commit: the chosen variant (r20) becomes the scene's illustration.
  const useVariant = () => {
    if (!round || !scene || !pickedVariantId) return;
    const chosen = round.variants.find((v) => v.id === pickedVariantId);
    if (!chosen) return;
    update((p) => ({
      ...p,
      illustrations: p.illustrations.some((i) => i.id === chosen.id) ? p.illustrations : [...p.illustrations, chosen],
      storyGraph: { ...p.storyGraph, nodes: p.storyGraph.nodes.map((n) => (n.id === scene.id ? { ...n, illustrationId: chosen.id } : n)) },
      rounds: p.rounds.map((r) => (r.id === round.id ? { ...r, chosenVariantId: chosen.id } : r)),
    }));
  };

  // Loop: [human modify] back to the r13 state with r11/r12 carried forward.
  const reviseRequest = () => {
    if (!round) return;
    setLockedBaseId(round.baseIllustrationId);
    setFocusNames(round.focus.characters.map((c) => c.name));
    setEditRequest(round.editRequest);
    setActiveRoundId(null);
    setPromptDraft(null);
    setPickedVariantId(null);
  };

  const newRoundFromScene = () => {
    setLockedBaseId(undefined);
    setActiveRoundId(null);
    setEditRequest("");
    setPromptDraft(null);
    setPickedVariantId(null);
  };

  if (!scene) {
    return (
      <div className="panel">
        <h2>Illustration studio</h2>
        <p className="muted">Choose a scene to illustrate:</p>
        <div className="gallery">
          {storyGraph.nodes.map((n) => (
            <figure key={n.id} onClick={() => setSceneId(n.id)}>
              <SvgImage svg={illustrations.find((i) => i.id === n.illustrationId)?.svg} alt={n.title} />
              <figcaption>{n.title}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    );
  }

  const busy = running !== null;

  return (
    <div className="studio">
      <div className="panel">
        <div className="panel-head">
          <h2>Studio</h2>
          <select value={scene.id} onChange={(e) => { setSceneId(e.target.value); newRoundFromScene(); setActiveRoundId(null); }}>
            {storyGraph.nodes.map((n) => (
              <option key={n.id} value={n.id}>{n.title}</option>
            ))}
          </select>
          {round && (
            <button className="ghost small" disabled={busy} onClick={newRoundFromScene}>New request</button>
          )}
        </div>

        <div className="studio-grid">
          <div className="base">
            <div className="label">Current illustration</div>
            <SvgImage svg={baseSvg} alt="current illustration" className="large" />
          </div>

          <div className="inputs">
            <div className="label">1 · Focus characters</div>
            <div className="chips">
              {artDirection.characters.length === 0 && <span className="muted small">Add characters under Art direction.</span>}
              {artDirection.characters.map((c) => {
                const on = focus.characters.some((x) => x.name === c.name);
                return (
                  <button key={c.name} className={`chip ${on ? "on" : ""}`} disabled={!!round} title={c.appearance}
                    onClick={() => setFocusNames((f) => (on ? f.filter((x) => x !== c.name) : [...f, c.name]))}>
                    {c.name}
                  </button>
                );
              })}
            </div>
            <div className="label">2 · What should change?</div>
            {round ? (
              <p className="request">“{round.editRequest}”</p>
            ) : (
              <textarea rows={3} value={editRequest} placeholder="e.g. Ember should be holding the glowing lantern in her mouth"
                onChange={(e) => setEditRequest(e.target.value)} />
            )}
            {!round && (
              <button className="primary" disabled={busy || !editRequest.trim()} onClick={draftPrompt}>Draft prompt</button>
            )}
            {round && (
              <ol className="pipeline">
                {(["match", "expand", "refine"] as Step[]).map((s) => {
                  const done = s === "match" ? round.matchedPassages.length > 0 || !!round.expandedPrompt : s === "expand" ? !!round.expandedPrompt : round.refinedPromptVersions.length > 0;
                  return (
                    <li key={s} className={running === s ? "running" : done ? "done" : ""}>
                      {running === s ? <Spinner label={STEP_LABEL[s]} /> : STEP_LABEL[s]}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        {round && (
          <div className="round-body">
            {(round.matchedPassages.length > 0 || round.expandedPrompt) && (
              <details open={!round.refinedPromptVersions.length}>
                <summary>Matched passages ({round.matchedPassages.length}) and expanded prompt</summary>
                <ul className="passages">
                  {round.matchedPassages.map((p, i) => <li key={i}>{p}</li>)}
                  {!round.matchedPassages.length && <li className="muted">No verbatim passages matched.</li>}
                </ul>
                {round.expandedPrompt && <p className="expanded">{round.expandedPrompt}</p>}
              </details>
            )}

            {round.refinedPromptVersions.length > 0 && (
              <>
                <div className="label">3 · Illustration prompt <span className="muted small">(edit it, then re-align)</span></div>
                <textarea rows={4} value={promptValue} onChange={(e) => setPromptDraft(e.target.value)} disabled={busy} />
                <div className="row">
                  <button disabled={busy || !promptEdited} onClick={realign}>Re-align my edit</button>
                  {promptEdited && <button className="ghost small" onClick={() => setPromptDraft(null)}>Discard edit</button>}
                  {round.refinedPromptVersions.length > 1 && (
                    <details className="versions">
                      <summary>{round.refinedPromptVersions.length} versions</summary>
                      {round.refinedPromptVersions.map((v, i) => (
                        <div key={i} className="version">
                          <span className="muted small">v{i + 1}</span> {v}
                          {i < round.refinedPromptVersions.length - 1 && (
                            <button className="ghost small" onClick={() => setPromptDraft(v)}>edit from this</button>
                          )}
                        </div>
                      ))}
                    </details>
                  )}
                </div>

                <div className="label">4 · Edit mode</div>
                <div className="row wrap">
                  <div className="segmented">
                    {EDIT_MODES.map((m) => (
                      <button key={m} className={editMode === m ? "on" : ""} onClick={() => setEditMode(m)} title={MODE_HELP[m]}>
                        {m}
                      </button>
                    ))}
                  </div>
                  <span className="muted small">{MODE_HELP[editMode]}</span>
                  <label className="small">
                    variants
                    <select value={variantCount} onChange={(e) => setVariantCount(+e.target.value)}>
                      {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
                    </select>
                  </label>
                  <button className="primary" disabled={busy || promptEdited} onClick={render}
                    title={promptEdited ? "Re-align or discard your prompt edit first" : ""}>
                    {round.variants.length ? "Render again" : "Render variants"}
                  </button>
                </div>
                {(running === "compose" || running === "render") && <Spinner label={STEP_LABEL[running]} />}
                {round.renderRequest && (
                  <details>
                    <summary>Render request</summary>
                    <pre>{JSON.stringify(round.renderRequest, null, 2)}</pre>
                  </details>
                )}
              </>
            )}

            {round.variants.length > 0 && (
              <>
                <div className="label">5 · Pick a variant</div>
                <div className="variants">
                  {round.variants.map((v) => (
                    <figure key={v.id}
                      className={`${pickedVariantId === v.id ? "picked" : ""} ${round.chosenVariantId === v.id ? "chosen" : ""}`}
                      onClick={() => setPickedVariantId(v.id)}>
                      <SvgImage svg={v.svg} alt="variant" />
                      {round.chosenVariantId === v.id && <figcaption>in use</figcaption>}
                    </figure>
                  ))}
                </div>
                <div className="row">
                  <button className="primary" disabled={!pickedVariantId || pickedVariantId === round.chosenVariantId} onClick={useVariant}>
                    Use for “{scene.title}”
                  </button>
                  <button disabled={busy} onClick={reviseRequest}>Revise request</button>
                </div>
              </>
            )}
          </div>
        )}
        {error && <div className="error">{error}</div>}
      </div>

      {sceneRounds.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h2>Rounds for this scene</h2>
          </div>
          <div className="rounds">
            {sceneRounds.slice().reverse().map((r) => (
              <div key={r.id} className={`round ${r.id === activeRoundId ? "active" : ""}`}
                onClick={() => { if (!busy) { setActiveRoundId(r.id); setPromptDraft(null); setPickedVariantId(null); } }}>
                <div className="small">“{r.editRequest}”</div>
                <div className="thumbs">
                  {r.variants.map((v) => (
                    <SvgImage key={v.id} svg={v.svg} alt="variant" className={v.id === r.chosenVariantId ? "chosen" : ""} />
                  ))}
                  {!r.variants.length && <span className="muted small">no variants</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
