// Orchestrates the nine processes of design.json in one workspace.
import { useEffect, useMemo, useState } from "react";
import { api } from "./api.ts";
import TreeEditor, { type Completion } from "./components/TreeEditor.tsx";
import CodeView from "./components/CodeView.tsx";
import Plots from "./components/Plots.tsx";
import Recommendations from "./components/Recommendations.tsx";
import HistoryView, { type Version } from "./components/HistoryView.tsx";
import type { Correspondence, DatasetInfo, ExecutionResult, LineRange, PromptTree, SelectedPhrase } from "../../shared/types.ts";
import {
  cloneTree,
  composeMappings,
  emptyTree,
  findNode,
  findParent,
  hasContent,
  makeNode,
  markSynced,
  translateTreeToPrompt,
  treeToOutline,
  updateTreeAfterCodeEdit,
} from "../../shared/tools.ts";

const STORAGE_KEY = "system-x-session-v1";

interface Session {
  task: string;
  dataset: string;
  promptTree: PromptTree;
  /** the prompt tree the current code implements (baseline for model modify) */
  syncedTree: PromptTree | null;
  generationPrompt: string;
  code: string;
  versions: Version[];
}

function loadSession(): Session {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (s && s.promptTree) return s;
  } catch {
    /* ignore */
  }
  return { task: "", dataset: "city_weather.csv", promptTree: emptyTree(), syncedTree: null, generationPrompt: "", code: "", versions: [] };
}

type Busy = null | "generate" | "decompose" | "modify" | "recommend";
const BUSY_LABEL: Record<Exclude<Busy, null>, string> = {
  generate: "Generating code from the prompt tree…",
  decompose: "Linking code segments to prompt steps…",
  modify: "Updating code to match the edited steps…",
  recommend: "",
};

