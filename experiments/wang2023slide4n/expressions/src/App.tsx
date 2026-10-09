import { useEffect, useMemo, useRef, useState } from "react";
import type { Cell, CellSelection, DeckEntry, Notebook, Slide, SlideSettings } from "./types";
import { parseIpynb } from "./pipeline/notebook";
import { extractCellFeatures, matchCellRelevance } from "./pipeline/process1";
import { runProcess2 } from "./pipeline/process2";
import { slideFromTemplate } from "./pipeline/templates";
import { changedCellIds, syncSlideWithNotebook } from "./pipeline/process5";
import { uid } from "./pipeline/util";
import { serverModel } from "./api";
import { NotebookOverview } from "./components/NotebookOverview";
import { NotebookView } from "./components/NotebookView";
import { DEFAULT_SETTINGS, SlideSettingsForm } from "./components/SlideSettingsForm";
import { TemplateGallery } from "./components/TemplateGallery";
import { SlideCanvas } from "./components/SlideCanvas";
import { PipelineProgress, TraceView, type StepStatus } from "./components/PipelinePanel";

const STORE = "system-x-state-v1";
interface Persisted { notebooks: Notebook[]; deck: DeckEntry[]; selection: string[]; settings: SlideSettings }

function load(): Persisted | null {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { return null; }
}

