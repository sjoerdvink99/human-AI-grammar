"""Wrangling functions called by the model-generated Python (python_code_1).

Every function mirrors one DSL operation (see public/shared/dsl.js) and returns a new
Table that records its parents, so tool_5 can compute data lineage afterwards.
Standard library only.
"""
import ast
import copy
import math

_INPUTS = {}       # name -> {"columns": [...], "rows": [[...]]}  (copies of tables_1)
_REGISTRY = []     # every Table created, in creation order
_LOADED = {}       # input name -> Table
_VERSIONS = {}     # name -> latest version number


class WrangleError(Exception):
    pass


class Table:
    def __init__(self, columns, rows, op, detail="", parents=()):
        self.columns = list(columns)
        self.rows = [list(r) for r in rows]
        self.op = op
        self.detail = detail
        self.parents = [p.id for p in parents]
        self.id = "t%d" % (len(_REGISTRY) + 1)
        self.name = None
        self.version = None
        _REGISTRY.append(self)

    def col(self, name):
        if name not in self.columns:
            raise WrangleError('column "%s" not found (columns: %s)' % (name, ", ".join(self.columns)))
        return self.columns.index(name)

    def __repr__(self):
        return "<Table %s v%s %dx%d>" % (self.name, self.version, len(self.rows), len(self.columns))


def _assign_name(t, name):
    v = _VERSIONS.get(name, 0) + 1
    _VERSIONS[name] = v
    t.name, t.version = name, v


def _check(t):
    if not isinstance(t, Table):
        raise WrangleError("expected a table, got %r" % (t,))
    return t


def _desc(**kw):
    return ", ".join("%s=%r" % (k, v) for k, v in kw.items() if v is not None)


# ------------------------------------------------------------------ load / save
def load(name):
    if name in _LOADED:
        return _LOADED[name]
    if name not in _INPUTS:
        raise WrangleError('unknown input table "%s" (available: %s)' % (name, ", ".join(_INPUTS)))
    src = copy.deepcopy(_INPUTS[name])
    t = Table(src["columns"], src["rows"], "load", "original table")
    _assign_name(t, name)
    _LOADED[name] = t
    return t


def save(name, table):
    _check(table)
    if table.name is None:
        _assign_name(table, name)
        return table
    if table.name == name:
        return table
    t = Table(table.columns, table.rows, "save", "copy of %s v%s" % (table.name, table.version), [table])
    _assign_name(t, name)
    return t


# ------------------------------------------------------------------ helpers
def _num(x):
    if isinstance(x, bool):
        return x
    if isinstance(x, (int, float)):
        return x
    try:
        f = float(str(x))
        return int(f) if f.is_integer() and "." not in str(x) else f
    except (TypeError, ValueError):
        return x


def _empty(x):
    return x is None or x == "" or (isinstance(x, float) and math.isnan(x))


def _cmp(a, op, b):
    if op == "is_null":
        return _empty(a)
    if op == "not_null":
        return not _empty(a)
    if op in ("in", "not_in"):
        vals = b if isinstance(b, (list, tuple)) else [b]
        hit = any(a == v or _num(a) == _num(v) or str(a) == str(v) for v in vals)
        return hit if op == "in" else not hit
    if op in ("contains", "startswith", "endswith"):
        s, t = "" if a is None else str(a), "" if b is None else str(b)
        return {"contains": t.lower() in s.lower(), "startswith": s.lower().startswith(t.lower()), "endswith": s.lower().endswith(t.lower())}[op]
    if _empty(a):
        return op == "!=" and not _empty(b) or (op == "==" and _empty(b))
    x, y = _num(a), _num(b)
    if type(x) != type(y) and not (isinstance(x, (int, float)) and isinstance(y, (int, float))):
        x, y = str(a), str(b)
    try:
        return {"==": x == y, "!=": x != y, ">": x > y, ">=": x >= y, "<": x < y, "<=": x <= y}[op]
    except KeyError:
        raise WrangleError("unknown operator %r" % op)
    except TypeError:
        return False


def _sort_key(v):
    if _empty(v):
        return (2, "")
    n = _num(v)
    if isinstance(n, (int, float)) and not isinstance(n, bool):
        return (0, n)
    return (1, str(v).lower())


_SAFE_FUNCS = {"round": round, "abs": abs, "min": min, "max": max, "len": len, "str": str,
               "int": int, "float": float, "bool": bool, "sum": sum}
