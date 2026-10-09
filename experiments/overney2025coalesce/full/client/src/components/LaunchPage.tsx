// Process 1 (Verify project context) and the trigger for process 2 (Generate initial questionnaire).
import { useEffect, useState } from "react";
import { api } from "../api";
import { navigate } from "../App";
import { useAsync } from "../useAsync";
import { CONTEXT_QUESTIONS, GUIDE_TYPES, MODES, type Project, type ProjectContext } from "../../../shared/schemas";

const EMPTY: ProjectContext = {
  title: "",
  guideType: "survey",
  goals: "",
  decisions: "",
  community: "",
  mode: "online",
  targetMinutes: 10,
  logistics: "",
};
const DRAFT_KEY = "systemx.contextDraft";

export function LaunchPage() {
  // project_context_1 — kept in localStorage until the project is created
  const [ctx, setCtx] = useState<ProjectContext>(() => {
    try {
      return { ...EMPTY, ...JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") };
    } catch {
      return EMPTY;
    }
  });
  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(ctx)), [ctx]);
  const set = <K extends keyof ProjectContext>(k: K, v: ProjectContext[K]) => setCtx((c) => ({ ...c, [k]: v }));

  const create = useAsync((c: ProjectContext) => api<Project>("/api/projects", { project_context: c }));
  const missing = CONTEXT_QUESTIONS.filter((q) => !String(ctx[q.key]).trim()).map((q) => q.label);

  async function onCreate() {
    const p = await create.run(ctx);
    if (p) {
      localStorage.removeItem(DRAFT_KEY);
      navigate(`/p/${p.id}`);
    }
  }

  return (
    <main className="page narrow">
      <h1>Launch a new project</h1>
      <p className="muted">
        Tell us about your engagement. The more specific your answers, the better the first draft. Use{" "}
        <em>Suggest more detail</em> on any answer to see what else you could add.
      </p>

      <section className="card form">
        <Field label="Project title" help="A short name for this engagement.">
          <input value={ctx.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Riverside Park renewal" />
        </Field>
        <Field label="What are you creating?" group>
          <div className="segmented">
            {GUIDE_TYPES.map((g) => (
              <button key={g} className={ctx.guideType === g ? "on" : ""} onClick={() => set("guideType", g)}>
                {g}
              </button>
            ))}
          </div>
        </Field>
        {CONTEXT_QUESTIONS.filter((q) => q.long).map((q) => (
          <ContextAnswer key={q.key} ctx={ctx} field={q.key} label={q.label} help={q.help} onChange={(v) => set(q.key, v as never)} />
        ))}
        <div className="row gap">
          <Field label="Mode">
            <select value={ctx.mode} onChange={(e) => set("mode", e.target.value as ProjectContext["mode"])}>
              {MODES.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label="Target length (minutes)">
            <input
              type="number"
              min={1}
              max={240}
              value={ctx.targetMinutes}
              onChange={(e) => set("targetMinutes", Math.max(1, Math.min(240, Number(e.target.value) || 1)))}
            />
          </Field>
        </div>
      </section>

      <div className="row space sticky-actions">
        <span className="muted small">
          {missing.length ? `Still to answer: ${missing.length} question${missing.length > 1 ? "s" : ""}` : "Ready to create your project."}
        </span>
        <button className="primary" disabled={missing.length > 0 || create.loading} onClick={onCreate}>
          {create.loading ? "Drafting your questionnaire…" : "Create project"}
        </button>
      </div>
      {create.error && <p className="error">{create.error}</p>}
      {create.loading && (
        <div className="overlay">
          <div className="overlay-card">
            <div className="spinner" />
            <h3>Drafting your {ctx.guideType}…</h3>
            <p className="muted">Combining your context with questionnaire-design guidance and identifying relevant topics. This can take a minute.</p>
          </div>
        </div>
      )}
    </main>
  );
}

function Field(props: { label: string; help?: string; group?: boolean; children: React.ReactNode }) {
  const Tag = props.group ? "div" : "label"; // a <label> around buttons would forward clicks to the first one
  return (
    <Tag className="field" role={props.group ? "group" : undefined} aria-label={props.group ? props.label : undefined}>
      <span className="field-label">{props.label}</span>
      {props.help && <span className="field-help">{props.help}</span>}
      {props.children}
    </Tag>
  );
}

/** One context-setting question with the model_2 detail-suggestion loop. */
function ContextAnswer(props: {
  ctx: ProjectContext;
  field: keyof ProjectContext;
  label: string;
  help: string;
  onChange: (v: string) => void;
}) {
  const value = String(props.ctx[props.field]);
  // context_suggestions_1 (artifact language)*
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [used, setUsed] = useState<Set<number>>(new Set());
  const gen = useAsync(() =>
    api<{ context_suggestions: string[] }>("/api/ai/context-suggestions", {
      project_context: props.ctx,
      field: props.field,
      label: props.label,
    })
  );

  async function suggest() {
    const out = await gen.run();
    if (out) {
      setSuggestions(out.context_suggestions);
      setUsed(new Set());
    }
  }

  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <span className="field-help">{props.help}</span>
      <textarea rows={3} value={value} onChange={(e) => props.onChange(e.target.value)} />
      <div className="row gap">
        <button className="ghost small" disabled={!value.trim() || gen.loading} onClick={suggest}>
          {gen.loading ? "Thinking…" : suggestions.length ? "↻ New suggestions" : "✦ Suggest more detail"}
        </button>
        {!value.trim() && <span className="muted small">Write a first answer to get suggestions.</span>}
      </div>
      {gen.error && <p className="error small">{gen.error}</p>}
      {suggestions.length > 0 && (
        <ul className="suggestions">
          {suggestions.map((s, i) => (
            <li key={i} className={used.has(i) ? "used" : ""}>
              <span>{s}</span>
              <span className="row gap-s">
                <button
                  className="small"
                  disabled={used.has(i)}
                  onClick={() => {
                    props.onChange(value.trim() ? `${value.trim()}\n${s}` : s);
                    setUsed(new Set(used).add(i));
                  }}
                  title="Append this suggestion to your answer; edit it afterwards"
                >
                  {used.has(i) ? "Added" : "Add"}
                </button>
              </span>
            </li>
          ))}
          <li className="suggestions-foot">
            <button className="ghost small" onClick={() => setSuggestions([])}>
              Dismiss suggestions
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
