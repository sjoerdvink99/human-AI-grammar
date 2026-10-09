import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDatabase, getRun, startRun } from "./api";
import { DEFAULT_CONFIG, type GenerationConfig, type PromptRow, type RunState } from "./shared/types";
import { extractImageDetail, matchKeyword, summarizeSelection } from "./shared/tools";
import PromptPanel from "./components/PromptPanel";
import ImageMap, { type Highlight, type Viewport, FULL_VIEW } from "./components/ImageMap";
import CriteriaPanel from "./components/CriteriaPanel";
import SelectionPanel from "./components/SelectionPanel";
import ImageDetailView from "./components/ImageDetail";
import Favorites from "./components/Favorites";
import type { GeneratedImage } from "./shared/types";

export default function App() {
  // r1, r2, r3
  const [prompt, setPrompt] = useState("a lighthouse by the sea");
  const [config, setConfig] = useState<GenerationConfig>(DEFAULT_CONFIG);
  const [database, setDatabase] = useState<PromptRow[]>([]);
  // process 1 runs (earlier rounds are kept)
  const [runs, setRuns] = useState<RunState[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // r18 versions: highlight (r18_2 / r18_4) and viewport (r18_3)
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [viewport, setViewport] = useState<Viewport>(FULL_VIEW);
  // r19 selection, r24 picked keywords, r35 detail, r40 favourites
  const [selection, setSelection] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<GeneratedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    getDatabase().then(setDatabase).catch((e) => setError(String(e)));
  }, []);

  const current = runs.find((r) => r.id === currentId) ?? null;
  const result = current?.result ?? null;

  const resetViews = () => {
    setHighlight(null);
    setViewport(FULL_VIEW);
    setSelection([]);
    setDetailId(null);
  };

  // [human modify] closes the loop → (r1 + r2 + r3) → run process 1 again
  const generate = useCallback(async () => {
    setError(null);
    try {
      const { id } = await startRun(prompt, config, database);
      resetViews();
      setCurrentId(id);
      const poll = async () => {
        const s = await getRun(id);
        setRuns((rs) => (rs.some((r) => r.id === id) ? rs.map((r) => (r.id === id ? s : r)) : [...rs, s]));
        if (s.status !== "done" && s.status !== "error") pollRef.current = window.setTimeout(poll, 1000);
      };
      poll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [prompt, config, database]);

  useEffect(() => () => void (pollRef.current && clearTimeout(pollRef.current)), []);

  // [tool compose] r19* → r20 + r21* + r22 + r23
  const summary = useMemo(
    () => (result && selection.length ? summarizeSelection(selection, result.records, result.config.style, result.prompt) : null),
    [result, selection],
  );

  // process 5: [tool match] r33 → r34* → [tool modify] r18_4
  const onKeyword = (keyword: string) => {
    if (!result) return;
    setHighlight({ ids: matchKeyword(keyword, result.records), source: `keyword “${keyword}”` });
  };

  // process 6: [tool extract] r35 → r36
  const detail = useMemo(
    () =>
      result && detailId
        ? extractImageDetail(detailId, result.images, result.records, result.labelledTree, result.imageEmbeddings)
        : null,
    [result, detailId],
  );

  const keep = (id: string) => {
    const im = result?.images.find((i) => i.id === id);
    if (im && !favorites.some((f) => f.svg === im.svg)) setFavorites((f) => [...f, im]);
  };

  return (
    <div className="app">
      <header>
        <h1>Prompt Space Explorer</h1>
        <span className="sub">generate · map · explore · refine</span>
        {error && <span className="error">{error}</span>}
      </header>
      <main>
        <aside className="left">
          <PromptPanel
            prompt={prompt}
            setPrompt={setPrompt}
            config={config}
            setConfig={setConfig}
            database={database}
            setDatabase={setDatabase}
            picked={picked}
            setPicked={setPicked}
            onGenerate={generate}
            busy={!!current && current.status !== "done" && current.status !== "error"}
            runs={runs}
            currentId={currentId}
            onSelectRun={(id) => {
              resetViews();
              setCurrentId(id);
              const r = runs.find((x) => x.id === id)?.result;
              if (r) {
                setPrompt(r.prompt);
                setConfig(r.config);
              }
            }}
          />
        </aside>
        <section className="center">
          <ImageMap
            run={current}
            highlight={highlight}
            setHighlight={setHighlight}
            viewport={viewport}
            setViewport={setViewport}
            selection={selection}
            setSelection={setSelection}
            onOpen={setDetailId}
            onKeyword={onKeyword}
          />
        </section>
        <aside className="right">
          {result ? (
            <>
              <CriteriaPanel
                key={`crit-${result.round}`}
                result={result}
                setHighlight={setHighlight}
                highlight={highlight}
                onSelectHighlighted={() => highlight && setSelection(highlight.ids)}
              />
              <SelectionPanel
                key={`sel-${result.round}`}
                summary={summary}
                images={result.images}
                picked={picked}
                setPicked={setPicked}
                onClear={() => setSelection([])}
                onOpen={setDetailId}
              />
            </>
          ) : (
            <div className="panel muted">Generate images to start exploring the prompt space.</div>
          )}
        </aside>
      </main>
      <Favorites favorites={favorites} setFavorites={setFavorites} />
      {detail && (
        <ImageDetailView
          detail={detail}
          onClose={() => setDetailId(null)}
          onKeep={() => keep(detail.imageId)}
          kept={favorites.some((f) => f.svg === detail.svg)}
          onKeyword={onKeyword}
        />
      )}
    </div>
  );
}