_SAFE_METHODS = {"upper", "lower", "strip", "title", "replace", "startswith", "endswith", "split", "capitalize", "zfill", "format", "join"}


def _compile_expr(expression, columns):
    src = expression
    refs = []

    def repl(m):
        name = m.group(1)
        if name not in columns:
            raise WrangleError('column "%s" not found in expression' % name)
        refs.append(name)
        return "R_[%r]" % name

    import re
    src = re.sub(r"\{([^}]+)\}", repl, src)
    try:
        tree = ast.parse(src, mode="eval")
    except SyntaxError as e:
        raise WrangleError("invalid expression %r: %s" % (expression, e.msg))
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and (node.attr.startswith("_") or node.attr not in _SAFE_METHODS):
            raise WrangleError("expression may not use .%s" % node.attr)
        if isinstance(node, ast.Name) and node.id not in _SAFE_FUNCS and node.id not in ("R_", "None", "True", "False"):
            raise WrangleError("unknown name %r in expression (reference columns as {column})" % node.id)
        if isinstance(node, (ast.Lambda, ast.ListComp, ast.GeneratorExp, ast.DictComp, ast.SetComp, ast.NamedExpr)):
            raise WrangleError("expression is too complex")
    return compile(tree, "<expression>", "eval")


# ------------------------------------------------------------------ operations
def select_columns(table, columns):
    t = _check(table)
    idx = [t.col(c) for c in columns]
    return Table(columns, [[r[i] for i in idx] for r in t.rows], "select_columns", _desc(columns=columns), [t])


def drop_columns(table, columns):
    t = _check(table)
    for c in columns:
        t.col(c)
    keep = [c for c in t.columns if c not in columns]
    idx = [t.col(c) for c in keep]
    return Table(keep, [[r[i] for i in idx] for r in t.rows], "drop_columns", _desc(columns=columns), [t])


def rename_column(table, column, new_name):
    t = _check(table)
    t.col(column)
    cols = [new_name if c == column else c for c in t.columns]
    return Table(cols, t.rows, "rename_column", "%s → %s" % (column, new_name), [t])


def reorder_columns(table, columns):
    t = _check(table)
    order = list(columns) + [c for c in t.columns if c not in columns]
    idx = [t.col(c) for c in order]
    return Table(order, [[r[i] for i in idx] for r in t.rows], "reorder_columns", _desc(columns=columns), [t])


def move_column(table, column, position):
    t = _check(table)
    t.col(column)
    order = [c for c in t.columns if c != column]
    order.insert(max(0, min(int(position), len(order))), column)
    idx = [t.col(c) for c in order]
    return Table(order, [[r[i] for i in idx] for r in t.rows], "move_column", _desc(column=column, position=position), [t])


def filter_rows(table, column, operator, value=None):
    t = _check(table)
    i = t.col(column)
    rows = [r for r in t.rows if _cmp(r[i], operator, value)]
    return Table(t.columns, rows, "filter_rows", "%s %s %r" % (column, operator, value), [t])


def sort_rows(table, columns, descending=False):
    t = _check(table)
    idx = [t.col(c) for c in columns]
    rows = sorted(t.rows, key=lambda r: [_sort_key(r[i]) for i in idx], reverse=bool(descending))
    return Table(t.columns, rows, "sort_rows", _desc(columns=columns, descending=descending or None), [t])


def derive_column(table, name, expression):
    t = _check(table)
    code = _compile_expr(expression, t.columns)
    cols = list(t.columns)
    new_rows = []
    for r in t.rows:
        env = {c: _num(v) for c, v in zip(t.columns, r)}
        try:
            v = eval(code, {"__builtins__": {}, **_SAFE_FUNCS}, {"R_": env})
        except Exception:
            v = None
        if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
            v = int(v) if "/" not in expression else v
        if name in cols:
            nr = list(r)
            nr[cols.index(name)] = v
        else:
            nr = list(r) + [v]
        new_rows.append(nr)
    if name not in cols:
        cols.append(name)
    return Table(cols, new_rows, "derive_column", "%s = %s" % (name, expression), [t])


def replace_values(table, column, old, new):
    t = _check(table)
    i = t.col(column)
    rows = [list(r) for r in t.rows]
    for r in rows:
        if r[i] == old or (not _empty(r[i]) and str(r[i]) == str(old)):
            r[i] = new
    return Table(t.columns, rows, "replace_values", "%s: %r → %r" % (column, old, new), [t])


