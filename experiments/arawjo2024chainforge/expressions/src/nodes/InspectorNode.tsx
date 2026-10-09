import { useStore, type NodeDataMap } from '../store';
import { ResponseView } from '../components/Inspector';
import { Shell, useNodeData } from './Shell';

/** response_view (process 2) as a node on the canvas, with its inspection_settings */
export function InspectorNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['inspector']>(id);
  const responses = useStore((s) => {
    const e = s.edges.find((e) => e.target === id && e.targetHandle === 'responses');
    return e ? s.outputs[e.source]?.responses : undefined;
  });
  const setInspector = useStore((s) => s.setInspector);
  return (
    <Shell
      id={id}
      type="inspector"
      width={520}
      inputs={[{ id: 'responses', label: 'responses' }]}
      extraButtons={
        responses ? (
          <button className="small-btn" onClick={() => setInspector(id)}>
            Expand
          </button>
        ) : null
      }
    >
      {responses ? (
        <div className="nodrag nowheel inspector-node-body">
          <ResponseView compact responses={responses} settings={data.settings} onSettings={(settings) => update({ settings })} />
        </div>
      ) : (
        <div className="muted small">Connect the responses of a Prompt, Chat Turn or evaluator node.</div>
      )}
    </Shell>
  );
}
