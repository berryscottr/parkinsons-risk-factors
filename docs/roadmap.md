# Roadmap

## Phase 1: national layers (in progress)
- [x] TRI facilities reporting TCE/PCE air releases (2014 onward)
- [x] Superfund NPL sites with TCE/PCE as a contaminant of concern
- [x] Static map (MapLibre + OpenFreeMap), strict CSP
- [ ] Modelled outdoor air: EPA AirToxScreen TCE/PCE by census tract
- [ ] Drinking water: SDWIS TCE/PCE violations (federal limit 5 ppb for each)
- [x] Address lookup: Photon geocoder (CORS-friendly; the Census geocoder blocks browser calls) plus "use my location"; nothing stored, nothing in the URL
- [x] Plain-language page: "Start here" for worried visitors, Learn more sections, researcher notes
- [x] Phone and desktop layouts
- [x] Host on GitHub Pages: https://berryscottr.github.io/solvent-map/
- [ ] Monthly GitHub Actions cron: fetch, rebuild, open a PR with the refreshed layers

## Phase 2: pilot states
- California: drinking water lab results since 1978 (State Water Board EDT library), GeoTracker groundwater results, DTSC EnviroStor
- New Jersey: Known Contaminated Sites List, Currently Known Extent groundwater polygons, Immediate Environmental Concern (vapor intrusion) layer
- North Carolina: Dry-Cleaning Solvent Cleanup Act sites, including historical dry cleaner locations

## Phase 3: data science
- Merge duplicate sites across federal and state lists
- Per-address summary that keeps pathways separate (water, air, ground/vapor); no single made-up risk score
- Model likely former dry cleaners that no list records, trained on NC and Indiana historical locations
- Validate against measured indoor air and groundwater results where states publish them

## Phase 4: world (stretch)
- Facility releases from other countries' pollutant registers: EU (E-PRTR / Industrial Emissions Portal), Canada NPRI, then Australia NPI, Japan PRTR
- Contaminated-site locations are not open at this scale outside the US, so the world map would cover air releases only
