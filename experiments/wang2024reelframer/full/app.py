"""System X — Flask web application (the design's `tool`)."""
from __future__ import annotations

from flask import Flask, jsonify, request, send_from_directory

from systemx import pipeline as P
from systemx.llm import ModelError
from systemx.schemas import FRAMINGS
from systemx.store import IMAGE_DIR, store

app = Flask(__name__, static_folder="static", static_url_path="/static")


@app.errorhandler(ModelError)
def _model_error(e):
    return jsonify(error=f"Model step failed: {e}. Try again."), 502


@app.errorhandler(ValueError)
def _value_error(e):
    return jsonify(error=str(e)), 400


def need(rid):
    v = store.get(rid)
    if v is None:
        raise ValueError(f"`{rid}` is not available yet")
    return v


def state():
    """Current versions of all representations, with version numbers."""
    s = {rid: {"version": len(vs), "value": vs[-1]} for rid, vs in store.snapshot().items()
         if not rid.startswith("image:")}
    images = {}
    for rid, vs in store.snapshot().items():
        if rid.startswith("image:"):
            images[rid[6:]] = vs  # all versions, newest last
    s["images"] = images
    s["__script_versions"] = store.versions("script")  # earlier rounds, for comparison
    return s


@app.get("/")
def index():
    return send_from_directory("static", "index.html")


@app.get("/images/<path:name>")
def image(name):
    return send_from_directory(IMAGE_DIR, name, mimetype="image/svg+xml")


@app.get("/api/state")
def get_state():
    return jsonify(state=state(), framings=FRAMINGS)


@app.post("/api/reset")
def reset():
    store.reset()
    return jsonify(state=state())


# ------------------------------------------------------------- Process 1

@app.post("/api/article")
def submit_article():
    """Start: (article_1) then P1.1 [model_1 extract]~ -> news_information_1"""
    article = (request.json or {}).get("article", "").strip()
    if len(article) < 200:
        raise ValueError("Paste the full news article (at least a few paragraphs).")
    store.reset()
    store.put("article", article)
    store.put("news_information", P.extract_news_information(article))
    return jsonify(state=state())


@app.post("/api/news_information/regenerate")
def regenerate_news_information():
    store.put("news_information", P.extract_news_information(need("article")))
    return jsonify(state=state())


@app.post("/api/premise")
def premise_generate():
    """P1.2 [human select] framing_1, then P1.3 [model_1 generate]~ -> premise_1"""
    framing = (request.json or {}).get("framing")
    if framing not in FRAMINGS:
        raise ValueError("Choose one of the framings.")
    if store.get("framing") != framing:
        store.put("framing", framing)
    premise = P.generate_premise(need("article"), need("news_information"), framing)
    store.put("premise", premise)
    return jsonify(state=state())


@app.put("/api/premise")
def premise_modify():
    """P1.4 [human modify] premise_1 -> premise_2"""
    premise = P.validate_premise((request.json or {}).get("premise", {}))
    if not premise["key_information"]:
        raise ValueError("Keep at least one key information point.")
    store.put("premise", premise)
    return jsonify(state=state())


def _match_and_translate(script):
    premise = need("premise")
    spans = P.match_information(premise["key_information"], script)          # [model_2 match]
    store.put("matched_spans", spans)
    store.put("highlighted_script",                                         # [tool translate]
              P.translate_highlights(script, spans, len(premise["key_information"])))


@app.post("/api/script")
def script_generate():
    """P1.5 [tool compose] -> script_prompt_1; P1.6 [model_1 generate]~ -> script_1;
    P1.7 [model_2 match]; P1.8 [tool translate]"""
    prompt = P.compose_script_prompt(need("premise"), need("framing"))
    store.put("script_prompt", prompt)
    script = P.generate_script(prompt)
    store.put("script", script)
    _match_and_translate(script)
    return jsonify(state=state())


@app.put("/api/script")
def script_modify():
    """P1.9 [human modify] script_1 -> script_2; P1.10 [model_2 match]; P1.11 [tool translate]"""
    script = (request.json or {}).get("script", "").strip()
    if not script:
        raise ValueError("The script is empty.")
    if not P.parse_turns(script):
        raise ValueError("Write at least one dialogue turn as `NAME: line`.")
    store.put("script", script)
    _match_and_translate(script)
    return jsonify(state=state())


# ------------------------------------------------------------- Process 2

@app.post("/api/visual_details")
def visual_details_generate():
    """Trigger: journalist requests a character board.
    P2.1 [model_1 generate]~ -> visual_details_1; P2.2 [tool compose] -> image_prompts_1*"""
    vd = P.generate_visual_details(need("premise"), need("script"))
    store.put("visual_details", vd)
    store.put("image_prompts", P.compose_image_prompts(vd))
    return jsonify(state=state())


@app.put("/api/visual_details")
def visual_details_modify():
    """P2.4 [human modify] -> visual_details_2; P2.5 [tool compose] -> image_prompts_2*.
    The client then regenerates images whose prompt changed (P2.6)."""
    vd = P.validate_visual_details((request.json or {}).get("visual_details", {}))
    store.put("visual_details", vd)
    store.put("image_prompts", P.compose_image_prompts(vd))
    return jsonify(state=state())


@app.post("/api/image")
def image_generate():
    """P2.3 / P2.6 [model_3 generate]~ for one image prompt (called once per prompt, in parallel)."""
    key = (request.json or {}).get("key")
    prompts = {p["key"]: p for p in need("image_prompts")}
    if key not in prompts:
        raise ValueError(f"No image prompt {key!r}")
    p = prompts[key]
    name = P.generate_image(p["prompt"], aspect="portrait")
    store.put("image:" + key, {"file": name, "prompt": p["prompt"], "kind": p["kind"],
                               "name": p["name"], "visual_details_version": store.version("visual_details")})
    return jsonify(state=state())


# ------------------------------------------------------------- Process 3

@app.post("/api/shots")
def shots_generate():
    """Trigger: journalist requests a storyboard.
    P3.1 [model_1 generate]~ -> shot_descriptions_1*; P3.2 [tool compose] -> shot_image_prompts_1*"""
    vd = need("visual_details")
    shots = P.generate_shot_descriptions(need("script"), vd)
    store.drop("shot_images", "storyboard")
    store.put("shot_descriptions", shots)
    store.put("shot_image_prompts", P.compose_shot_image_prompts(shots, vd))
    store.put("shot_images", {})
    return jsonify(state=state())


@app.post("/api/shot_image")
def shot_image_generate():
    """P3.3 [model_3 generate]~ for one shot (black-and-white)."""
    turn = int((request.json or {}).get("turn"))
    prompts = {p["turn"]: p for p in need("shot_image_prompts")}
    if turn not in prompts:
        raise ValueError(f"No shot {turn}")
    name = P.generate_image(prompts[turn]["prompt"], bw=True, aspect="portrait")
    with store.lock:
        imgs = dict(store.get("shot_images", {}))
        imgs[str(turn)] = name
        store.put("shot_images", imgs)
    return jsonify(state=state())


@app.post("/api/storyboard")
def storyboard_compose():
    """P3.4 [tool compose] -> storyboard_1"""
    sb = P.compose_storyboard(need("shot_descriptions"), store.get("shot_images", {}))
    store.put("storyboard", sb)
    return jsonify(state=state())


if __name__ == "__main__":
    import os
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5050)), debug=False, threaded=True)
