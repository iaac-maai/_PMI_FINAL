# Visualization geometry extraction: feasibility and provenance (Claude 3), 2026-12-13

Scope: visualization only. Not an engineering assessment. The held R05 engine was not run. Not display clearance.

## Inputs (read only; sha256 re-checked after extraction, unchanged)
- baseline.ifc: 07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca, 1689 bytes
- revised.ifc: 1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7, 1689 bytes
- Both: IfcProject 0STO4akPrJMfr9CvOv6O2I; one IfcColumn, GlobalId 3nVKJIXkDN9Qt2gbxofvH2; IfcTriangulatedFaceSet, 8 vertices, 12 triangles.

## Method
- Runtime: PMI project .venv, Python 3.14.7, ifcopenshell 0.9.0.post1, run with -I -B. The R05 recorded venv and its bundled DLL were not loaded.
- Geometry: ifcopenshell.geom in world coordinates. Cross-check: direct parse of the STEP text. Vertices and face counts agree for both files.
- Deviation from the request: the originals were read, not a copy. No writes to them. A copy-based re-run is available if the reviewer requires it.

## Outputs (visualization only)
- baseline_geometry.json and revised_geometry.json, each carrying the source GlobalId, hash and extractor.
- extraction_summary.json.

## Finding for the demonstration
The revised geometry differs from the baseline in one vertex only: x = -0.2000007 instead of -0.2000005, a shift of about 0.0000002 m. This is below the 1e-5 model tolerance. Any side-by-side view must label it as a numerically negligible change, not a visible design change.

## Open items
- Output location: outputs are in this review folder. Claude 11 asked for the successor. Moving them is a lead or Claude 11 decision.
- Runtime choice: the project .venv was used. If the lead requires the recorded R05 venv for any R05 artifact, this extraction must be re-run there.
- Display: none. Display still requires the lead's decision and the display-check binding.
