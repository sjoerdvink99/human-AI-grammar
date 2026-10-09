// Pure, deterministic logic shared by the browser and the tests.
// Each [tool …] step of the design is implemented here.

export const MODEL_COLS = { prediction: 'model_prediction', confidence: 'model_confidence', explanation: 'model_explanation' };
export const FRAME = { width: 420, height: 520 };

// ---------- CSV (persona_data import / export) ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(v => v !== '')) rows.push(row);
  if (rows.length === 0) throw new Error('CSV is empty');
  const columns = rows[0].map((h, i) => h.trim() || `column_${i + 1}`);
  if (new Set(columns).size !== columns.length) throw new Error('CSV has duplicate column names');
  return {
    columns,
    rows: rows.slice(1).map((r, i) => {
      const o = { _id: i + 1 };
      columns.forEach((c, j) => (o[c] = r[j] ?? ''));
      return o;
    }),
  };
}

export function toCSV(table) {
  const esc = v => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [table.columns.map(esc).join(','), ...table.rows.map(r => table.columns.map(c => esc(r[c])).join(','))].join('\n');
}

export function distinctValues(table, column) {
  return [...new Set(table.rows.map(r => String(r[column] ?? '')))].filter(v => v !== '');
}

// ---------- process 1: input_mapping → model examples → model_data ----------
/** Build the model's inputs from persona_data using input_mapping. Ground truth is never sent. */
export function buildExamples(personaData, spec, inputMapping) {
  for (const inp of spec.inputs) {
    const col = inputMapping.inputs?.[inp.name];
    if (!col || !personaData.columns.includes(col)) throw new Error(`Map a column to the model input "${inp.name}"`);
  }
  return personaData.rows.map(r => ({
    index: r._id,
    inputs: Object.fromEntries(spec.inputs.map(inp => [inp.name, String(r[inputMapping.inputs[inp.name]] ?? '')])),
  }));
}

/** model_data: persona_data with model outputs added as columns. */
export function mergeModelOutputs(personaData, results) {
  const byId = new Map(results.map(r => [r.index, r]));
  const extra = Object.values(MODEL_COLS).filter(c => !personaData.columns.includes(c));
  return {
    columns: [...personaData.columns, ...extra],
    rows: personaData.rows.map(r => {
      const out = byId.get(r._id);
      return {
        ...r,
        [MODEL_COLS.prediction]: out?.prediction ?? '',
        [MODEL_COLS.confidence]: out?.confidence ?? '',
        [MODEL_COLS.explanation]: out?.explanation ?? '',
      };
    }),
    conditionColumns: [],
  };
}

// ---------- process 3: [tool assign] error_tags ----------
/**
 * @returns {Record<number,'TP'|'FP'|'FN'|'TN'|''>} tag per row id
 */
export function assignErrorTags(modelData, { groundTruth, positiveLabel }, positiveClass) {
  const tags = {};
  for (const r of modelData.rows) {
    const pred = String(r[MODEL_COLS.prediction] ?? '');
    const gt = String(r[groundTruth] ?? '');
    if (!pred || !groundTruth || gt === '') { tags[r._id] = ''; continue; }
    const predPos = pred === positiveClass;
    const actualPos = gt.trim().toLowerCase() === String(positiveLabel).trim().toLowerCase();
    tags[r._id] = predPos ? (actualPos ? 'TP' : 'FP') : (actualPos ? 'FN' : 'TN');
  }
  return tags;
}

export function tagCounts(tags) {
  const c = { TP: 0, FP: 0, FN: 0, TN: 0 };
  for (const t of Object.values(tags)) if (t in c) c[t]++;
  return c;
}

// ---------- process 3: condition and [tool execute] ----------
export const OPS = ['<', '<=', '>', '>=', '=', '!=', 'contains', 'not contains', 'is empty', 'is not empty', 'word count <', 'word count >'];

function num(v) {
  if (v === '' || v == null || typeof v === 'boolean') return NaN;
  return Number(v);
}

export function evalClause(row, { column, op, value }) {
  const raw = row[column];
  const s = raw == null ? '' : String(raw);
  const a = num(raw), b = num(value);
  const numeric = !Number.isNaN(a) && !Number.isNaN(b);
  const cmp = numeric ? a - b : s.localeCompare(String(value));
  switch (op) {
    case '<': return cmp < 0;
    case '<=': return cmp <= 0;
    case '>': return cmp > 0;
    case '>=': return cmp >= 0;
    case '=': return numeric ? a === b : s.trim().toLowerCase() === String(value).trim().toLowerCase();
    case '!=': return !(numeric ? a === b : s.trim().toLowerCase() === String(value).trim().toLowerCase());
    case 'contains': return s.toLowerCase().includes(String(value).toLowerCase());
    case 'not contains': return !s.toLowerCase().includes(String(value).toLowerCase());
    case 'is empty': return s.trim() === '';
    case 'is not empty': return s.trim() !== '';
    case 'word count <': return wordCount(s) < b;
    case 'word count >': return wordCount(s) > b;
    default: throw new Error(`Unknown operator ${op}`);
  }
}

const wordCount = s => (s.trim() ? s.trim().split(/\s+/).length : 0);

