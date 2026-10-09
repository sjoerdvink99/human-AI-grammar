"""Write bundled sample OBJs (new random variants, not part of the labeled example library)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from s2f.mesh import to_obj  # noqa: E402
from s2f.shapes import build  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "samples"
for fam, seed in [("vase", 7), ("mug", 7), ("figurine", 7), ("wall_hook", 7), ("planter", 7), ("phone_stand", 7)]:
    mesh, _, _ = build(fam, seed)
    mesh.vertices = mesh.vertices * 80  # millimetres
    (OUT / f"{fam}.obj").write_text(to_obj(mesh, f"sample {fam} (procedural, units: mm, Y-up)"))
    print(fam, len(mesh.faces))
