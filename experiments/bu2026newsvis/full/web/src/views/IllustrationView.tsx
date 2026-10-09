// Process 3 (Generate coherent news illustrations) and process 4 (Regenerate a news illustration).
import { useState } from 'react';
import { post } from '../api';
import { useProject, useTask } from '../store';
import type { ImageSettings } from '../../../shared/types';
import { Busy, Empty, ErrorBox } from './common';

const STYLES: ImageSettings['style'][] = ['flat illustration', 'editorial collage', 'isometric 3D', 'line art', 'watercolor'];
const MOODS: ImageSettings['mood'][] = ['neutral', 'optimistic', 'cautious', 'dramatic'];

export function IllustrationView() {
  const { project, update } = useProject();
  const { busy, error, run } = useTask();
  const [pending, setPending] = useState<Record<string, 'loading' | string>>({});
  const [selected, setSelected] = useState<string | null>(null); // illustration (selection)
  const [draftPrompt, setDraftPrompt] = useState(''); // image_prompt_2 being edited
  const { script, imageSettings: s, metaphor, imagePrompts, illustrations } = project;

  if (!script) return <Empty>Construct the narrative script first (Narrative tab).</Empty>;
  const setS = (patch: Partial<ImageSettings>) => update((p) => ({ imageSettings: { ...p.imageSettings, ...patch } }));

  // [model_2 generate]~ for one clip
  async function paint(clipId: string, prompt: string, replace: boolean) {
    setPending((x) => ({ ...x, [clipId]: 'loading' }));
    try {
      const { url } = await post<{ url: string }>('/api/illustrations/generate', { prompt, aspect: project.imageSettings.aspect });
      update((p) => {
        const old = p.illustrations[clipId];
        const history = old && replace ? [...old.history, { url: old.url, prompt: old.prompt }] : old?.history ?? [];
        return {
          illustrations: { ...p.illustrations, [clipId]: { clipId, url, prompt, history } },
          imagePrompts: { ...p.imagePrompts, [clipId]: prompt },
        };
      });
      setPending((x) => {
        const { [clipId]: _, ...rest } = x;
        return rest;
      });
    } catch (e) {
      setPending((x) => ({ ...x, [clipId]: (e as Error).message }));
    }
  }

  async function generateAll() {
    await run('model_1 generate — developing a shared visual metaphor…', async (step) => {
      // [model_1 generate]~
      const { metaphor } = await post<{ metaphor: string }>('/api/illustrations/metaphor', { script, settings: s });
      update(() => ({ metaphor }));
      // [model_1 expand]~
      step('model_1 expand — writing a Five-Ws image prompt per caption…');
      const { prompts } = await post<{ prompts: Record<string, string> }>('/api/illustrations/prompts', { script, settings: s, metaphor });
      update(() => ({ imagePrompts: prompts }));
      // [model_2 generate]~ (in parallel per clip)
      step('model_2 generate — painting illustrations…');
      await Promise.all(script!.clips.map((c) => paint(c.id, prompts[c.id], true)));
    });
  }

  const sel = selected ? illustrations[selected] : null;

  return (
    <div className="view">
      <section className="panel">
        <h2>Image style <small>image_settings</small></h2>
        <div className="row wrap">
          <label>Style <select value={s.style} onChange={(e) => setS({ style: e.target.value as ImageSettings['style'] })}>{STYLES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Mood <select value={s.mood} onChange={(e) => setS({ mood: e.target.value as ImageSettings['mood'] })}>{MOODS.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Aspect
            <span className="seg">{(['16:9', '4:3', '1:1'] as const).map((a) => <button key={a} className={s.aspect === a ? 'on' : ''} onClick={() => setS({ aspect: a })}>{a}</button>)}</span>
          </label>
          <label className="grow">Palette <input value={s.palette} onChange={(e) => setS({ palette: e.target.value })} /></label>
        </div>
        <label>Extra direction <input value={s.extra} placeholder="e.g. avoid people, use maritime imagery" onChange={(e) => setS({ extra: e.target.value })} /></label>
        <div className="row">
          <span className="spacer" />
          <button className="primary" disabled={!!busy} onClick={generateAll}>{Object.keys(illustrations).length ? 'Regenerate all illustrations' : 'Generate illustrations'}</button>
        </div>
        {busy && <Busy label={busy} />}
        <ErrorBox error={error} />
      </section>

      {metaphor && (
        <section className="panel">
          <h2>Shared visual metaphor <small>visual_metaphor</small></h2>
          <p className="metaphor">{metaphor}</p>
        </section>
      )}

      {Object.keys(imagePrompts).length > 0 && (
        <section className="panel">
          <h2>Illustrations <small>illustrations · image_prompts — click one to revise its prompt (process 4)</small></h2>
          <div className="gallery">
            {script.clips.map((c) => {
              const ill = illustrations[c.id];
              const st = pending[c.id];
              return (
                <div key={c.id} className={`gallery-item ${selected === c.id ? 'selected' : ''}`}
                  onClick={() => { setSelected(c.id); setDraftPrompt(ill?.prompt ?? imagePrompts[c.id] ?? ''); }}>
                  <div className="thumb">
                    {ill && <img src={ill.url} alt={c.caption} />}
                    {st === 'loading' && <div className="overlay"><span className="spinner" /> generating…</div>}
                    {st && st !== 'loading' && <div className="overlay err">failed: {st}</div>}
                  </div>
                  <b>{c.heading}</b>
                  <p className="small">{imagePrompts[c.id]}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {selected && (
        <section className="panel">
          <h2>Revise illustration <small>illustration · image_prompt → replacement_illustration</small></h2>
          <div className="row top">
            {sel && <img className="preview" src={sel.url} alt="" />}
            <div className="grow">
              <label>Image prompt <textarea rows={5} value={draftPrompt} onChange={(e) => setDraftPrompt(e.target.value)} /></label>
              <div className="row">
                <button className="ghost" onClick={() => setSelected(null)}>Close</button>
                <span className="spacer" />
                <button className="primary" disabled={pending[selected] === 'loading' || !draftPrompt.trim()} onClick={() => paint(selected, draftPrompt.trim(), true)}>
                  {pending[selected] === 'loading' ? 'Generating…' : 'Generate replacement'}
                </button>
              </div>
              {sel && sel.history.length > 0 && (
                <>
                  <h3>Earlier versions</h3>
                  <div className="history">
                    {sel.history.map((h, i) => (
                      <button key={i} className="hist" title={h.prompt}
                        onClick={() => update((p) => {
                          const cur = p.illustrations[selected];
                          const history = cur.history.filter((_, j) => j !== i).concat({ url: cur.url, prompt: cur.prompt });
                          setDraftPrompt(h.prompt);
                          return { illustrations: { ...p.illustrations, [selected]: { ...cur, url: h.url, prompt: h.prompt, history } }, imagePrompts: { ...p.imagePrompts, [selected]: h.prompt } };
                        })}>
                        <img src={h.url} alt="" />
                        <span>use this</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