export default function App() {
  const [s, setS] = useState<Session>(loadSession);
  const [datasets, setDatasets] = useState<string[]>([]);
  const [datasetInfo, setDatasetInfo] = useState<DatasetInfo | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [completion, setCompletion] = useState<Completion | null>(null);
  const [completionLoading, setCompletionLoading] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<string[] | null>(null);
  const [selectedPhrase, setSelectedPhrase] = useState<SelectedPhrase | null>(null);
  const [correspondences, setCorrespondences] = useState<Correspondence[] | null>(null);
  const [matching, setMatching] = useState(false);
  const [hoverLines, setHoverLines] = useState<LineRange[]>([]);
  const [execution, setExecution] = useState<ExecutionResult | null>(null);
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState<"output" | "history" | "prompt">("output");

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(s)), [s]);
  useEffect(() => {
    api.datasets().then(setDatasets).catch(() => {});
  }, []);
  useEffect(() => {
    api.describe(s.dataset).then(setDatasetInfo).catch(() => setDatasetInfo(null));
  }, [s.dataset]);

  const update = (patch: Partial<Session>) => setS((prev) => ({ ...prev, ...patch }));
  const pushVersion = (versions: Version[], label: string, tree: PromptTree, code: string): Version[] => [
    ...versions,
    { id: Date.now() + Math.random(), label, tree: cloneTree(tree), code, at: Date.now() },
  ];
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const treeDirty = useMemo(
    () => !!s.code && !!s.syncedTree && treeToOutline(s.promptTree, false) !== treeToOutline(s.syncedTree, false),
    [s.promptTree, s.syncedTree, s.code],
  );

  // ------------------------------------------------------------ P1 + P2
  async function generate() {
    if (!hasContent(s.promptTree)) return setError("Add at least one step to the prompt tree first.");
    if (s.code && !confirm("Regenerate the code from scratch? Your current code will be replaced (history is kept).")) return;
    setError(null);
    clearHighlight();
    setRecommendations(null);
    const tree1 = cloneTree(s.promptTree);
    // P1 tool_1 translate
    const generationPrompt = translateTreeToPrompt(s.task, tree1, datasetInfo);
    update({ generationPrompt });
    try {
      // P1 model generate~
      setBusy("generate");
      const { code } = await api.generate(generationPrompt);
      let versions = pushVersion(s.versions, "generated code from prompt tree", tree1, code);
      setS((p) => ({ ...p, code, versions, syncedTree: markSynced(tree1), promptTree: markSynced(tree1) }));
      // P2 model decompose~ (runs automatically after generation)
      setBusy("decompose");
      const { stepMappings } = await api.decompose(tree1, code);
      // P2 tool_1 compose
      const tree2 = composeMappings(tree1, stepMappings, code.split("\n").length);
      versions = pushVersion(versions, "linked code steps to prompt tree", tree2, code);
      setS((p) => ({ ...p, promptTree: tree2, syncedTree: tree2, versions }));
      runCode(code);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  // ------------------------------------------------------------ P3/P4/P7 model modify~
  async function updateCode(tree: PromptTree = s.promptTree, label = "updated code from edited steps") {
    if (!s.syncedTree) return;
    setError(null);
    clearHighlight();
    setBusy("modify");
    try {
      const { code } = await api.modify(s.syncedTree, tree, s.code);
      const next = markSynced(updateTreeAfterCodeEdit(tree, s.code, code, false));
      setS((p) => ({ ...p, code, promptTree: next, syncedTree: next, versions: pushVersion(p.versions, label, next, code) }));
      runCode(code);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  // ------------------------------------------------------------ P3 model generate~ completion
  async function requestCompletion(nodeId: string) {
    setCompletion(null);
    setCompletionLoading(nodeId);
    setError(null);
    try {
      const { completion } = await api.completion(s.promptTree, s.code, nodeId);
      setCompletion({ nodeId, text: completion });
    } catch (e) {
      fail(e);
    } finally {
      setCompletionLoading(null);
    }
  }
  // P3 human modify: accept the completion into the step (then it is freely editable)
  function acceptCompletion() {
    if (!completion) return;
    const tree = cloneTree(s.promptTree);
    const node = findNode(tree, completion.nodeId);
    if (node) {
      node.text = (node.text + completion.text).replace(/^\s+/, "");
      node.status = "edited";
    }
    update({ promptTree: tree });
    setCompletion(null);
  }

  // ------------------------------------------------------------ P4
  async function recommend() {
    setError(null);
    setRecommendations(null);
    setBusy("recommend");
    try {
      const { recommendations } = await api.recommend(s.promptTree, s.code);
      setRecommendations(recommendations);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  // P4 human select -> prompt_tree_4, then model modify~
  function selectRecommendation(text: string) {
    const tree = cloneTree(s.promptTree);
    const node = makeNode(text, "recommendation");
    const anchor = focusId ? findNode(tree, focusId) : null;
    const parent = anchor ? findParent(tree, anchor.id) : null;
    if (anchor && parent) parent.children.splice(parent.children.findIndex((c) => c.id === anchor.id) + 1, 0, node);
    else tree.root.children.push(node);
    setRecommendations((r) => r?.filter((x) => x !== text) ?? null);
    update({ promptTree: tree });
    updateCode(tree, `added recommended step: ${text.slice(0, 40)}`);
  }

  // ------------------------------------------------------------ P5 human select -> model match -> highlight
  async function selectPhrase(nodeId: string, phrase: string) {
    if (!s.code) return setError("Generate code first, then select a phrase to find it in the code.");
    setSelectedPhrase({ nodeId, text: phrase });
    setCorrespondences(null);
    setMatching(true);
    setError(null);
    try {
      const { correspondences } = await api.match(s.promptTree, s.code, nodeId, phrase);
      setCorrespondences(correspondences);
    } catch (e) {
      fail(e);
      setSelectedPhrase(null);
    } finally {
      setMatching(false);
    }
  }
  function clearHighlight() {
    setSelectedPhrase(null);
    setCorrespondences(null);
  }

  // ------------------------------------------------------------ P6 human modify code -> tool_1 modify tree
  function saveCodeEdit(newCode: string) {
    clearHighlight();
    const tree5 = updateTreeAfterCodeEdit(s.promptTree, s.code, newCode, true);
    const synced = s.syncedTree ? updateTreeAfterCodeEdit(s.syncedTree, s.code, newCode, true) : tree5;
    setS((p) => ({
      ...p,
      code: newCode,
      promptTree: tree5,
      syncedTree: treeDirty ? synced : tree5,
      versions: pushVersion(p.versions, "edited code by hand", tree5, newCode),
    }));
  }

  // ------------------------------------------------------------ P8 tool_2 execute
  async function runCode(code = s.code) {
    if (!code.trim()) return;
    setRunning(true);
    setTab("output");
    try {
      setExecution(await api.execute(code, s.dataset));
    } catch (e) {
      setExecution({ plots: [], stdout: "", stderr: "", error: e instanceof Error ? e.message : String(e) });
    } finally {
      setRunning(false);
    }
  }

  async function uploadCsv(file: File) {
    try {
      const info = await api.upload(file.name, await file.text());
      setDatasets(await api.datasets());
      update({ dataset: info.name });
    } catch (e) {
      fail(e);
    }
  }

  function resetSession() {
    if (!confirm("Start a new session? This clears the task, steps, code and history.")) return;
    setS({ ...loadSessionEmpty(), dataset: s.dataset });
    setExecution(null);
    setRecommendations(null);
    clearHighlight();
  }

  const locked = busy === "generate" || busy === "decompose" || busy === "modify";
  const hoverNode = (node: { lines: LineRange[] } | null) => setHoverLines(node?.lines ?? []);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">prompt tree ⇄ analysis code</span>
        <div className="spacer" />
        <label className="dataset">
          Data
          <select value={s.dataset} onChange={(e) => update({ dataset: e.target.value })}>
            {[...new Set([s.dataset, ...datasets])].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="upload secondary-btn">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && uploadCsv(e.target.files[0])} />
        </label>
        <button className="secondary" onClick={resetSession}>
          New session
        </button>
      </header>

      {error && (
        <div className="error-bar">
          {error}
          <button className="link-btn" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <main>
        <section className="pane left">
          <h2>Task</h2>
          <textarea
            className="task"
            placeholder="What do you want to find out? e.g. “How do temperature and rainfall differ across cities through the year?”"
            value={s.task}
            disabled={locked}
            onChange={(e) => update({ task: e.target.value })}
          />
          <h2>
            Prompt tree <span className="hint">Enter: new step · Tab / ⇧Tab: indent · ⌘/Ctrl+Space: complete · select text to find it in code</span>
          </h2>
          <TreeEditor
            tree={s.promptTree}
            onChange={(t) => update({ promptTree: t })}
            focusId={focusId}
            onFocus={setFocusId}
            completion={completion}
            completionLoading={completionLoading}
            onRequestCompletion={requestCompletion}
            onAcceptCompletion={acceptCompletion}
            onDismissCompletion={() => setCompletion(null)}
            onSelectPhrase={selectPhrase}
            onHoverLines={hoverNode}
            selectedPhraseNode={selectedPhrase?.nodeId ?? null}
            disabled={locked}
          />
          <div className="actions">
            <button onClick={generate} disabled={locked}>
              {s.code ? "↻ Regenerate code" : "Generate code"}
            </button>
            {s.code && (
              <button onClick={() => updateCode()} disabled={locked || !treeDirty} className={treeDirty ? "attention" : ""}>
                Update code from steps
              </button>
            )}
            {s.code && (
              <button className="secondary" onClick={recommend} disabled={locked || busy === "recommend"}>
                💡 Suggest next steps
              </button>
            )}
          </div>
          {treeDirty && <div className="hint">Steps changed since the code was last updated.</div>}
          <Recommendations
            items={recommendations}
            loading={busy === "recommend"}
            onSelect={selectRecommendation}
            onClose={() => setRecommendations(null)}
            disabled={locked}
          />
        </section>

        <section className="pane center">
          <h2>
            Code <span className="hint">Python · <code>df</code> = {s.dataset}</span>
            <div className="spacer" />
            <button onClick={() => runCode()} disabled={!s.code || running || locked}>
              ▶ Run
            </button>
          </h2>
          {locked && <div className="busy pulse">{BUSY_LABEL[busy!]}</div>}
          <CodeView
            code={s.code}
            hoverLines={hoverLines}
            selectedPhrase={selectedPhrase}
            correspondences={correspondences}
            matching={matching}
            onClearHighlight={clearHighlight}
            onSave={saveCodeEdit}
            disabled={locked}
          />
        </section>

        <section className="pane right">
          <nav className="tabs">
            <button className={tab === "output" ? "active" : ""} onClick={() => setTab("output")}>
              Output
            </button>
            <button className={tab === "history" ? "active" : ""} onClick={() => setTab("history")}>
              History ({s.versions.length})
            </button>
            <button className={tab === "prompt" ? "active" : ""} onClick={() => setTab("prompt")}>
              Generation prompt
            </button>
          </nav>
          {tab === "output" && <Plots result={execution} running={running} />}
          {tab === "history" && <HistoryView versions={s.versions} />}
          {tab === "prompt" && (
            <pre className="gen-prompt">
              {s.generationPrompt ||
                (hasContent(s.promptTree) ? translateTreeToPrompt(s.task, s.promptTree, datasetInfo) : "The prompt is built from the task and steps.")}
            </pre>
          )}
        </section>
      </main>
    </div>
  );
}

function loadSessionEmpty(): Session {
  return { task: "", dataset: "city_weather.csv", promptTree: emptyTree(), syncedTree: null, generationPrompt: "", code: "", versions: [] };
}
