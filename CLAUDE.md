# Solvent Map

Public repo. A free map of documented TCE and PCE sources in the US (EPA and state data). Purpose: help people find out whether they live near these solvents and what to do about it.

## Layout
- `src/solventmap/`: Python pipeline. `chemicals.py` (name/CAS matching), `tri.py`, `superfund.py`, `air.py`, `water.py`, `states.py` (state cleanup records, one reader per state), `arcgis.py` (paged ArcGIS REST downloads), `geo.py` (GeoJSON), `cli.py` (`solventmap fetch|build`).
- `tests/`: pytest with small synthetic fixtures. Never commit real downloads.
- `site/`: static map (MapLibre vendored in `site/vendor`, OpenFreeMap basemap). `site/data/` holds the built GeoJSON layers, which are committed so the site can be served statically.
- `docs/roadmap.md`: phases and next steps.

## Rules
- Raw data lives in `C:\solvent-data`, never in the repo.
- Every behavior change gets a test; run `.venv\Scripts\python -m pytest` before calling it done.
- Wording: associations, not causation. Never say an address causes Parkinson's or estimate personal risk. Proximity is not exposure.
- Popups and any data-driven text use `textContent`, never `innerHTML`. Keep the CSP in `site/index.html` strict; add a host only when a feature needs it.
- No personal details about the author or family in this repo.
- Feature branch + PR into `main`; ask before pushing.
