// Stylization view.
//  Process 3: P3.1 [model_1 generate]~ style_1 → P3.2 [human modify] style_2 → P3.3 [model_2 generate]~ icons_1.
//  Process 4: P4.1 [human specify] refresh_request ("Suggest other colors") → P4.2 [model_1 generate]~ style_1 (loop).
import { useEffect, useRef } from 'react';
import type { Store, ViewId } from '../App.tsx';
import { api } from '../api.ts';
import { FONTS, type FontName, type Palette, type Style } from '../../shared/types.ts';
import { TaskStatus, useTask } from '../components/Task.tsx';
import { ChartView } from '../components/ChartView.tsx';
import { iconFingerprint } from '../state.ts';
import { mix } from '../tools/compose.ts';
import { segment } from '../tools/text.ts';

const SWATCHES: { key: keyof Palette; label: string }[] = [
  { key: 'background', label: 'Background' },
  { key: 'primary', label: 'Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'accent', label: 'Accent / highlight' },
  { key: 'text', label: 'Text' },
  { key: 'muted', label: 'Muted' },
];

export function StyleView({ store, go }: { store: Store; go: (v: ViewId) => void }) {
  const { project: p, update, get } = store;
  const styleTask = useTask();
  const iconTask = useTask();
  const started = useRef(false);

  /** P3.1 [model_1 generate]~: story_pieces_2 + story_units_2 + icon_keywords_2 → style_1 */
  const recommendStyle = () =>
    styleTask.run('Recommending colors and fonts', async () => {
      const s = get();
      const { style } = await api.generateStyle(s.storyPieces, s.storyUnits, s.iconKeywords);
      update({ style, paletteHistory: [] });
    });

  // triggered automatically when the user first reaches stylization
  useEffect(() => {
    if (!p.style && !started.current) {
      started.current = true;
      recommendStyle();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** P4.1 [human specify] refresh_request → P4.2 [model_1 generate]~ (input: style_1 + story_pieces_2 only). Repeats until the user is satisfied. */
  const refreshColors = () =>
    styleTask.run('Finding alternative colors', async () => {
      const s = get();
      if (!s.style) return;
      const previous = [...s.paletteHistory, s.style.palette];
      const { style } = await api.refreshColors(s.style, s.storyPieces, previous);
      update({ style, paletteHistory: previous.slice(-8) });
    });

  /** P3.3 [model_2 generate]~: style_2 + icon_keywords_2 → icons_1 */
  const generateIcons = () =>
    iconTask.run('Drawing icons', async () => {
      const s = get();
      if (!s.style) return;
      const { icons } = await api.generateIcons(s.style, s.iconKeywords);
      update({ icons, iconsFrom: iconFingerprint(s.style, s.iconKeywords) });
    });

  // P3.2 [human modify]
  const setStyle = (patch: Partial<Style>) => update((s) => (s.style ? { style: { ...s.style, ...patch } } : {}));
  const setColor = (k: keyof Palette, v: string) => update((s) => (s.style ? { style: { ...s.style, palette: { ...s.style.palette, [k]: v } } } : {}));
  const restorePalette = (pal: Palette) => setStyle({ palette: pal });

  const style = p.style;
  const iconsStale = p.icons.length > 0 && p.iconsFrom !== iconFingerprint(style, p.iconKeywords);
  const samplePiece = p.storyPieces[0];
  const sampleUnit = p.storyUnits.find((u) => u.pieceId === samplePiece?.id);
  const sampleHl = p.highlights.filter((h) => h.unitId === sampleUnit?.id).map((h) => h.phrase);
  const sampleChart = p.charts[0];

  return (
    <div className="style-view">
      <section className="panel">
        <div className="panel-head">
          <h2>Style</h2>
          <TaskStatus task={styleTask} onRetry={style ? refreshColors : recommendStyle} />
        </div>
        {!style && !styleTask.running && (
          <button className="primary" onClick={recommendStyle}>Recommend style</button>
        )}
        {style && (
          <>
            {style.tone && (
              <p className="tone">
                <b>Tone:</b> {style.tone}. <span className="muted">{style.rationale}</span>
              </p>
            )}
            <div className="swatches">
              {SWATCHES.map(({ key, label }) => (
                <label key={key} className="swatch">
                  <input type="color" value={style.palette[key]} onChange={(e) => setColor(key, e.target.value)} />
                  <span>{label}</span>
                  <code>{style.palette[key]}</code>
                </label>
              ))}
            </div>
            <div className="row">
              <button className="primary" disabled={!!styleTask.running} onClick={refreshColors}>
                ↻ Suggest other colors
              </button>
              <button className="ghost small" disabled={!!styleTask.running} onClick={recommendStyle}>Re-recommend whole style</button>
            </div>
            {p.paletteHistory.length > 0 && (
              <div className="history">
                <span className="muted small">Earlier suggestions (click to restore):</span>
                {p.paletteHistory.map((pal, i) => (
                  <button key={i} className="pal-mini" onClick={() => restorePalette(pal)} title="Restore this palette">
                    {SWATCHES.map(({ key }) => (
                      <i key={key} style={{ background: pal[key] }} />
                    ))}
                  </button>
                ))}
              </div>
            )}
            <div className="fonts">
              <label>
                Title font
                <select value={style.titleFont} onChange={(e) => setStyle({ titleFont: e.target.value as FontName })}>
                  {FONTS.map((f) => (
                    <option key={f} style={{ fontFamily: f }}>{f}</option>
                  ))}
                </select>
              </label>
              <label>
                Body font
                <select value={style.bodyFont} onChange={(e) => setStyle({ bodyFont: e.target.value as FontName })}>
                  {FONTS.map((f) => (
                    <option key={f} style={{ fontFamily: f }}>{f}</option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
      </section>

      <section className="panel preview-panel">
        <h2>Preview</h2>
        {style && samplePiece && (
          <div className="style-preview" style={{ background: style.palette.background, color: style.palette.text }}>
            <h1 style={{ fontFamily: style.titleFont, color: style.palette.primary }}>{p.storyGoal || 'Your infographic title'}</h1>
            <div className="sample-card" style={{ background: mix(style.palette.background, style.palette.primary, 0.07) }}>
              <div className="sample-head">
                {p.icons.find((i) => i.pieceId === samplePiece.id) ? (
                  <span className="sample-icon" dangerouslySetInnerHTML={{ __html: p.icons.find((i) => i.pieceId === samplePiece.id)!.svg }} />
                ) : (
                  <span className="sample-icon placeholder" style={{ background: style.palette.secondary }} />
                )}
                <h3 style={{ fontFamily: style.titleFont }}>{samplePiece.title}</h3>
              </div>
              {sampleUnit && (
                <p style={{ fontFamily: style.bodyFont }}>
                  {segment(sampleUnit.text, sampleHl).map((s, k) =>
                    s.hl ? <b key={k} style={{ color: style.palette.accent }}>{s.text}</b> : <span key={k}>{s.text}</span>,
                  )}
                </p>
              )}
              {sampleChart && <ChartView chart={sampleChart} palette={style.palette} font={style.bodyFont} width={360} />}
              <p className="small" style={{ color: style.palette.muted, fontFamily: style.bodyFont }}>Muted caption text</p>
            </div>
          </div>
        )}

        <div className="panel-head">
          <h2>Icons</h2>
          <TaskStatus task={iconTask} onRetry={generateIcons} />
        </div>
        {iconsStale && <p className="warn">Style or keywords changed since these icons were drawn. Regenerate to match.</p>}
        <div className="icon-grid">
          {p.iconKeywords.map((k) => {
            const icon = p.icons.find((i) => i.pieceId === k.pieceId);
            return (
              <div key={k.pieceId} className="icon-cell">
                {icon ? <span className="icon-svg" dangerouslySetInnerHTML={{ __html: icon.svg }} /> : <span className="icon-svg empty">?</span>}
                <span>{k.keyword}</span>
              </div>
            );
          })}
        </div>
        <div className="row">
          <button className={p.icons.length && !iconsStale ? 'ghost' : 'primary'} disabled={!style || !!iconTask.running || !!styleTask.running} onClick={generateIcons}>
            {p.icons.length ? 'Regenerate icons' : 'Apply style & generate icons'}
          </button>
          <button className="primary" disabled={!p.icons.length} onClick={() => go('layout')}>Continue to Layout →</button>
        </div>
      </section>
    </div>
  );
}
