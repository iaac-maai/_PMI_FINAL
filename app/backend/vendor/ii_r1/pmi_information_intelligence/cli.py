"""CLI: python -m pmi_information_intelligence.cli INPUT.json [-o OUTPUT.json] [--rules RULES.json]
         python -m pmi_information_intelligence.cli --from-changes data/changes.json --print-elements
Exit codes: 0 ok, 2 invalid input, 3 unreadable file/rules."""
from __future__ import annotations

import argparse
import json
import sys

from .contracts import InputValidationError
from .element_mapping import evidence_reference_from_changes, from_changes_json
from .engine import assess
from .rules import load_rules
from .validation import validate_output


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="pmi_information_intelligence")
    p.add_argument("input", nargs="?")
    p.add_argument("-o", "--output")
    p.add_argument("--rules")
    p.add_argument("--from-changes", help="print `changed_elements` converted from an existing data/changes.json")
    p.add_argument("--changes", help="existing comparison output (changes.json) to enrich; use with --registers")
    p.add_argument("--registers", help="JSON with project_context, model_revision, activity_register, construction_progress, "
                                       "riba_configuration, milestone_register, stakeholder_register, construction_requirements (manual)")
    a = p.parse_args(argv)
    try:
        if a.from_changes:
            doc = json.load(open(a.from_changes, encoding="utf-8"))
            print(json.dumps(from_changes_json(doc), indent=2))
            return 0
        if a.changes:
            if not a.registers:
                p.error("--changes requires --registers")
            ch = json.load(open(a.changes, encoding="utf-8"))
            doc = {"schema_version": "pmi.information_intelligence.input/1.0.0", **json.load(open(a.registers, encoding="utf-8"))}
            doc["changed_elements"] = from_changes_json(ch)
            doc["evidence_references"] = list(doc.get("evidence_references", [])) + [evidence_reference_from_changes(ch, a.changes.replace("\\", "/"))]
        elif not a.input:
            p.error("input file required (or --changes with --registers)")
        else:
            doc = json.load(open(a.input, encoding="utf-8"))
        result = assess(doc, load_rules(a.rules) if a.rules else None)
    except InputValidationError as e:
        print("INVALID INPUT:", *e.errors, sep="\n  - ", file=sys.stderr)
        return 2
    except (OSError, json.JSONDecodeError, ValueError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 3
    problems = validate_output(result)
    if problems:
        print("INTERNAL ERROR: output failed its own schema:", *problems, sep="\n  - ", file=sys.stderr)
        return 4
    text = json.dumps(result, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
    if a.output:
        open(a.output, "w", encoding="utf-8", newline="\n").write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
