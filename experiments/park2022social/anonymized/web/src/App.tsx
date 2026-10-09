// Orchestrates the five processes of design.json over shared state (r1, r2*, r7*, selection).
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  attachChildren,
  attachUserIdea,
  composeTrees,
  composeVariantTrees,
  layoutMap,
  newId,
  selectBranchesForAlternatives,
  selectNode,
} from '../../shared/graph.ts';
import {
  DEFAULT_BRIEF,
  type Brief,
  type BranchTree,
  type ChildrenResponse,
  type DetailsResponse,
  type ExpandBriefResponse,
  type ExpandSpec,
  type IdeasResponse,
  type NodeSelection,
  type Round,
  type VariantSpec,
  type VariantsResponse,
} from '../../shared/types.ts';
import { post } from './api.ts';
import { BriefForm } from './BriefForm.tsx';
import { Gallery, PinnedView, type GalleryItem } from './Gallery.tsx';
import { NodePanel } from './NodePanel.tsx';
import { colorFor, TreeSvg } from './TreeSvg.tsx';

interface PromptEntry { id: string; step: string; label: string; prompt: string }
type Details = { idea: string; items: string[] }[];

const STORE_KEY = 'system-x-state-v1';

function loadState(): { rounds: Round[]; currentId: string | null; brief: Brief } {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { rounds: [], currentId: null, brief: DEFAULT_BRIEF };
}

