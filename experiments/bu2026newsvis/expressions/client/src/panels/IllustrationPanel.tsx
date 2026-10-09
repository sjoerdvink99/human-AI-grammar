import { useEffect, useState } from 'react';
import { useApp, currentScript } from '../store.ts';
import { post, pool } from '../api.ts';
import { useTask, Status, Step, SvgImage } from '../components/common.tsx';
import type { Illustration, ImageSettings } from '../../../shared/types.ts';

/** Process 3 (illustration generation) and Process 4 (select + modify prompt + regenerate). */
export function IllustrationPanel() {
  const s = useApp();
  const script = currentScript(s);
  const { busy, error, run } = useTask();
  const [progress, setProgress] = useState('');

  if (!script) return <div className="panel empty">Generate a script first (tab 1).</div>;
  const set = (patch: Partial<ImageSettings>) => s.set({ image_settings: { ...s.image_settings, ...patch } });

  const generate = () => run('model_1 generate (visual metaphor)', async () => {
    const settings = s.image_settings;
    const { visual_metaphor } = await post<{ visual_metaphor: string }>('visual-metaphor', { script, image_settings: settings });
    s.set({ visual_metaphor, image_prompts: [], illustrations: [], selected_illustration: null });
    setProgress('model_1 expand (image prompts)');
    const { image_prompts } = await post<{ image_prompts: { sectionId: string; prompt: string }[] }>('image-prompts', { script, image_settings: settings, visual_metaphor });
    s.set({ image_prompts });
    let done = 0;
    setProgress(`model_2 generate (0/${image_prompts.length})`);
    const placeholders: Illustration[] = image_prompts.map((p, i) => ({ id: `ill${i + 1}`, sectionId: p.sectionId, prompt: p.prompt, svg: '', version: 0, history: [] }));
    s.set({ illustrations: placeholders });
    const errors: string[] = [];
    await pool(image_prompts, 3, async (p, i) => {
      try {
        const { svg } = await post<{ svg: string }>('illustrate', { image_prompt: p.prompt, aspect: settings.aspect });
        const cur = useApp.getState().illustrations;
        useApp.getState().set({ illustrations: cur.map((x, j) => (j === i ? { ...x, svg, version: 1 } : x)) });
      } catch (e) { errors.push(`${p.sectionId}: ${(e as Error).message}`); }
      setProgress(`model_2 generate (${++done}/${image_prompts.length})`);
    });
    setProgress('');
    if (errors.length) throw new Error(`Some illustrations failed — select them to retry. ${errors.join('; ')}`);
  });

  const selected = s.illustrations.find((i) => i.id === s.selected_illustration) ?? null;

  return (
    <div className="panel two-col wide-right">
      <section className="col">
        <h2>Image settings</h2>
        <label>Style <input value={s.image_settings.style} onChange={(e) => set({ style: e.target.value })} /></label>
        <label>Palette <input value={s.image_settings.palette} onChange={(e) => set({ palette: e.target.value })} /></label>
        <label>Mood <input value={s.image_settings.mood} onChange={(e) => set({ mood: e.target.value })} /></label>
        <label>Aspect
          <div className="seg">{(['16:9', '4:3', '1:1'] as const).map((a) => <button key={a} className={s.image_settings.aspect === a ? 'on' : ''} onClick={() => set({ aspect: a })}>{a}</button>)}</div>
        </label>
        <div className="row">
          <button className="primary" disabled={!!busy} onClick={generate}>{s.illustrations.length ? 'Regenerate all' : 'Generate illustrations'}</button>
          <Step op="human specify → model_1 generate → model_1 expand → model_2 generate" />
        </div>
        <Status busy={busy ? progress || busy : null} error={error} />
        {s.visual_metaphor && (
          <div className="metaphor"><h3>Visual metaphor</h3><p>{s.visual_metaphor}</p></div>
        )}
        {selected && <IllustrationEditor key={selected.id} ill={selected} />}
      </section>
      <section className="col">
        <h2>Illustrations <small>click one to edit its prompt</small></h2>
        {!s.illustrations.length && <div className="empty">Illustrations appear here, one per script section.</div>}
        <div className="gallery">
          {s.illustrations.map((ill) => {
            const sec = script.sections.find((x) => x.id === ill.sectionId);
            return (
              <figure key={ill.id} className={`thumb ${ill.id === s.selected_illustration ? 'selected' : ''}`} onClick={() => s.set({ selected_illustration: ill.id })}>
                {ill.svg ? <SvgImage svg={ill.svg} /> : <div className="placeholder"><span className="spinner" /></div>}
                <figcaption><b>{sec?.heading ?? ill.sectionId}</b>{ill.version > 1 && <span className="badge">v{ill.version}</span>}<br /><small>{ill.prompt}</small></figcaption>
              </figure>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/** Process 4: [human select] → [human modify] image_prompt → [model_2 generate] replacement_illustration */
function IllustrationEditor({ ill }: { ill: Illustration }) {
  const s = useApp();
  const [prompt, setPrompt] = useState(ill.prompt);
  const [replacement, setReplacement] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  useEffect(() => setPrompt(ill.prompt), [ill.prompt]);

  const regenerate = () => run('model_2 generate (replacement)', async () => {
    const { svg } = await post<{ svg: string }>('illustrate', { image_prompt: prompt, aspect: s.image_settings.aspect });
    setReplacement(svg);
    const cur = useApp.getState().illustrations;
    useApp.getState().set({
      illustrations: cur.map((x) => (x.id === ill.id ? { ...x, prompt, svg, version: x.version + 1, history: x.svg ? [...x.history, { prompt: x.prompt, svg: x.svg }] : x.history } : x)),
      image_prompts: useApp.getState().image_prompts.map((p) => (p.sectionId === ill.sectionId ? { ...p, prompt } : p)),
    });
  });
  const revert = (h: { prompt: string; svg: string }, idx: number) => {
    s.set({ illustrations: s.illustrations.map((x) => (x.id === ill.id ? { ...x, prompt: h.prompt, svg: h.svg, version: x.version + 1, history: [...x.history.filter((_, i) => i !== idx), { prompt: x.prompt, svg: x.svg }] } : x)) });
    setReplacement(null);
  };

  return (
    <div className="ill-editor">
      <h3>Selected illustration <small>{ill.sectionId}</small></h3>
      <div className="compare">
        {ill.history.length > 0 && replacement
          ? <><figure><SvgImage svg={ill.history[ill.history.length - 1].svg} /><figcaption>previous</figcaption></figure><figure><SvgImage svg={replacement} /><figcaption>replacement</figcaption></figure></>
          : ill.svg ? <SvgImage svg={ill.svg} /> : null}
      </div>
      <label>Image prompt <textarea rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
      <div className="row">
        <button className="primary" disabled={!!busy || !prompt.trim()} onClick={regenerate}>Regenerate</button>
        <Step op="human modify → model_2 generate" />
      </div>
      <Status busy={busy} error={error} />
      {ill.history.length > 0 && (
        <div className="history"><small>Earlier versions (click to restore):</small>
          <div className="row">{ill.history.map((h, i) => <div key={i} className="mini" title={h.prompt} onClick={() => revert(h, i)}><SvgImage svg={h.svg} /></div>)}</div>
        </div>
      )}
    </div>
  );
}
