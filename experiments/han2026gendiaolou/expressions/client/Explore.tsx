import { useState } from 'react';
import { api, svgUrl } from './api';
import { Ask } from './Ask';
import type { HeritageData } from './App';
import type { HistoricalScene, TaxonomyNode } from '../shared/types';

/** Process 1: select a section in the taxonomy → tool_1 retrieves content and scene → model_1 narrates. */
export function Explore({ heritage }: { heritage: HeritageData }) {
  // section_1 (selection categorical)
  const [section, setSection] = useState<string | null>(null);
  // section_content_1 + historical_scene_1
  const [selected, setSelected] = useState<{ title: string; sectionContent: string; historicalScene: HistoricalScene } | null>(null);
  // narration_1, cached per section so earlier narrations are not recomputed
  const [narrations, setNarrations] = useState<Record<string, string>>({});
  const [narrating, setNarrating] = useState(false);
  const [error, setError] = useState('');

  async function selectSection(sectionId: string) {
    setSection(sectionId);
    setError('');
    try {
      const sel = await api<typeof selected>('/api/section/select', { sectionId }); // [tool_1 select]
      setSelected(sel);
      if (!narrations[sectionId]) void narrate(sectionId);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function narrate(sectionId: string) {
    setNarrating(true);
    setError('');
    try {
      const { narration } = await api<{ narration: string }>('/api/section/narrate', { sectionId }); // [model_1 generate]~
      setNarrations((n) => ({ ...n, [sectionId]: narration }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setNarrating(false);
    }
  }

  return (
    <div className="explore">
      <aside className="panel taxonomy">
        <h3>Topics</h3>
        <TreeView node={heritage.heritageTaxonomy} selected={section} onSelect={selectSection} depth={0} />
        <h3 className="mt">Historical scenes</h3>
        <div className="scene-strip">
          {heritage.historicalScenes.map((s) => {
            const sec = heritage.heritageKnowledge.find((k) => k.sceneId === s.id);
            return (
              <button key={s.id} className={selected?.historicalScene.id === s.id ? 'thumb active' : 'thumb'} title={s.title} onClick={() => sec && selectSection(sec.id)}>
                <img src={svgUrl(s.svg)} alt={s.title} />
              </button>
            );
          })}
        </div>
      </aside>

      <section className="panel reader">
        {!selected ? (
          <div className="empty">
            <h2>Kaiping Diaolou</h2>
            <p>Choose a topic or a historical scene on the left. A guide will narrate the scene for you.</p>
          </div>
        ) : (
          <>
            <figure className="scene">
              <img src={svgUrl(selected.historicalScene.svg)} alt={selected.historicalScene.title} />
              <figcaption>{selected.historicalScene.title} · {selected.historicalScene.year}</figcaption>
            </figure>
            <h2>{selected.title}</h2>
            <p className="section-text">{selected.sectionContent}</p>
            <div className="narration">
              <div className="narration-head">
                <span>Guide's narration</span>
                <button className="ghost" disabled={narrating} onClick={() => section && narrate(section)}>
                  {narrating ? 'Narrating…' : 'Narrate again'}
                </button>
              </div>
              {narrating && !narrations[section!] ? <Skeleton lines={4} /> : <p>{narrations[section!]}</p>}
              <div className="ai-note">AI-generated from the section text above</div>
            </div>
          </>
        )}
        {error && <div className="error">{error}</div>}
      </section>

      <aside className="panel ask-panel">
        <Ask />
      </aside>
    </div>
  );
}

function TreeView({ node, selected, onSelect, depth }: { node: TaxonomyNode; selected: string | null; onSelect: (id: string) => void; depth: number }) {
  const [open, setOpen] = useState(true);
  const isLeaf = !!node.sectionId;
  return (
    <div className="tree-node" style={{ paddingLeft: depth ? 12 : 0 }}>
      {isLeaf ? (
        <button className={selected === node.sectionId ? 'leaf active' : 'leaf'} onClick={() => onSelect(node.sectionId!)}>
          {node.label}
        </button>
      ) : (
        <button className="branch" onClick={() => setOpen(!open)}>
          <span className="caret">{open ? '▾' : '▸'}</span> {node.label}
        </button>
      )}
      {open && node.children?.map((c) => <TreeView key={c.id} node={c} selected={selected} onSelect={onSelect} depth={depth + 1} />)}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton">
      {Array.from({ length: lines }, (_, i) => <div key={i} style={{ width: `${90 - i * 9}%` }} />)}
    </div>
  );
}
