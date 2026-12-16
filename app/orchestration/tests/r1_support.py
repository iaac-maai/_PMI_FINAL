"""TEST SUPPORT ONLY (not production): verified access to the admitted R1 (PMI_II_R1_DIR) and a real-R1 run on synthetic IFC.
R1 source is not shipped; the directory must match tests/II_R1_IDENTITIES.sha256 (19 files) before import."""
import hashlib, os, sys
from pathlib import Path
HERE = os.path.dirname(os.path.abspath(__file__))


def verify(d):
    out = []
    for line in open(os.path.join(HERE, "II_R1_IDENTITIES.sha256"), encoding="utf-8"):
        want, rel = line.strip().split("  ", 1)
        p = os.path.join(d, *rel.split("/"))
        if not os.path.isfile(p):
            out.append((rel, "MISSING"))
        elif hashlib.sha256(open(p, "rb").read()).hexdigest() != want:
            out.append((rel, "HASH_MISMATCH"))
    return out


def load(d):
    bad = verify(d)
    if bad:
        raise RuntimeError(f"R1 identity mismatch: {bad[:5]} (count {len(bad)})")
    sys.path.insert(0, d)
    from pmi_information_intelligence import orchestrator
    return orchestrator


def assess_revision(d, *, project_label, baseline_ifc, revised_ifc, changes_path, store_dir, activity_record=None, explicit_map=None):
    o = load(d)
    ctx = o.RevisionContext(project_label=project_label, baseline_ifc=Path(baseline_ifc), revised_ifc=Path(revised_ifc), changes_path=Path(changes_path),
                            store_dir=Path(store_dir), activity_record=Path(activity_record) if activity_record else None,
                            explicit_map=Path(explicit_map) if explicit_map else None)
    return o.assess_active_revision(ctx, recompute=True)
