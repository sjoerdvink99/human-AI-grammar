// Validation of generative outputs and human-edited records (deterministic).

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const SQL_TYPES = ['INTEGER', 'REAL', 'DECIMAL', 'TEXT', 'VARCHAR', 'DATE', 'TIMESTAMP', 'BOOLEAN'];
export const KEYS = ['', 'PK', 'FK'];

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

/** language* : non-empty distinct strings, at least `min`. */
export function validateTextList(value, key, min = 1) {
  const list = Array.isArray(value) ? value : value?.[key];
  if (!Array.isArray(list)) throw new Error(`expected "${key}" array`);
  const items = [...new Set(list.map(str).filter(Boolean))];
  if (items.length < min) throw new Error(`expected at least ${min} non-empty items in "${key}"`);
  return items;
}

/** language evaluation : non-empty text. */
export function validateFeedback(value) {
  const fb = str(value?.feedback ?? value);
  if (!fb) throw new Error('empty feedback');
  return fb;
}

/** table_schemas* : [{name, description, columns:[{name,type,key,references,description}]}] */
export function validateTableSchemas(value) {
  const list = Array.isArray(value) ? value : value?.tables;
  if (!Array.isArray(list) || list.length === 0) throw new Error('expected non-empty "tables" array');
  const seen = new Set();
  return list.map((t, i) => {
    const name = str(t?.name);
    if (!IDENT.test(name)) throw new Error(`table ${i + 1} has invalid name "${name}"`);
    if (seen.has(name.toLowerCase())) throw new Error(`duplicate table "${name}"`);
    seen.add(name.toLowerCase());
    if (!Array.isArray(t.columns) || t.columns.length === 0) throw new Error(`table "${name}" has no columns`);
    const cols = new Set();
    const columns = t.columns.map((c, j) => {
      const cname = str(c?.name);
      if (!IDENT.test(cname)) throw new Error(`column ${j + 1} of "${name}" has invalid name "${cname}"`);
      if (cols.has(cname.toLowerCase())) throw new Error(`duplicate column "${cname}" in "${name}"`);
      cols.add(cname.toLowerCase());
      let type = str(c.type).toUpperCase().replace(/\(.*\)/, '');
      if (!SQL_TYPES.includes(type)) type = 'TEXT';
      let key = str(c.key).toUpperCase();
      if (!KEYS.includes(key)) key = '';
      return { name: cname, type, key, references: key === 'FK' ? str(c.references) : '', description: str(c.description) };
    });
    return { name, description: str(t.description), columns };
  });
}

/**
 * sample_tables* must conform to table_schemas: one table per schema, same columns in order,
 * every row the right width. Values are coerced to the column type where possible.
 */
export function validateSampleTables(value, schemas) {
  const list = Array.isArray(value) ? value : value?.tables;
  if (!Array.isArray(list)) throw new Error('expected "tables" array');
  return schemas.map((schema) => {
    const t = list.find((x) => str(x?.table ?? x?.name).toLowerCase() === schema.name.toLowerCase());
    if (!t) throw new Error(`missing sample rows for table "${schema.name}"`);
    const columns = schema.columns.map((c) => c.name);
    let rows = t.rows;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error(`table "${schema.name}" has no rows`);
    rows = rows.map((r, i) => {
      const arr = Array.isArray(r) ? r : columns.map((c) => r?.[c]);
      if (arr.length !== columns.length) throw new Error(`row ${i + 1} of "${schema.name}" has ${arr.length} values, expected ${columns.length}`);
      return arr.map((v, k) => coerce(v, schema.columns[k].type));
    });
    return { table: schema.name, columns, rows };
  });
}

function coerce(v, type) {
  if (v === null || v === undefined || v === '') return null;
  if (['INTEGER'].includes(type)) { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : String(v); }
  if (['REAL', 'DECIMAL'].includes(type)) { const n = Number(v); return Number.isFinite(n) ? n : String(v); }
  if (type === 'BOOLEAN') return v === true || v === 1 || /^(true|1|yes)$/i.test(String(v));
  return String(v);
}

/** solution_steps* : [{title, explanation, sql}] with at least one step. */
export function validateSolutionSteps(value) {
  if (!Array.isArray(value) || value.length === 0) throw new Error('add at least one solution step');
  return value.map((s, i) => {
    const step = { title: str(s?.title), explanation: str(s?.explanation), sql: str(s?.sql) };
    if (!step.title && !step.explanation) throw new Error(`step ${i + 1} needs a title or explanation`);
    return step;
  });
}
