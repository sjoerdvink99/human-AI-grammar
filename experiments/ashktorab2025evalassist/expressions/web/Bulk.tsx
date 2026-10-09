// Processes 3 and 4: [tool translate] criteria -> criteria JSON, then [tool execute] over a CSV.
import Papa from 'papaparse';
import { useMemo, useState } from 'react';
import type { DirectCriteria, EvaluatorId, PairwiseCriteria, RunEvent } from '../shared/types.ts';
import { directRowToInputs, pairwiseRowToInputs, translateCriteria, type CsvRow } from '../shared/tools.ts';
import { streamRun } from './api.ts';
import { download } from './components.tsx';

type Props =
  | { mode: 'direct'; criteria: DirectCriteria; criteriaValid: boolean; evaluator: EvaluatorId }
  | { mode: 'pairwise'; criteria: PairwiseCriteria; criteriaValid: boolean; evaluator: EvaluatorId };

const SAMPLE = {
  direct: 'question,response\n"How do I reset my password?","Click Forgot password on the login page and follow the email link."\n',
  pairwise: 'question,response_a,response_b\n"How do I reset my password?","Click Forgot password on the login page.","Contact support."\n',
};

export function BulkPanel(props: Props) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<CsvRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [results, setResults] = useState<CsvRow[] | null>(null);
  const [done, setDone] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // [tool translate] direct_criteria / pairwise_criteria -> *_criteria_json
  const criteriaJson = useMemo(
    () => (props.mode === 'direct' ? translateCriteria('direct', props.criteria) : translateCriteria('pairwise', props.criteria)),
    [props.mode, props.criteria],
  );

  function onFile(file: File) {
    setFileName(file.name);
    setResults(null);
    Papa.parse<CsvRow>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (r) => {
        try {
          if (r.errors.length) throw new Error(r.errors[0].message);
          if (!r.data.length) throw new Error('CSV has no rows.');
          r.data.forEach((row) => (props.mode === 'direct' ? directRowToInputs(row) : pairwiseRowToInputs(row)));
          setRows(r.data);
          setCsvError(null);
        } catch (e) {
          setRows(null);
          setCsvError((e as Error).message);
        }
      },
    });
  }

  async function execute() {
    if (!rows) return;
    setRunning(true);
    setError(null);
    setDone(0);
    setResults(null);
    try {
      const out = await streamRun<CsvRow[]>('/api/bulk/execute', { criteriaJson, rows, evaluator: props.evaluator }, (e: RunEvent) => {
        if (e.type === 'item') setDone((d) => d + 1);
      });
      setResults(out);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const columns = results ? Array.from(new Set(results.flatMap((r) => Object.keys(r)))) : [];

  return (
    <section className="section bulk">
      <button className="section-toggle" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} Bulk evaluation with these criteria
      </button>
      {open && (
        <div>
          <p className="hint">
            The criteria are translated to a portable JSON file and executed over every row of a CSV with the selected judge ({props.evaluator}).{' '}
            {props.mode === 'direct'
              ? 'The CSV needs a "response" column; other columns are passed as context.'
              : 'Columns whose names start with "response" are compared; other columns are passed as context.'}{' '}
            <button className="link" onClick={() => download(`sample-${props.mode}.csv`, SAMPLE[props.mode], 'text/csv')}>
              Download sample CSV
            </button>
          </p>
          <div className="bulk-grid">
            <div>
              <div className="row">
                <h3>Criteria JSON</h3>
                <div className="spacer" />
                <button
                  className="link"
                  disabled={!props.criteriaValid}
                  onClick={() => download(`${criteriaJson.criteria.name || 'criteria'}.json`, JSON.stringify(criteriaJson, null, 2), 'application/json')}
                >
                  Download
                </button>
              </div>
              <pre className="code">{JSON.stringify(criteriaJson, null, 2)}</pre>
            </div>
            <div>
              <h3>Responses CSV</h3>
              <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
              {fileName && rows && <p className="muted">{fileName}: {rows.length} rows</p>}
              {csvError && <p className="error">{csvError}</p>}
              <button className="primary" disabled={!rows || running || !props.criteriaValid} onClick={execute}>
                {running ? `Running… ${done}/${rows?.length ?? 0}` : 'Run bulk evaluation'}
              </button>
              {!props.criteriaValid && <p className="warn-text">Complete the criteria first.</p>}
              {error && <p className="error">{error}</p>}
            </div>
          </div>
          {results && (
            <>
              <div className="row">
                <h3>Bulk results</h3>
                <div className="spacer" />
                <button className="link" onClick={() => download(`results-${props.mode}.csv`, Papa.unparse(results, { columns }), 'text/csv')}>
                  Download CSV
                </button>
              </div>
              <div className="scroll">
                <table className="table">
                  <thead>
                    <tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr key={i}>{columns.map((c) => <td key={c} className="expl">{r[c]}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
