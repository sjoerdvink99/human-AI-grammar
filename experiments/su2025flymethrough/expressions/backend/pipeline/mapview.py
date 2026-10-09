"""Process 5, [tool_4 compose]: mesh + bounding_boxes + object_types -> map_view + facility_list.

The map view itself is rendered client-side (frontend/js/map.js) from the spec produced here;
[tool_4 modify] (focusing the map on the selected facility) is also client-side.
"""
from __future__ import annotations

import colorsys
import hashlib

PALETTE = ["#e6553a", "#2f8fd8", "#f2b134", "#7c5cd6", "#22a884", "#d6428f", "#8c6d31", "#4d4d4d"]


def type_colors(object_types: list[str]) -> dict[str, str]:
    out = {}
    for i, t in enumerate(object_types):
        if i < len(PALETTE):
            out[t] = PALETTE[i]
        else:
            hue = int(hashlib.md5(t.encode()).hexdigest()[:4], 16) / 65535
            r, g, b = colorsys.hls_to_rgb(hue, 0.5, 0.65)
            out[t] = f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"
    return out


def compose_map(mesh: dict, bounding_boxes: list[dict], object_types: list[str]) -> dict:
    colors = type_colors(object_types)
    facility_list = []
    for b in bounding_boxes:
        sx, sy, sz = b["size"]
        facility_list.append({
            "id": b["id"], "type": b["type"], "color": colors.get(b["type"], "#999999"),
            "x": b["center"][0], "y": b["center"][1], "z": b["center"][2],
            "length_m": round(sx, 1), "width_m": round(sy, 1), "height_m": round(sz, 1),
            "footprint_m2": round(sx * sy, 1), "volume_m3": round(sx * sy * sz, 1),
            "frames": len(b["frames"]), "points": b["n_points"],
        })
    counts = {t: sum(1 for f in facility_list if f["type"] == t) for t in object_types}
    return {"map_view": {"mesh": mesh, "boxes": bounding_boxes, "colors": colors, "counts": counts},
            "facility_list": facility_list}
