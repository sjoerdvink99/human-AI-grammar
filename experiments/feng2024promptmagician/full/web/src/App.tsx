import { useCallback, useEffect, useMemo, useState } from "react";
import type { BrowserItem, EvaluationCriterion, GeneratedImage, GenerationSettings, Run } from "../../shared/types";
import { api, type RunSummary } from "./api";
import { filterByRanges } from "../../shared/tools/evaluate";
import { matchKeyword } from "../../shared/tools/matchKeyword";
import { localKeywords } from "../../shared/tools/localKeywords";
import type { Idf } from "../../shared/tools/tfidf";
import { PromptPanel } from "./components/PromptPanel";
import { RoundHistory } from "./components/RoundHistory";
import { ImageBrowser } from "./components/ImageBrowser";
import { EvaluationPanel } from "./components/EvaluationPanel";
import { ResultDetails } from "./components/ResultDetails";
import { PromptKeywords } from "./components/PromptKeywords";
import { GuidanceDistribution } from "./components/GuidanceDistribution";
import { ImageTooltip } from "./components/ImageTooltip";
import { FinalSelection } from "./components/FinalSelection";
import { RecommendedKeywords } from "./components/RecommendedKeywords";

export interface CriterionState extends EvaluationCriterion {
  range: [number, number] | null; // rating_range_1
}

