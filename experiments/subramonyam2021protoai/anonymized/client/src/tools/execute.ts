// [tool execute]: (r5_1 + r11) -> r5_2
import type { Cell, DataOperation, Row, Table } from "../../../shared/types.ts";
import { isNumeric, toNumber } from "./columns.ts";

function matches(cell: Cell, operator: DataOperation["operator"], value: string): boolean {
  const empty = cell === null || cell === "";
  if (operator === "is empty") return empty;
  if (operator === "not empty") return !empty;
  if (empty) return false;
  if (operator === "contains") return String(cell).toLowerCase().includes(value.toLowerCase());
  const bothNum = isNumeric(cell) && isNumeric(value);
  const a: number | string = bothNum ? Number(cell) : String(cell).toLowerCase();
  const b: number | string = bothNum ? Number(value) : value.toLowerCase();
  switch (operator) {
    case "==": return a === b;
    case "!=": return a !== b;
    case ">": return a > b;
    case ">=": return a >= b;
    case "<": return a < b;
    case "<=": return a <= b;
  }
  return false;
}

// ---- Tiny arithmetic expression language for "derive" ----
// expr := term (('+'|'-') term)* ; term := factor (('*'|'/') factor)* ;
// factor := number | [column name] | identifier | '(' expr ')' | '-' factor | len(factor)
type Tok = { t: "num"; v: number } | { t: "col"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      toks.push({ t: "num", v: Number(src.slice(i, j)) });
      i = j;
    } else if (ch === "[") {
      const j = src.indexOf("]", i);
      if (j < 0) throw new Error("Unclosed [");
      toks.push({ t: "col", v: src.slice(i + 1, j) });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      toks.push({ t: "col", v: src.slice(i, j) });
      i = j;
    } else if ("+-*/()".includes(ch)) {
      toks.push({ t: "op", v: ch });
      i++;
    } else throw new Error(`Unexpected "${ch}"`);
  }
  return toks;
}

export function compileExpression(src: string, columns: string[]): (row: Row) => number | null {
  const toks = tokenize(src);
  let p = 0;
  type Node = (r: Row) => number | null;
  const peek = () => toks[p];
  const expect = (v: string) => {
    const t = toks[p++];
    if (!t || t.t !== "op" || t.v !== v) throw new Error(`Expected "${v}"`);
  };
  const bin = (a: Node, b: Node, f: (x: number, y: number) => number): Node => (r) => {
    const x = a(r), y = b(r);
    if (x === null || y === null) return null;
    const v = f(x, y);
    return Number.isFinite(v) ? v : null;
  };
  const factor = (): Node => {
    const t = toks[p++];
    if (!t) throw new Error("Unexpected end of expression");
    if (t.t === "num") return () => t.v;
    if (t.t === "op" && t.v === "-") { const f = factor(); return (r) => { const v = f(r); return v === null ? null : -v; }; }
    if (t.t === "op" && t.v === "(") { const e = expr(); expect(")"); return e; }
    if (t.t === "col") {
      if (t.v === "len" && peek()?.t === "op" && peek()!.v === "(") {
        p++;
        const c = toks[p++];
        if (!c || c.t !== "col" || !columns.includes(c.v)) throw new Error("len() takes a column");
        expect(")");
        return (r) => (r[c.v] === null ? 0 : String(r[c.v]).length);
      }
      if (!columns.includes(t.v)) throw new Error(`Unknown column "${t.v}"`);
      return (r) => toNumber(r[t.v]);
    }
    throw new Error(`Unexpected "${t.v}"`);
  };
  const term = (): Node => {
    let n = factor();
    while (peek()?.t === "op" && (peek()!.v === "*" || peek()!.v === "/")) {
      const op = toks[p++].v, rhs = factor();
      n = bin(n, rhs, op === "*" ? (a, b) => a * b : (a, b) => a / b);
    }
    return n;
  };
  const expr = (): Node => {
    let n = term();
    while (peek()?.t === "op" && (peek()!.v === "+" || peek()!.v === "-")) {
      const op = toks[p++].v, rhs = term();
      n = bin(n, rhs, op === "+" ? (a, b) => a + b : (a, b) => a - b);
    }
    return n;
  };
  const root = expr();
  if (p !== toks.length) throw new Error("Unexpected trailing input");
  return root;
}

export function validateOperation(table: Table, op: DataOperation): string | null {
  if (op.op === "derive") {
    if (!op.newColumn.trim()) return "Name the new column.";
    try { compileExpression(op.expression, table.columns); } catch (e) { return (e as Error).message; }
    return null;
  }
  if (!table.columns.includes(op.column)) return "Choose a column.";
  return null;
}

export function executeOperation(table: Table, op: DataOperation): Table {
  const err = validateOperation(table, op);
  if (err) throw new Error(err);
  switch (op.op) {
    case "filter":
      return { columns: [...table.columns], rows: table.rows.filter((r) => matches(r[op.column], op.operator, op.value)) };
    case "sort": {
      const dir = op.direction === "desc" ? -1 : 1;
      const rows = [...table.rows].sort((a, b) => {
        const x = a[op.column], y = b[op.column];
        if (x === null || x === "") return 1;
        if (y === null || y === "") return -1;
        if (isNumeric(x) && isNumeric(y)) return (Number(x) - Number(y)) * dir;
        return String(x).localeCompare(String(y)) * dir;
      });
      return { columns: [...table.columns], rows };
    }
    case "drop":
      return { columns: table.columns.filter((c) => c !== op.column), rows: table.rows.map((r) => { const { [op.column]: _, ...rest } = r; return rest; }) };
    case "derive": {
      const f = compileExpression(op.expression, table.columns);
      const name = op.newColumn.trim();
      const columns = table.columns.includes(name) ? [...table.columns] : [...table.columns, name];
      return { columns, rows: table.rows.map((r) => ({ ...r, [name]: f(r) })) };
    }
  }
}

export function describeOperation(op: DataOperation): string {
  switch (op.op) {
    case "filter": return `filter ${op.column} ${op.operator}${op.operator.includes("empty") ? "" : ` "${op.value}"`}`;
    case "sort": return `sort by ${op.column} ${op.direction}`;
    case "drop": return `drop column ${op.column}`;
    case "derive": return `derive ${op.newColumn} = ${op.expression}`;
  }
}
