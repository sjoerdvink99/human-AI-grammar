// Process 5 report view: shows extracted history, report_draft, report_latex and the rendered report slides.
import { useState } from "react";
import type { Slide } from "../../../shared/types.ts";
import type { Stage } from "../chat.ts";

export interface ReportState {
  roundLabel: string;
  stages: Stage[];
  screenshots: { name: string; caption: string; src: string }[];
  draft?: string;
  latex?: string;
  slides?: Slide[];
  error?: string;
}

interface Props {
  report: ReportState | null;
  onRetry: () => void;
  onBack: () => void;
}

export default function ReportView({ report, onRetry, onBack }: Props) {
  const [i, setI] = useState(0);
  const [tab, setTab] = useState<"slides" | "draft" | "latex">("slides");
  if (!report)
    return (
      <div className="report empty">
        <p>Open the interaction stream below, select a round, and click “Generate report”.</p>
        <button onClick={onBack}>Back to analysis</button>
      </div>
    );
  const slides = report.slides ?? [];
  const cur = slides[Math.min(i, slides.length - 1)];
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([report.latex ?? ""], { type: "text/x-tex" }));
    a.download = "report.tex";
    a.click();
  };
  return (
    <div className="report">
      <div className="report-head">
        <strong>Report · {report.roundLabel}</strong>
        <div className="stages-inline">
          {report.stages.map((s, k) => (
            <span key={k} className={`stage ${s.status}`}>
              <span className="dot" /> {s.label}
            </span>
          ))}
        </div>
        <span className="grow" />
        <div className="seg">
          {(["slides", "draft", "latex"] as const).map((t) => (
            <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "slides" ? "Slides" : t === "draft" ? "Draft" : "LaTeX"}
            </button>
          ))}
        </div>
        <button onClick={onBack}>Back to analysis</button>
      </div>
      {report.error && (
        <div className="error">
          {report.error} <button onClick={onRetry}>Retry</button>
        </div>
      )}
      {tab === "slides" &&
        (cur ? (
          <div className="slides">
            <div className="slide">
              {cur.title && !cur.html.includes("slide-titlepage") && <h2 dangerouslySetInnerHTML={{ __html: cur.title }} />}
              <div className="slide-body" dangerouslySetInnerHTML={{ __html: cur.html }} />
              <div className="slide-num">
                {i + 1} / {slides.length}
              </div>
            </div>
            <div className="row center">
              <button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
                ‹ Prev
              </button>
              <button onClick={() => setI(Math.min(slides.length - 1, i + 1))} disabled={i >= slides.length - 1}>
                Next ›
              </button>
              <button onClick={download} disabled={!report.latex}>
                Download .tex
              </button>
            </div>
          </div>
        ) : (
          <div className="muted pad">
            {report.screenshots.length} screenshots retrieved. Slides appear when generation completes…
            <div className="thumbs">
              {report.screenshots.map((s) => (
                <img key={s.name} src={s.src} title={s.caption} alt={s.name} />
              ))}
            </div>
          </div>
        ))}
      {tab === "draft" && <pre className="source">{report.draft ?? "…"}</pre>}
      {tab === "latex" && <pre className="source latex">{report.latex ?? "…"}</pre>}
    </div>
  );
}
