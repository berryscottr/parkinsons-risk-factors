# Parkinson's Risk Factor Map

Public repo (github.com/berryscottr/parkinsons-risk-factors, renamed from solvent-map on 2026-12-04; the Python package is still `solventmap`). A free map of documented TCE and PCE sources in the US (EPA and state data), framed around Parkinson's disease. Purpose: help people find out whether they live, or lived, near these solvents and what to do about it.

## Layout
- `src/solventmap/`: Python pipeline. `chemicals.py` (name/CAS matching), `tri.py`, `superfund.py`, `air.py`, `water.py`, `states.py` (state cleanup records, one reader per state), `arcgis.py` (paged ArcGIS REST downloads), `geo.py` (GeoJSON), `cli.py` (`solventmap fetch|build`).
- `tests/`: pytest with small synthetic fixtures. Never commit real downloads.
- `site/`: static map (MapLibre vendored in `site/vendor`, OpenFreeMap basemap). `site/data/` holds the built GeoJSON layers, which are committed so the site can be served statically.
- `scripts/calibrate.js`: scores every census tract with `concernPoints()` from `site/nearby.js` and writes `site/data/concern.json` (run by `solventmap build`; needs Node).
- `scripts/lisa.js`: LISA (local Moran's I) clusters and outliers over the tract scores, run by calibrate.js into `site/data/lisa.json`.
- `docs/roadmap.md`: phases and next steps.

## Rules
- Raw data lives in `C:\solvent-data`, never in the repo.
- Every behavior change gets a test; run `.venv\Scripts\python -m pytest` before calling it done.
- Time: every record carries `start`/`end` years where its source has them (TRI per-year pounds in `years`/`air`). Sizing and status for a year live in `site/nearby.js` (`statusIn`, `markFor`); never invent a start year for undated records.
- Concern level: a summary of records ranked against where Americans live, never a chance of Parkinson's. Most places should be no or low; levels above mild need local evidence. Change weights only with a reason, and rerun calibrate.js.
- Color: confirmed is a filled orange dot, likely an orange ring; concern levels use one orange scale with the word shown. Don't add meaning that depends on telling hues apart. Zoomed out, dots blend into a heatmap weighted by `heatWeight()` in `site/nearby.js`; a theme switch (Auto/Light/Dark, `site/theme.js` + `resolveTheme()`) sets page and map together. Colors live as CSS variables per theme in `style.css` (concern ramp: `--level-*` with `--on-level-*` text); app.js reads them fresh, never caches. The basemap is positron recolored by `BASEMAP`/`basemapPaint()` in `site/nearby.js` (a test checks every colored positron layer has a role); keep it low-chroma, no orange, parks barely green. Validate any new ramp with the dataviz validator (`--ordinal`) in both modes.
- Wording: associations, not causation. Never say an address causes Parkinson's or estimate personal risk. Proximity is not exposure.
- Popups and any data-driven text use `textContent`, never `innerHTML`. Keep the CSP in `site/index.html` strict; add a host only when a feature needs it.
- Writing: short and plain for older readers. Cards say one or two short lines; longer explanation goes under `more()` (Details) or in Learn more. Font sizes in rem, never px. Sharing includes the town and state only, never the street address.
- No personal details about the author or family in this repo.
- Feature branch + PR into `main`; ask before pushing.
