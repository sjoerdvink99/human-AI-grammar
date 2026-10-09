// Story view.
//  Process 1, P1.3 [human modify]: revise story_pieces and story_units (and their insight_labels).
//  Process 2, P2.1–P2.3 model steps run from "Generate visual encodings"; P2.4 [human modify] adjusts highlights and icon keywords.
import { useMemo } from 'react';
import type { Store, ViewId } from '../App.tsx';
import { api } from '../api.ts';
import { INSIGHT_LABELS, type Highlight, type InsightLabel, type StoryPiece, type StoryUnit } from '../../shared/types.ts';
import { TaskStatus, useTask } from '../components/Task.tsx';
import { StoryGraph } from '../components/StoryGraph.tsx';
import { ChartView } from '../components/ChartView.tsx';
import { segment } from '../tools/text.ts';

const storyFingerprint = (pieces: StoryPiece[], units: StoryUnit[]) => JSON.stringify([pieces.map((p) => p.id), units]);

export function StoryView({ store, go }: { store: Store; go: (v: ViewId) => void }) {
  const { project: p, update, get } = store;
  const task = useTask();
  const encoded = p.storyConfirmed && p.iconKeywords.length > 0;
  const fp = storyFingerprint(p.storyPieces, p.storyUnits);
  const stale = encoded && p.encodedFrom !== fp;

  // ---- P1.3 human modify ----
  const setPiece = (id: string, patch: Partial<StoryPiece>) =>
    update((s) => ({ storyPieces: s.storyPieces.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const setUnit = (id: string, patch: Partial<StoryUnit>) =>
    update((s) => ({ storyUnits: s.storyUnits.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const removeUnit = (id: string) =>
    update((s) => ({ storyUnits: s.storyUnits.filter((x) => x.id !== id), highlights: s.highlights.filter((h) => h.unitId !== id), charts: s.charts.filter((c) => c.unitId !== id) }));
  const addUnit = (pieceId: string) =>
    update((s) => {
      let n = 1;
      while (s.storyUnits.some((u) => u.id === `${pieceId}u${n}`)) n++;
      return { storyUnits: [...s.storyUnits, { id: `${pieceId}u${n}`, pieceId, text: '', label: 'qualitative' as InsightLabel }] };
    });
  const removePiece = (id: string) => {
    if (!confirm('Delete this story piece and its units?')) return;
    update((s) => ({
      storyPieces: s.storyPieces.filter((x) => x.id !== id),
      storyUnits: s.storyUnits.filter((u) => u.pieceId !== id),
      iconKeywords: s.iconKeywords.filter((k) => k.pieceId !== id),
    }));
  };
  const addPiece = () =>
    update((s) => {
      let n = s.storyPieces.length + 1;
      while (s.storyPieces.some((x) => x.id === `p${n}`)) n++;
      const id = `p${n}`;
      return {
        storyPieces: [...s.storyPieces, { id, title: 'New piece', summary: '' }],
        storyUnits: [...s.storyUnits, { id: `${id}u1`, pieceId: id, text: '', label: 'qualitative' as InsightLabel }],
      };
    });
  const movePiece = (id: string, d: -1 | 1) =>
    update((s) => {
      const arr = [...s.storyPieces];
      const i = arr.findIndex((x) => x.id === id);
      const j = i + d;
      if (j < 0 || j >= arr.length) return {};
      [arr[i], arr[j]] = [arr[j], arr[i]];
      return { storyPieces: arr };
    });
  const revert = () => {
    if (p.extractedStory && confirm('Discard your edits and restore the extracted story?'))
      update({ storyPieces: p.extractedStory.pieces, storyUnits: p.extractedStory.units });
  };

  // ---- Process 2 model steps: P2.1 extract highlights → P2.2 generate icon keywords → P2.3 translate charts ----
  const generateEncodings = () =>
    task.run('Finding phrases to highlight', async () => {
      const s = get();
      const units = s.storyUnits.filter((u) => u.text.trim());
      const { highlights } = await api.extractHighlights(units);
      update({ highlights });
      task.step('Suggesting icon keywords');
      const { iconKeywords } = await api.generateIconKeywords(units, highlights, s.storyPieces.map((x) => x.id));
      update({ iconKeywords });
      task.step('Translating numbers into charts');
      const { charts } = await api.translateCharts(units, highlights);
      update({ charts, storyConfirmed: true, encodedFrom: storyFingerprint(s.storyPieces, s.storyUnits) });
    });

  // ---- P2.4 human modify: highlights and icon keywords ----
  const addHighlight = (unit: StoryUnit) => {
    const sel = window.getSelection()?.toString().trim();
    if (!sel) return;
    if (!unit.text.includes(sel)) return;
    update((s) => (s.highlights.some((h) => h.unitId === unit.id && h.phrase === sel) ? {} : { highlights: [...s.highlights, { unitId: unit.id, phrase: sel }] }));
    window.getSelection()?.removeAllRanges();
  };
  const removeHighlight = (h: Highlight) => update((s) => ({ highlights: s.highlights.filter((x) => !(x.unitId === h.unitId && x.phrase === h.phrase)) }));
  const setKeyword = (pieceId: string, keyword: string) =>
    update((s) => ({
      iconKeywords: s.iconKeywords.some((k) => k.pieceId === pieceId)
        ? s.iconKeywords.map((k) => (k.pieceId === pieceId ? { ...k, keyword } : k))
        : [...s.iconKeywords, { pieceId, keyword }],
    }));

  const unitsByPiece = useMemo(() => {
    const m = new Map<string, StoryUnit[]>();
    for (const u of p.storyUnits) m.set(u.pieceId, [...(m.get(u.pieceId) ?? []), u]);
    return m;
  }, [p.storyUnits]);

  return (
    <div className="story-view">
      <aside className="panel side">
        <h3>Story goal</h3>
        <p className="goal-text">{p.storyGoal || <span className="muted">none</span>}</p>
        <h3>Narrative structure</h3>
        <StoryGraph pieces={p.storyPieces} links={p.storyLinks} />
        <div className="actions">
          <TaskStatus task={task} onRetry={generateEncodings} />
          {!encoded || stale ? (
            <button className="primary big" disabled={!!task.running || p.storyUnits.length === 0} onClick={generateEncodings}>
              {stale ? 'Story changed: regenerate visual encodings' : 'Confirm story & generate visual encodings'}
            </button>
          ) : (
            <>
              <button className="ghost" disabled={!!task.running} onClick={generateEncodings}>Regenerate visual encodings</button>
              <button className="primary big" onClick={() => go('style')}>Continue to Stylization →</button>
            </>
          )}
          {p.extractedStory && <button className="ghost small" onClick={revert}>Revert to extracted story</button>}
        </div>
      </aside>

      <section className="pieces">
        {encoded && (
          <div className="hint">
            Select words in a unit's highlight line to add a highlight. Click × on a chip to remove it. Icon keywords sit next to each piece title.
          </div>
        )}
        {p.storyPieces.map((piece, i) => {
          const kw = p.iconKeywords.find((k) => k.pieceId === piece.id);
          return (
            <article key={piece.id} className="piece-card">
              <header>
                <span className="piece-num">{i + 1}</span>
                <input className="piece-title" value={piece.title} onChange={(e) => setPiece(piece.id, { title: e.target.value })} />
                {encoded && (
                  <label className="keyword" title="icon keyword">
                    <span>icon</span>
                    <input value={kw?.keyword ?? ''} onChange={(e) => setKeyword(piece.id, e.target.value)} />
                  </label>
                )}
                <div className="piece-tools">
                  <button className="icon-btn" title="Move up" onClick={() => movePiece(piece.id, -1)}>↑</button>
                  <button className="icon-btn" title="Move down" onClick={() => movePiece(piece.id, 1)}>↓</button>
                  <button className="icon-btn danger" title="Delete piece" onClick={() => removePiece(piece.id)}>✕</button>
                </div>
              </header>
              <textarea className="piece-summary" rows={2} value={piece.summary} placeholder="Summary" onChange={(e) => setPiece(piece.id, { summary: e.target.value })} />
              <div className="units">
                {(unitsByPiece.get(piece.id) ?? []).map((u) => {
                  const hs = p.highlights.filter((h) => h.unitId === u.id && u.text.includes(h.phrase));
                  const chart = p.charts.find((c) => c.unitId === u.id);
                  return (
                    <div key={u.id} className="unit">
                      <div className="unit-row">
                        <textarea rows={2} value={u.text} placeholder="Story unit text" onChange={(e) => setUnit(u.id, { text: e.target.value })} />
                        <select className={`label label-${u.label}`} value={u.label} onChange={(e) => setUnit(u.id, { label: e.target.value as InsightLabel })} title="insight label">
                          {INSIGHT_LABELS.map((l) => (
                            <option key={l} value={l}>{l}</option>
                          ))}
                        </select>
                        <button className="icon-btn danger" title="Delete unit" onClick={() => removeUnit(u.id)}>✕</button>
                      </div>
                      {encoded && (
                        <div className="encodings">
                          <p className="hl-line" onMouseUp={() => addHighlight(u)} title="Select text to add a highlight">
                            {segment(u.text, hs.map((h) => h.phrase)).map((s, k) => (s.hl ? <mark key={k}>{s.text}</mark> : <span key={k}>{s.text}</span>))}
                          </p>
                          <div className="chips">
                            {hs.map((h) => (
                              <span key={h.phrase} className="chip">
                                {h.phrase}
                                <button onClick={() => removeHighlight(h)}>×</button>
                              </span>
                            ))}
                          </div>
                          {chart && (
                            <div className="unit-chart">
                              <span className="badge">{chart.type} chart</span>
                              <ChartView chart={chart} width={320} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button className="ghost small" onClick={() => addUnit(piece.id)}>+ Add unit</button>
              </div>
            </article>
          );
        })}
        <button className="ghost" onClick={addPiece}>+ Add story piece</button>
      </section>
    </div>
  );
}