def fill_missing(table, column, value):
    t = _check(table)
    i = t.col(column)
    rows = [list(r) for r in t.rows]
    for r in rows:
        if _empty(r[i]):
            r[i] = value
    return Table(t.columns, rows, "fill_missing", "%s ← %r" % (column, value), [t])


def cast_column(table, column, type):
    t = _check(table)
    i = t.col(column)
    conv = {"int": lambda v: int(float(v)), "float": float, "str": str,
            "bool": lambda v: str(v).strip().lower() in ("1", "true", "yes", "y", "t")}[type]
    rows = [list(r) for r in t.rows]
    for r in rows:
        if not _empty(r[i]):
            try:
                r[i] = conv(r[i])
            except (TypeError, ValueError):
                r[i] = None
    return Table(t.columns, rows, "cast_column", "%s → %s" % (column, type), [t])


def drop_duplicates(table, columns=None):
    t = _check(table)
    idx = [t.col(c) for c in columns] if columns else list(range(len(t.columns)))
    seen, rows = set(), []
    for r in t.rows:
        k = tuple(str(r[i]) for i in idx)
        if k not in seen:
            seen.add(k)
            rows.append(r)
    return Table(t.columns, rows, "drop_duplicates", _desc(columns=columns), [t])


def drop_rows(table, indices):
    t = _check(table)
    drop = set(int(i) for i in indices)
    return Table(t.columns, [r for k, r in enumerate(t.rows) if k not in drop], "drop_rows", _desc(indices=indices), [t])


def insert_row(table, values, position=None):
    t = _check(table)
    if len(values) != len(t.columns):
        raise WrangleError("insert_row: %d values for %d columns" % (len(values), len(t.columns)))
    rows = [list(r) for r in t.rows]
    pos = len(rows) if position is None else max(0, min(int(position), len(rows)))
    rows.insert(pos, list(values))
    return Table(t.columns, rows, "insert_row", _desc(values=values, position=position), [t])


def limit_rows(table, n):
    t = _check(table)
    return Table(t.columns, t.rows[: int(n)], "limit_rows", _desc(n=n), [t])


def split_column(table, column, separator, into):
    t = _check(table)
    i = t.col(column)
    cols = list(t.columns) + [c for c in into if c not in t.columns]
    rows = []
    for r in t.rows:
        parts = ("" if r[i] is None else str(r[i])).split(separator, len(into) - 1)
        parts = [p.strip() for p in parts] + [None] * (len(into) - len(parts))
        nr = list(r) + [None] * (len(cols) - len(r))
        for c, p in zip(into, parts):
            nr[cols.index(c)] = _num(p) if p not in (None, "") else p
        rows.append(nr)
    return Table(cols, rows, "split_column", "%s by %r → %s" % (column, separator, into), [t])


def combine_columns(table, columns, separator, name):
    t = _check(table)
    idx = [t.col(c) for c in columns]
    rows = [list(r) + [separator.join("" if r[i] is None else str(r[i]) for i in idx)] for r in t.rows]
    return Table(list(t.columns) + [name], rows, "combine_columns", "%s = join(%s)" % (name, columns), [t])


def merge(left, right, on=None, left_on=None, right_on=None, how="inner"):
    L, R = _check(left), _check(right)
    if on:
        left_on = right_on = list(on)
    if not left_on or not right_on or len(left_on) != len(right_on):
        raise WrangleError("merge needs `on` or matching `left_on`/`right_on`")
    li = [L.col(c) for c in left_on]
    ri = [R.col(c) for c in right_on]
    keep_r = [k for k, c in enumerate(R.columns) if not (on and c in on)]
    cols = list(L.columns) + [(R.columns[k] + "_right" if R.columns[k] in L.columns else R.columns[k]) for k in keep_r]
    norm = lambda v: str(_num(v)) if not _empty(v) else None
    index = {}
    for k, r in enumerate(R.rows):
        index.setdefault(tuple(norm(r[i]) for i in ri), []).append(k)
    rows, used = [], set()
    for lr in L.rows:
        key = tuple(norm(lr[i]) for i in li)
        matches = index.get(key, []) if None not in key else []
        for k in matches:
            used.add(k)
            rows.append(list(lr) + [R.rows[k][j] for j in keep_r])
        if not matches and how in ("left", "outer"):
            rows.append(list(lr) + [None] * len(keep_r))
    if how in ("right", "outer"):
        for k, rr in enumerate(R.rows):
            if k in used:
                continue
            nl = [None] * len(L.columns)
            if on:
                for a, b in zip(li, ri):
                    nl[a] = rr[b]
            rows.append(nl + [rr[j] for j in keep_r])
    return Table(cols, rows, "merge", _desc(on=on, left_on=None if on else left_on, right_on=None if on else right_on, how=how), [L, R])


