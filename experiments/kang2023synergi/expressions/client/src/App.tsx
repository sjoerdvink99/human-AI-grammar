import { useEffect, useMemo, useRef, useState } from "react";
import type { JobStatus, Reference } from "../../shared/types";
import { api } from "./api";
import { ClipsPanel } from "./components/ClipsPanel";
import { OutlinePanel } from "./components/OutlinePanel";
import { Reader } from "./components/Reader";
import { ThreadsPanel } from "./components/ThreadsPanel";
import { appendChildren, contextToOutline, threadToOutline } from "./outline";
import { useAppState } from "./state";
import { extractReferences, findThread } from "./tool6";

export function App() {
  const [s, dispatch] = useAppState();
  const [paperLoading, setPaperLoading] = useState(false);
  const [paperError, setPaperError] = useState<string>();
  const [job, setJob] = useState<JobStatus>();
  const [relabeling, setRelabeling] = useState(false);
  const [openingRef, setOpeningRef] = useState<string>();
  const [toast, setToast] = useState<string>();
  const poll = useRef<number | undefined>(undefined);

  // [tool_6 extract] outline -> references: recomputed on every outline version (processes 4 and 5).
  const references = useMemo(() => extractReferences(s.outline, s.contexts), [s.outline, s.contexts]);

  const loadPaper = async (arxiv: string) => {
    setPaperLoading(true);
    setPaperError(undefined);
    try {
      dispatch({ type: "setPaper", paper: await api.loadPaper(arxiv) });
    } catch (e) {
      setPaperError(String((e as Error).message));
    } finally {
      setPaperLoading(false);
    }
  };

  // Process 2: start the pipeline from selected_clips and poll the job.
  const findThreads = async () => {
    const selected = s.clips.filter((c) => s.selectedClipIds.includes(c.id));
    try {
      const j = await api.startThreads(selected);
      setJob(j);
      window.clearInterval(poll.current);
      poll.current = window.setInterval(async () => {
        const cur = await api.job(j.id).catch(() => undefined);
        if (!cur) return;
        setJob(cur);
        if (cur.state !== "running") {
          window.clearInterval(poll.current);
          if (cur.result) dispatch({ type: "addRun", run: cur.result });
        }
      }, 1200);
    } catch (e) {
      setJob({ id: "x", state: "error", log: [{ t: Date.now(), step: "error", msg: String((e as Error).message) }] });
    }
  };
  useEffect(() => () => window.clearInterval(poll.current), []);

  const run = s.runs[s.activeRun];

  const relabel = async () => {
    if (!run) return;
    setRelabeling(true);
    try {
      dispatch({ type: "relabelRun", i: s.activeRun, hierarchy: await api.relabel(run.hierarchy, run.contexts) });
    } catch (e) {
      setToast(`Relabeling failed: ${(e as Error).message}`);
    } finally {
      setRelabeling(false);
    }
  };

  // Process 4: [human compose] selected_nodes + outline_1 -> outline_2
  const addSelectedToOutline = () => {
    if (!run) return;
    const nodes = s.selectedNodes.flatMap((k) => {
      if (k.startsWith("t:")) {
        const t = findThread(run.hierarchy, k.slice(2));
        return t ? [threadToOutline(t)] : [];
      }
      const c = s.contexts[k.slice(2)];
      return c ? [contextToOutline(c)] : [];
    });
    dispatch({ type: "setOutline", outline: appendChildren(s.outline, s.outline.id, nodes) });
    dispatch({ type: "clearNodes" });
  };
  const dropThread = (threadId: string, parentId: string) => {
    const t = findThread(run?.hierarchy, threadId);
    if (t) dispatch({ type: "setOutline", outline: appendChildren(s.outline, parentId, [threadToOutline(t)]) });
  };
  const dropContext = (contextId: string, parentId: string) => {
    const c = s.contexts[contextId];
    if (c) dispatch({ type: "setOutline", outline: appendChildren(s.outline, parentId, [contextToOutline(c)]) });
  };

  // Process 6: [human select] reference -> [tool_6 execute] -> paper_2 in the reader.
  const openReference = async (r: Reference) => {
    setOpeningRef(r.key);
    try {
      dispatch({ type: "setPaper", paper: await api.openReference(r) });
      document.querySelector(".paper")?.scrollTo({ top: 0 });
    } catch (e) {
      setToast(`Could not open reference: ${(e as Error).message}`);
    } finally {
      setOpeningRef(undefined);
    }
  };

  return (
    <div className="app">
      <header>
        <b>System X</b>
        <span>clip a paper → follow its citations into threads → build an outline</span>
        {toast && (
          <span className="toast" onClick={() => setToast(undefined)}>
            {toast} ✕
          </span>
        )}
      </header>
      <main>
        <div className="col left">
          <Reader paper={s.paper} loading={paperLoading} error={paperError} onLoad={loadPaper} onClip={(clip) => dispatch({ type: "addClip", clip })} />
          <ClipsPanel
            clips={s.clips}
            selectedIds={s.selectedClipIds}
            job={job}
            onToggle={(id) => dispatch({ type: "toggleClip", id })}
            onRemove={(id) => dispatch({ type: "removeClip", id })}
            onFindThreads={findThreads}
          />
        </div>
        <div className="col mid">
          <ThreadsPanel
            runs={s.runs}
            activeRun={s.activeRun}
            contexts={s.contexts}
            selectedThreadId={s.selectedThreadId}
            selectedNodes={s.selectedNodes}
            relabeling={relabeling}
            onSetRun={(i) => dispatch({ type: "setActiveRun", i })}
            onSelectThread={(id) => dispatch({ type: "selectThread", id })}
            onToggleNode={(key) => dispatch({ type: "toggleNode", key })}
            onAddSelected={addSelectedToOutline}
            onRelabel={relabel}
          />
        </div>
        <div className="col right">
          <OutlinePanel
            outline={s.outline}
            references={references}
            contexts={s.contexts}
            canUndo={s.outlineHistory.length > 0}
            openingRef={openingRef}
            onChange={(outline) => dispatch({ type: "setOutline", outline })}
            onUndo={() => dispatch({ type: "undoOutline" })}
            onDropThread={dropThread}
            onDropContext={dropContext}
            onOpenReference={openReference}
          />
        </div>
      </main>
    </div>
  );
}
