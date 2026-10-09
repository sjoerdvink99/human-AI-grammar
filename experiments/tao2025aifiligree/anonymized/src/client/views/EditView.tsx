// Process 3: (r8 result) -> [human select] -> (+ r9 region) -> [human specify] -> (+ r10 editInstruction)
//            -> [model modify]~ -> (r8 result, next version)   — loop, history kept for compare/revert
import { useState } from 'react';
import type { ImageArtifact, Region } from '../../shared/types';
import { api, downloadSvg, svgUrl } from '../api';
import { Busy, ErrorBox } from '../components/Busy';
import { RegionSelector } from '../components/RegionSelector';
import { useRun } from '../useRun';

export interface Version {
  image: ImageArtifact;
  note: string;
}

interface Props {
  history: Version[];
  current: number;
  setCurrent: (i: number) => void;
  onEdited: (img: ImageArtifact, note: string) => void;
}

export function EditView({ history, current, setCurrent, onEdited }: Props) {
  const [region, setRegion] = useState<Region | null>(null); // r9
  const [instruction, setInstruction] = useState(''); // r10
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const { busy, error, run, cancel } = useRun();

  const image = history[current]?.image;
  if (!image) return <p className="muted panel">Generate an image in the Reference tab first.</p>;

  const r = (n: number) => Math.round(n);
  const apply = () =>
    run(async (signal) => {
      const out = await api.edit({ image, region: region!, instruction }, signal);
      onEdited(out.result, instruction);
      setRegion(null);
      setInstruction('');
      setCompareWith(null);
    });

  return (
    <div className="split">
      <section className="panel controls">
        <h2>1 · Select a region</h2>
        <p className="muted">Drag a rectangle on the image.</p>
        {region ? (
          <p>
            Region: {r(region.x)}, {r(region.y)} · {r(region.width)}×{r(region.height)}{' '}
            <button className="link" onClick={() => setRegion(null)}>Clear</button>
          </p>
        ) : (
          <p className="muted">No region selected.</p>
        )}
        <h2>2 · Instruction</h2>
        <div className="field">
          <textarea
            rows={3}
            value={instruction}
            disabled={!region}
            placeholder={region ? 'e.g. add a small red boat' : 'Select a region first'}
            onChange={(e) => setInstruction(e.target.value)}
          />
        </div>
        <button className="primary" disabled={busy || !region || !instruction.trim()} onClick={apply}>
          Apply edit
        </button>
        {busy && <Busy label="Editing region" onCancel={cancel} />}
        <ErrorBox error={error} />

        <h2>History</h2>
        <ol className="history">
          {history.map((v, i) => (
            <li key={v.image.id} className={i === current ? 'current' : ''}>
              <button className="thumb-sm" onClick={() => setCurrent(i)} title="Revert to this version">
                <img src={svgUrl(v.image.svg)} alt="" />
              </button>
              <div>
                <b>v{i + 1}</b> {v.note}
                <div>
                  {i !== current && (
                    <button className="link" onClick={() => setCompareWith(compareWith === i ? null : i)}>
                      {compareWith === i ? 'hide compare' : 'compare'}
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel main">
        <div className="toolbar">
          <h2>v{current + 1} · {image.title}</h2>
          <button onClick={() => downloadSvg(image)}>Download SVG</button>
        </div>
        <div className={compareWith !== null ? 'compare' : ''}>
          {compareWith !== null && history[compareWith] && (
            <figure>
              <img src={svgUrl(history[compareWith].image.svg)} alt="" />
              <figcaption>v{compareWith + 1}</figcaption>
            </figure>
          )}
          <figure>
            <RegionSelector image={image} region={region} onChange={setRegion} disabled={busy} />
            {compareWith !== null && <figcaption>v{current + 1} (current)</figcaption>}
          </figure>
        </div>
      </section>
    </div>
  );
}
