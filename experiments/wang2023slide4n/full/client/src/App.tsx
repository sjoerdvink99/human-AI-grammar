import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CellFeatures, CellRelevance, Notebook, PipelineEvent, Slide, SlideSettings } from '../../shared/types';
import { instantiateTemplate } from '../../shared/templates';
import * as api from './api';
import NotebookOverview from './components/NotebookOverview';
import NotebookPanel from './components/NotebookPanel';
import SettingsForm from './components/SettingsForm';
import SlideEditor from './components/SlideEditor';
import SlideCanvas from './components/SlideCanvas';
import TemplateGallery from './components/TemplateGallery';
import { exportDeckHtml } from './export';

const STORE = 'systemx-state-v1';
interface Persisted {
  notebook: Notebook | null;
  cellSelection: string[];
  settings: SlideSettings;
  slides: Slide[];
  activeId: string | null;
}
const DEFAULT_SETTINGS: SlideSettings = { topic: '', mergeCells: true, detail: 'standard' };

function loadState(): Persisted {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { notebook: null, cellSelection: [], settings: DEFAULT_SETTINGS, slides: [], activeId: null };
}

const ser = (o: unknown) => JSON.stringify(o);

export default function App() {
  const initial = useMemo(loadState, []);
  // notebook_1 / notebook_2
  const [notebook, setNotebook] = useState<Notebook | null>(initial.notebook);
  // cell_features_1*, cell_relevance_1
  const [features, setFeatures] = useState<CellFeatures[]>([]);
  const [relevance, setRelevance] = useState<CellRelevance | null>(null);
  // cell_selection_1
  const [cellSelection, setCellSelection] = useState<string[]>(initial.cellSelection);
  // slide_settings_1
  const [settings, setSettings] = useState<SlideSettings>(initial.settings);
  // deck of slide_n / manual_slide_n
  const [slides, setSlides] = useState<Slide[]>(initial.slides);
  const [activeId, setActiveId] = useState<string | null>(initial.activeId);
  const [history, setHistory] = useState<Record<string, Slide[]>>({});
  const [refreshLog, setRefreshLog] = useState<Record<string, string[]>>({});
  const [refreshing, setRefreshing] = useState(false);

  const [events, setEvents] = useState<PipelineEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [showTemplates, setShowTemplates] = useState(false);
  const [focusCell, setFocusCell] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ notebook, cellSelection, settings, slides, activeId } satisfies Persisted));
  }, [notebook, cellSelection, settings, slides, activeId]);

  // Process 1: [tool extract] + [tool match] whenever the notebook changes.
  useEffect(() => {
    if (!notebook) return;
    const t = setTimeout(() => {
      api
        .analyzeNotebook(notebook)
        .then((r) => {
          setFeatures(r.features);
          setRelevance(r.relevance);
        })
        .catch((e) => setLoadError(e.message));
    }, 150);
    return () => clearTimeout(t);
  }, [notebook]);

  useEffect(() => {
    if (!initial.notebook) api.loadSample().then(setNotebook).catch((e) => setLoadError(e.message));
  }, [initial.notebook]);

  const active = slides.find((s) => s.id === activeId) ?? null;
  const updateSlide = (s: Slide) => setSlides((all) => all.map((x) => (x.id === s.id ? s : x)));

  const toggleCell = (id: string) => setCellSelection((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));

  // Process 5 [human modify]: notebook_1 -> notebook_2
  const editCell = (id: string, source: string) =>
    setNotebook((nb) => (nb ? { ...nb, cells: nb.cells.map((c) => (c.id === id ? { ...c, source } : c)) } : nb));

  const changedCells = useCallback(
    (s: Slide): string[] => {
      if (!s.link || !notebook) return [];
      return s.link.cellSelection.cellIds.filter((id) => {
        const c = notebook.cells.find((x) => x.id === id);
        if (!c) return s.link!.snapshot[id] !== undefined;
        return c.source !== s.link!.snapshot[id] || ser(c.outputs.map(ser)) !== ser(s.link!.outputSnapshot[id] ?? []);
      });
    },
    [notebook],
  );

  // Process 2: run the generation pipeline. `replaceId` regenerates an existing slide in place.
  const generate = async (replaceId?: string) => {
    if (!notebook || !relevance) return;
    const target = replaceId ? slides.find((s) => s.id === replaceId) : undefined;
    const selection = target?.link ? target.link.cellSelection.cellIds : cellSelection;
    const useSettings = target?.link && !target.draft ? target.link.settings : settings;
    if (target?.link) setCellSelection(selection);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setGenError(null);
    setEvents([]);
    try {
      const { slide } = await api.generateSlide(
        { notebook, relevance, cellSelection: { cellIds: selection }, settings: useSettings },
        (e) => setEvents((ev) => [...ev, e]),
        ctrl.signal,
      );
      if (target) {
        if (!target.draft) setHistory((h) => ({ ...h, [slide.id]: [...(h[target.id] ?? []), target] }));
        setSlides((all) => all.map((s) => (s.id === target.id ? slide : s)));
      } else {
        setSlides((all) => [...all, slide]);
      }
      setActiveId(slide.id);
    } catch (e) {
      if (!ctrl.signal.aborted) setGenError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Process 5: [tool modify] slide_2 -> slide_3
  const refresh = async () => {
    if (!active?.link || !notebook) return;
    setRefreshing(true);
    try {
      const r = await api.refreshSlide(notebook, active, active.link.cellSelection);
      setHistory((h) => ({ ...h, [active.id]: [...(h[active.id] ?? []), active] }));
      updateSlide(r.slide);
      setRefreshLog((l) => ({ ...l, [active.id]: r.changes }));
    } catch (e) {
      setRefreshLog((l) => ({ ...l, [active.id]: [`failed: ${(e as Error).message}`] }));
    } finally {
      setRefreshing(false);
    }
  };
  const undo = () => {
    if (!active) return;
    const prev = history[active.id]?.at(-1);
    if (!prev) return;
    setHistory((h) => ({ ...h, [active.id]: h[active.id].slice(0, -1) }));
    setSlides((all) => all.map((s) => (s.id === active.id ? prev : s)));
    setActiveId(prev.id);
    setRefreshLog((l) => ({ ...l, [active.id]: [] }));
  };

  // Process 4: [human select] template -> [tool translate] manual_slide_1
  const createManual = (templateId: string) => {
    const s = instantiateTemplate(templateId);
    setSlides((all) => [...all, s]);
    setActiveId(s.id);
    setShowTemplates(false);
  };

  const onFile = async (file: File, keepIds: boolean) => {
    setLoadError(null);
    try {
      const nb = await api.parseNotebook(JSON.parse(await file.text()), file.name);
      setNotebook(nb);
      if (!keepIds) setCellSelection([]);
      else setCellSelection((sel) => sel.filter((id) => nb.cells.some((c) => c.id === id)));
    } catch (e) {
      setLoadError(`Could not load notebook: ${(e as Error).message}`);
    }
  };

  const showCells = (ids: string[]) => {
    setHighlighted(ids);
    setFocusCell(ids[0] ?? null);
    setTimeout(() => setHighlighted([]), 2500);
  };

  return (
    <div className="app">
      <header>
        <strong className="brand">System X</strong>
        <span className="subtitle">notebook → slides</span>
        <span className="nb-name">{notebook?.name}</span>
        <span className="grow" />
        <label className="button small">
          Open .ipynb
          <input type="file" accept=".ipynb,application/json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], false)} />
        </label>
        <label className="button small" title="Re-load the same notebook after editing it elsewhere; cells are matched by id so linked slides can be updated">
          Reload notebook file
          <input type="file" accept=".ipynb,application/json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], true)} />
        </label>
        <button className="small" onClick={() => api.loadSample().then((nb) => (setNotebook(nb), setCellSelection([])))}>Load sample</button>
        <button className="small" disabled={!slides.length} onClick={() => exportDeckHtml(slides, notebook?.name ?? 'deck')}>Export deck</button>
      </header>
      {loadError && <div className="error bar">{loadError}</div>}

      <main>
        <section className="col notebook-col">
          <div className="panel-title">Notebook {cellSelection.length > 0 && <span className="badge">{cellSelection.length} selected</span>}
            {cellSelection.length > 0 && <button className="link" onClick={() => setCellSelection([])}>clear</button>}
          </div>
          {notebook ? (
            <NotebookPanel
              notebook={notebook}
              relevance={relevance}
              selected={cellSelection}
              highlighted={highlighted}
              focusCell={focusCell}
              onToggle={toggleCell}
              onEditCell={editCell}
            />
          ) : (
            <p className="hint">Loading notebook…</p>
          )}
        </section>

        <section className="col middle-col">
          {notebook && relevance && (
            <NotebookOverview
              notebook={notebook}
              relevance={relevance}
              features={features}
              selected={cellSelection}
              onToggle={toggleCell}
              onFocusCell={setFocusCell}
            />
          )}
          <SettingsForm
            settings={settings}
            onChange={setSettings}
            selectedCount={cellSelection.length}
            busy={busy}
            events={events}
            error={genError}
            onGenerate={() => generate()}
            onCancel={() => (abortRef.current?.abort(), setBusy(false))}
          />
        </section>

        <section className="col deck-col">
          <div className="panel-title">
            Slides
            <span className="grow" />
            <button className="small" onClick={() => setShowTemplates(true)}>+ Manual slide</button>
          </div>
          <div className="deck-strip">
            {slides.map((s, i) => (
              <button key={s.id} className={`thumb ${s.id === activeId ? 'on' : ''}`} onClick={() => setActiveId(s.id)}>
                <SlideCanvas slide={s} />
                <span className="thumb-meta">
                  {i + 1}
                  {s.draft && <em className="tag draft">draft</em>}
                  {s.link && <em className="tag link">linked</em>}
                  {changedCells(s).length > 0 && <em className="tag stale">out of date</em>}
                </span>
              </button>
            ))}
            {slides.length === 0 && <p className="hint">No slides yet. Select cells and generate a slide, or create one manually.</p>}
          </div>
          {active && notebook && (
            <>
              <SlideEditor
                key={active.id}
                slide={active}
                notebook={notebook}
                selectedCells={cellSelection}
                changedCells={changedCells(active)}
                refreshing={refreshing}
                refreshLog={refreshLog[active.id]?.length ? refreshLog[active.id] : null}
                canUndo={(history[active.id]?.length ?? 0) > 0}
                generating={busy}
                onChange={updateSlide}
                onRefresh={refresh}
                onUndo={undo}
                onRegenerate={() => generate(active.id)}
                onDiscard={() => {
                  setSlides((all) => all.filter((s) => s.id !== active.id));
                  setActiveId(null);
                }}
                onShowCells={showCells}
              />
              <div className="row end">
                <button
                  className="small danger"
                  onClick={() => {
                    setSlides((all) => all.filter((s) => s.id !== active.id));
                    setActiveId(null);
                  }}
                >
                  Delete slide
                </button>
              </div>
            </>
          )}
        </section>
      </main>
      {showTemplates && <TemplateGallery onPick={createManual} onClose={() => setShowTemplates(false)} />}
    </div>
  );
}
