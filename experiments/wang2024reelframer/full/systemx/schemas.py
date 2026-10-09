"""Types (JSON schemas) for the record-valued representations of the design."""

# framing: selection categorical — a fixed set.
FRAMINGS = {
    "explainer": "Explainer — a host breaks down what happened and why it matters",
    "personal_story": "Personal story — follow one affected person's experience",
    "dialogue": "Two-person dialogue — a curious friend asks, a knowledgeable friend answers",
    "debate": "Debate — two sides present contrasting views on the issue",
    "street_interview": "Street interview — a reporter asks passers-by and an expert",
    "myth_vs_fact": "Myth vs. fact — common misconceptions corrected one by one",
}

_str = {"type": "string"}
_strs = {"type": "array", "items": _str}

NEWS_INFORMATION = {
    "type": "object",
    "properties": {
        "headline": _str,
        "people": {"type": "array", "items": {
            "type": "object",
            "properties": {"name": _str, "role": _str},
            "required": ["name", "role"]}},
        "activities": _strs,
        "locations": _strs,
        "key_information": _strs,
    },
    "required": ["headline", "people", "activities", "locations", "key_information"],
}

PREMISE = {
    "type": "object",
    "properties": {
        "characters": {"type": "array", "items": {
            "type": "object",
            "properties": {"name": _str, "description": _str},
            "required": ["name", "description"]}},
        "plot": _str,
        "setting": _str,
        "key_information": _strs,
    },
    "required": ["characters", "plot", "setting", "key_information"],
}

SCRIPT = {
    "type": "object",
    "properties": {"script": _str},
    "required": ["script"],
}

MATCHED_SPANS = {
    "type": "object",
    "properties": {"matches": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "info_index": {"type": "integer"},
            "quotes": _strs,
        },
        "required": ["info_index", "quotes"]}}},
    "required": ["matches"],
}

VISUAL_DETAILS = {
    "type": "object",
    "properties": {
        "characters": {"type": "array", "items": {
            "type": "object",
            "properties": {"name": _str, "appearance": _str, "costume": _str, "props": _str},
            "required": ["name", "appearance", "costume", "props"]}},
        "backgrounds": {"type": "array", "items": {
            "type": "object",
            "properties": {"name": _str, "description": _str},
            "required": ["name", "description"]}},
    },
    "required": ["characters", "backgrounds"],
}

SHOT_DESCRIPTIONS = {
    "type": "object",
    "properties": {"shots": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "turn": {"type": "integer"},
            "shot_type": _str,
            "expression": _str,
            "gesture": _str,
            "action": _str,
            "background": _str,
        },
        "required": ["turn", "shot_type", "expression", "gesture", "action", "background"]}}},
    "required": ["shots"],
}

SVG = {
    "type": "object",
    "properties": {"svg": _str},
    "required": ["svg"],
}
