import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConceptKind, GalleryItem, GenerationSource, Suggestions } from "../shared/types.ts";
import { api, type AppConfig } from "./api.ts";
import { ArticlePanel, type Expansions, type SelectionKey, type Selections } from "./components/ArticlePanel.tsx";
import { CustomPanel } from "./components/CustomPanel.tsx";
import { Gallery } from "./components/Gallery.tsx";
import { StyleBrowser } from "./components/StyleBrowser.tsx";
import { composeSubjectPalette } from "./palette.ts";

const EMPTY_SEL: Selections = { keyword: [], tone: [], keywordIcon: [], toneIcon: [] };
const EMPTY_EXP: Expansions = { keyword: {}, tone: {} };

/** Small localStorage-backed state so a session survives reloads. */
function usePersisted<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : init;
    } catch {
      return init;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v]);
  return [v, setV] as const;
}

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [headline, setHeadline] = usePersisted("sx.headline", ""); // headline_1
  const [article, setArticle] = usePersisted("sx.article", ""); // article_1
  const [suggestions, setSuggestions] = usePersisted<Suggestions | null>("sx.suggestions", null); // keywords_1*, tones_1*
  const [expansions, setExpansions] = usePersisted<Expansions>("sx.expansions", EMPTY_EXP);
  const [selections, setSelections] = usePersisted<Selections>("sx.selections", EMPTY_SEL);
  const [analyzing, setAnalyzing] = useState(false);
  const [expanding, setExpanding] = useState<string | null>(null);
  const [gallery, setGallery] = useState<GalleryItem[]>([]); // gallery_1*
  const [tab, setTab] = useState<"styles" | "custom">("styles");
  const [toast, setToast] = useState<string | null>(null);

  const fail = (e: unknown) => setToast((e as Error).message);

  useEffect(() => {
    const load = () => api.config().then(setConfig).catch(fail);
    load();
    const t = setInterval(() => config?.kbStatus === "building" && load(), 10_000);
    return () => clearInterval(t);
  }, [config?.kbStatus]);

  const refreshGallery = useCallback(() => api.gallery().then((r) => setGallery(r.items)).catch(fail), []);
  useEffect(() => {
    refreshGallery();
  }, [refreshGallery]);
  // Process 18: poll while model_3 jobs are pending, so finished images appear as they complete.
  const hasPending = gallery.some((g) => g.status === "pending");
  useEffect(() => {
    if (!hasPending) return;
    const t = setInterval(refreshGallery, 2000);
    return () => clearInterval(t);
  }, [hasPending, refreshGallery]);

  async function generate(source: GenerationSource, subjects: string[], styles?: string[]) {
    try {
      const { items } = await api.generate({ source, subjects, styles });
      setGallery((g) => [...items, ...g]);
    } catch (e) {
      fail(e);
    }
  }

  // Process 1 (+ process 16 triggered by the same submission when a headline is present).
  async function analyze() {
    setAnalyzing(true);
    setSuggestions(null);
    setExpansions(EMPTY_EXP);
    setSelections(EMPTY_SEL);
    if (headline.trim()) generate("headline", [headline.trim()]);
    try {
      setSuggestions(await api.suggest(article));
    } catch (e) {
      fail(e);
    } finally {
      setAnalyzing(false);
    }
  }

  // Processes 2 & 3.
  async function expand(kind: ConceptKind, term: string) {
    setExpanding(`${kind}:${term}`);
    try {
      const { concepts } = await api.expand(kind, term);
      setExpansions((x) => ({ ...x, [kind]: { ...x[kind], [term]: concepts } }));
    } catch (e) {
      fail(e);
    } finally {
      setExpanding(null);
    }
  }
  function collapse(kind: ConceptKind, term: string) {
    const iconKey: SelectionKey = kind === "keyword" ? "keywordIcon" : "toneIcon";
    const concepts = expansions[kind][term] ?? [];
    setExpansions((x) => {
      const rest = { ...x[kind] };
      delete rest[term];
      return { ...x, [kind]: rest };
    });
    setSelections((s) => ({ ...s, [iconKey]: s[iconKey].filter((c) => !concepts.includes(c)) }));
  }

  const toggle = (key: SelectionKey, item: string) =>
    setSelections((s) => ({ ...s, [key]: s[key].includes(item) ? s[key].filter((x) => x !== item) : [...s[key], item] }));

  const subjectPalette = useMemo(() => composeSubjectPalette(selections), [selections]);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">news illustration explorer</span>
      </header>
      <main>
        <ArticlePanel
          headline={headline}
          article={article}
          setHeadline={setHeadline}
          setArticle={setArticle}
          onAnalyze={analyze}
          analyzing={analyzing}
          suggestions={suggestions}
          expansions={expansions}
          expanding={expanding}
          onExpand={expand}
          onCollapse={collapse}
          selections={selections}
          toggle={toggle}
          onGenerate={(source, subjects) => generate(source, subjects)}
          nStyles={config?.defaultGenerationStyles.length ?? 3}
        />
        <section className="panel explore-panel">
          <div className="tabs">
            <button className={tab === "styles" ? "on" : ""} onClick={() => setTab("styles")}>
              Style browser
            </button>
            <button className={tab === "custom" ? "on" : ""} onClick={() => setTab("custom")}>
              Custom
            </button>
          </div>
          {tab === "styles" ? (
            <StyleBrowser
              subjectPalette={subjectPalette}
              defaultExplorerStyles={config?.defaultExplorerStyles ?? []}
              kbStatus={config?.kbStatus ?? "building"}
              onGenerate={generate}
            />
          ) : (
            <CustomPanel defaultGenerationStyles={config?.defaultGenerationStyles ?? []} onGenerate={generate} />
          )}
        </section>
        <Gallery
          items={gallery}
          onRemove={(ids) => api.remove(ids).then((r) => setGallery(r.items)).catch(fail)}
          onRetry={(id) => api.retry(id).then(refreshGallery).catch(fail)}
        />
      </main>
      {toast && (
        <div className="toast" onClick={() => setToast(null)}>
          {toast} <span className="muted">(click to dismiss)</span>
        </div>
      )}
    </div>
  );
}
