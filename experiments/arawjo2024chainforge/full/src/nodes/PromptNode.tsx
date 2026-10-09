// prompt_template + generation_settings -> responses (process 1, 3, 6, 11) and Chat Turn (process 12)
import { useEffect, useMemo } from 'react';
import { useEdges, useNodes, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { NodeShell, InPort, OutPort, LLMList, useUpdate } from './common';
import { templateVars } from '../lib/template';
import { buildPromptRequests } from '../lib/flow';
import type { ResponseRecord } from '../types';
import { exportResponses } from '../lib/export';
import { useApp } from '../context';

function usePreview(id: string) {
  const nodes = useNodes();
  const edges = useEdges();
  return useMemo(() => buildPromptRequests({ nodes: nodes as any, edges: edges as any }, id), [nodes, edges, id]);
}

export function PromptNode({ id, data, type }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const { inspect } = useApp();
  const isChat = type === 'chat';
  const vars = templateVars(d.template ?? '');
  const updateInternals = useUpdateNodeInternals();
  useEffect(() => updateInternals(id), [vars.join('|')]);
  const preview = usePreview(id);
  const responses: ResponseRecord[] = d.responses ?? [];
  const n = Math.max(1, Number(d.n) || 1);
  const calls = isChat && d.continueSameModel ? preview.requests.length * n : preview.requests.length * (d.llms?.length ?? 0) * n;
  return (
    <NodeShell id={id} data={d} kind={isChat ? 'Chat Turn' : 'Prompt'} color={isChat ? '#a855f7' : '#f59e0b'} runnable inspectable width={360}>
      <OutPort label="responses" />
      {isChat && <InPort id="conversations" label="past conversations" />}
      {vars.map((v) => <InPort key={v} id={v} label={`{${v}}`} />)}
      <label className="block">{isChat ? 'Follow-up message template' : 'Prompt template'}
        <textarea className="nodrag nowheel" rows={4} value={d.template ?? ''} placeholder="Write a prompt. Use {variable} for inputs and {#column} for metadata."
          onChange={(e) => update({ template: e.target.value })} />
      </label>
      {isChat && (
        <label className="check nodrag"><input type="checkbox" checked={!!d.continueSameModel} onChange={(e) => update({ continueSameModel: e.target.checked })} /> continue with the same model as the conversation</label>
      )}
      {(!isChat || !d.continueSameModel) && <><div className="section-title">Models</div><LLMList llms={d.llms ?? []} onChange={(llms) => update({ llms })} /></>}
      <label className="inline nodrag">samples per prompt <input type="number" min={1} max={20} value={n} onChange={(e) => update({ n: Number(e.target.value) })} /></label>
      <div className="muted small">
        {preview.missing.length ? `Connect: ${preview.missing.map((m) => (m === 'conversations' ? 'past conversations' : `{${m}}`)).join(', ')}` : `${preview.requests.length} prompt(s) → ${calls} model call(s)`}
      </div>
      {preview.requests.length > 0 && (
        <details className="nodrag"><summary className="small">preview prompts</summary>
          <div className="preview nowheel">{preview.requests.slice(0, 30).map((r, i) => <pre key={i}>{r.prompt}</pre>)}</div>
        </details>
      )}
      {responses.length > 0 && (
        <div className="result-bar">
          <span>{responses.reduce((s, r) => s + r.texts.length, 0)} responses</span>
          <button onClick={() => inspect(id)}>Inspect</button>
          <button onClick={() => exportResponses(responses, d.name)}>Export .xlsx</button>
        </div>
      )}
    </NodeShell>
  );
}