def concat_rows(tables):
    ts = [_check(t) for t in tables]
    cols = []
    for t in ts:
        for c in t.columns:
            if c not in cols:
                cols.append(c)
    rows = []
    for t in ts:
        for r in t.rows:
            d = dict(zip(t.columns, r))
            rows.append([d.get(c) for c in cols])
    return Table(cols, rows, "concat_rows", "%d tables" % len(ts), ts)


def _parse_agg(s):
    import re
    m = re.match(r"^\s*([a-z]+)\s*\(\s*(\*|[^)]*?)\s*\)\s*(?:as\s+(.+?))?\s*$", s, re.I)
    if not m:
        raise WrangleError("cannot read aggregation %r" % s)
    fn = m.group(1).lower()
    col = None if m.group(2) == "*" else m.group(2).strip("\"'`")
    name = m.group(3).strip("\"'`") if m.group(3) else "%s_%s" % (fn, col or "rows")
    return fn, col, name


def _agg(fn, vals):
    present = [v for v in vals if not _empty(v)]
    nums = [_num(v) for v in present if isinstance(_num(v), (int, float)) and not isinstance(_num(v), bool)]
    if fn == "count":
        return len(present)
    if fn == "nunique":
        return len(set(str(v) for v in present))
    if fn == "first":
        return present[0] if present else None
    if fn == "last":
        return present[-1] if present else None
    if fn == "sum":
        s = sum(nums)
        return round(s, 10) if isinstance(s, float) else s
    if fn == "mean":
        return round(sum(nums) / len(nums), 6) if nums else None
    if fn == "min":
        return min(nums) if nums else (min(map(str, present)) if present else None)
    if fn == "max":
        return max(nums) if nums else (max(map(str, present)) if present else None)
    raise WrangleError("unknown aggregation %r" % fn)


def aggregate(table, group_by, aggregations):
    t = _check(table)
    gi = [t.col(c) for c in group_by]
    specs = [_parse_agg(a) for a in aggregations]
    groups = {}
    for r in t.rows:
        groups.setdefault(tuple(r[i] for i in gi), []).append(r)
    rows = []
    for key, rs in groups.items():
        row = list(key)
        for fn, col, _ in specs:
            row.append(len(rs) if col is None else _agg(fn, [r[t.col(col)] for r in rs]))
        rows.append(row)
    return Table(list(group_by) + [s[2] for s in specs], rows, "aggregate", "by %s: %s" % (group_by, ", ".join(aggregations)), [t])


def pivot(table, index, columns, values, agg="sum"):
    t = _check(table)
    ii = [t.col(c) for c in index]
    ci, vi = t.col(columns), t.col(values)
    newcols, cells, keys = [], {}, []
    for r in t.rows:
        k = tuple(r[i] for i in ii)
        if k not in cells:
            cells[k] = {}
            keys.append(k)
        c = str(r[ci])
        if c not in newcols:
            newcols.append(c)
        cells[k].setdefault(c, []).append(r[vi])
    rows = [list(k) + [(_agg(agg, cells[k][c]) if c in cells[k] else None) for c in newcols] for k in keys]
    return Table(list(index) + newcols, rows, "pivot", _desc(index=index, columns=columns, values=values, agg=agg), [t])


def unpivot(table, id_columns, var_name, value_name):
    t = _check(table)
    ii = [t.col(c) for c in id_columns]
    others = [c for c in t.columns if c not in id_columns]
    rows = []
    for r in t.rows:
        for c in others:
            rows.append([r[i] for i in ii] + [c, r[t.col(c)]])
    return Table(list(id_columns) + [var_name, value_name], rows, "unpivot", _desc(id_columns=id_columns), [t])


__all__ = [
    "load", "save", "select_columns", "drop_columns", "rename_column", "reorder_columns", "move_column",
    "filter_rows", "sort_rows", "derive_column", "replace_values", "fill_missing", "cast_column",
    "drop_duplicates", "drop_rows", "insert_row", "limit_rows", "split_column", "combine_columns",
    "merge", "concat_rows", "aggregate", "pivot", "unpivot", "WrangleError",
]
