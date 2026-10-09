// P1.1 [model_1 extract]~ : article_1 -> news_information_1
// P1.2 [human select]     : news_information_1 -> framing_1
// P1.3 [model_1 generate]~ : article_1 + framing_1 -> premise_1
import { post } from "../api";
import { clearAfter, type Project } from "../state";
import { FRAMINGS, type Framing, type NewsInformation, type Premise } from "../../shared/types";
import { Card, Status, useStep } from "../components/common";

export function ArticleStep({ p, set }: { p: Project; set: (p: Project) => void }) {
  const extract = useStep();
  const premise = useStep();

  const runExtract = () =>
    extract.run(async () => {
      const news_information_1 = await post<NewsInformation>("/api/extract", { article: p.article });
      set({ ...clearAfter(p, "article"), news_information_1 });
    });

  const selectFraming = (framing_1: Framing) => set({ ...clearAfter(p, "news_information_1"), framing_1 });

  const runPremise = () =>
    premise.run(async () => {
      const premise_1 = await post<Premise>("/api/premise", { article: p.article, framing: p.framing_1 });
      set({ ...clearAfter(p, "framing_1"), premise_1 });
    });

  const ni = p.news_information_1;
  return (
    <>
      <Card
        step="P1 · article"
        title="News article"
        actions={
          <button className="primary" disabled={!p.article.trim() || extract.busy} onClick={runExtract}>
            {ni ? "Re-extract" : "Extract news information"}
          </button>
        }
      >
        <textarea
          className="article"
          rows={10}
          placeholder="Paste a news article here…"
          value={p.article}
          onChange={(e) => set({ ...(e.target.value !== p.article && ni ? clearAfter(p, "article") : p), article: e.target.value })}
        />
        <Status {...extract} label="model_1 is extracting news information…" />
      </Card>

      {ni && (
        <Card step="P1 · news information" title={ni.headline}>
          <p>{ni.summary}</p>
          <dl className="w5h">
            {(["who", "what", "when", "where", "why", "how"] as const).map((k) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{ni[k]}</dd>
              </div>
            ))}
          </dl>
          <div className="cols">
            <div>
              <h3>Key facts</h3>
              <ul>{ni.key_facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
            </div>
            <div>
              <h3>Quotes</h3>
              <ul>
                {ni.quotes.map((q, i) => (
                  <li key={i}>
                    “{q.quote}” — <i>{q.speaker}</i>
                  </li>
                ))}
                {!ni.quotes.length && <li className="muted">none</li>}
              </ul>
              <h3>Stakeholders</h3>
              <div className="chips">{ni.stakeholders.map((s, i) => <span key={i} className="chip">{s}</span>)}</div>
            </div>
          </div>
        </Card>
      )}

      {ni && (
        <Card
          step="P1 · framing"
          title="Choose a framing"
          actions={
            <button className="primary" disabled={!p.framing_1 || premise.busy} onClick={runPremise}>
              {p.premise_1 ? "Regenerate premise" : "Generate premise"}
            </button>
          }
        >
          <div className="framings">
            {FRAMINGS.map((f) => (
              <button
                key={f.id}
                className={`framing ${p.framing_1 === f.id ? "selected" : ""}`}
                onClick={() => selectFraming(f.id)}
                aria-pressed={p.framing_1 === f.id}
              >
                <b>{f.label}</b>
                <span>{f.hint}</span>
              </button>
            ))}
          </div>
          <Status {...premise} label="model_1 is drafting a premise…" />
        </Card>
      )}
    </>
  );
}
