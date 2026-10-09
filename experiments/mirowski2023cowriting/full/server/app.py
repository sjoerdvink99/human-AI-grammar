"""HTTP server for System X. Stateless: the browser holds the session state.

Run: python3 server/app.py [--port 8765]
"""
import json
import os
import sys
import traceback
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import generation as gen  # noqa: E402
import hierarchy as h  # noqa: E402
from model import ModelError  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
with open(os.path.join(ROOT, "server", "prompt_sets.json"), encoding="utf-8") as f:
    PROMPT_SETS = json.load(f)


class BadRequest(Exception):
    pass


def need(body, *keys):
    for k in keys:
        if k not in body or body[k] in (None, ""):
            raise BadRequest(f"missing field: {k}")
    return [body[k] for k in keys]


def validate_characters(chars):
    if not isinstance(chars, list) or not chars:
        raise BadRequest("characters must be a non-empty list")
    out = []
    for c in chars:
        name = str(c.get("name", "")).strip()
        if name:
            out.append({"name": name, "description": str(c.get("description", "")).strip()})
    if not out:
        raise BadRequest("every character needs a name")
    return out


def validate_scenes(scenes):
    if not isinstance(scenes, list) or not scenes:
        raise BadRequest("scenes must be a non-empty list")
    out = [{k: str(s.get(k, "")).strip() for k in ("place", "plot_element", "beat")} for s in scenes]
    if any(not s["place"] for s in out):
        raise BadRequest("every scene needs a place")
    return out


# ---- route handlers ---------------------------------------------------------
def r_title(b):
    log_line, prompt_prefixes = need(b, "log_line", "prompt_prefixes")
    title_prompt = h.compose_title_prompt(log_line, prompt_prefixes)          # [tool compose]
    return {"title_prompt": title_prompt, "title": gen.generate_title(title_prompt)}  # [model generate]~


def r_title_alternatives(b):  # process 2
    (title_prompt,) = need(b, "title_prompt")
    n = max(1, min(int(b.get("n", 3)), 6))
    return {"title_candidates": gen.generate_titles(title_prompt, n)}


def r_characters(b):
    log_line, title, prompt_prefixes = need(b, "log_line", "title", "prompt_prefixes")
    character_prompt = h.compose_character_prompt(log_line, title, prompt_prefixes)
    return {"character_prompt": character_prompt, "characters": gen.generate_characters(character_prompt)}


def r_characters_regenerate(b):  # process 3
    (character_prompt,) = need(b, "character_prompt")
    return {"characters": gen.generate_characters(character_prompt)}


def r_plot(b):  # process 1 and process 4
    log_line, title, prompt_prefixes = need(b, "log_line", "title", "prompt_prefixes")
    characters = validate_characters(b.get("characters"))
    plot_prompt = h.compose_plot_prompt(log_line, title, characters, prompt_prefixes)
    return {"plot_prompt": plot_prompt, "scenes": gen.generate_scenes(plot_prompt)}


def r_plot_continue(b):  # process 5
    (plot_prompt,) = need(b, "plot_prompt")
    scenes = validate_scenes(b.get("scenes"))
    cont_prompt = h.compose_plot_continuation_prompt(plot_prompt, scenes)
    new_scenes = gen.expand_scenes(cont_prompt)
    return {"plot_continuation_prompt": cont_prompt, "scenes": scenes + new_scenes, "added": len(new_scenes)}


def r_locations(b):
    log_line, title, prompt_prefixes = need(b, "log_line", "title", "prompt_prefixes")
    scenes = validate_scenes(b.get("scenes"))
    location_names = h.extract_location_names(scenes)                           # [tool extract]
    location_prompts = h.compose_location_prompts(location_names, log_line, title, prompt_prefixes)  # [tool compose]
    locations = gen.generate_locations(location_names, location_prompts)        # [model generate]~
    return {"location_names": location_names, "location_prompts": location_prompts, "locations": locations}


def r_dialogues(b):
    log_line, title, prompt_prefixes = need(b, "log_line", "title", "prompt_prefixes")
    characters = validate_characters(b.get("characters"))
    scenes = validate_scenes(b.get("scenes"))
    locations = b.get("locations") or []
    scene_characters = h.match_scene_characters(scenes, characters)             # [tool match]
    dialogue_prompts = h.compose_dialogue_prompts(log_line, title, scenes, locations,
                                                  scene_characters, characters, prompt_prefixes)  # [tool compose]
    only = b.get("scene_indices")
    if only is not None:  # regenerate a subset; others are returned as None
        idx = [i for i in only if 0 <= i < len(scenes)]
        gen_out = gen.generate_dialogues([dialogue_prompts[i] for i in idx])
        dialogues = [None] * len(scenes)
        for i, d in zip(idx, gen_out):
            dialogues[i] = d
    else:
        dialogues = gen.generate_dialogues(dialogue_prompts)                   # [model generate]~
    return {"scene_characters": scene_characters, "dialogue_prompts": dialogue_prompts, "dialogues": dialogues}


def r_dialogue_continue(b):  # process 8
    dialogue_prompts, dialogues = need(b, "dialogue_prompts", "dialogues")
    i = int(b.get("dialogue_selection", -1))
    if not 0 <= i < len(dialogues) or i >= len(dialogue_prompts):
        raise BadRequest("dialogue_selection out of range")
    dialogue_prompt, dialogue = dialogue_prompts[i], dialogues[i] or ""          # [tool extract]
    cont_prompt = h.compose_dialogue_continuation_prompt(dialogue_prompt, dialogue)  # [tool compose]
    addition = gen.expand_dialogue(cont_prompt)                                 # [model expand]~
    dialogue_2 = dialogue.rstrip() + "\n\n" + addition
    new_dialogues = list(dialogues)
    new_dialogues[i] = dialogue_2                                               # [tool modify]
    return {"dialogue_continuation_prompt": cont_prompt, "dialogue": dialogue_2, "dialogues": new_dialogues}


def r_script(b):
    (title,) = need(b, "title")
    scenes = validate_scenes(b.get("scenes"))
    return {"script": h.compose_script(title, scenes, b.get("locations") or [], b.get("dialogues") or [])}


ROUTES = {
    "/api/title": r_title,
    "/api/title/alternatives": r_title_alternatives,
    "/api/characters": r_characters,
    "/api/characters/regenerate": r_characters_regenerate,
    "/api/plot": r_plot,
    "/api/plot/continue": r_plot_continue,
    "/api/locations": r_locations,
    "/api/dialogues": r_dialogues,
    "/api/dialogue/continue": r_dialogue_continue,
    "/api/script": r_script,
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/prompt_sets":
            return self._json(200, {"prompt_sets": PROMPT_SETS})
        return super().do_GET()

    def do_POST(self):
        fn = ROUTES.get(self.path)
        if not fn:
            return self._json(404, {"error": "not found"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(length) or b"{}")
            return self._json(200, fn(body))
        except BadRequest as e:
            return self._json(400, {"error": str(e)})
        except ModelError as e:
            return self._json(502, {"error": str(e)})
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            return self._json(500, {"error": f"{type(e).__name__}: {e}"})


def main():
    port = int(os.environ.get("PORT", "8765"))
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"System X running at http://localhost:{port}")
    srv.serve_forever()


if __name__ == "__main__":
    main()
