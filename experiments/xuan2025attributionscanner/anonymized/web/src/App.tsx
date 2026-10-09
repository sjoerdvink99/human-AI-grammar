import { useCallback, useEffect, useState } from 'react';
import { api, pct, type AnnotationState, type ClusterImage, type DatasetSummary, type Job, type Run } from './api';
import { OverviewMap } from './components/OverviewMap';
import { ClusterTable } from './components/ClusterTable';
import { ClusterDetail } from './components/ClusterDetail';
import { AnnotationPanel } from './components/AnnotationPanel';
import { FixPanel } from './components/FixPanel';

export function App() {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [dsName, setDsName] = useState<string>('');
  const [version, setVersion] = useState(1); // which r3 version is being audited
  const [run, setRun] = useState<Run | null>(null);
  const [selected, setSelected] = useState<number | null>(null); // r16
  const [images, setImages] = useState<ClusterImage[]>([]); // r17 (+ r18/r19 urls)
  const [anns, setAnns] = useState<AnnotationState>({ annotations: [], scores: [] }); // r20 + r21
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ds = datasets.find((d) => d.name === dsName);
  const busy = job?.status === 'running';

  const refreshDatasets = useCallback(async () => {
    const list = await api.datasets();
    setDatasets(list);
    setDsName((n) => n || list[0]?.name || '');
  }, []);
  useEffect(() => {
    refreshDatasets().catch((e) => setError(e.message));
  }, [refreshDatasets]);

  const loadRun = useCallback(async (name: string, v: number) => {
    setSelected(null);
    setImages([]);
    try {
      setRun(await api.run(name, v));
      setAnns(await api.annotations(name, v));
    } catch {
      setRun(null);
      setAnns({ annotations: [], scores: [] });
    }
  }, []);
  useEffect(() => {
    if (dsName) loadRun(dsName, version);
  }, [dsName, version, loadRun]);

  // process 3: [human select] -> [tool_5 select]
  useEffect(() => {
    if (selected === null || !run) return;
    api.cluster(run.dataset, run.modelVersion, selected).then(setImages).catch((e) => setError(e.message));
  }, [selected, run]);

  const followJob = async (j: Job, onDone: (j: Job) => Promise<void>) => {
    setJob(j);
    let cur = j;
    while (cur.status === 'running') {
      await new Promise((r) => setTimeout(r, 1200));
      cur = await api.job(j.id);
      setJob(cur);
    }
    if (cur.status === 'done') await onDone(cur);
  };

  const analyse = async (v = version) => {
    setError(null);
    try {
      const j = await api.analyse(dsName, v);
      await followJob(j, async () => {
        await refreshDatasets();
        setVersion(v);
        await loadRun(dsName, v);
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fix = async () => {
    setError(null);
    try {
      const j = await api.fix(dsName, version);
      await followJob(j, async (done) => {
        await refreshDatasets();
        const v2 = done.result as number;
        // r3_2 is ready: re-run process 1 with the retrained model so versions can be compared.
        await analyse(v2);
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const spuriousCount = anns.annotations.filter((a) => a.verdict === 'spurious').length;

  return (
    <div className="app">
      <header className="top">
        <h1>System X <small>model error audit</small></h1>
        <label>
          Dataset{' '}
          <select value={dsName} onChange={(e) => { setDsName(e.target.value); setVersion(1); }}>
            {datasets.map((d) => <option key={d.name}>{d.name}</option>)}
          </select>
        </label>
        {ds && (
          <label>
            Model{' '}
            <select value={version} onChange={(e) => setVersion(Number(e.target.value))}>
              {ds.models.map((m) => <option key={m.version} value={m.version}>v{m.version}</option>)}
            </select>
          </label>
        )}
        <button className="primary" disabled={busy || !dsName} onClick={() => analyse()}>
          {run ? 'Re-run analysis' : 'Run analysis'}
        </button>
        {ds && <span className="muted">{ds.counts.train} reference · {ds.counts.test} audited images · classes: {ds.classes.join(', ')}</span>}
        <span className="spacer" />
        {run && <span className="kpi">accuracy v{run.modelVersion}: <b>{pct(run.overview.overallAccuracy)}</b></span>}
      </header>

      {job && (
        <div className={`job ${job.status}`}>
          <b>{job.kind === 'analyse' ? 'Analysis' : 'Fix & retrain'}:</b> {job.status === 'running' ? <span className="spin" /> : null} {job.step}
          {job.error && <span className="err"> — {job.error}</span>}
          <details><summary>log</summary><pre>{job.log.join('\n')}</pre></details>
        </div>
      )}
      {error && <div className="error banner">{error}</div>}

      {!run ? (
        <main className="empty">
          <p>No analysis for model v{version} yet. <b>Run analysis</b> sends the images through the model (Claude via the local CLI); the first run takes a few minutes.</p>
        </main>
      ) : (
        <main className="grid">
          <div className="left">
            <section>
              <h2>Overview <small>{run.overview.clusterStats.length} clusters · click a region to inspect</small></h2>
              <OverviewMap run={run} selected={selected} onSelect={setSelected} />
            </section>
            <section>
              <ClusterTable run={run} selected={selected} onSelect={setSelected} annotations={anns.annotations} />
            </section>
            {ds && <FixPanel ds={ds} current={version} spuriousCount={spuriousCount} busy={busy} onFix={fix} onUse={setVersion} />}
          </div>
          <div className="right">
            {selected === null ? (
              <p className="muted pad">Select a cluster in the map or table to see its images and saliency.</p>
            ) : (
              <>
                <ClusterDetail images={images} cluster={selected} />
                <AnnotationPanel
                  cluster={selected}
                  concepts={ds?.concepts ?? []}
                  annotations={anns.annotations}
                  scores={anns.scores}
                  onSave={async (a) => setAnns(await api.saveAnnotation(run.dataset, run.modelVersion, a))}
                  onDelete={async (id) => setAnns(await api.deleteAnnotation(run.dataset, run.modelVersion, id))}
                />
              </>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
