import { post } from '../api';
import type { Action, AppState } from '../state';
import { useTask } from '../useTask';
import { FONT_CHOICES, ICON_STYLES, type Icon, type Style } from '../../../shared/types';
import { Status } from './Status';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onNext: () => void;
}

/** Process 3: [model_1 generate]~ style -> [human modify] style -> [model_2 generate]~ icons
 *  Process 4: [human specify] refresh_request -> [model_1 generate]~ style (loop) */
export function StyleStep({ state, dispatch, onNext }: Props) {
  const styleTask = useTask();
  const iconTask = useTask();
  const { style } = state;
  const keywords = state.icon_keywords.filter((k) => k.keyword.trim());

  const generateStyle = () =>
    styleTask.run('Designing a style…', async () => {
      const { style } = await post<{ style: Style }>('generate-style', {
        story_pieces: state.story_pieces,
        story_units: state.story_units,
        icon_keywords: keywords,
      });
      dispatch({ type: 'set', patch: { style, styleHistory: [...state.styleHistory, style] } });
    });

  // Process 4: the refresh request (categorical "refresh") is specified by this button.
  const refreshStyle = () =>
    styleTask.run('Suggesting another style…', async () => {
      const current = state.styleHistory[state.styleHistory.length - 1] ?? style;
      const res = await post<{ style: Style }>('refresh-style', {
        style: current,
        story_pieces: state.story_pieces,
        refresh_request: 'refresh',
      });
      dispatch({ type: 'set', patch: { style: res.style, styleHistory: [...state.styleHistory, res.style] } });
    });

  const generateIcons = () =>
    iconTask.run('Drawing icons…', async () => {
      const { icons } = await post<{ icons: Icon[] }>('generate-icons', { style, icon_keywords: keywords });
      dispatch({ type: 'set', patch: { icons } });
    });

  const edit = (patch: Partial<Style>) => style && dispatch({ type: 'set', patch: { style: { ...style, ...patch } } });

  return (
    <div className="step">
      <section className="panel">
        <div className="row spread">
          <h2>3 · Style</h2>
          <div className="row">
            {!style && (
              <button className="primary" disabled={!!styleTask.busy} onClick={generateStyle}>
                Generate style
              </button>
            )}
            {style && (
              <button disabled={!!styleTask.busy} onClick={refreshStyle}>
                ↻ Suggest another style
              </button>
            )}
          </div>
        </div>
        <Status busy={styleTask.busy} error={styleTask.error} />
        {state.styleHistory.length > 1 && (
          <div className="history">
            <span className="muted">Suggestions:</span>
            {state.styleHistory.map((s, i) => (
              <button key={i} className="chip" title="Restore this suggestion" onClick={() => dispatch({ type: 'set', patch: { style: s } })}>
                {s.palette.map((c, j) => (
                  <i key={j} style={{ background: c }} />
                ))}
                {s.name}
              </button>
            ))}
          </div>
        )}
        {style && (
          <div className="style-grid">
            <div className="form">
              <label>
                Style name
                <input value={style.name} onChange={(e) => edit({ name: e.target.value })} />
              </label>
              <label>
                Headline
                <input value={style.title} onChange={(e) => edit({ title: e.target.value })} />
              </label>
              <label>Palette</label>
              <div className="row">
                {style.palette.map((c, i) => (
                  <input
                    key={i}
                    type="color"
                    value={c}
                    onChange={(e) => edit({ palette: style.palette.map((x, j) => (j === i ? e.target.value : x)) })}
                  />
                ))}
              </div>
              <div className="row">
                <label>
                  Background <input type="color" value={style.background} onChange={(e) => edit({ background: e.target.value })} />
                </label>
                <label>
                  Text <input type="color" value={style.textColor} onChange={(e) => edit({ textColor: e.target.value })} />
                </label>
                <label>
                  Corner radius
                  <input type="range" min={0} max={24} value={style.cornerRadius} onChange={(e) => edit({ cornerRadius: Number(e.target.value) })} />
                </label>
              </div>
              <div className="row">
                <label>
                  Title font
                  <select value={style.titleFont} onChange={(e) => edit({ titleFont: e.target.value })}>
                    {FONT_CHOICES.map((f) => (
                      <option key={f} value={f}>
                        {f.split(',')[0].replace(/"/g, '')}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Body font
                  <select value={style.fontFamily} onChange={(e) => edit({ fontFamily: e.target.value })}>
                    {FONT_CHOICES.map((f) => (
                      <option key={f} value={f}>
                        {f.split(',')[0].replace(/"/g, '')}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Icon style
                  <select value={style.iconStyle} onChange={(e) => edit({ iconStyle: e.target.value as Style['iconStyle'] })}>
                    {ICON_STYLES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="style-preview" style={{ background: style.background, color: style.textColor, borderRadius: style.cornerRadius }}>
              <div style={{ fontFamily: style.titleFont, fontSize: 22, fontWeight: 800 }}>{style.title}</div>
              <div style={{ fontFamily: style.fontFamily, fontSize: 13, margin: '6px 0 10px' }}>
                {state.story_units[0]?.text ?? 'Body text preview'}
              </div>
              <div className="row">
                {style.palette.map((c, i) => (
                  <div key={i} className="swatch" style={{ background: c, borderRadius: style.cornerRadius / 2 }} />
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {style && (
        <section className="panel">
          <div className="row spread">
            <h2>Icons</h2>
            <button className="primary" disabled={!!iconTask.busy || keywords.length === 0} onClick={generateIcons}>
              {state.icons.length ? 'Redraw icons' : 'Generate icons'}
            </button>
          </div>
          <Status busy={iconTask.busy} error={iconTask.error} />
          <p className="muted">Icons are drawn by a separate icon model from the icon keywords and the current style.</p>
          <div className="icon-grid">
            {keywords.map((k, i) => {
              const icon = state.icons.find((x) => x.unitId === k.unitId);
              return (
                <div key={k.unitId} className="icon-card" style={{ background: style.background }}>
                  {icon ? (
                    <svg
                      viewBox="0 0 64 64"
                      width={64}
                      height={64}
                      style={{ color: style.palette[i % style.palette.length] }}
                      dangerouslySetInnerHTML={{ __html: icon.svg }}
                    />
                  ) : (
                    <div className="icon-placeholder">?</div>
                  )}
                  <span style={{ color: style.textColor }}>{k.keyword}</span>
                </div>
              );
            })}
          </div>
          <div className="row">
            <button className="primary" onClick={onNext}>
              Continue to layout →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
