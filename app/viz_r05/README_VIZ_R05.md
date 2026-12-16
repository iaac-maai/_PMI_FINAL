Visualization-only geometry for the R05 controlled synthetic fixtures (Claude 3 extraction, copied by Claude 11).
Scope: visualization_only_not_engineering. Not an engineering assessment, not a qualified geometric change, not display-authorized.
Source fixtures (read only, unchanged): baseline.ifc 07e2ee37…dca, revised.ifc 1afb5a4f…5ff. IfcColumn GlobalId 3nVKJIXkDN9Qt2gbxofvH2.
Revised differs from baseline by one vertex, x -0.2000005 vs -0.2000007 (about 2e-7 m, below the 1e-5 model tolerance): a numerically negligible change, not a visible design change.
Served by nothing yet: the static root serves frontend\ only. Placement under frontend\ needs Claude 9 and a new frontend manifest.

## Reproducibility record (lead decision, 2026-12-13)
- Extraction procedure: ifcopenshell.geom (world coordinates) plus a direct STEP text parse, cross-checked (see extraction_summary.json and the feasibility note). Extractor string in each JSON: ifcopenshell.geom 0.9.0.post1.
- Python: 3.14.7, run with -I -B in the project .venv as reported by Claude 3. The recorded R05 runtime was NOT used. This does not establish equivalence to the qualified R05 computational runtime.
- Output identities (sha256 of the copies in this folder):
  - baseline_geometry.json 7f079e6c756df4ae0053eeea6f4761931f2535351a2b2c450491ec87ffe9e3cb
  - revised_geometry.json 1bbbaecf0ac15d2cdf9b18152ff52527570ae27ffd1135690a648e818c6beac1
  - extraction_summary.json b76f6124905be83befbe49df460a0724f6da9a77c9369435f175f73c0898e6eb
- Source fixture identities (unchanged; verified by Claude 11 against the pins): baseline 07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca; revised 1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7.
- Displacement: one vertex, x -0.2000005 to -0.2000007, about 2e-7 m (approximately 0.0000002 m). Not visually perceptible at ordinary scale. Do not exaggerate, and do not assign an engineering change classification from these meshes.
- Display: conditionally approved by the lead, subject to the applicable display requirements (A3 binding, A5 and the parent-link test). Until then, not displayed.
- Scope: visualization-only. Not an engineering assessment and not equivalent to the qualified R05 computation.
