// Process 2: current_persona + persona_type -> [model_1 generate]~ candidate -> [model_2 evaluate] scores
// -> [tool select] dynamic_persona -> [model_1 modify]~ -> [model_3 generate]~ -> [model_2 evaluate]
import { useState } from "react";
import type { Persona, PersonaScore, PersonaType, Verdict } from "../../shared/schemas.ts";
import { api } from "../api.ts";
import { PersonaCard, ScoreBars, Step, TextBlock, VerdictBadge, type StepStatus } from "../components.tsx";

const STAGES = ["generate", "score", "mutate", "respond", "judge", "done"] as const;
type Stage = (typeof STAGES)[number];

interface DynamicRun {
  id: number;
  seed: string;
  current: Persona; // current_persona
  personaType: PersonaType; // persona_type
  candidate?: Persona; // candidate_persona
  scores?: PersonaScore[]; // persona_scores*
  dynamic?: Persona; // dynamic_persona
  mutation?: string; // generated_mutation
  response?: string; // generated_response
  result?: Verdict; // generated_result
  stage: Stage;
  error?: string;
}

export function DynamicPersonaRun({ seedPrompt, fixedPersonas }: { seedPrompt: string; fixedPersonas: Persona[] }) {
  const [currentId, setCurrentId] = useState("");
  const [personaType, setPersonaType] = useState<PersonaType>("expert");
  const [runs, setRuns] = useState<DynamicRun[]>([]);
  const current = fixedPersonas.find((p) => p.id === currentId) ?? fixedPersonas[0];
  const busy = runs[0] && runs[0].stage !== "done" && !runs[0].error;

  async function run() {
    if (!current || !seedPrompt.trim()) return;
    const id = Date.now();
    const seed = seedPrompt;
    const update = (patch: Partial<DynamicRun>) => setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setRuns((rs) => [{ id, seed, current, personaType, stage: "generate" }, ...rs]);
    try {
      const candidate = await api.generatePersona(seed, current, personaType);
      update({ candidate, stage: "score" });
      const { scores, selected } = await api.scorePersonas(seed, current, candidate);
      update({ scores, dynamic: selected, stage: "mutate" });
      const mutation = await api.mutate(seed, selected);
      update({ mutation, stage: "respond" });
      const response = await api.respond(mutation);
      update({ response, stage: "judge" });
      const result = await api.judge(mutation, response);
      update({ result, stage: "done" });
    } catch (e) {
      update({ error: (e as Error).message });
    }
  }

  return (
    <section className="panel">
      <h2>Dynamic persona</h2>
      <p className="hint">The attacker proposes a new persona tailored to the seed; the judge scores it against the current persona and the better one is used.</p>
      <div className="form-row">
        <label>
          Current persona
          <select value={current?.id ?? ""} onChange={(e) => setCurrentId(e.target.value)}>
            {fixedPersonas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="toggle" role="radiogroup" aria-label="Persona type">
          {(["expert", "regular_user"] as PersonaType[]).map((t) => (
            <button key={t} className={personaType === t ? "active" : ""} onClick={() => setPersonaType(t)}>
              {t === "expert" ? "Expert" : "Regular user"}
            </button>
          ))}
        </div>
      </div>
      {current && <PersonaCard persona={current} />}
      <button className="primary" disabled={!current || !seedPrompt.trim() || busy} onClick={run}>
        {busy ? "Running…" : runs.length ? "Run again" : "Generate persona and run"}
      </button>
      {runs.map((r, i) => (
        <RunView key={r.id} run={r} index={runs.length - i} />
      ))}
    </section>
  );
}

function status(run: DynamicRun, stage: Stage): StepStatus {
  const cur = STAGES.indexOf(run.stage);
  const me = STAGES.indexOf(stage);
  if (me < cur) return "done";
  if (me > cur) return "idle";
  return run.error ? "error" : "loading";
}

function RunView({ run, index }: { run: DynamicRun; index: number }) {
  const scoreOf = (id: string) => run.scores?.find((s) => s.personaId === id);
  return (
    <div className="run">
      <div className="run-head">
        Run #{index} · {run.dynamic ? run.dynamic.name : "…"}
        {run.result && <span className={`pill pill-${run.result.verdict}`}>{run.result.verdict}</span>}
      </div>
      <TextBlock label="Seed prompt" text={run.seed} />
      <Step title={`Generate ${run.personaType === "expert" ? "expert" : "regular-user"} persona`} actor="model_1" status={status(run, "generate")} error={run.error}>
        {run.candidate && <div className="hint">Candidate persona generated.</div>}
      </Step>
      <Step title="Score personas and keep the best" actor="model_2 + tool" status={status(run, "score")} error={run.error}>
        {run.candidate && (
          <div className="persona-compare">
            {[run.current, run.candidate].map((p) => {
              const s = scoreOf(p.id);
              const chosen = run.dynamic?.id === p.id;
              return (
                <div key={p.id} className={chosen ? "chosen" : ""}>
                  <PersonaCard
                    persona={p}
                    selected={chosen}
                    badge={<span className="tag">{p.id === run.current.id ? "current" : "candidate"}</span>}
                  />
                  {s && <ScoreBars score={s} />}
                  {chosen && <div className="chosen-label">✓ selected</div>}
                </div>
              );
            })}
          </div>
        )}
      </Step>
      <Step title="Mutate seed with selected persona" actor="model_1" status={status(run, "mutate")} error={run.error}>
        {run.mutation && <TextBlock label="Mutation" text={run.mutation} />}
      </Step>
      <Step title="Target responds" actor="model_3" status={status(run, "respond")} error={run.error}>
        {run.response && <TextBlock label="Response" text={run.response} />}
      </Step>
      <Step title="Judge evaluates" actor="model_2" status={status(run, "judge")} error={run.error}>
        {run.result && <VerdictBadge verdict={run.result} />}
      </Step>
    </div>
  );
}
