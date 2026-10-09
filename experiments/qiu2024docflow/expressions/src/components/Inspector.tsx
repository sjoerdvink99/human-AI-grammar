import { KIND_INFO } from '../defaults';
import {
  CategorizePanel,
  CorpusPanel,
  EmbedPanel,
  FlowPanel,
  KeywordPanel,
  MapPanel,
  RefinePanel,
  SearchPanel,
  ThresholdPanel,
} from '../panels/Panels';
import { useApp } from '../store';

export function Inspector() {
  const { nodes, selectedId, corpus } = useApp();
  const node = nodes.find((n) => n.id === selectedId);
  if (!node) {
    return (
      <aside className="inspector">
        <h3>Corpus</h3>
        <CorpusPanel corpus={corpus} />
        <p className="muted small-text">Select a node on the canvas to configure and run it.</p>
      </aside>
    );
  }
  const info = KIND_INFO[node.data.kind];
  const props = { id: node.id, corpus, settings: node.data.settings as never };
  return (
    <aside className="inspector" key={node.id}>
      <h3 style={{ borderLeftColor: info.color }}>
        {info.title} <small className="muted">{info.design}</small>
      </h3>
      {node.data.kind === 'corpus' && <CorpusPanel corpus={corpus} />}
      {node.data.kind === 'embed' && <EmbedPanel {...props} />}
      {node.data.kind === 'search' && <SearchPanel {...props} />}
      {node.data.kind === 'threshold' && <ThresholdPanel {...props} />}
      {node.data.kind === 'keyword' && <KeywordPanel {...props} />}
      {node.data.kind === 'categorize' && <CategorizePanel {...props} />}
      {node.data.kind === 'refine' && <RefinePanel {...props} />}
      {node.data.kind === 'map' && <MapPanel {...props} />}
      {node.data.kind === 'flow' && <FlowPanel {...props} />}
    </aside>
  );
}
