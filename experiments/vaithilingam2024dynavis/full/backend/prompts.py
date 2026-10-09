"""One prompt per model operation in the design."""
from __future__ import annotations

import json

SPEC_RULES = """Vega-Lite specification rules:
- Output a single Vega-Lite JSON object (v5/v6 syntax).
- Do NOT include a "data" or "datasets" property. The host injects the dataset as the top-level data source.
- Use only field names that exist in the data summary, spelled exactly.
- Dates are stored as ISO strings; use "type": "temporal" for them.
- Composite views (layer, concat, facet, repeat) are allowed, but they must read from the top-level data source.
- Do not use "url" data or external resources."""

WIDGET_RULES = """Widget contract:
Return JSON {"title": str, "html": str, "callback": str, "initial_inputs": object, "kind": "spec" | "data"}.
- "html" is an HTML fragment of form controls only: <input> (range, number, text, checkbox, radio, date, color), <select> (may be multiple), and <label>/<div>/<span> for layout.
  Every control MUST have a name attribute; that name is the key in `inputs`. Radio buttons in one group share a name.
  Do NOT include <script>, <style>, <form>, event handler attributes or ids. Keep it compact (it sits in a 300px-wide side panel).
  For select/radio/checkbox lists, enumerate concrete options taken from the data summary (top values / samples / min / max).
- "callback" is JavaScript source for exactly one function declaration:
    function update(spec, inputs, ctx) { ... return { spec: newSpec, transforms: [...] }; }
  * spec: the current Vega-Lite spec (no data property). Do not mutate it in place; deep-copy it with structuredClone(spec) first.
  * inputs: {name: value} for every control. Numbers arrive as numbers, checkboxes as booleans, multiple selects as arrays of strings, everything else as strings.
    Several checkboxes sharing one name arrive as an array of the checked values; a lone checkbox arrives as a boolean.
  * ctx: {fields: [...data summary fields...]}.
  * The function must be pure. It must not use the DOM, network, timers, eval or globals other than standard JS built-ins.
  * Return {spec} for visual edits (kind "spec").
  * For data transformations such as filtering rows, choosing categories or selecting a value or date range (kind "data"), return
    {spec, transforms}. transforms is an array of Vega-Lite transform objects (for example {"filter": "..."}) that the host applies to the raw data before rendering.
    In that case the returned spec must NOT contain those transforms: remove from spec.transform any transform that this widget controls.
    For dates, compare with expressions such as "time(datum.date) >= time('2005-01-01')".
- "initial_inputs" gives the control values the widget starts with (same keys as the control names)."""

SUMMARY_SYSTEM = "You are a data analyst who annotates datasets for a visualization assistant. Reply with JSON only."
CHART_SYSTEM = "You are an expert in Vega-Lite visualization. Reply with JSON only, with no prose."
WIDGET_SYSTEM = "You design small interactive GUI widgets that edit Vega-Lite charts. Reply with JSON only, with no prose."


def expand_summary_prompt(summary: dict) -> str:
    return f"""Here is an automatically extracted summary of a dataset (field types, statistics, sample values):
{json.dumps(summary, indent=1)}

Enrich it. Return JSON:
{{"dataset_description": "one or two sentences on what the dataset contains",
  "fields": [{{"name": "<exact field name>", "description": "short description", "semantic_type": "e.g. date, year, country, company ticker, price, temperature, category, identifier, count"}}]}}
Include every field exactly once, using the exact names."""


def generate_chart_prompt(summary: dict, chart_prompt: str) -> str:
    return f"""Data summary:
{json.dumps(summary, indent=1)}

{SPEC_RULES}

User request: {chart_prompt}

Return only the Vega-Lite JSON specification."""


def modify_chart_prompt(summary: dict, spec: dict, context: dict, edit_prompt: str) -> str:
    return f"""Data summary:
{json.dumps(summary, indent=1)}

Current chart specification:
{json.dumps(spec, indent=1)}

Extracted chart context (mark, encodings, transforms):
{json.dumps(context, indent=1)}

{SPEC_RULES}

Edit request: {edit_prompt}

Modify the current specification to fulfil the edit request and change nothing else. Return only the complete updated Vega-Lite JSON specification."""


def repair_prompt(error: str) -> str:
    return f"""The specification you returned is invalid. Validation error:
{error}

{SPEC_RULES}

Return only the corrected complete Vega-Lite JSON specification."""


def edit_widget_prompt(summary: dict, spec_before_context: dict, spec_after: dict, edit_prompt: str) -> str:
    return f"""A user edited a chart with the natural-language request: "{edit_prompt}"

Data summary:
{json.dumps(summary, indent=1)}

Chart context before the edit:
{json.dumps(spec_before_context, indent=1)}

Specification after the edit:
{json.dumps(spec_after, indent=1)}

Design a persistent widget that lets the user keep adjusting the property or data aspect that this edit changed,
without further natural-language requests. For example, a colour edit gets a colour picker, "filter to AAPL" gets a checklist of symbols,
and "only after 2005" gets a date range. Its initial_inputs must reproduce exactly the edit that was just made, so that
update(specAfterEdit, initial_inputs, ctx) gives the same chart.

{WIDGET_RULES}"""


def requested_widget_prompt(summary: dict, spec: dict, context: dict, widget_prompt: str) -> str:
    return f"""The user wants a widget for exploring or editing the current chart: "{widget_prompt}"

Data summary:
{json.dumps(summary, indent=1)}

Current chart specification:
{json.dumps(spec, indent=1)}

Chart context:
{json.dumps(context, indent=1)}

Design that widget. Its initial_inputs should reflect the chart's current state, so that installing the widget does not change the chart.

{WIDGET_RULES}"""
