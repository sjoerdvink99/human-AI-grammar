// Process 2: model_data_1 -> [human select] instance_1 -> [human compose] prototype_1
import type { Instance, ModelData, Prototype } from '../types';
import { EditableTable } from './EditableTable';
import { PrototypeEditor } from './PrototypeEditor';

interface Props {
  modelData: ModelData | null;
  instance: Instance;
  setInstance: (i: Instance) => void;
  prototype: Prototype;
  setPrototype: (p: Prototype) => void;
}

export function DesignView({ modelData, instance, setInstance, prototype, setPrototype }: Props) {
  if (!modelData) return <div className="page"><section className="card"><p>Run a model on the <b>Model</b> tab first.</p></section></div>;
  const row = modelData.rows.find((r) => r.id === instance?.rowId);
  return (
    <div className="page">
      <section className="card">
        <header><h2>Pick an instance to design with <span className="id">instance</span></h2></header>
        <p className="muted">Click a row. The prototype canvas shows this persona's real model output.</p>
        <EditableTable table={modelData} highlightColumns={modelData.outputColumns} selectedRowId={instance?.rowId ?? null} onSelectRow={(id) => setInstance({ rowId: id })} />
      </section>
      <section className="card">
        <header><h2>Compose the prototype <span className="id">prototype</span></h2>
          {row && <span className="muted">Showing: <b>{String(row.name ?? row.id)}</b></span>}
        </header>
        {!row ? <p className="muted">Select an instance above to start composing.</p> : (
          <PrototypeEditor prototype={prototype} setPrototype={setPrototype} row={row} fields={modelData.columns.filter((c) => c !== 'id')} outputFields={modelData.outputColumns} />
        )}
      </section>
    </div>
  );
}