export default function App() {
  const saved = useRef(load()).current;
  // notebook_1, notebook_2, ... (all versions kept)
  const [notebooks, setNotebooks] = useState<Notebook[]>(saved?.notebooks ?? []);
  const notebook = notebooks.at(-1) ?? null;
  const [selection, setSelection] = useState<Set<string>>(new Set(saved?.selection ?? []));
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [settings, setSettings] = useState<SlideSettings>(saved?.settings ?? DEFAULT_SETTINGS);
  const [deck, setDeck] = useState<DeckEntry[]>(saved?.deck ?? []);
  const [activeId, setActiveId] = useState<string | null>(saved?.deck?.[0]?.id ?? null);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [status, setStatus] = useState<StepStatus>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [focusCell, setFocusCell] = useState<string | null>(null);
  const [panel, setPanel] = useState<"generate" | "template">("generate");

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ notebooks: notebooks.slice(-5), deck, selection: [...selection], settings })); }
    catch { /* quota exceeded: keep working in memory */ }
  }, [notebooks, deck, selection, settings]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); } }, [toast]);

  // ---- Process 1: [tool extract] -> cell_features, [tool match] -> cell_relevance ----
  const features = useMemo(() => (notebook ? extractCellFeatures(notebook) : []), [notebook]);
  const relevance = useMemo(() => matchCellRelevance(features), [features]);

  const loadNotebook = (json: unknown, name: string) => {
    try {
      const nb = parseIpynb(json, name);
      setNotebooks([nb]); setSelection(new Set()); setDeck([]); setActiveId(null); setError(null);
    } catch (e) { setError((e as Error).message); }
  };
  const onFile = async (f: File) => loadNotebook(JSON.parse(await f.text()), f.name);
  const loadSample = async () => loadNotebook(await (await fetch("/sample.ipynb")).json(), "churn_analysis.ipynb");

  // ---- Process 1: [human select] -> cell_selection ----
  const toggle = (cellId: string, extend: boolean) => {
    if (!notebook) return;
    setSelection((prev) => {
      const next = new Set(prev);
      if (extend && lastClicked) {
        const ids = notebook.cells.map((c) => c.id);
        const [a, b] = [ids.indexOf(lastClicked), ids.indexOf(cellId)].sort((x, y) => x - y);
        ids.slice(a, b + 1).forEach((id) => next.add(id));
      } else if (next.has(cellId)) next.delete(cellId);
      else next.add(cellId);
      return next;
    });
    setLastClicked(cellId);
  };
  const cellSelection: CellSelection = { cellIds: notebook ? notebook.cells.map((c) => c.id).filter((id) => selection.has(id)) : [] };

  const active = deck.find((d) => d.id === activeId) ?? null;
  const shownIndex = active ? (viewVersion ?? active.versions.length - 1) : 0;
  const shownSlide = active?.versions[Math.min(shownIndex, active.versions.length - 1)]?.slide ?? null;
  const isLatest = active ? shownIndex >= active.versions.length - 1 : true;

  const pushVersion = (entryId: string, slide: Slide, note: string) => {
    setDeck((d) => d.map((e) => (e.id === entryId ? { ...e, versions: [...e.versions, { slide, note, at: Date.now() }].slice(-60) } : e)));
    setViewVersion(null);
  };

  // ---- Process 2: [human specify] slide_settings + cell_selection -> ... -> slide_1 + title_candidates ----
  const generate = async (sel: CellSelection, intoEntry?: string) => {
    if (!notebook || sel.cellIds.length === 0) return;
    setBusy(true); setError(null); setStatus({});
    try {
      const r = await runProcess2(notebook, relevance, sel, settings, serverModel, (s, st) => setStatus((p) => ({ ...p, [s]: st })));
      if (intoEntry) {
        setDeck((d) => d.map((e) => e.id === intoEntry
          ? { ...e, titleCandidates: r.titleCandidates, trace: r.trace, settings, cellSelection: sel, versions: [...e.versions, { slide: r.slide, note: "regenerated", at: Date.now() }] }
          : e));
        setViewVersion(null);
      } else {
        const entry: DeckEntry = { id: uid(), versions: [{ slide: r.slide, note: "generated", at: Date.now() }], titleCandidates: r.titleCandidates, cellSelection: sel, settings, trace: r.trace };
        setDeck((d) => [...d, entry]); setActiveId(entry.id); setViewVersion(null);
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  // ---- Process 3: [human select] title_choice -> [human modify] slide_2 ----
  const chooseTitle = (text: string) => {
    if (!active || !shownSlide) return;
    const has = shownSlide.elements.some((e) => e.kind === "title");
    const slide: Slide = has
      ? { ...shownSlide, elements: shownSlide.elements.map((e) => (e.kind === "title" ? { ...e, text } : e)) }
      : { ...shownSlide, elements: [{ id: uid(), kind: "title", text, x: 5, y: 4, w: 90, h: 13, sourceCellIds: [] }, ...shownSlide.elements] };
    pushVersion(active.id, slide, `title: ${text}`);
  };
  const currentTitle = shownSlide?.elements.find((e) => e.kind === "title");

  // ---- Process 4: [human select] template_choice -> [tool translate] manual_slide_1 ----
  const fromTemplate = (templateId: string) => {
    const slide = slideFromTemplate(templateId, settings.theme);
    const entry: DeckEntry = { id: uid(), versions: [{ slide, note: `from template ${templateId}`, at: Date.now() }] };
    setDeck((d) => [...d, entry]); setActiveId(entry.id); setViewVersion(null);
  };

  // ---- Process 5: [human modify] notebook_2 -> [tool modify] slide_3 ----
  const commitNotebook = (cells: Cell[]) => {
    if (!notebook) return;
    const next: Notebook = { ...notebook, version: notebook.version + 1, cells };
    const changed = changedCellIds(notebook, next);
    let updated = 0, stale = 0, slides = 0;
    const newDeck = deck.map((entry) => {
      const latest = entry.versions.at(-1)!.slide;
      if (!latest.sourceCellIds.some((id) => changed.includes(id))) return entry;
      const sel = entry.cellSelection ?? { cellIds: latest.sourceCellIds };
      const { slide, report } = syncSlideWithNotebook(notebook, next, latest, sel);
      if (report.updated + report.staleBullets === 0) return entry;
      updated += report.updated; stale += report.staleBullets; slides++;
      return { ...entry, versions: [...entry.versions, { slide, note: `synced with notebook v${next.version}`, at: Date.now() }] };
    });
    setNotebooks((n) => [...n, next]);
    setDeck(newDeck); setViewVersion(null);
    setToast(`Notebook v${next.version}: ${changed.length} cell(s) changed → ${slides} slide(s) updated (${updated} element(s) refreshed, ${stale} bullet(s) flagged outdated).`);
  };

  const showCells = (ids: string[]) => { setSelection(new Set(ids)); setFocusCell(ids[0]); };

  return (
    <div className="app">
      <header>
        <h1>System X <small>notebook → slides</small></h1>
        <label className="btn">Open .ipynb<input type="file" accept=".ipynb,application/json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></label>
        <button onClick={loadSample}>Load sample notebook</button>
        <span style={{ flex: 1 }} />
        {error && <span className="error" onClick={() => setError(null)}>⚠ {error}</span>}
      </header>

      {!notebook ? (
        <div className="empty">
          <h2>Turn notebook cells into presentation slides</h2>
          <p>Open a Jupyter notebook (.ipynb) or load the sample. Select cells in the overview, set how the slide should look, and generate. You can also start from a blank template.</p>
          <button className="primary" onClick={loadSample}>Load sample notebook</button>
        </div>
      ) : (
        <main>
          <aside className="col-overview">
            <h3>Notebook overview</h3>
            <p className="muted small">Click to select cells, shift-click for a range. Hover to see dependencies.</p>
            <NotebookOverview notebook={notebook} features={features} relevance={relevance} selected={selection} onToggle={toggle} />
            <div className="sel-bar">
              <b>{cellSelection.cellIds.length}</b> selected
              <button className="tiny" onClick={() => setSelection(new Set())}>clear</button>
            </div>
          </aside>

          <section className="col-notebook">
            <NotebookView notebook={notebook} selected={selection} onToggle={toggle} onCommit={commitNotebook} focusCell={focusCell} />
          </section>

          <section className="col-slides">
            <div className="deck">
              {deck.map((d, i) => (
                <button key={d.id} className={`thumb ${d.id === activeId ? "on" : ""}`} onClick={() => { setActiveId(d.id); setViewVersion(null); }}>
                  <div className="thumb-inner"><SlideCanvas slide={d.versions.at(-1)!.slide} editable={false} /></div>
                  <span>{i + 1}{d.versions.at(-1)!.slide.origin === "manual" ? " · manual" : ""}</span>
                </button>
              ))}
              {deck.length === 0 && <span className="muted small">No slides yet.</span>}
            </div>

            <div className="tabs">
              <button className={panel === "generate" ? "on" : ""} onClick={() => setPanel("generate")}>Generate from cells</button>
              <button className={panel === "template" ? "on" : ""} onClick={() => setPanel("template")}>New from template</button>
            </div>
            {panel === "generate" ? (
              <div className="gen">
                <SlideSettingsForm value={settings} onChange={setSettings} />
                <div className="gen-actions">
                  <button className="primary" disabled={busy || cellSelection.cellIds.length === 0} onClick={() => generate(cellSelection)}>
                    {busy ? "Generating…" : `Generate slide from ${cellSelection.cellIds.length} cell(s)`}
                  </button>
                  {active?.cellSelection && (
                    <button disabled={busy} onClick={() => generate(active.cellSelection!, active.id)} title="Run generation again with this slide's cell selection, keeping earlier versions">
                      Regenerate this slide
                    </button>
                  )}
                </div>
                {(busy || Object.keys(status).length > 0) && <PipelineProgress status={status} />}
              </div>
            ) : (
              <TemplateGallery onChoose={fromTemplate} />
            )}

            {active && shownSlide && (
              <div className="editor">
                <div className="versions">
                  <span>Version</span>
                  <select value={shownIndex} onChange={(e) => setViewVersion(+e.target.value)}>
                    {active.versions.map((v, i) => <option key={i} value={i}>v{i + 1} — {v.note}</option>)}
                  </select>
                  {!isLatest && <button onClick={() => pushVersion(active.id, shownSlide, `restored v${shownIndex + 1}`)}>Restore this version</button>}
                  <span style={{ flex: 1 }} />
                  <button className="danger tiny" onClick={() => { setDeck((d) => d.filter((x) => x.id !== active.id)); setActiveId(null); }}>Delete slide</button>
                </div>

                {active.titleCandidates && active.titleCandidates.length > 0 && (
                  <div className="titles">
                    <span className="muted small">Title suggestions:</span>
                    {active.titleCandidates.map((c) => (
                      <button key={c.text} className={`chip ${currentTitle && "text" in currentTitle && currentTitle.text === c.text ? "on" : ""}`}
                        onClick={() => chooseTitle(c.text)} title={`from ${c.sources.join(", ")}`}>
                        {c.text} <small>{c.sources.join("·")}</small>
                      </button>
                    ))}
                  </div>
                )}

                <SlideCanvas slide={shownSlide} editable={isLatest} notebook={notebook}
                  onChange={(s, note) => pushVersion(active.id, s, note)} onShowCells={showCells} />
                {!isLatest && <p className="muted small">Viewing an earlier version (read-only). Restore it to keep editing from here.</p>}
                {active.trace && <TraceView trace={active.trace} />}
              </div>
            )}
          </section>
        </main>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