export function App() {
  // prompt_1 / generation_settings_1 (instruction) — edited by [human modify]
  const [prompt, setPrompt] = useState("a cozy cabin in the mountains at night, digital painting");
  const [generationSettings, setGenerationSettings] = useState<GenerationSettings>({ guidanceMin: 4, guidanceMax: 14, count: 4 });
  const [runsList, setRunsList] = useState<RunSummary[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idf, setIdf] = useState<Idf>(new Map());

  // selections
  const [selectedIds, setSelectedIds] = useState<string[]>([]); // selected_images_1
  const [checkedKeywords, setCheckedKeywords] = useState<string[]>([]); // chosen_keywords_1 / context_keywords_1
  const [inspectedKeyword, setInspectedKeyword] = useState<string | null>(null); // inspected_keyword_1
  const [hover, setHover] = useState<{ item: BrowserItem; x: number; y: number } | null>(null); // inspected_image_1
  const [criteria, setCriteria] = useState<CriterionState[]>([]);
  const [finalImage, setFinalImage] = useState<GeneratedImage | null>(null); // final_image_1

  const refreshRuns = useCallback(() => api.runs().then(setRunsList).catch(() => {}), []);
  useEffect(() => {
    refreshRuns();
    api.idf().then((e) => setIdf(new Map(e)));
  }, [refreshRuns]);

  // Load the latest run on start
  useEffect(() => {
    if (!run && runsList.length)
      api.run(runsList[runsList.length - 1].id).then((r) => {
        loadRun(r);
        setPrompt(r.prompt);
        setGenerationSettings(r.generationSettings);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runsList.length]);

  // Poll while the pipeline is running (loading state for generative output)
  useEffect(() => {
    if (!run || run.status !== "running") return;
    const t = setInterval(async () => {
      const r = await api.run(run.id);
      setRun(r);
      if (r.status !== "running") refreshRuns();
    }, 1500);
    return () => clearInterval(t);
  }, [run?.id, run?.status, refreshRuns]);

  function loadRun(r: Run) {
    setRun(r);
    setSelectedIds([]);
    setCheckedKeywords([]);
    setInspectedKeyword(null);
    setCriteria([]);
  }

  async function generate() {
    setError(null);
    try {
      const r = await api.startRun(prompt, generationSettings);
      loadRun(r);
      refreshRuns();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function regenerate(imageId: string) {
    if (!run) return;
    try {
      setRun(await api.regenerate(run.id, imageId));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const items = run?.items ?? [];
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  // filtered_images_1 ([tool select] over every brushed rating_range)
  const filteredIds = useMemo(() => {
    if (!criteria.some((c) => c.range)) return null;
    return new Set(filterByRanges(items.map((i) => i.id), criteria));
  }, [criteria, items]);

  // matching_images_1 ([tool match] inspected keyword)
  const matchingIds = useMemo(
    () => (inspectedKeyword ? new Set(matchKeyword(inspectedKeyword, items)) : null),
    [inspectedKeyword, items],
  );

  const selectedItems = selectedIds.map((id) => itemById.get(id)).filter((x): x is BrowserItem => !!x);

  // local_keywords_1 + keyword_image_relationships_1 ([tool compose])
  const local = useMemo(() => localKeywords(selectedItems, idf), [selectedItems, idf]);

  function addKeywordsToPrompt(kws: string[]) {
    // [human modify] prompt_1 — appended keywords remain freely editable in the prompt field
    const existing = prompt.toLowerCase();
    const add = kws.filter((k) => !existing.includes(k.toLowerCase()));
    if (add.length) setPrompt((p) => [p.trim().replace(/,\s*$/, ""), ...add].filter(Boolean).join(", "));
  }

  const allGenerated = runsList.flatMap((r) => r.generatedImages.filter((g) => g.status === "done"));

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">text-to-image creation with retrieval, keyword recommendation &amp; visual exploration</span>
        {run && (
          <span className="round">
            Round {run.round}: <em>{run.prompt}</em>
          </span>
        )}
      </header>
      <aside className="left">
        <PromptPanel
          prompt={prompt}
          setPrompt={setPrompt}
          settings={generationSettings}
          setSettings={setGenerationSettings}
          onGenerate={generate}
          run={run}
          busy={run?.status === "running"}
          error={error ?? run?.error ?? null}
          onRegenerate={regenerate}
        />
        <EvaluationPanel
          run={run}
          items={items}
          criteria={criteria}
          setCriteria={setCriteria}
          filteredCount={filteredIds?.size ?? items.length}
        />
        <RoundHistory
          runs={runsList}
          currentId={run?.id}
          onOpen={(id) => api.run(id).then(loadRun)}
          onReuse={(r) => {
            setPrompt(r.prompt);
            setGenerationSettings(r.generationSettings);
          }}
        />
      </aside>
      <main>
        <ImageBrowser
          items={items}
          levels={run?.clusterLevels ?? []}
          filteredIds={filteredIds}
          selectedIds={selectedIds}
          matchingIds={matchingIds}
          inspectedKeyword={inspectedKeyword}
          onSelect={setSelectedIds}
          onHover={setHover}
          onKeywordClick={(k) => setInspectedKeyword((cur) => (cur === k ? null : k))}
          busy={run?.status === "running"}
          hasRun={!!run}
        />
        <RecommendedKeywords
          keywords={run?.recommendedKeywords ?? []}
          inspected={inspectedKeyword}
          matchCount={matchingIds?.size ?? 0}
          onInspect={(k) => setInspectedKeyword((cur) => (cur === k ? null : k))}
          onAdd={(k) => addKeywordsToPrompt([k])}
        />
      </main>
      <aside className="right">
        <ResultDetails
          items={selectedItems}
          contextKeywords={checkedKeywords}
          onRemove={(id) => setSelectedIds((s) => s.filter((x) => x !== id))}
          onClear={() => setSelectedIds([])}
          onChooseFinal={(item) => {
            const g = run?.generatedImages.find((x) => x.id === item.id);
            if (g) setFinalImage(g);
          }}
        />
        <PromptKeywords
          keywords={local.keywords}
          relationships={local.relationships}
          items={selectedItems}
          checked={checkedKeywords}
          setChecked={setCheckedKeywords}
          onAddToPrompt={() => addKeywordsToPrompt(checkedKeywords)}
        />
        <GuidanceDistribution
          items={selectedItems}
          settings={generationSettings}
          setSettings={setGenerationSettings}
        />
        <FinalSelection images={allGenerated} finalImage={finalImage} setFinalImage={setFinalImage} />
      </aside>
      {hover && <ImageTooltip item={hover.item} x={hover.x} y={hover.y} />}
    </div>
  );
}
