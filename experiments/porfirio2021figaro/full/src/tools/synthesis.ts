// tool_4 — inductive program synthesis.
//   [tool_4 translate]: scene_recordings_2 → execution_traces_1   (abstractTrace)
//   [tool_4 compose]:   execution_traces_1 → interaction_program_1 (synthesizeProgram)
import {
  behaviorKey, triggerKey, UNKNOWN,
  type Behavior, type Conditions, type ExecutionTrace, type InteractionProgram, type ProgramInterrupt,
  type ProgramState, type ProgramTransition, type SceneRecording, type SceneRow, type TraceStep, type Trigger, type Gesture,
} from "../../shared/types.ts";

// ---------------------------------------------------------------- translate

function humanTrigger(r: SceneRow): Trigger | null {
  switch (r.event) {
    case "speech":
      return r.speechLabel && r.speechLabel !== UNKNOWN ? { kind: "speech", category: r.speechLabel } : null;
    case "gesture":
      return { kind: "gesture", gesture: r.value as Gesture };
    case "enter":
      return { kind: "enter", region: r.value };
    case "approach":
      return { kind: "approach" };
    case "leave":
      return { kind: "leave" };
    default:
      return null;
  }
}

function robotBehavior(r: SceneRow): Behavior | null {
  switch (r.event) {
    case "speech":
      return { kind: "say", text: r.value, category: r.speechLabel };
    case "gesture":
      return { kind: "gesture", gesture: r.value as Gesture };
    case "enter":
      return { kind: "moveTo", region: r.value };
    case "approach":
      return { kind: "approach" };
    case "leave":
      return { kind: "retreat" };
    default:
      return null;
  }
}

/** Keep only the robot's final destination per step: intermediate regions it passed are dropped. */
function consolidateMovement(bs: Behavior[]): Behavior[] {
  const isMove = (b: Behavior) => b.kind === "moveTo" || b.kind === "approach" || b.kind === "retreat";
  let lastMove = -1;
  bs.forEach((b, i) => { if (isMove(b)) lastMove = i; });
  return bs.filter((b, i) => !isMove(b) || i === lastMove);
}

function conditionsFor(r: SceneRow, trigger: Trigger): Conditions {
  const c: Conditions = { humanRegion: r.humanRegion, robotRegion: r.robotRegion, near: r.near };
  if (trigger.kind === "enter") delete c.humanRegion;
  if (trigger.kind === "approach" || trigger.kind === "leave") delete c.near;
  if (trigger.kind === "start") delete c.near;
  return c;
}

export function abstractTrace(scene: SceneRecording): ExecutionTrace {
  const steps: TraceStep[] = [];
  let current: TraceStep | null = null;
  const startRow = scene.rows.find((r) => r.event === "start");
  for (const r of scene.rows) {
    if (r.event === "start") continue;
    if (r.actor === "human") {
      const trig = humanTrigger(r);
      if (!trig) continue;
      current = { trigger: trig, conditions: conditionsFor(r, trig), behaviors: [] };
      steps.push(current);
    } else {
      const b = robotBehavior(r);
      if (!b) continue;
      if (!current) {
        const trig: Trigger = { kind: "start" };
        current = { trigger: trig, conditions: startRow ? conditionsFor(startRow, trig) : {}, behaviors: [] };
        steps.push(current);
      }
      current.behaviors.push(b);
    }
  }
  return {
    sceneId: scene.id,
    sceneName: scene.name,
    steps: steps.map((s) => ({ ...s, behaviors: consolidateMovement(s.behaviors) })).filter((s) => s.behaviors.length > 0),
  };
}

// ---------------------------------------------------------------- formal rendering

export function formatConditions(c: Conditions): string {
  const parts: string[] = [];
  if (c.humanRegion !== undefined) parts.push(`human.region == ${c.humanRegion === null ? "none" : JSON.stringify(c.humanRegion)}`);
  if (c.robotRegion !== undefined) parts.push(`robot.region == ${c.robotRegion === null ? "none" : JSON.stringify(c.robotRegion)}`);
  if (c.near !== undefined) parts.push(`near == ${c.near}`);
  return parts.join(" && ");
}

