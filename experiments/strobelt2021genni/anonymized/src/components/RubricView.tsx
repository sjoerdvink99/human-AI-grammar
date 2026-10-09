// r8 owned by the main view. P4 [human modify]: r8_2 -> r8_3 by direct editing of the tree.
import { useState } from "react";
import { addChildRule, deleteRule, moveRule, updateRule } from "../rubric";
import type { Rubric, Rule } from "../types";
import { LabelBadge } from "./common";

export function RubricView({
  rubric,
  history,
  labels,
  highlight,
  onChange,
  onRestore,
}: {
  rubric: Rubric;
  history: Rubric[];
  labels: string[];
  highlight: string[];
  onChange: (r: Rubric) => void;
  onRestore: (version: number) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="rubric">
      <div className="panel-head">
        <h3>Rubric</h3>
        <span className="small muted">v{rubric.version}</span>
      </div>
      <div className="row gap small-pad">
        <select
          value=""
          onChange={(e) => e.target.value && onRestore(Number(e.target.value))}
          disabled={history.length < 2}
          title="Restore an earlier version (saved as a new version)"
        >
          <option value="">History ({history.length})</option>
          {[...history]
            .reverse()
            .slice(1)
            .map((h) => (
              <option key={h.version} value={h.version}>
                restore v{h.version} ({countRules(h.rules)} rules)
              </option>
            ))}
        </select>
        <button className="btn small" onClick={() => setAdding(true)}>
          + Rule
        </button>
      </div>
      <div className="rubric-body">
        {rubric.rules.length === 0 && !adding && (
          <p className="muted small">Empty. Rules appear here as you write them from examples; you can edit them directly.</p>
        )}
        <RuleList rules={rubric.rules} rubric={rubric} labels={labels} highlight={highlight} onChange={onChange} />
        {adding && (
          <RuleEditor
            labels={labels}
            initial={{ criterion: "", label: labels[0] }}
            onCancel={() => setAdding(false)}
            onSave={(c, l) => {
              onChange(addChildRule(rubric, null, c, l));
              setAdding(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

function countRules(rules: Rule[]): number {
  return rules.reduce((n, r) => n + 1 + countRules(r.children), 0);
}

function RuleList(props: { rules: Rule[]; rubric: Rubric; labels: string[]; highlight: string[]; onChange: (r: Rubric) => void }) {
  return (
    <ul className="tree editable">
      {props.rules.map((r) => (
        <RuleItem key={r.id} rule={r} {...props} />
      ))}
    </ul>
  );
}

function RuleItem({
  rule,
  rubric,
  labels,
  highlight,
  onChange,
}: {
  rule: Rule;
  rubric: Rubric;
  labels: string[];
  highlight: string[];
  onChange: (r: Rubric) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [addingChild, setAddingChild] = useState(false);
  return (
    <li>
      {editing ? (
        <RuleEditor
          labels={labels}
          initial={rule}
          onCancel={() => setEditing(false)}
          onSave={(criterion, label) => {
            onChange(updateRule(rubric, rule.id, { criterion, label }));
            setEditing(false);
          }}
        />
      ) : (
        <div className={`node ${highlight.includes(rule.id) ? "highlight" : ""}`} onDoubleClick={() => setEditing(true)}>
          <div>
            <span className="rid">{rule.id}</span> {rule.criterion} <span className="arrow">→</span>{" "}
            <LabelBadge label={rule.label} labels={labels} />
          </div>
          <div className="node-actions">
            <button title="Edit" onClick={() => setEditing(true)}>✎</button>
            <button title="Add refinement" onClick={() => setAddingChild(true)}>＋</button>
            <button title="Move up" onClick={() => onChange(moveRule(rubric, rule.id, -1))}>↑</button>
            <button title="Move down" onClick={() => onChange(moveRule(rubric, rule.id, 1))}>↓</button>
            <button
              title="Delete (with refinements)"
              onClick={() =>
                (rule.children.length === 0 || confirm(`Delete ${rule.id} and its ${rule.children.length} refinement(s)?`)) &&
                onChange(deleteRule(rubric, rule.id))
              }
            >
              ✕
            </button>
          </div>
        </div>
      )}
      {(rule.children.length > 0 || addingChild) && (
        <>
          <RuleList rules={rule.children} rubric={rubric} labels={labels} highlight={highlight} onChange={onChange} />
          {addingChild && (
            <ul className="tree">
              <li>
                <RuleEditor
                  labels={labels}
                  initial={{ criterion: "", label: rule.label }}
                  onCancel={() => setAddingChild(false)}
                  onSave={(c, l) => {
                    onChange(addChildRule(rubric, rule.id, c, l));
                    setAddingChild(false);
                  }}
                />
              </li>
            </ul>
          )}
        </>
      )}
    </li>
  );
}

function RuleEditor({
  labels,
  initial,
  onSave,
  onCancel,
}: {
  labels: string[];
  initial: { criterion: string; label: string };
  onSave: (criterion: string, label: string) => void;
  onCancel: () => void;
}) {
  const [criterion, setCriterion] = useState(initial.criterion);
  const [label, setLabel] = useState(initial.label);
  return (
    <div className="rule-editor">
      <textarea
        autoFocus
        rows={2}
        value={criterion}
        placeholder="Condition…"
        onChange={(e) => setCriterion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && criterion.trim()) {
            e.preventDefault();
            onSave(criterion.trim(), label);
          }
          if (e.key === "Escape") onCancel();
        }}
      />
      <div className="row gap">
        <select value={label} onChange={(e) => setLabel(e.target.value)}>
          {labels.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <button className="btn small primary" disabled={!criterion.trim()} onClick={() => onSave(criterion.trim(), label)}>
          Save
        </button>
        <button className="btn small ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
