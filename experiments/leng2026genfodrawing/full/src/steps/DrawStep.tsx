// Process 1 steps 22–24: [model_5 translate] pencil_sketch → [tool_2 compose] drawing_reference
// → [human generate] drawing (on paper; the user uploads a photo of it).
import { useEffect, useState } from 'react';
import { selectedReference, useStore } from '../state.ts';
import { DEFAULT_PENCIL, pencilSketch, type PencilOptions } from '../lib/pencil.ts';
import { composeDrawingReference } from '../lib/compose.ts';
import { readFileAsDataUrl, svgToDataUrl } from '../lib/canvas.ts';
import { Busy, ErrorBox, Section, useTask } from '../components/ui.tsx';

export function DrawStep() {
  const { s, patch } = useStore();
  const ref = selectedReference(s);
  const t = useTask();
  const [opt, setOpt] = useState<PencilOptions>(DEFAULT_PENCIL);
  const [opacity, setOpacity] = useState(1);

  // model_5 translate
  useEffect(() => {
    if (!ref) return;
    const id = setTimeout(
      () =>
        t.run('Converting to pencil sketch…', async () => {
          patch({ pencil_sketch: await pencilSketch(ref.svg, opt) });
        }),
      150,
    );
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.id, opt]);

  // tool_2 compose
  useEffect(() => {
    if (!s.pencil_sketch || !s.found_object || !s.layout) return;
    const obj = s.layout.find((b) => b.kind === 'object')!;
    composeDrawingReference(s.found_object, s.pencil_sketch, obj, opacity).then((drawing_reference) => patch({ drawing_reference }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pencil_sketch, opacity, s.found_object]);

  if (!ref) return <p className="muted">Pick a reference image first.</p>;

  const download = () => {
    if (!s.drawing_reference) return;
    const a = document.createElement('a');
    a.href = s.drawing_reference;
    a.download = 'drawing-reference.png';
    a.click();
  };
  const printRef = () => {
    if (!s.pencil_sketch) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<img src="${s.pencil_sketch}" style="width:100%" onload="window.print()">`);
  };

  return (
    <div className="step">
      <div className="three-col">
        <Section title="Reference">
          <img className="framed" src={svgToDataUrl(ref.svg)} alt="selected reference" />
        </Section>
        <Section title="Pencil sketch">
          {s.pencil_sketch ? <img className="framed" src={s.pencil_sketch} alt="pencil sketch" /> : <div className="framed placeholder" />}
          <Busy label={t.busy} />
          <ErrorBox error={t.error} />
          <div className="field small">
            <label>
              Shading <input type="range" min={2} max={20} value={opt.blur} onChange={(e) => setOpt({ ...opt, blur: Number(e.target.value) })} />
            </label>
            <label>
              Lines{' '}
              <input type="range" min={0} max={20} value={opt.edgeStrength * 10} onChange={(e) => setOpt({ ...opt, edgeStrength: Number(e.target.value) / 10 })} />
            </label>
            <label>
              Grain <input type="range" min={0} max={10} value={opt.grain * 10} onChange={(e) => setOpt({ ...opt, grain: Number(e.target.value) / 10 })} />
            </label>
          </div>
        </Section>
        <Section title="Preview with your object">
          {s.drawing_reference ? <img className="framed" src={s.drawing_reference} alt="drawing reference" /> : <div className="framed placeholder" />}
          <div className="field small">
            <label>
              Object opacity <input type="range" min={0} max={100} value={opacity * 100} onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
            </label>
          </div>
          <div className="row">
            <button onClick={download} disabled={!s.drawing_reference}>
              Download
            </button>
            <button onClick={printRef} disabled={!s.pencil_sketch}>
              Print sketch
            </button>
          </div>
        </Section>
      </div>

      <Section title="Now draw it">
        <p className="muted">
          Place your object on paper where the preview shows it and draw around it, using the pencil sketch as a guide. When you're done,
          upload a photo of your drawing.
        </p>
        <label className="file">
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) patch({ drawing: await readFileAsDataUrl(f) });
            }}
          />
          {s.drawing ? 'Replace drawing photo' : 'Upload drawing photo'}
        </label>
        {s.drawing && (
          <div className="two-col">
            <img className="framed" src={s.drawing_reference ?? ''} alt="reference" />
            <img className="framed" src={s.drawing} alt="your drawing" />
          </div>
        )}
      </Section>
    </div>
  );
}