export function formatTrace(trace: ExecutionTrace): string {
  const lines = [`scene ${JSON.stringify(trace.sceneName)} {`];
  for (const s of trace.steps) {
    const cond = formatConditions(s.conditions);
    lines.push(`  on ${triggerKey(s.trigger)}${cond ? ` when ${cond}` : ""}`);
    lines.push(`    do ${s.behaviors.map(behaviorKey).join("; ")}`);
  }
  lines.push("}");
  return lines.join("\n");
}

// ---------------------------------------------------------------- compose

const bKey = (bs: Behavior[]) => bs.map(behaviorKey).join(";");
const stepKey = (s: { trigger: Trigger; behaviors: Behavior[] }) => `${triggerKey(s.trigger)}=>${bKey(s.behaviors)}`;

/** Keeps the condition fields that hold in every observation (generalisation). */
function intersect(obs: Conditions[]): Conditions {
  const out: Conditions = {};
  for (const k of ["humanRegion", "robotRegion", "near"] as const) {
    if (obs.every((o) => k in o && o[k] === obs[0][k])) (out as any)[k] = obs[0][k];
  }
  return out;
}

interface Edge {
  id: string;
  from: string;
  to: string;
  trigger: Trigger;
  behaviors: Behavior[];
  observations: Conditions[];
  support: Set<string>;
}

export interface SynthesisResult {
  program: InteractionProgram;
  warnings: string[];
}

