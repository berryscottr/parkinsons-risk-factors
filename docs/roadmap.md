# Roadmap

## Phase 1: national layers (in progress)
- [x] TRI facilities reporting TCE/PCE air releases (1987 onward, pounds by year)
- [x] Superfund NPL sites with TCE/PCE as a contaminant of concern
- [x] Static map (MapLibre + OpenFreeMap), strict CSP
- [x] Modelled outdoor air: EPA AirToxScreen 2020 TCE/PCE, blocks rolled up to tracts, population-weighted national percentiles, served in 1-degree cells
- [x] Drinking water: SDWIS TCE/PCE limit violations (codes 01/02) by county served, community systems first
- [x] Address lookup: Photon geocoder (CORS-friendly; the Census geocoder blocks browser calls) plus "use my location"; nothing stored, nothing in the URL
- [x] Plain-language page: "Start here" for worried visitors, Learn more sections, researcher notes
- [x] Phone and desktop layouts
- [x] Host on GitHub Pages: https://berryscottr.github.io/parkinsons-risk-factors/ (was /solvent-map/ until 2026-12-04)
- [x] Renamed Parkinson's Risk Factor Map, with Parkinson's leading the page and TCE/PCE explained inside (2026-12-04)
- [x] Time: year slider back to 1970; dots sized by what each record shows over time (factory pounds so far, years a case has been open), closed places shrink; optional years lived at an address in search (2026-12-04)
- [x] Map look: dots blend into a weighted glow when zoomed out; page, basemap and glow follow system light/dark (2026-12-04)
- [x] LISA clusters and outliers (local Moran's I over tract concern scores) as a map toggle and in search cards (2026-12-04)
- [ ] Monthly GitHub Actions cron: fetch, rebuild, open a PR with the refreshed layers

## Later in phase 1
- [ ] Air layer on the map itself (tract shading via vector tiles), not just in search results
- [ ] Show the water system that serves an address, not just the county (needs service-area boundaries; some states publish them)

## Phase 2: pilot states
- [x] California: GeoTracker cleanup cases that list TCE or PCE (open and closed; soil vapor, indoor air and drinking water flags)
- [x] New Jersey: Immediate Environmental Concern cases naming TCE or PCE; Classification Exception Area groundwater polygons, with an "over a mapped plume" check in search
- [x] North Carolina: Dry-Cleaning Solvent Cleanup Act sites confirmed contaminated
- [ ] California: drinking water lab results since 1978 (State Water Board EDT library), DTSC EnviroStor
- [ ] New Jersey: Known Contaminated Sites List (needs a contaminant field to filter on)
- [x] New York, New Mexico, Florida dry cleaners; search notes when a state's records aren't included
- [x] Michigan and Vermont "chlorinated solvents" sites, shown as likely
- [x] Map key by evidence, not source: confirmed (records name TCE or PCE) vs likely (solvent contamination on record, chemical not named)
- [x] California (potential contaminants) and New York (wastes "known or thought" disposed) count as likely, and every state's sentence follows its source's own wording (2026-12-04)
- [x] Georgia (site summary PDFs), Arizona, Missouri, Tennessee health reviews; Wisconsin dry cleaners and Indiana "chlorinated compounds" as likely (2026-12-04)
- [x] Dry cleaners on state lists without chemicals (IL, CT, PA, NV, OH, KY, OK) and South Carolina's dry-cleaner fund, as likely; Nevada records whose description names TCE or PCE, as confirmed (2026-12-04)
- [ ] Texas dry-cleaner priority list and Voluntary Cleanup list (TCEQ site down on 2026-12-04)
- [ ] Massachusetts: its release data has a chemicals table, but mass.gov blocks automated downloads; needs a manual download or a data request
- [ ] Washington: Ecology lists contaminants per site but publishes no bulk file; ask Ecology for an export
- [ ] Re-check the states with no usable data each year (see the [state data survey](state-data-survey.md)); Georgia's layer URL changes every July
- [x] Dry cleaners with no known contamination (NJ and NC historical lists) stay off the map; they are training data for the phase 3 model (decided 2026-12-04)

## Concern level
- [x] Concern level and 0-100 score per search, calibrated on every US census tract by population (2026-12-04)
- [ ] Shade the map by tract concern level
- [ ] Re-check the weights as new studies come out (keep air modest unless studies show larger effects)

## Time, next
- [ ] Dates for the states that publish only open/closed (FL, NC, NY, MO, IL, CT and others): look for program entry and closure dates in their other services
- [ ] Several addresses with years in one search, for a life history in one list
- [ ] TRI before 1987 doesn't exist; older industrial history would need other sources (state air permits, city directories)

## Phase 3: data science
- Merge duplicate sites across federal and state lists
- Per-address summary that keeps pathways separate (water, air, ground/vapor); no single made-up risk score
- Model likely former dry cleaners that no list records, trained on NC and Indiana historical locations
- Validate against measured indoor air and groundwater results where states publish them

## Phase 4: world (stretch)
- Facility releases from other countries' pollutant registers: EU (E-PRTR / Industrial Emissions Portal), Canada NPRI, then Australia NPI, Japan PRTR
- Contaminated-site locations are not open at this scale outside the US, so the world map would cover air releases only
