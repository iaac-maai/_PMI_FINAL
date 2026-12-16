# VISUALISATION ONLY. Native single-file IFC4 mesh entry point (Claude 3, P0 correction, 2026-12-13).
# Not an engineering result, not a comparison, not real-project eligible. Candidate: not yet executed or verified.
#
# Purpose: give the individual-revision viewer the same record shape as the IFC2X3 runner
# (run_revision_mesh.py), for IFC4 stored revisions, by reusing the pinned native IFC4 worker's
# parser and the shared compare_ifc geometry (inspect_model / body_data). No new geometry engine.
#
# Reuse:
#   native_compare.py   parse_ifc4, inspect_ifc4, detect_schema  (IFC4 gate, identity validation)
#   compare_ifc.py      inspect_model (via `established`), serial  (triangulated world mesh per element)
#
# Pins (checked at start-up; the run refuses on any mismatch):
WORKER_SHA256 = "233ab0b2e3d17f1a883f7e3d09577adbdedf3b2297d50079b1cabc410f92a3dd"   # native_compare.py
ENGINE_SHA256 = "0af6331ec28868d6f06900add9997a1dd1085e563aa4b3596da646f34a57170f"   # compare_ifc.py
#
# Usage (eligible runtime only):
#   <python> -I -B run_native_single_mesh.py <file.ifc> --engine-dir <folder with native_compare.py and compare_ifc.py>
# Output: one JSON object on stdout, same keys as the IFC2X3 runner plus "worker_sha256" and "engine_sha256".
# Exit codes: 0 success; 2 input refused (JSON error on stdout); 3 pin mismatch or internal failure (JSON error on stdout).
#
# Refusals (no partial output): non-IFC4 schema, malformed STEP envelope, >12 MiB, >1200 IfcElement,
# parser ERROR diagnostics, duplicate STEP records, invalid IFC identity (per native validate_identity).

import argparse
import importlib.util
import sys
from hashlib import sha256
from pathlib import Path

MAX_FILE = 12 * 1024 * 1024


def _fail(code, message):
    print(f'{{"error": "{message}", "reason_code": "{code}"}}')
    return 2 if code == "INPUT_REFUSED" else 3


def _sha_file(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def load_worker(engine_dir: Path):
    worker_path = engine_dir / "native_compare.py"
    engine_path = engine_dir / "compare_ifc.py"
    if _sha_file(worker_path) != WORKER_SHA256:
        raise RuntimeError("native_compare.py hash does not match the pin")
    if _sha_file(engine_path) != ENGINE_SHA256:
        raise RuntimeError("compare_ifc.py hash does not match the pin")
    # native_compare.py inserts its own ROOT and dec03 folder into sys.path and imports compare_ifc
    # as `established`; importing it by path reuses exactly the pinned code.
    spec = importlib.util.spec_from_file_location("pmi_native_compare_pinned", worker_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def single_mesh(worker, data: bytes, name: str) -> dict:
    # Same gate as the pair worker: IFC4 only, plus identity and parser checks.
    parsed = worker.parse_ifc4(data, name)
    objects = worker.inspect_ifc4(parsed)          # per-GlobalId records, incl. "mesh" as compare_ifc builds it
    _model, entities, meta = parsed
    meshes = {gid: record["mesh"] for gid, record in objects.items() if record.get("mesh")}
    return {
        "scope": "visualisation_only",
        "real_project_eligible": False,
        "analysis_scope": "single-revision architectural mesh, IFC4 native worker",
        "name": name,
        "bytes": len(data),
        "sha256": sha256(data).hexdigest(),
        "schema": meta["schema"],
        "elements": len(entities),
        "geometry_failures": meta.get("geometry_failures"),
        "triangles": meta.get("triangles"),
        "meshes": meshes,
        "worker_sha256": WORKER_SHA256,
        "engine_sha256": ENGINE_SHA256,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Single-revision IFC4 mesh (visualisation only).")
    parser.add_argument("ifc", type=Path)
    parser.add_argument("--engine-dir", type=Path, required=True)
    args = parser.parse_args(argv)
    if not args.ifc.is_file() or args.ifc.stat().st_size > MAX_FILE:
        return _fail("INPUT_REFUSED", "Choose a readable IFC file up to 12 MiB.")
    try:
        worker = load_worker(args.engine_dir)
    except (OSError, RuntimeError) as exc:
        return _fail("PIN_MISMATCH", str(exc))
    data = args.ifc.read_bytes()
    try:
        result = single_mesh(worker, data, args.ifc.name)
    except worker.InputError as exc:
        return _fail("INPUT_REFUSED", str(exc).replace('"', "'"))
    except Exception as exc:  # internal failure: report, never partial output
        return _fail("INTERNAL", type(exc).__name__)
    print(worker.established.serial(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