export function validateCondition(condition, columns) {
  const name = String(condition.name || '').trim();
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error('Condition name must be a column-safe identifier, e.g. low_confidence');
  if (!condition.clauses?.length) throw new Error('Add at least one clause');
  for (const c of condition.clauses) {
    if (!columns.includes(c.column)) throw new Error(`Unknown column ${c.column}`);
    if (!OPS.includes(c.op)) throw new Error(`Unknown operator ${c.op}`);
    if (/^word count/.test(c.op) && Number.isNaN(Number(c.value))) throw new Error('Word count needs a number');
  }
  return name;
}

export function evalCondition(row, condition) {
  const results = condition.clauses.map(c => evalClause(row, c));
  return condition.combinator === 'any' ? results.some(Boolean) : results.every(Boolean);
}

/** [tool execute]: model_data_1 + condition_1 → model_data_2 (adds/replaces a boolean column). */
export function applyCondition(modelData, condition) {
  const name = validateCondition(condition, modelData.columns.filter(c => c !== condition.name));
  const columns = modelData.columns.includes(name) ? modelData.columns : [...modelData.columns, name];
  const conditionColumns = [...new Set([...(modelData.conditionColumns || []), name])];
  return {
    columns,
    conditionColumns,
    rows: modelData.rows.map(r => ({ ...r, [name]: evalCondition(r, condition) })),
  };
}

// ---------- prototype rendering: [tool translate] → previews ----------
export const WIDGET_TYPES = {
  heading: { label: 'Heading', w: 380, h: 36, text: 'Title' },
  text: { label: 'Text', w: 380, h: 60, text: 'Text with {{column}} values' },
  field: { label: 'Data field', w: 380, h: 48, text: '' },
  badge: { label: 'Prediction badge', w: 160, h: 30, text: `{{${MODEL_COLS.prediction}}}` },
  confidence: { label: 'Confidence meter', w: 220, h: 34, text: 'Confidence' },
  explanation: { label: 'Explanation overlay', w: 380, h: 60, text: `Why: {{${MODEL_COLS.explanation}}}` },
  alert: { label: 'Guidance / warning', w: 380, h: 50, text: 'The model is not sure about this one — please check.' },
  button: { label: 'Button', w: 120, h: 36, text: 'Confirm' },
  fallback: { label: 'Manual fallback', w: 160, h: 36, text: 'Decide manually' },
  box: { label: 'Container box', w: 380, h: 120, text: '' },
};

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Fill {{column}} placeholders with values from a row (escaped). */
export function fillTemplate(template, row) {
  return escapeHtml(template).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, col) => {
    const key = col.replace(/&amp;/g, '&');
    if (!row || !(key in row)) return `<span class="missing">{{${col}}}</span>`;
    const v = row[key];
    return escapeHtml(typeof v === 'number' && key === MODEL_COLS.confidence ? `${Math.round(v * 100)}%` : v);
  });
}

export function isWidgetVisible(widget, row) {
  const v = widget.visibleIf;
  if (!v || !v.column) return true;
  if (!row) return true;
  const val = row[v.column];
  const truthy = val === true || val === 'true';
  return v.when === 'false' ? !truthy : truthy;
}

export function renderWidgetInner(w, row) {
  const t = fillTemplate(w.text || '', row);
  switch (w.type) {
    case 'heading': return `<div class="w-heading">${t}</div>`;
    case 'text': return `<div class="w-text">${t}</div>`;
    case 'field': {
      const val = w.column ? fillTemplate(`{{${w.column}}}`, row) : '';
      return `<div class="w-field"><div class="w-field-label">${t || escapeHtml(w.column || 'Field')}</div><div class="w-field-value">${val}</div></div>`;
    }
    case 'badge': {
      const cls = row && row[MODEL_COLS.prediction] != null ? `pred-${escapeHtml(String(row[MODEL_COLS.prediction])).replace(/\W/g, '_')}` : '';
      return `<div class="w-badge ${cls}">${t}</div>`;
    }
    case 'confidence': {
      const col = w.column || MODEL_COLS.confidence;
      const v = Number(row?.[col]);
      const pct = Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) : 0;
      return `<div class="w-conf"><span class="w-conf-label">${t}</span><div class="w-conf-track"><div class="w-conf-fill" style="width:${pct}%"></div></div><span class="w-conf-val">${Number.isFinite(v) ? pct + '%' : '–'}</span></div>`;
    }
    case 'explanation': return `<div class="w-expl">${t}</div>`;
    case 'alert': return `<div class="w-alert">${t}</div>`;
    case 'button': return `<div class="w-button">${t}</div>`;
    case 'fallback': return `<div class="w-button w-fallback">${t}</div>`;
    case 'box': return `<div class="w-box">${t}</div>`;
    default: return `<div>${t}</div>`;
  }
}

/** Render the whole prototype for one data row (one preview). */
export function renderPrototypeHTML(prototype, row) {
  return prototype.widgets
    .filter(w => isWidgetVisible(w, row))
    .map(w => `<div class="widget" style="left:${w.x}px;top:${w.y}px;width:${w.w}px;height:${w.h}px">${renderWidgetInner(w, row)}</div>`)
    .join('');
}
