// result_details_1/2: selected images with their prompts, local_keywords, the keyword×image
// matrix (keyword_image_relationships), and the guidance_scale_distribution.
// Process 7: clicking local keywords sets context_keywords → matching_prompt_spans highlighted.
import type { ImageItem } from '../../../shared/types';
import { svgUrl } from '../lib/api';
import { computeDetails, matchSpans } from '../lib/details';

interface Props {
  selected: ImageItem[];
  contextKeywords: string[];
  chosen: string[];
  onToggleContext: (k: string) => void;
  onChoose: (k: string) => void;
  onInspect: (id: string) => void;
  onUseCfgRange: (lo: number, hi: number) => void;
}

function Highlighted({ text, spans }: { text: string; spans: [number, number][] }) {
  const parts: React.ReactElement[] = [];
  let last = 0;
  spans.forEach(([a, b], i) => {
    if (a > last) parts.push(<span key={'t' + i}>{text.slice(last, a)}</span>);
    parts.push(<mark key={'m' + i}>{text.slice(a, b)}</mark>);
    last = b;
  });
  parts.push(<span key="end">{text.slice(last)}</span>);
  return <>{parts}</>;
}

export function ResultDetails(p: Props) {
  if (!p.selected.length) {
    return (
      <section className="panel">
        <h3>Result details</h3>
        <p className="hint">Drag a box on the map (Select mode) to inspect a group of images.</p>
      </section>
    );
  }
  const d = computeDetails(p.selected);
  const maxBin = Math.max(1, ...d.cfgBins.map((b) => b.generated + b.retrieved));
  const cfgs = p.selected.map((s) => s.cfg);
  const shown = p.selected.slice(0, 12);

  return (
    <section className="panel">
      <h3>Result details · {p.selected.length} selected</h3>

      <div className="subhead">Guidance scale (cfg) distribution</div>
      <svg width={260} height={70} className="cfg-hist">
        {d.cfgBins.map((b, i) => {
          const bw = 260 / d.cfgBins.length;
          const hr = (b.retrieved / maxBin) * 52;
          const hg = (b.generated / maxBin) * 52;
          return (
            <g key={i}>
              <rect x={i * bw + 1} y={54 - hr} width={bw - 2} height={hr} fill="#90a4ae" />
              <rect x={i * bw + 1} y={54 - hr - hg} width={bw - 2} height={hg} fill="#ff6b00" />
              {i % 2 === 0 && <text x={i * bw} y={67} className="axis">{b.lo}</text>}
            </g>
          );
        })}
      </svg>
      <div className="row hint">
        <span><i className="sw gen" /> generated <i className="sw ret" /> DiffusionDB</span>
        <button onClick={() => p.onUseCfgRange(Math.min(...cfgs), Math.max(...cfgs))}>
          Use cfg {Math.min(...cfgs)}–{Math.max(...cfgs)}
        </button>
      </div>

      <div className="subhead">Keywords in the selection</div>
      <div className="chips">
        {d.localKeywords.map((k) => (
          <span key={k.text} className={`chip ${p.contextKeywords.includes(k.text) ? 'on' : ''}`}>
            <button className="chip-btn" onClick={() => p.onToggleContext(k.text)}>{k.text} <small>{k.count}</small></button>
            <button className="x" disabled={p.chosen.includes(k.text)} onClick={() => p.onChoose(k.text)} title="Add to chosen keywords">+</button>
          </span>
        ))}
      </div>

      <div className="subhead">Keyword × image</div>
      <div className="matrix">
        <table>
          <thead>
            <tr>
              <th />
              {shown.map((s) => (
                <th key={s.id}><img src={svgUrl(s.svg)} onClick={() => p.onInspect(s.id)} className={s.source} /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.relationships.map((r) => (
              <tr key={r.keyword} className={p.contextKeywords.includes(r.keyword) ? 'on' : ''}>
                <td className="kw" onClick={() => p.onToggleContext(r.keyword)}>{r.keyword}</td>
                {shown.map((s) => <td key={s.id}>{r.imageIds.includes(s.id) ? '●' : ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="subhead">Prompts</div>
      <ul className="prompts">
        {p.selected.map((s) => (
          <li key={s.id}>
            <img src={svgUrl(s.svg)} className={s.source} onClick={() => p.onInspect(s.id)} />
            <div>
              <Highlighted text={s.prompt} spans={matchSpans(s.prompt, p.contextKeywords)} />
              <div className="meta">{s.source === 'generated' ? 'generated' : 'DiffusionDB'} · cfg {s.cfg}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
