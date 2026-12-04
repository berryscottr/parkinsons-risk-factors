# Solvent Map

**Live: https://berryscottr.github.io/solvent-map/**

A free public map of where trichloroethylene (TCE) and tetrachloroethylene (PCE) are found in the United States, built from EPA and state records.

TCE and PCE are degreasing and dry-cleaning solvents. They get into people through drinking water, outdoor air, and vapor that rises from contaminated groundwater into buildings. Research links TCE exposure to a higher risk of Parkinson's disease:

- Veterans stationed at Camp Lejeune, where TCE and PCE contaminated the water, had a 70% higher risk of Parkinson's than veterans stationed at Camp Pendleton ([Goldman et al., JAMA Neurology, 2023](https://pubmed.ncbi.nlm.nih.gov/37184848/)).
- Among Medicare beneficiaries, those in areas with the highest modelled outdoor TCE had about 10% higher Parkinson's risk than those in the lowest, rising with exposure ([Krzyzanowski et al., Neurology, 2025](https://pubmed.ncbi.nlm.nih.gov/41032742/)).

Both studies show associations, not proof of cause. The evidence for PCE is thinner. The map shows where these chemicals are documented. It does not estimate anyone's exposure or risk.

## What's here now

Search any US address to see:

| What | Source | Limits |
|---|---|---|
| Your area's modelled outdoor TCE and PCE, compared with the rest of the country | EPA AirToxScreen 2020, census blocks averaged to tracts by population | Computer estimates, not measurements |
| Public water systems in your county that went over the federal TCE or PCE limit | EPA SDWIS (ECHO SDWA download), violation codes 01 and 02 | Matched by county served, not by address; levels under the limit and private wells aren't included |
| Facilities reporting TCE/PCE air releases | [EPA Toxics Release Inventory](https://www.epa.gov/toxics-release-inventory-tri-program), 2014 onward | Only facilities above federal reporting thresholds; most dry cleaners don't report |
| Superfund sites with TCE/PCE as a contaminant of concern | EPA SEMS "Contaminant of Concern Data for Decision Documents by Media" | National Priorities List sites only, one point per site |
| State records that name TCE or PCE (AZ, CA, GA, MO, NJ, NM, NY, TN) | AZ DEQ Voluntary Remediation; CA State Water Board GeoTracker; GA EPD Hazardous Site Inventory (site summary PDFs); MO DNR Hazardous Waste Program cleanup sites; NJ DEP Immediate Environmental Concern cases and Classification Exception Areas (groundwater polygons); NYSDEC Environmental Remediation Sites; NMED Superfund Oversight and Voluntary Remediation; TN Department of Health site investigations | Eight states so far ([survey](docs/state-data-survey.md)); staff names, owners and contacts are dropped |
| Likely sites: dry cleaners with confirmed solvent contamination (NC, FL, WI, AZ) and sites listing a chlorinated chemical group (MI, VT, IN) | NC DEQ, FL DEP and WI DNR dry-cleaner programs; AZ DEQ Voluntary Remediation dry cleaners; Michigan EGLE Part 201; Vermont ANR hazardous sites; Indiana IDEM restricted sites | The record doesn't name TCE or PCE, so the map shows these as "likely," never "confirmed" |

Next: a monthly refresh workflow, then more states. See [docs/roadmap.md](docs/roadmap.md).

## Run it

Raw downloads are large (about 60 MB per TRI year and 560 MB for the drinking water file) and stay outside the repo. `fetch` skips files it already has.

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"
.venv\Scripts\solventmap fetch --data C:\solvent-data --years 2014-2024
.venv\Scripts\solventmap build --data C:\solvent-data --out site\data
.venv\Scripts\python -m pytest
```

Then serve `site/` with any static server, for example `python -m http.server -d site 8000`. JavaScript tests: `node --test tests/nearby.test.js`.

## Workflow

Feature branch, then a PR into `main`. CI (ruff, pytest, JS checks and tests) must pass before merge. Every merge to `main` deploys `site/` to GitHub Pages.

## Method notes

- Chemicals are matched by CAS number where the source has one (TCE 79-01-6, PCE 127-18-4), otherwise by name. Look-alikes such as 1,1,1-trichloroethane and breakdown products such as cis-1,2-dichloroethene are deliberately excluded.
- TRI air releases are stack plus fugitive emissions, in pounds. Dot size on the map scales with the square root of total pounds.
- Air percentiles are population-weighted: the share of US residents in tracts with a lower estimate. A searched point uses the nearest tract interior point (Census 2020 Gazetteer), and that tract's county for the water lookup.
- Water counts only health-based limit violations, deduplicated per system (violation IDs repeat across systems). Operator names and contact details in the source are never written out.
- Superfund sites get a ring when soil gas, indoor air, buildings or landfill gas are among the affected media, a sign of possible vapor intrusion.

## License

Code: MIT. Data comes from US government sources and is in the public domain. Basemap © OpenFreeMap, OpenMapTiles, OpenStreetMap contributors.
