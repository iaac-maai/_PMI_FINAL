# VISUALISATION ONLY. Single-revision architectural mesh runner (Claude 3, for Claude 11).
# Not an engineering result, not a comparison, not real-project eligible.
# Imports inspect_model, parse_model and serial from compare_ifc.py without modifying it.
#
# Usage (from the engine folder, or with --engine-dir):
#   python -I -B run_revision_mesh.py <file.ifc> [--engine-dir <folder containing compare_ifc.py>]
# Output: one JSON object on stdout, with the same mesh records that compare_ifc.py emits per side.

import argparse
import importlib.util
from hashlib import sha256
from pathlib import Path


def load_engine(engine_dir: Path):
    path = engine_dir / "compare_ifc.py"
    spec = importlib.util.spec_from_file_location("compare_ifc_engine", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def revision_mesh(engine, data: bytes, name: str) -> dict:
    model, entities, meta = engine.parse_model(data, name)
    objects = engine.inspect_model(model, entities, meta)
    meshes = {gid: record["mesh"] for gid, record in objects.items() if record["mesh"]}
    return {
        "scope": "visualisation_only",
        "real_project_eligible": False,
        "analysis_scope": "single-revision architectural mesh, IFC2X3 only",
        "name": name,
        "bytes": len(data),
        "sha256": sha256(data).hexdigest(),
        "schema": meta["schema"],
        "elements": meta.get("elements"),
        "geometry_failures": meta.get("geometry_failures"),
        "triangles": meta.get("triangles"),
        "meshes": meshes,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Single-revision mesh (visualisation only).")
    parser.add_argument("ifc", type=Path)
    parser.add_argument("--engine-dir", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    data = args.ifc.read_bytes()
    engine = load_engine(args.engine_dir)
    result = revision_mesh(engine, data, args.ifc.name)
    print(engine.serial(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