export function App() {
  const initial = useMemo(loadState, []);
  const [brief, setBrief] = useState<Brief>(initial.brief); // r1 (being edited)
  const [rounds, setRounds] = useState<Round[]>(initial.rounds);
  const [currentId, setCurrentId] = useState<string | null>(initial.currentId);
  const [selection, setSelection] = useState<NodeSelection | null>(null); // r10 / r16
  const [p1Status, setP1Status] = useState<string | null>(null);
  const [nodeBusy, setNodeBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<PromptEntry[]>([]);
  const [showPrompts, setShowPrompts] = useState(false);
  const [zoom, setZoom] = useState(1);
  // process 4
  const [alts, setAlts] = useState<GalleryItem[] | null>(null); // r28*
  const [altStatus, setAltStatus] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null); // r29
  // process 5
  const [variants, setVariants] = useState<{ node: string; items: GalleryItem[] } | null>(null); // r33*

  const roundRef = useRef(rounds);
  roundRef.current = rounds;

  useEffect(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ rounds, currentId, brief }));
  }, [rounds, currentId, brief]);

  const round = rounds.find((r) => r.id === currentId) ?? null;
  const layout = useMemo(() => (round ? layoutMap(round.brief.topic, round.trees) : null), [round]);

  const logPrompt = (step: string, label: string, prompt: string) =>
    setPrompts((p) => [{ id: newId('p'), step, label, prompt }, ...p].slice(0, 60));
  const fail = (e: unknown) => setErrors((x) => [...x, e instanceof Error ? e.message : String(e)]);
  const updateRound = (id: string, fn: (r: Round) => Round) => setRounds((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));
  const setTree = (roundId: string, index: number, tree: BranchTree) =>
    updateRound(roundId, (r) => ({ ...r, trees: r.trees.map((t, i) => (i === index ? tree : t)) }));

  function resetSide() {
    setSelection(null);
    setAlts(null);
    setPinned(null);
    setVariants(null);
  }

  // ---------------- Process 1 ----------------
  async function runProcess1(b: Brief) {
    resetSide();
    setErrors([]);
    const roundId = newId('round');
    setRounds((rs) => [...rs, { id: roundId, createdAt: Date.now(), brief: b, branches: [], trees: [] }]);
    setCurrentId(roundId);
    try {
      // [model expand]~ r1 → r2*
      setP1Status('Expanding the brief into branches…');
      const exp = await post<ExpandBriefResponse>('/api/p1/expand', { brief: b });
      logPrompt('r1→r2', 'expand brief', exp.prompt);
      const branches = exp.branches;
      const ideas: string[][] = branches.map(() => []);
      const details: Details[] = branches.map(() => []);
      // [tool compose] r7* — partial trees are composed as results arrive
      const recompose = () => updateRound(roundId, (r) => ({ ...r, branches, trees: composeTrees(branches, ideas, details) }));
      recompose();
      let done = 0;
      setP1Status(`Generating ideas and details for ${branches.length} branches…`);
      await Promise.all(
        branches.map(async (branch, i) => {
          try {
            // [tool compose] r3 + [model generate]~ r4 (server composes the prompt)
            const ir = await post<IdeasResponse>('/api/p1/ideas', { brief: b, branches, index: i });
            logPrompt('r3', `ideas · ${branch}`, ir.prompt);
            ideas[i] = ir.ideas;
            recompose();
            // [tool compose] r5 + [model generate]~ r6
            const dr = await post<DetailsResponse>('/api/p1/details', { brief: b, branch, ideas: ir.ideas });
            logPrompt('r5', `details · ${branch}`, dr.prompt);
            details[i] = dr.details;
            recompose();
          } catch (e) {
            fail(new Error(`Branch "${branch}": ${e instanceof Error ? e.message : e}`));
          } finally {
            done++;
            setP1Status(`Generating ideas and details… ${done}/${branches.length} branches done`);
          }
        }),
      );
    } catch (e) {
      fail(e);
    } finally {
      setP1Status(null);
    }
  }

  // ---------------- Process 2 / 5 / 3: node actions ----------------
  function onSelectNode(treeIndex: number, nodeId: string) {
    if (!round || p1Status) return;
    setSelection(selectNode(round.trees, treeIndex, nodeId)); // [human select] → r9 + r10
  }

  async function onExpand(spec: ExpandSpec) {
    if (!round || !selection) return;
    const { treeIndex, nodeId } = selection;
    const tree = round.trees[treeIndex]; // r9
    setNodeBusy('expand');
    try {
      const res = await post<ChildrenResponse>('/api/p2/expand-node', { brief: round.brief, tree: tree.root, selection, spec });
      logPrompt('r12', `expand · ${selection.text}`, res.prompt);
      // [tool compose] r14, then [tool translate] r15 by re-render
      setTree(round.id, treeIndex, { root: attachChildren(tree.root, nodeId, res.children), expanded: true });
    } catch (e) {
      fail(e);
    } finally {
      setNodeBusy(null);
    }
  }

  async function onBuildOn(userIdea: string) {
    if (!round || !selection) return;
    const { treeIndex, nodeId } = selection;
    const tree = round.trees[treeIndex]; // r14
    setNodeBusy('own');
    try {
      const res = await post<ChildrenResponse>('/api/p3/build-on', { brief: round.brief, tree: tree.root, selection, userIdea });
      logPrompt('r18', `build on · ${userIdea.slice(0, 40)}`, res.prompt);
      // [tool compose] r20, then [tool translate] r21
      setTree(round.id, treeIndex, { root: attachUserIdea(tree.root, nodeId, userIdea, res.children), expanded: true });
    } catch (e) {
      fail(e);
    } finally {
      setNodeBusy(null);
    }
  }

  async function onVariants(spec: VariantSpec) {
    if (!round || !selection) return;
    const { treeIndex, nodeId, text } = selection;
    const tree = round.trees[treeIndex]; // r9_2
    setNodeBusy('variants');
    try {
      const res = await post<VariantsResponse>('/api/p5/variants', { brief: round.brief, tree: tree.root, selection, spec });
      logPrompt('r31', `variants · ${text}`, res.prompt);
      // [tool compose] r32*, [tool translate] r33*
      const vt = composeVariantTrees(tree.root, nodeId, res.variants);
      setVariants({
        node: text,
        items: vt.map((v, i) => ({ key: `v${i}`, title: v.label || `Variant ${i + 1}`, root: v.root, color: colorFor(treeIndex) })),
      });
    } catch (e) {
      fail(e);
    } finally {
      setNodeBusy(null);
    }
  }

  // ---------------- Process 4 ----------------
  async function runAlternatives() {
    if (!round) return;
    const b = round.brief;
    // [tool select] r2* + r8 → r22*
    const chosen = selectBranchesForAlternatives(round.branches, round.trees);
    const originalIndex = chosen.map((c) => round.branches.indexOf(c));
    const ideas: string[][] = chosen.map(() => []);
    const details: Details[] = chosen.map(() => []);
    setAlts([]);
    setPinned(null);
    setAltStatus(`Generating alternative takes on: ${chosen.join(', ')}…`);
    const recompose = () => {
      // [tool compose] r27*, [tool translate] r28*
      const trees = composeTrees(chosen, ideas, details);
      setAlts(trees.map((t, j) => ({ key: `alt${j}`, title: chosen[j], root: t.root, color: colorFor(originalIndex[j]) })));
    };
    await Promise.all(
      chosen.map(async (branch, j) => {
        try {
          const ir = await post<IdeasResponse>('/api/p4/alt-ideas', { brief: b, branches: chosen, index: j });
          logPrompt('r23', `alt ideas · ${branch}`, ir.prompt);
          ideas[j] = ir.ideas;
          const dr = await post<DetailsResponse>('/api/p1/details', { brief: b, branch, ideas: ir.ideas });
          logPrompt('r25', `alt details · ${branch}`, dr.prompt);
          details[j] = dr.details;
          recompose();
        } catch (e) {
          fail(new Error(`Alternative for "${branch}": ${e instanceof Error ? e.message : e}`));
        }
      }),
    );
    setAltStatus(null);
  }

  const selectedTree = round && selection ? round.trees[selection.treeIndex] : null;
  const pinnedItem = alts?.find((a) => a.key === pinned) ?? null;
  const sortedRounds = [...rounds].reverse();

  return (
    <div className="app">
      <header>
        <h1>Idea Map Explorer</h1>
        <span className="tag">System X</span>
        <div className="spacer" />
        <button className="small" onClick={() => setShowPrompts((s) => !s)}>{showPrompts ? 'Hide prompts' : `Prompts (${prompts.length})`}</button>
      </header>

      <div className="layout">
        <aside className="left">
          <BriefForm brief={brief} onChange={setBrief} onGenerate={runProcess1} busy={!!p1Status} hasMap={!!round} />
          {rounds.length > 0 && (
            <section className="panel rounds">
              <h2>Rounds</h2>
              <ul>
                {sortedRounds.map((r, i) => (
                  <li key={r.id}>
                    <button
                      className={r.id === currentId ? 'round on' : 'round'}
                      disabled={!!p1Status}
                      onClick={() => {
                        resetSide();
                        setCurrentId(r.id);
                        setBrief(r.brief);
                      }}
                    >
                      <b>#{rounds.length - i}</b> {r.brief.topic}
                      <small>{new Date(r.createdAt).toLocaleTimeString()} · {r.branches.length} branches</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <main className="center">
          {errors.length > 0 && (
            <div className="error-bar">
              {errors.map((e, i) => <div key={i}>{e}</div>)}
              <button className="link" onClick={() => setErrors([])}>dismiss</button>
            </div>
          )}
          {!round && <div className="empty">Write a brief on the left and generate a map.</div>}
          {round && (
            <>
              <div className="toolbar">
                <span className="status">{p1Status ?? 'Click any node to expand it, add your own idea, or see variants.'}</span>
                <div className="spacer" />
                <button className="small" onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}>−</button>
                <span className="zoom">{Math.round(zoom * 100)}%</span>
                <button className="small" onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}>+</button>
                <button className="small" disabled={!!p1Status || !!altStatus || round.branches.length === 0} onClick={runAlternatives}>
                  Alternative takes
                </button>
              </div>
              <div className="map-scroll">
                {layout && (
                  <TreeSvg
                    layout={layout}
                    scale={zoom}
                    selectedId={selection?.nodeId}
                    onSelect={(n) => onSelectNode(n.treeIndex, n.node.id)}
                  />
                )}
              </div>
              {alts && (
                <Gallery
                  title="Alternative takes"
                  subtitle="Least-developed branches, regenerated from a different angle. Select one to compare with the map."
                  items={alts}
                  loading={altStatus}
                  pinnedKey={pinned}
                  onPin={(k) => setPinned((p) => (p === k ? null : k))}
                  onClose={() => {
                    setAlts(null);
                    setPinned(null);
                  }}
                />
              )}
              {variants && (
                <Gallery
                  title={`Variants for “${variants.node}”`}
                  subtitle="Alternative ways to develop the selected node."
                  items={variants.items}
                  onClose={() => setVariants(null)}
                />
              )}
            </>
          )}
        </main>

        <aside className="right">
          {selection && selectedTree && (
            <NodePanel
              key={selection.nodeId}
              selection={selection}
              tree={selectedTree}
              busy={nodeBusy}
              onExpand={onExpand}
              onBuildOn={onBuildOn}
              onVariants={onVariants}
              onClear={() => setSelection(null)}
            />
          )}
          {pinnedItem && <PinnedView item={pinnedItem} onUnpin={() => setPinned(null)} />}
          {!selection && !pinnedItem && round && (
            <section className="panel hint-panel">
              <h2>How it works</h2>
              <ol>
                <li>Generate a map from the brief. Edit the brief and regenerate to start a new round; earlier rounds stay in the list.</li>
                <li>Click a node to <b>expand</b> it or see <b>variants</b>.</li>
                <li>After expanding a branch, add <b>your own idea</b> and let the model build on it.</li>
                <li><b>Alternative takes</b> regenerates the least-developed branches.</li>
              </ol>
              <div className="legend">
                <span className="lg user">your idea</span>
                <span className="lg fresh">new</span>
              </div>
            </section>
          )}
          {showPrompts && (
            <section className="panel prompts">
              <h2>Composed prompts</h2>
              {prompts.length === 0 && <div className="sub">None yet.</div>}
              {prompts.map((p) => (
                <details key={p.id}>
                  <summary><code>{p.step}</code> {p.label}</summary>
                  <pre>{p.prompt}</pre>
                </details>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