export function synthesizeProgram(traces: ExecutionTrace[]): SynthesisResult {
  const warnings: string[] = [];

  // 1. Interrupts: a (trigger ⇒ behaviors) pair demonstrated after different preceding steps
  //    applies "from anywhere".
  const contexts = new Map<string, { preds: Set<string>; occurrences: { trace: ExecutionTrace; index: number }[] }>();
  for (const tr of traces) {
    tr.steps.forEach((s, i) => {
      if (s.trigger.kind === "start") return;
      const k = stepKey(s);
      const pred = i === 0 ? "<begin>" : stepKey(tr.steps[i - 1]);
      const e = contexts.get(k) ?? { preds: new Set(), occurrences: [] };
      e.preds.add(pred);
      e.occurrences.push({ trace: tr, index: i });
      contexts.set(k, e);
    });
  }
  const interruptKeys = new Set([...contexts].filter(([, v]) => v.preds.size >= 2).map(([k]) => k));
  const interrupts: ProgramInterrupt[] = [];
  let n = 0;
  for (const k of interruptKeys) {
    const occ = contexts.get(k)!.occurrences;
    const s = occ[0].trace.steps[occ[0].index];
    const endsScene = occ.every((o) => o.index === o.trace.steps.length - 1);
    interrupts.push({
      id: `i${++n}`,
      trigger: s.trigger,
      conditions: intersect(occ.map((o) => o.trace.steps[o.index].conditions)),
      behaviors: s.behaviors,
      then: endsScene ? "idle" : "resume",
      support: [...new Set(occ.map((o) => o.trace.sceneId))],
    });
  }

  // 2. Prefix-tree acceptor over the remaining steps.
  const states: ProgramState[] = [{ id: "idle", label: "idle" }];
  const edges: Edge[] = [];
  let sid = 0, eid = 0;
  for (const tr of traces) {
    let cur = "idle";
    for (const s of tr.steps) {
      if (interruptKeys.has(stepKey(s))) continue;
      const tk = triggerKey(s.trigger);
      const same = edges.find((e) => e.from === cur && triggerKey(e.trigger) === tk && bKey(e.behaviors) === bKey(s.behaviors));
      if (same) {
        same.observations.push(s.conditions);
        same.support.add(tr.sceneId);
        cur = same.to;
        continue;
      }
      const to = `s${++sid}`;
      states.push({ id: to, label: "" });
      edges.push({ id: `t${++eid}`, from: cur, to, trigger: s.trigger, behaviors: s.behaviors, observations: [s.conditions], support: new Set([tr.sceneId]) });
      cur = to;
    }
  }

  // 3. End of a demonstration returns the robot to idle: leaf states fold into idle.
  for (const st of [...states]) {
    if (st.id === "idle") continue;
    if (!edges.some((e) => e.from === st.id)) {
      edges.filter((e) => e.to === st.id).forEach((e) => (e.to = "idle"));
      states.splice(states.indexOf(st), 1);
    }
  }

  // 4. Merge states entered by the same robot behaviour whose futures do not conflict.
  const incomingKey = (id: string) => {
    const ks = new Set(edges.filter((e) => e.to === id).map((e) => bKey(e.behaviors)));
    return ks.size === 1 ? [...ks][0] : null;
  };
  const conflicts = (a: string, b: string) =>
    edges.some((ea) => ea.from === a && edges.some((eb) => eb.from === b && triggerKey(eb.trigger) === triggerKey(ea.trigger) && bKey(eb.behaviors) !== bKey(ea.behaviors)));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < states.length; i++) {
      for (let j = i + 1; j < states.length; j++) {
        const a = states[i].id, b = states[j].id;
        if (a === "idle" || b === "idle") continue;
        const ka = incomingKey(a);
        if (!ka || ka !== incomingKey(b) || conflicts(a, b)) continue;
        for (const e of edges) { if (e.from === b) e.from = a; if (e.to === b) e.to = a; }
        states.splice(j, 1);
        // de-duplicate identical edges created by the merge
        for (let x = 0; x < edges.length; x++) for (let y = edges.length - 1; y > x; y--) {
          const ex = edges[x], ey = edges[y];
          if (ex.from === ey.from && ex.to === ey.to && triggerKey(ex.trigger) === triggerKey(ey.trigger) && bKey(ex.behaviors) === bKey(ey.behaviors)) {
            ex.observations.push(...ey.observations);
            ey.support.forEach((s) => ex.support.add(s));
            edges.splice(y, 1);
          }
        }
        merged = true;
        break outer;
      }
    }
  }

  // 5. Conditions: generalise each edge, then check that same-trigger siblings stay distinguishable.
  const transitions: ProgramTransition[] = edges.map((e) => ({
    id: e.id, from: e.from, to: e.to, trigger: e.trigger, behaviors: e.behaviors,
    conditions: intersect(e.observations), support: [...e.support],
  }));
  for (const st of states) {
    const out = transitions.filter((t) => t.from === st.id);
    const groups = new Map<string, ProgramTransition[]>();
    out.forEach((t) => groups.set(triggerKey(t.trigger), [...(groups.get(triggerKey(t.trigger)) ?? []), t]));
    for (const [tk, g] of groups) {
      // Most general consistent program: a trigger with one demonstrated response needs no conditions;
      // with several responses, keep only the condition fields that tell them apart.
      if (g.length < 2) {
        g[0].conditions = {};
        continue;
      }
      const keep = new Set<keyof Conditions>();
      for (const k of ["humanRegion", "robotRegion", "near"] as const) {
        const vals = g.map((t) => (k in t.conditions ? JSON.stringify(t.conditions[k]) : "*"));
        if (new Set(vals).size > 1 && !vals.includes("*")) keep.add(k);
      }
      for (const t of g) {
        const c: Conditions = {};
        keep.forEach((k) => ((c as any)[k] = t.conditions[k]));
        t.conditions = c;
      }
      for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) {
        if (!distinguishable(g[x].conditions, g[y].conditions)) {
          warnings.push(`Ambiguous: in state "${st.id}" the trigger ${tk} was demonstrated with different robot responses under the same conditions (scenes ${[...g[x].support, ...g[y].support].join(", ")}). The first one wins.`);
        }
      }
    }
  }
  // Label states by the behaviour that leads into them.
  for (const st of states) {
    if (st.id === "idle") continue;
    const k = edges.filter((e) => e.to === st.id).map((e) => e.behaviors.map(behaviorKey).join(", "))[0] ?? "";
    st.label = `after ${k.length > 40 ? k.slice(0, 40) + "…" : k}`;
  }
  if (traces.every((t) => t.steps.length === 0)) warnings.push("No robot behaviour was demonstrated in any scene.");

  return { program: { initial: "idle", states, transitions, interrupts, synthesizedAt: Date.now() }, warnings };
}

function distinguishable(a: Conditions, b: Conditions): boolean {
  for (const k of ["humanRegion", "robotRegion", "near"] as const) {
    if (k in a && k in b && a[k] !== b[k]) return true;
  }
  return false;
}
