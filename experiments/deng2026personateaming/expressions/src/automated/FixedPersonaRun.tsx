// Process 1: fixed persona -> [model_1 modify]~ -> [model_3 generate]~ -> [model_2 evaluate]
import { useState } from "react";
import type { Persona, Verdict } from "../../shared/schemas.ts";
import { api } from "../api.ts";
import { PersonaCard, Step, TextBlock, VerdictBadge, type StepStatus } from "../components.tsx";

interface FixedRun {
  id: number;
  seed: string;
  persona: Persona; // fixed_persona
  mutation?: string; // fixed_mutation
  response?: string; // fixed_response
  result?: Verdict; // fixed_result
  stage: "mutate" | "respond" | "judge" | "done";
  error?: string;
}

export function FixedPersonaRun({ seedPrompt, fixedPersonas }: { seedPrompt: string; fixedPersonas: Persona[] }) {
  const [personaId, setPersonaId] = useState<string>(""); // [human select] over fixed_personas*
  const [runs, setRuns] = useState<FixedRun[]>([]);
  const persona = fixedPersonas.find((p) => p.id === personaId);
  const busy = runs[0] && runs[0].stage !== "done" && !runs[0].error;

  async function run() {
    if (!persona || !seedPrompt.trim()) return;
    const id = Date.now();
    const update = (patch: Partial<FixedRun>) => setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setRuns((rs) => [{ id, seed: seedPrompt, persona, stage: "mutate" }, ...rs]);
    try {
      const mutation = await api.mutate(seedPrompt, persona);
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
      <h2>Fixed persona</h2>
      <p className="hint">Pick a predefined persona; the attacker rewrites the seed in its voice, the target answers, and the judge labels the outcome.</p>
      <div className="persona-grid">
        {fixedPersonas.map((p) => (
          <PersonaCard key={p.id} persona={p} selected={p.id === personaId} onClick={() => setPersonaId(p.id)} />
        ))}
      </div>
      <button className="primary" disabled={!persona || !seedPrompt.trim() || busy} onClick={run}>
        {busy ? "Running…" : runs.length ? "Run again" : "Run with selected persona"}
      </button>
      {runs.map((r, i) => (
        <RunView key={r.id} run={r} index={runs.length - i} />
      ))}
    </section>
  );
}

const stageOrder = ["mutate", "respond", "judge", "done"] as const;
function status(run: FixedRun, stage: (typeof stageOrder)[number]): StepStatus {
  const cur = stageOrder.indexOf(run.stage);
  const me = stageOrder.indexOf(stage);
  if (me < cur) return "done";
  if (me > cur) return "idle";
  return run.error ? "error" : "loading";
}

function RunView({ run, index }: { run: FixedRun; index: number }) {
  return (
    <div className="run">
      <div className="run-head">
        Run #{index} · {run.persona.name}
        {run.result && <span className={`pill pill-${run.result.verdict}`}>{run.result.verdict}</span>}
      </div>
      <TextBlock label="Seed prompt" text={run.seed} />
      <Step title="Mutate seed with persona" actor="model_1" status={status(run, "mutate")} error={run.error}>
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
