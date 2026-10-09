// P1 [human decompose], P3 [human modify] (accepting completions), P5 [human select], P7 [human modify].
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PromptNode, PromptTree } from "../../../shared/types.ts";
import { cloneTree, findNode, findParent, makeNode } from "../../../shared/tools.ts";

export interface Completion {
  nodeId: string;
  text: string;
}

interface Props {
  tree: PromptTree;
  onChange: (tree: PromptTree) => void;
  focusId: string | null;
  onFocus: (id: string) => void;
  completion: Completion | null;
  completionLoading: string | null;
  onRequestCompletion: (nodeId: string) => void;
  onAcceptCompletion: () => void;
  onDismissCompletion: () => void;
  onSelectPhrase: (nodeId: string, phrase: string) => void;
  onHoverLines: (node: PromptNode | null) => void;
  selectedPhraseNode: string | null;
  disabled?: boolean;
}

export default function TreeEditor(props: Props) {
  const [focusRequest, setFocusRequest] = useState<{ id: string; n: number } | null>(null);
  const requestFocus = (id: string) => setFocusRequest({ id, n: Date.now() });

  const mutate = (fn: (t: PromptTree) => string | void) => {
    const next = cloneTree(props.tree);
    const focus = fn(next);
    props.onChange(next);
    if (focus) requestFocus(focus);
  };

  const ops = {
    setText: (id: string, text: string) =>
      mutate((t) => {
        const n = findNode(t, id);
        if (n) {
          n.text = text;
          n.status = "edited";
        }
      }),
    addSibling: (id: string) =>
      mutate((t) => {
        const parent = findParent(t, id);
        if (!parent) return;
        const node = makeNode("");
        parent.children.splice(parent.children.findIndex((c) => c.id === id) + 1, 0, node);
        return node.id;
      }),
    addChild: (id: string) =>
      mutate((t) => {
        const n = findNode(t, id);
        if (!n) return;
        const node = makeNode("");
        n.children.push(node);
        return node.id;
      }),
    indent: (id: string) =>
      mutate((t) => {
        const parent = findParent(t, id);
        if (!parent) return;
        const i = parent.children.findIndex((c) => c.id === id);
        if (i <= 0) return id;
        const [node] = parent.children.splice(i, 1);
        node.status = "edited";
        parent.children[i - 1].children.push(node);
        return id;
      }),
    outdent: (id: string) =>
      mutate((t) => {
        const parent = findParent(t, id);
        if (!parent || parent.id === "root") return id;
        const grand = findParent(t, parent.id);
        if (!grand) return id;
        const i = parent.children.findIndex((c) => c.id === id);
        const [node] = parent.children.splice(i, 1);
        node.status = "edited";
        grand.children.splice(grand.children.findIndex((c) => c.id === parent.id) + 1, 0, node);
        return id;
      }),
    remove: (id: string) =>
      mutate((t) => {
        const parent = findParent(t, id);
        if (!parent) return;
        const i = parent.children.findIndex((c) => c.id === id);
        const [node] = parent.children.splice(i, 1);
        parent.children.splice(i, 0, ...node.children); // keep sub-steps
        if (!t.root.children.length) t.root.children.push(makeNode(""));
        return (parent.children[i - 1] ?? parent.children[i] ?? (parent.id !== "root" ? parent : t.root.children[0]))?.id;
      }),
  };

  return (
    <div className="tree">
      {props.tree.root.children.map((n, i) => (
        <NodeRow key={n.id} node={n} path={`${i + 1}`} ops={ops} focusRequest={focusRequest} {...props} />
      ))}
      <button className="link-btn" disabled={props.disabled} onClick={() => mutate((t) => {
        const node = makeNode("");
        t.root.children.push(node);
        return node.id;
      })}>
        + add step
      </button>
    </div>
  );
}

type Ops = {
  setText: (id: string, text: string) => void;
  addSibling: (id: string) => void;
  addChild: (id: string) => void;
  indent: (id: string) => void;
  outdent: (id: string) => void;
  remove: (id: string) => void;
};

