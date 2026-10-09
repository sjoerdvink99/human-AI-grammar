// Direct-editing affordances: step answer editors (process 3) and the configuration editor (process 4).
import {
  AGG_OPS,
  CHART_TYPES,
  FILTER_OPS,
  TIME_UNITS,
  type AggOp,
  type ChannelConfig,
  type ChartConfig,
  type ChartType,
  type ColumnType,
  type Filter,
  type FilterOp,
  type Sort,
  type StepAnswers,
  type SubtaskId,
  type TableContext,
  type TimeUnit,
} from '../../shared/types.ts';

const CHART_LABEL: Record<ChartType, string> = { bar: 'Bar', line: 'Line', point: 'Point', area: 'Area', arc: 'Pie (arc)' };

function parseValue(raw: string, type: ColumnType | undefined, op: FilterOp): Filter['value'] {
  const one = (s: string) => (type === 'quantitative' && s.trim() !== '' && !isNaN(Number(s)) ? Number(s) : s.trim());
  return op === 'in' ? raw.split(',').map(one).filter((v) => v !== '') : one(raw);
}

export function FilterEditor({ filters, ctx, onChange }: { filters: Filter[]; ctx: TableContext; onChange: (f: Filter[]) => void }) {
  const set = (i: number, patch: Partial<Filter>) => onChange(filters.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="filter-editor">
      {filters.length === 0 && <div className="muted">No filters.</div>}
      {filters.map((f, i) => {
        const type = ctx.columns.find((c) => c.name === f.column)?.type;
        const text = Array.isArray(f.value) ? f.value.join(', ') : String(f.value);
        return (
          <div className="row" key={i}>
            <select value={f.column} onChange={(e) => set(i, { column: e.target.value })}>
              {ctx.columns.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
            <select value={f.op} onChange={(e) => set(i, { op: e.target.value as FilterOp, value: parseValue(text, type, e.target.value as FilterOp) })}>
              {FILTER_OPS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <input
              defaultValue={text}
              key={`${f.column}-${f.op}-${text}`}
              placeholder={f.op === 'in' ? 'a, b, c' : 'value'}
              onBlur={(e) => set(i, { value: parseValue(e.target.value, type, f.op) })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <button className="icon" title="Remove filter" onClick={() => onChange(filters.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        );
      })}
      <button className="small" onClick={() => onChange([...filters, { column: ctx.columns[0].name, op: '==', value: ctx.columns[0].samples[0] ?? '' }])}>
        + Add filter
      </button>
    </div>
  );
}

/** Editor for one step answer (step_selection_1 picks which). Produces step_answers_2. */
export function StepEditor({ step, answers, ctx, onChange }: { step: SubtaskId; answers: StepAnswers; ctx: TableContext; onChange: (a: StepAnswers) => void }) {
  const set = <K extends SubtaskId>(k: K, v: StepAnswers[K]) => onChange({ ...answers, [k]: v });
  const cols = answers.columns;
  switch (step) {
    case 'columns':
      return (
        <div className="chips">
          {ctx.columns.map((c) => (
            <label key={c.name} className={`chip ${cols.includes(c.name) ? 'on' : ''}`}>
              <input
                type="checkbox"
                checked={cols.includes(c.name)}
                onChange={(e) => set('columns', e.target.checked ? [...cols, c.name] : cols.filter((x) => x !== c.name))}
              />
              {c.name} <span className="muted">{c.type[0].toUpperCase()}</span>
            </label>
          ))}
        </div>
      );
    case 'filters':
      return <FilterEditor filters={answers.filters} ctx={ctx} onChange={(f) => set('filters', f)} />;
    case 'aggregation': {
      const a = answers.aggregation;
      const quant = cols.filter((c) => ctx.columns.find((x) => x.name === c)?.type === 'quantitative');
      const temporal = cols.filter((c) => ctx.columns.find((x) => x.name === c)?.type === 'temporal');
      return (
        <div className="form-grid">
          <label>Operation</label>
          <select
            value={a.op}
            onChange={(e) => {
              const op = e.target.value as AggOp;
              set('aggregation', { ...a, op, field: op === 'none' ? null : op === 'count' ? '*' : a.field && a.field !== '*' ? a.field : quant[0] ?? null });
            }}
          >
            {AGG_OPS.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          {a.op !== 'none' && a.op !== 'count' && (
            <>
              <label>Measure</label>
              <select value={a.field ?? ''} onChange={(e) => set('aggregation', { ...a, field: e.target.value })}>
                {quant.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </>
          )}
          <label>Time binning</label>
          <div className="row">
            <select
              value={a.timeUnit?.field ?? ''}
              onChange={(e) => set('aggregation', { ...a, timeUnit: e.target.value ? { field: e.target.value, unit: a.timeUnit?.unit ?? 'year' } : null })}
            >
              <option value="">none</option>
              {temporal.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            {a.timeUnit && (
              <select value={a.timeUnit.unit} onChange={(e) => set('aggregation', { ...a, timeUnit: { field: a.timeUnit!.field, unit: e.target.value as TimeUnit } })}>
                {TIME_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      );
    }
    case 'chartType':
      return (
        <div className="segmented">
          {CHART_TYPES.map((c) => (
            <button key={c} className={answers.chartType === c ? 'on' : ''} onClick={() => set('chartType', c)}>
              {CHART_LABEL[c]}
            </button>
          ))}
        </div>
      );
    case 'encoding': {
      const opts = [...cols, ...(answers.aggregation.op === 'count' ? ['*'] : [])];
      const sel = (ch: 'x' | 'y' | 'color', allowNone: boolean) => (
        <select value={answers.encoding[ch] ?? ''} onChange={(e) => set('encoding', { ...answers.encoding, [ch]: e.target.value || null })}>
          {allowNone && <option value="">none</option>}
          {opts.map((c) => (
            <option key={c} value={c}>
              {c === '*' ? 'count (*)' : c}
            </option>
          ))}
        </select>
      );
      return (
        <div className="form-grid">
          <label>x</label>
          {sel('x', false)}
          <label>y</label>
          {sel('y', false)}
          <label>color</label>
          {sel('color', true)}
        </div>
      );
    }
    case 'sort':
      return <SortEditor sort={answers.sort} onChange={(s) => set('sort', s)} />;
  }
}

function SortEditor({ sort, onChange }: { sort: Sort; onChange: (s: Sort) => void }) {
  return (
    <div className="row">
      <select value={sort.by} onChange={(e) => onChange({ ...sort, by: e.target.value as Sort['by'] })}>
        <option value="none">no sorting</option>
        <option value="x">by x values</option>
        <option value="y">by y values</option>
      </select>
      {sort.by !== 'none' && (
        <select value={sort.order} onChange={(e) => onChange({ ...sort, order: e.target.value as Sort['order'] })}>
          <option>ascending</option>
          <option>descending</option>
        </select>
      )}
    </div>
  );
}

function ChannelEditor({ label, ch, ctx, onChange, optional }: { label: string; ch: ChannelConfig | null; ctx: TableContext; onChange: (c: ChannelConfig | null) => void; optional: boolean }) {
  return (
    <div className="channel">
      <div className="channel-label">{label}</div>
      <select
        value={ch?.field ?? ''}
        onChange={(e) => {
          const f = e.target.value;
          if (!f) return onChange(null);
          if (f === '*') return onChange({ field: '*', type: 'quantitative', aggregate: 'count', timeUnit: null });
          const t = ctx.columns.find((c) => c.name === f)?.type ?? 'nominal';
          onChange({ field: f, type: t, aggregate: ch && ch.field !== '*' ? ch.aggregate : 'none', timeUnit: null });
        }}
      >
        {optional && <option value="">none</option>}
        {ctx.columns.map((c) => (
          <option key={c.name}>{c.name}</option>
        ))}
        <option value="*">count (*)</option>
      </select>
      {ch && ch.field !== '*' && (
        <>
          <select value={ch.type} onChange={(e) => onChange({ ...ch, type: e.target.value as ColumnType })}>
            {['quantitative', 'nominal', 'temporal'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select value={ch.aggregate} onChange={(e) => onChange({ ...ch, aggregate: e.target.value as AggOp })} title="aggregate">
            {AGG_OPS.filter((o) => o !== 'count').map((o) => (
              <option key={o} value={o}>
                {o === 'none' ? 'no aggregate' : o}
              </option>
            ))}
          </select>
          {ch.type === 'temporal' && (
            <select value={ch.timeUnit ?? ''} onChange={(e) => onChange({ ...ch, timeUnit: (e.target.value || null) as TimeUnit | null })} title="time unit">
              <option value="">no time unit</option>
              {TIME_UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          )}
        </>
      )}
    </div>
  );
}

/** configuration_1 → configuration_2 (process 4): direct editing, no model inference. */
export function ConfigEditor({ config, ctx, onChange }: { config: ChartConfig; ctx: TableContext; onChange: (c: ChartConfig) => void }) {
  const arc = config.mark === 'arc';
  return (
    <div className="config-editor">
      <div className="field">
        <div className="field-label">Mark</div>
        <div className="segmented">
          {CHART_TYPES.map((c) => (
            <button key={c} className={config.mark === c ? 'on' : ''} onClick={() => onChange({ ...config, mark: c })}>
              {CHART_LABEL[c]}
            </button>
          ))}
        </div>
      </div>
      <ChannelEditor label={arc ? 'slices (color)' : 'x'} ch={config.x} ctx={ctx} optional={false} onChange={(x) => onChange({ ...config, x })} />
      <ChannelEditor label={arc ? 'size (theta)' : 'y'} ch={config.y} ctx={ctx} optional={false} onChange={(y) => onChange({ ...config, y })} />
      {!arc && <ChannelEditor label="color" ch={config.color} ctx={ctx} optional onChange={(color) => onChange({ ...config, color })} />}
      <div className="field">
        <div className="field-label">Sort</div>
        <SortEditor sort={config.sort} onChange={(sort) => onChange({ ...config, sort })} />
      </div>
      <div className="field">
        <div className="field-label">Filters</div>
        <FilterEditor filters={config.filters} ctx={ctx} onChange={(filters) => onChange({ ...config, filters })} />
      </div>
    </div>
  );
}
