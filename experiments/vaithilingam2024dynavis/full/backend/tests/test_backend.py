import json
import math

import pytest

from llm import ModelError, extract_json
from main import _sample_stocks, _spec_text
from summarizer import extract_summary, parse_table


def test_extract_summary_types():
    s = extract_summary(_sample_stocks(), "stocks")
    types = {f["name"]: f["dtype"] for f in s["fields"]}
    assert types == {"symbol": "string", "date": "date", "price": "number"}
    assert s["n_rows"] == len(_sample_stocks())
    json.dumps(s, allow_nan=False)  # must be strict JSON


def test_single_row_summary_is_json_safe():
    s = extract_summary([{"a": 1, "b": "x"}])
    json.dumps(s, allow_nan=False)


def test_parse_csv_missing_values():
    rows = parse_table(b"a,b\n1,x\n,y\n", "t.csv")
    assert rows[1]["a"] is None and rows[0]["b"] == "x"


def test_extract_json_variants():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Here you go: {"a": 2} done') == {"a": 2}
    with pytest.raises(ModelError):
        extract_json("no json")


def test_spec_text_strips_fences_only():
    assert _spec_text('```json\n{ "mark": "bar" }\n```') == '{ "mark": "bar" }'
    assert _spec_text("{ broken") == "{ broken"
