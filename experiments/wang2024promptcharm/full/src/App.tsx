import { useEffect, useMemo, useState } from "react";
import type { MaskDab, VersionRecord } from "../shared/types";
import { appendPhrases, removePhrase, replacePhrase } from "../shared/prompt";
import { api } from "./lib/api";
import { explanationSource, runGenerationPipeline } from "./lib/pipeline";
import { selectAttentionMap } from "./lib/tool3";
import { tool4RelatedTokens } from "./lib/tool4";
import { PromptPanel } from "./components/PromptPanel";
import { ReplacePanel, type ReplaceState } from "./components/ReplacePanel";
import { StyleExplorer } from "./components/StyleExplorer";
import { ImageStage } from "./components/ImageStage";
import { SaliencyView } from "./components/SaliencyView";
import { AttentionPanel } from "./components/AttentionPanel";
import { InpaintPanel } from "./components/InpaintPanel";
import { VersionHistory } from "./components/VersionHistory";
import { CompareView } from "./components/CompareView";

export default function App() {
  // ---- shared representations
  const [initialPrompt, setInitialPrompt] = useState(""); // initial_prompt_1
  const [prompt, setPrompt] = useState(""); // prompt_1 (prompt_2 while edited)
  const [popularModifiers, setPopularModifiers] = useState<string[]>([]); // popular_modifiers_1
  const [versions, setVersions] = useState<VersionRecord[]>([]); // version_records_1
  const [currentId, setCurrentId] = useState<string | null>(null); // which record is image_1

  // ---- process-local state
  const [optimizing, setOptimizing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPhrase, setSelectedPhrase] = useState<string | null>(null);
  const [replace, setReplace] = useState<ReplaceState | null>(null);
  const [styleQuery, setStyleQuery] = useState<string[]>([]); // style_query_modifiers_1
  const [mode, setMode] = useState<"explain" | "inpaint">("explain");
  const [hoveredToken, setHoveredToken] = useState<number | null>(null); // hovered_token_1
  const [attnTokens, setAttnTokens] = useState<number[]>([]); // selected_attention_tokens_1
  const [factors, setFactors] = useState<Record<number, number>>({}); // attention_factors_1
  const [mask, setMask] = useState<MaskDab[]>([]); // inpainting_mask_1
  const [inpaintingPrompt, setInpaintingPrompt] = useState(""); // inpainting_prompt_1
  const [brushSize, setBrushSize] = useState(48);
  const [compareSel, setCompareSel] = useState<string[]>([]); // selected_versions_1
  const [showCompare, setShowCompare] = useState(false);

  useEffect(() => {
    api.modifiers().then((r) => setPopularModifiers(r.popularModifiers), (e) => setError(e.message));
    api.versions().then((r) => {
      setVersions(r.versions);
      const last = r.versions[r.versions.length - 1];
      if (last) {
        setCurrentId(last.id);
        setPrompt(last.prompt);
        setInitialPrompt(last.initialPrompt ?? "");
      }
    });
  }, []);

  // default comparison selection: the two most recent versions
  useEffect(() => {
    setCompareSel(versions.slice(-2).map((v) => v.id));
  }, [versions.length]);

  const current = versions.find((v) => v.id === currentId) ?? null;
  const explained = explanationSource(versions, current); // supplies attention_maps / token_saliency
  const tokens = explained?.tokens ?? [];

  // ---- process 6: tool_1 extract -> tool_4 match
  const selectedAttentionMap = useMemo(
    () => (explained?.attentionMaps && hoveredToken !== null ? selectAttentionMap(explained.attentionMaps, hoveredToken) : null),
    [explained, hoveredToken],
  );
  const relatedTokens = useMemo(
    () => (explained?.attentionMaps && hoveredToken !== null ? tool4RelatedTokens(explained.attentionMaps, hoveredToken) : []),
    [explained, hoveredToken],
  );

  const run = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const adopt = (rec: VersionRecord) => {
    // tool_1 compose / expand: the new record becomes image_1 for the next round
    setVersions((vs) => [...vs, rec]);
    setCurrentId(rec.id);
    setHoveredToken(null);
    setAttnTokens([]);
    setFactors({});
  };

  // ---- process 1: model_1 modify~
  const onOptimize = async () => {
    setError(null);
    setOptimizing(true);
    try {
      setPrompt((await api.optimize(initialPrompt)).prompt);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOptimizing(false);
    }
  };

  // ---- process 1 (first image) and process 5 (regeneration after editing)
  const onGenerate = () =>
    run("model_2 is generating the image…", async () => {
      const rec = await runGenerationPipeline({
        prompt: prompt.trim(),
        kind: current ? "regenerate" : "generate",
        parentId: current?.id ?? null,
        initialPrompt: initialPrompt || undefined,
        onStage: setBusy,
      });
      adopt(rec);
    });

  // ---- process 3: human select -> model_2 translate -> tool_1 match
  const onReplace = async (modifier: string) => {
    setReplace({ selectedModifier: modifier, loading: true });
    try {
      const r = await api.replaceSuggestions(modifier);
      setReplace({ selectedModifier: modifier, loading: false, similar: r.similar, dissimilar: r.dissimilar });
    } catch (e) {
      setReplace({ selectedModifier: modifier, loading: false, error: (e as Error).message });
    }
  };
  // human select (replacement_modifier) -> tool_1 modify
  const onChooseReplacement = (m: string) => {
    if (!replace) return;
    setPrompt((p) => replacePhrase(p, replace.selectedModifier, m));
    setSelectedPhrase(m);
    setReplace(null);
  };

  // ---- process 7: model_2 generate~ with attention factors
  const onApplyAttention = () =>
    run("model_2 is regenerating with adjusted attention…", async () => {
      if (!explained) return;
      const f: Record<number, number> = {};
      for (const i of attnTokens) f[i] = factors[i] ?? 1;
      const rec = await runGenerationPipeline({
        prompt: explained.prompt,
        kind: "attention",
        parentId: current?.id ?? null,
        initialPrompt: initialPrompt || undefined,
        attentionFactors: f,
        onStage: setBusy,
      });
      adopt(rec);
    });

  // ---- process 8: model_3 modify~ -> tool_1 expand
  const onInpaint = () =>
    run("model_3 is inpainting the masked region…", async () => {
      if (!current) return;
      const { svg } = await api.inpaint(current.svg, mask, inpaintingPrompt);
      const rec = await api.recordVersion({
        parentId: current.id,
        kind: "inpaint",
        prompt: current.prompt,
        initialPrompt: current.initialPrompt,
        tokens: current.tokens,
        svg,
        crossAttention: null,
        attentionMaps: null,
        tokenSaliency: null,
        inpaintingPrompt: inpaintingPrompt.trim() || undefined,
        inpaintingMask: mask,
      });
      adopt(rec);
      setMask([]);
      setInpaintingPrompt("");
    });

  const toggleAttnToken = (i: number) => {
    if (mode !== "explain") return;
    setAttnTokens((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
  };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">iterative text-to-image creation · prompt optimization · style exploration · attention explanations · inpainting · versions</span>
      </header>
      {error && (
        <div className="error banner" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}
      <main>
        <div className="col left">
          <PromptPanel
            initialPrompt={initialPrompt}
            setInitialPrompt={setInitialPrompt}
            prompt={prompt}
            setPrompt={setPrompt}
            optimizing={optimizing}
            onOptimize={onOptimize}
            generating={!!busy}
            onGenerate={onGenerate}
            hasImage={!!current}
            promptChangedSinceImage={!!current && current.prompt !== prompt.trim()}
            selectedPhrase={selectedPhrase}
            onSelectPhrase={setSelectedPhrase}
            onReplace={onReplace}
            onExplore={(p) => setStyleQuery((q) => (q.includes(p.toLowerCase()) ? q : [...q, p.toLowerCase()]))}
            onDelete={(p) => {
              setPrompt((x) => removePhrase(x, p));
              if (selectedPhrase === p) setSelectedPhrase(null);
            }}
          />
          {replace && <ReplacePanel state={replace} onChoose={onChooseReplacement} onClose={() => setReplace(null)} />}
        </div>

        <div className="col center">
          <section className="panel">
            <div className="row between">
              <div className="tabs">
                <button className={mode === "explain" ? "on" : ""} onClick={() => setMode("explain")}>Explain & adjust</button>
                <button className={mode === "inpaint" ? "on" : ""} onClick={() => setMode("inpaint")} disabled={!current}>Inpaint</button>
              </div>
              {current && <span className="muted">version #{current.index}</span>}
            </div>
            <ImageStage
              svg={current?.svg ?? null}
              mode={mode}
              overlayMap={selectedAttentionMap}
              mask={mask}
              onMaskChange={setMask}
              brushSize={brushSize}
              busy={busy}
            />
            {mode === "explain" && explained && (
              <>
                <div className="label">
                  Token attention — hover a token to see where it attends, click to select it for adjustment
                  {explained.id !== current?.id && <span className="hint"> (explanations from version #{explained.index}, before inpainting)</span>}
                </div>
                <SaliencyView
                  tokens={tokens}
                  saliency={explained.tokenSaliency}
                  hovered={hoveredToken}
                  related={relatedTokens}
                  selected={attnTokens}
                  onHover={setHoveredToken}
                  onToggle={toggleAttnToken}
                />
                {hoveredToken !== null && (
                  <div className="muted small-text">
                    “{tokens[hoveredToken]}” · {((explained.tokenSaliency?.[hoveredToken] ?? 0) * 100).toFixed(1)}% of attention
                    {relatedTokens.length > 0 && <> · similar contribution: {relatedTokens.map((i) => tokens[i]).join(", ")}</>}
                  </div>
                )}
                <AttentionPanel
                  tokens={tokens}
                  selected={attnTokens}
                  factors={factors}
                  setFactor={(i, f) => setFactors((x) => ({ ...x, [i]: f }))}
                  onRemove={(i) => setAttnTokens((s) => s.filter((x) => x !== i))}
                  onApply={onApplyAttention}
                  busy={!!busy}
                  promptDiffers={explained.prompt !== prompt.trim()}
                />
              </>
            )}
            {mode === "inpaint" && current && (
              <InpaintPanel
                brushSize={brushSize}
                setBrushSize={setBrushSize}
                maskSize={mask.length}
                onClear={() => setMask([])}
                inpaintingPrompt={inpaintingPrompt}
                setInpaintingPrompt={setInpaintingPrompt}
                onInpaint={onInpaint}
                busy={!!busy}
              />
            )}
          </section>
        </div>

        <div className="col right">
          <StyleExplorer
            popularModifiers={popularModifiers}
            styleQuery={styleQuery}
            setStyleQuery={setStyleQuery}
            onAppend={(mods) => setPrompt((p) => appendPhrases(p, mods))}
          />
        </div>
      </main>

      <VersionHistory
        versions={versions}
        currentId={currentId}
        selected={compareSel}
        onToggle={(id) => setCompareSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))}
        onCompare={() => setShowCompare(true)}
        onClear={async () => {
          if (!confirm("Delete all recorded versions?")) return;
          await api.clearVersions();
          setVersions([]);
          setCurrentId(null);
        }}
      />
      {showCompare && <CompareView versions={versions} selected={compareSel} onClose={() => setShowCompare(false)} />}
    </div>
  );
}
