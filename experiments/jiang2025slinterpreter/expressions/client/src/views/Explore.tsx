import { useEffect, useMemo, useState } from "react";
import type { InterpretivePath, KGNode, Prediction } from "../../../shared/types.ts";
import { api, type GeneInfo } from "../api.ts";
import { overviewByDisease, partnersFor, selectDisease } from "../tool2.ts";
import { Bar, GraphView, Legend, MetapathLabel, PathChips } from "../components/GraphView.tsx";

/** Process 2: overview → disease → primary gene → partner gene → interpretation view. */
export function Explore({ version, nodes, genes }: { version: number; nodes: Map<string, KGNode>; genes: GeneInfo[] }) {
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [topN, setTopN] = useState(100);
  const [disease, setDisease] = useState<string | null>(null); // disease_1
  const [primaryGene, setPrimaryGene] = useState<string | null>(null); // primary_gene_1
  const [partnerGene, setPartnerGene] = useState<string | null>(null); // partner_gene_1
  const [selectedPaths, setSelectedPaths] = useState<InterpretivePath[]>([]); // selected_paths_1*

  useEffect(() => {
    api.predictions(version).then(setPredictions);
    setDisease(null); setPrimaryGene(null); setPartnerGene(null);
  }, [version]);

  const overview = useMemo(() => overviewByDisease(predictions, topN), [predictions, topN]);
  const diseaseOverview = useMemo(() => (disease ? selectDisease(predictions, disease, topN) : []), [predictions, disease, topN]);
  const partnerTable = useMemo(() => (primaryGene ? partnersFor(predictions, primaryGene, disease) : []), [predictions, primaryGene, disease]);

  useEffect(() => {
    if (primaryGene && partnerGene) api.paths(version, primaryGene, partnerGene).then(setSelectedPaths);
    else setSelectedPaths([]);
  }, [version, primaryGene, partnerGene]);

  const label = (id: string) => nodes.get(id)?.label ?? id;
  const maxCount = Math.max(1, ...overview.map((o) => o.count));
  const maxPartners = Math.max(1, ...diseaseOverview.map((g) => g.partners));
  const pair = predictions.find((p) => (p.geneA === primaryGene && p.geneB === partnerGene) || (p.geneB === primaryGene && p.geneA === partnerGene));
  const geneInfo = (g: string | null) => genes.find((x) => x.gene === g);

  return (
    <div className="explore">
      <section className="card col">
        <h3>Overview <span className="muted small">model v{version}</span></h3>
        <label className="small">Top <input type="number" min={10} max={500} step={10} value={topN} onChange={(e) => setTopN(Number(e.target.value) || 100)} /> novel predicted pairs, by disease context</label>
        <table className="clickable">
          <tbody>
            {overview.map((o) => (
              <tr key={o.disease} className={o.disease === disease ? "sel" : ""} onClick={() => { setDisease(o.disease); setPrimaryGene(null); setPartnerGene(null); }}>
                <td>{label(o.disease)}</td>
                <td><Bar value={o.count} max={maxCount} color="#c4513d" /></td>
                <td className="num">{o.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">Click a disease to focus on it.</p>
      </section>

      <section className="card col">
        <h3>{disease ? label(disease) : "Disease"}</h3>
        {!disease && <div className="empty">Select a disease in the overview.</div>}
        {disease && (
          <>
            <p className="muted small">Genes ranked by predicted SL partners in this disease. Click one as the primary gene.</p>
            <table className="clickable">
              <thead><tr><th>gene</th><th>partners</th><th /><th>max score</th></tr></thead>
              <tbody>
                {diseaseOverview.map((g) => (
                  <tr key={g.gene} className={g.gene === primaryGene ? "sel" : ""} onClick={() => { setPrimaryGene(g.gene); setPartnerGene(null); }}>
                    <td><b>{g.gene}</b></td>
                    <td><Bar value={g.partners} max={maxPartners} width={80} /></td>
                    <td className="num">{g.partners}</td>
                    <td className="num">{g.maxScore.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="card col">
        <h3>Partners {primaryGene && <>of <b>{primaryGene}</b></>}</h3>
        {!primaryGene && <div className="empty">Select a primary gene.</div>}
        {primaryGene && (
          <>
            <p className="small">{geneInfo(primaryGene)?.description}</p>
            <div className="scroll">
              <table className="clickable">
                <thead><tr><th>partner</th><th>score</th><th>rank</th><th>status</th></tr></thead>
                <tbody>
                  {partnerTable.map((p) => (
                    <tr key={p.partner} className={`${p.partner === partnerGene ? "sel" : ""} ${p.inDisease ? "" : "dim"}`} onClick={() => setPartnerGene(p.partner)}>
                      <td><b>{p.partner}</b></td>
                      <td><Bar value={p.score} max={1} width={60} /> {p.score.toFixed(2)}</td>
                      <td className="num">{p.rank}</td>
                      <td>{p.known ? <span className="tag known">known SL</span> : p.heldOut ? <span className="tag held">held-out SL</span> : p.inDisease ? "" : <span className="muted small">other disease</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="card interp">
        <h3>Interpretation {primaryGene && partnerGene && <>· <b>{primaryGene}</b> – <b>{partnerGene}</b> {pair && <span className="muted">score {pair.score.toFixed(2)}, rank {pair.rank}</span>}</>}</h3>
        {!partnerGene && <div className="empty">Select a partner gene to see the knowledge-graph paths that support the prediction.</div>}
        {partnerGene && (
          <>
            <Legend />
            <GraphView paths={selectedPaths} nodes={nodes} endpoints={[primaryGene!, partnerGene]} width={640} height={340} />
            <table className="compact">
              <thead><tr><th>importance</th><th>path</th><th>metapath</th></tr></thead>
              <tbody>
                {selectedPaths.map((p) => (
                  <tr key={p.id}>
                    <td className="num">{p.importance.toFixed(3)}</td>
                    <td><PathChips path={p} nodes={nodes} /></td>
                    <td className="small"><MetapathLabel metapath={p.metapath} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small muted">{geneInfo(partnerGene)?.description}</p>
          </>
        )}
      </section>
    </div>
  );
}
