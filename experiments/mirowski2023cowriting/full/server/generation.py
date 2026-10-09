"""[model generate]~ / [model expand]~ steps, each with output validation."""
import json
import re
from concurrent.futures import ThreadPoolExecutor

from hierarchy import SYSTEM_PROMPT
from model import call_model, ModelError

MAX_PARALLEL = 4


def _strip(text: str) -> str:
    text = text.strip()
    text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _json_array(text: str):
    text = _strip(text)
    start, end = text.find("["), text.rfind("]")
    if start < 0 or end <= start:
        raise ValueError("no JSON array in output")
    data = json.loads(text[start:end + 1])
    if not isinstance(data, list):
        raise ValueError("output is not a list")
    return data


def _with_retry(prompt: str, parse, attempts: int = 2):
    last = None
    for _ in range(attempts):
        raw = call_model(prompt, SYSTEM_PROMPT)
        try:
            return parse(raw)
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as e:
            last = e
    raise ModelError(f"model output failed validation: {last}")


# ---- title ----------------------------------------------------------------
def _parse_title(raw: str) -> str:
    line = next((l for l in _strip(raw).splitlines() if l.strip()), "")
    line = re.sub(r"^(title\s*:\s*)", "", line.strip(), flags=re.I).strip().strip('"*').strip()
    if not line or len(line) > 120:
        raise ValueError("title empty or too long")
    return line


def generate_title(title_prompt: str) -> str:
    return _with_retry(title_prompt, _parse_title)


def generate_titles(title_prompt: str, n: int) -> list:
    with ThreadPoolExecutor(max_workers=min(n, MAX_PARALLEL)) as ex:
        return list(ex.map(generate_title, [title_prompt] * n))


# ---- characters -----------------------------------------------------------
def _parse_characters(raw: str) -> list:
    items = _json_array(raw)
    out, seen = [], set()
    for it in items:
        name = str(it["name"]).strip()
        desc = str(it.get("description", "")).strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        out.append({"name": name, "description": desc})
    if not 1 <= len(out) <= 10:
        raise ValueError(f"expected 1-10 characters, got {len(out)}")
    return out


def generate_characters(character_prompt: str) -> list:
    return _with_retry(character_prompt, _parse_characters)


# ---- scenes ---------------------------------------------------------------
def _parse_scenes(raw: str) -> list:
    items = _json_array(raw)
    out = []
    for it in items:
        s = {k: str(it.get(k, "")).strip() for k in ("place", "plot_element", "beat")}
        if not s["place"] or not s["beat"]:
            raise ValueError("scene missing place or beat")
        out.append(s)
    if not out:
        raise ValueError("no scenes")
    return out


def generate_scenes(plot_prompt: str) -> list:
    return _with_retry(plot_prompt, _parse_scenes)


def expand_scenes(plot_continuation_prompt: str) -> list:
    return _with_retry(plot_continuation_prompt, _parse_scenes)


# ---- locations ------------------------------------------------------------
def _parse_text(raw: str) -> str:
    text = _strip(raw)
    text = re.sub(r"^(description|dialogue|continuation)\s*:\s*", "", text, flags=re.I).strip()
    if not text:
        raise ValueError("empty output")
    return text


def generate_location(location_prompt: str) -> str:
    return _with_retry(location_prompt, _parse_text)


def generate_locations(location_names: list, location_prompts: list) -> list:
    with ThreadPoolExecutor(max_workers=MAX_PARALLEL) as ex:
        descs = list(ex.map(generate_location, location_prompts))
    return [{"name": n, "description": d} for n, d in zip(location_names, descs)]


# ---- dialogue -------------------------------------------------------------
def generate_dialogue(dialogue_prompt: str) -> str:
    return _with_retry(dialogue_prompt, _parse_text)


def generate_dialogues(dialogue_prompts: list) -> list:
    with ThreadPoolExecutor(max_workers=MAX_PARALLEL) as ex:
        return list(ex.map(generate_dialogue, dialogue_prompts))


def expand_dialogue(dialogue_continuation_prompt: str) -> str:
    return _with_retry(dialogue_continuation_prompt, _parse_text)
