# Third-party notices — inventory pending

Potential components to reconcile against final dependency locks: Python, IfcOpenShell, Speckle SDK, OR-Tools, historical PyTorch and graph tooling. 

For each redistributed component record exact version, upstream URL, license identifier, copyright notice and required license text. For datasets record citation, version, rights, redistribution and AI-processing restrictions. 

ECC is an external reference, not an established PMI runtime dependency. Do not redistribute restricted factors, datasets, model weights or MALAGA files. No blanket project license is granted by this draft. Final notices and contributor clearance remain outstanding.

## Contributor-authorized visual assets

- **Contributor:** Ahmed Belahcen
- **Work:** PMI Intelligence Observatory visual assets
- **Authorization date:** 16 December 2026
- **Permitted scope:** six named visuals (poster, Submission Edition contact sheet, screenshots 1.0, 4.1, 6.0, 7.0), stored under `docs/images/observatory/`.
- **Excluded:** video, source code, complete Jury Edition, models, weights, datasets, predictions, Cambridge numerical results and other restricted artifacts.

## Redistributed or required components of the application (public edition)
Python (installed by the user from the lockfile, not redistributed here): licences read from each package's installed metadata; verify against upstream before redistribution.

| Component | Version | Licence (package metadata) | Upstream |
|---|---|---|---|
| three.js (redistributed, `app/frontend/vendor/three-0.170.0/`, licence file included) | r170 | MIT | https://threejs.org |
| IfcOpenShell | 0.9.0.post1 | LGPL-3.0-or-later | http://ifcopenshell.org |
| Shapely | 2.2.0 | BSD-3-Clause | https://github.com/shapely/shapely |
| NumPy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | https://numpy.org |
| attrs | 26.1.0 | MIT | https://www.attrs.org |
| isodate | 0.7.2 | BSD | https://github.com/gweis/isodate |
| jsonschema / jsonschema-specifications / referencing / rpds-py | 4.19.2 / 2025.9.1 / 0.37.0 / 2026.9.1 | MIT | python-jsonschema org |
| lark | 1.3.1 | MIT | https://github.com/lark-parser/lark |
| pyparsing | 3.3.3 | MIT | https://github.com/pyparsing/pyparsing |
| python-dateutil | 4.0.0 | BSD-3-Clause | https://github.com/dateutil/dateutil |
| typing_extensions | 4.16.0 | PSF-2.0 | https://github.com/python/typing_extensions |
| tzdata | 2026.6 | Apache-2.0 | https://github.com/python/tzdata |
| OR-Tools (scheduling environment) | 9.15.6755 | Apache-2.0 | https://developers.google.com/optimization |
| pandas (scheduling environment) | 3.1.2 | BSD-3-Clause | https://pandas.pydata.org |
| protobuf (scheduling environment) | 6.33.6 | BSD-3-Clause | https://github.com/protocolbuffers/protobuf |
| absl-py (scheduling environment) | 2.5.1 | Apache-2.0 | https://github.com/abseil/abseil-py |
| immutabledict (scheduling environment) | 4.3.1 | MIT | https://github.com/corenting/immutabledict |

Node.js is required but not redistributed (no npm packages). The scheduling engines are included (project-owned). Not included and not redistributed: BCCA and BEDEC/ITeC reference data, trained model parameters, the Cambridge dataset and results, MALAGA files. Cambridge-derived panels, if later published, carry: "Data: Brilakis, I., Fitzsimmons, J. and Lu, R. (2020), University of Cambridge, https://doi.org/10.17863/CAM.53890, CC BY 4.0. Results derived by the PMI team."