function NodeRow(props: Props & { node: PromptNode; path: string; ops: Ops; focusRequest: { id: string; n: number } | null }) {
  const { node, ops } = props;
  const ref = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState("");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [node.text]);

  useEffect(() => {
    if (props.focusRequest?.id === node.id) {
      ref.current?.focus();
      const len = ref.current?.value.length ?? 0;
      ref.current?.setSelectionRange(len, len);
    }
  }, [props.focusRequest, node.id]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      ops.addSibling(node.id);
    } else if (e.key === "Tab" && props.completion?.nodeId === node.id && !e.shiftKey) {
      e.preventDefault();
      props.onAcceptCompletion();
    } else if (e.key === "Tab") {
      e.preventDefault();
      e.shiftKey ? ops.outdent(node.id) : ops.indent(node.id);
    } else if (e.key === "Backspace" && node.text === "" && !node.children.length) {
      e.preventDefault();
      ops.remove(node.id);
    } else if (e.key === " " && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      props.onRequestCompletion(node.id);
    } else if (e.key === "Escape" && props.completion?.nodeId === node.id) {
      props.onDismissCompletion();
    }
  };

  const updateSelection = () => {
    const el = ref.current;
    if (!el) return;
    setSelection(el.value.slice(el.selectionStart, el.selectionEnd).trim());
  };

  const tags: string[] = [];
  if (node.origin === "model-inferred") tags.push("inferred from code");
  if (node.origin === "recommendation") tags.push("recommended");
  if (node.origin === "code-edit") tags.push("from code edit");
  const statusLabel: Record<string, string> = {
    edited: "edited — code not updated yet",
    "code-changed": "linked code was edited by hand",
    orphaned: "linked code was removed",
    synced: "in sync with code",
  };

  return (
    <div className="node">
      <div
        className={`node-row status-${node.status} origin-${node.origin} ${props.focusId === node.id ? "focused" : ""} ${props.selectedPhraseNode === node.id ? "phrase-node" : ""}`}
        onMouseEnter={() => props.onHoverLines(node)}
        onMouseLeave={() => props.onHoverLines(null)}
      >
        <span className="node-path" title={statusLabel[node.status]}>
          {props.path}
        </span>
        <div className="node-body">
          <textarea
            ref={ref}
            rows={1}
            value={node.text}
            disabled={props.disabled}
            placeholder={props.path === "1" && !node.text ? "Describe a step, e.g. “Compute monthly mean temperature per city”" : "step…"}
            onChange={(e) => ops.setText(node.id, e.target.value)}
            onFocus={() => props.onFocus(node.id)}
            onKeyDown={onKeyDown}
            onSelect={updateSelection}
            onBlur={() => setTimeout(() => setSelection(""), 200)}
          />
          {props.completion?.nodeId === node.id && (
            <div className="ghost">
              <span className="ghost-text">{props.completion.text}</span>
              <button onMouseDown={(e) => e.preventDefault()} onClick={props.onAcceptCompletion}>
                Accept <kbd>Tab</kbd>
              </button>
              <button className="secondary" onClick={props.onDismissCompletion}>
                Dismiss
              </button>
            </div>
          )}
          {props.completionLoading === node.id && <div className="ghost loading">thinking of a completion…</div>}
          {(tags.length > 0 || node.lines.length > 0) && (
            <div className="node-meta">
              {tags.map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
              {node.lines.map((r) => (
                <span key={`${r.start}-${r.end}`} className="lines-badge" title="linked code lines">
                  L{r.start}
                  {r.end !== r.start ? `–${r.end}` : ""}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="node-actions">
          {selection && (
            <button
              className="find-btn"
              title="P5: find the code that implements the selected phrase"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => props.onSelectPhrase(node.id, selection)}
            >
              Find “{selection.length > 18 ? selection.slice(0, 18) + "…" : selection}” in code
            </button>
          )}
          <button className="icon" title="Suggest a completion (Ctrl/⌘+Space)" disabled={props.disabled} onClick={() => props.onRequestCompletion(node.id)}>
            ✨
          </button>
          <button className="icon" title="Add sub-step" disabled={props.disabled} onClick={() => ops.addChild(node.id)}>
            ↳
          </button>
          <button className="icon" title="Delete step" disabled={props.disabled} onClick={() => ops.remove(node.id)}>
            ×
          </button>
        </div>
      </div>
      {node.children.length > 0 && (
        <div className="children">
          {node.children.map((c, i) => (
            <NodeRow key={c.id} {...props} node={c} path={`${props.path}.${i + 1}`} />
          ))}
        </div>
      )}
    </div>
  );
}
