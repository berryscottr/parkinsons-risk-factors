# Parkinson's Risk Factor Map

**Live: https://berryscottr.github.io/parkinsons-risk-factors/**

A free public map of two solvents linked to Parkinson's disease, trichloroethylene (TCE) and tetrachloroethylene (PCE), across the United States, built from EPA and state records. Search where you live now, or anywhere you've lived with the years you were there, to see which nearby places records connect to these solvents and when they were active.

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
| Facilities reporting TCE/PCE air releases | [EPA Toxics Release Inventory](https://www.epa.gov/toxics-release-inventory-tri-program), 1987 onward, pounds by year | Only facilities above federal reporting thresholds; most dry cleaners don't report |
| Superfund sites with TCE/PCE as a contaminant of concern | EPA SEMS "Contaminant of Concern Data for Decision Documents by Media" | National Priorities List sites only, one point per site |
| State records that name TCE or PCE (AZ, GA, MO, NJ, NM, NV, TN) | AZ DEQ Voluntary Remediation; GA EPD Hazardous Site Inventory (site summary PDFs); MO DNR Hazardous Waste Program cleanup sites; NJ DEP Immediate Environmental Concern cases and Classification Exception Areas (groundwater polygons); NMED Superfund Oversight and Voluntary Remediation; NV DEP corrective action descriptions; TN Department of Health site investigations | Staff names, owners and contacts are dropped ([survey](docs/state-data-survey.md)) |
| Likely sites: records that point to TCE or PCE without confirming it | CA GeoTracker (*potential* contaminants of concern); NYSDEC remediation sites (wastes "known or thought to be disposed"); NC DEQ, FL DEP and WI DNR dry-cleaner programs; AZ DEQ dry cleaners without a named chemical; dry cleaners picked out by name on state lists without chemicals (IL, CT, PA, NV, OH, KY, OK, SC); Michigan EGLE Part 201, Vermont ANR and Indiana IDEM sites listing a chlorinated chemical group | Shown as "likely," never "confirmed" |

### Over time

Every place carries the years its record covers: the years a factory reported to TRI (which began in 1987), when a Superfund site was proposed for and deleted from the National Priorities List (EPA's NPL status list), and when a state case opened and closed where the state records it (CA, AZ, NM, NV, NJ, WI, VT). A year slider redraws the map as of any year since 1970:

- Factories grow with the square root of air pounds reported so far, so a plant that ran for decades outweighs a one-year reporter.
- Cleanup cases grow with the years they've been open.
- Places that stopped reporting or closed by that year shrink and fade.
- Years outside a record's dates, or records without dates, show faded at a neutral size. Contamination usually predates the year it was found, so "not yet in the records" never means "not there."

Searches take optional years lived at an address. Results then list places active during those years first, with the pounds released or years open in that span, and flag water-system violations in those years. Nothing is scored or summed into a personal risk.

### The map

Zoomed out (below about zoom 7), places blend into one orange glow, weighted so active, confirmed and larger sources count most; between zoom 6.5 and 8.5 the glow fades as the individual dots fade in. The glow shows where records cluster, and states publish very different amounts, so a quiet state may just have fewer records online. A switch at the top (Auto, Light, Dark) sets the theme for the page and the map together; Auto follows the device, and a pick is remembered in that browser only (localStorage). Each theme has its own validated color steps: the concern ramp is one orange hue with monotone lightness and visible gaps between steps, running light to dark on the light theme and dark to bright on the dark one, with the level's word always shown; map popups, controls and attribution follow the theme too. The basemap is OpenFreeMap's positron layers recolored with our own palettes (`BASEMAP` in `site/nearby.js`): mid-tone neutral land, muted blue water and barely green parks by day, slate rather than black by night, kept low in chroma so the orange data carries the color.

### Written for everyone

The page keeps each piece short, with the longer explanation folded under **Details** on every result card (a **Show all details** button opens them all for that search) and the background in **Learn more**. As you type an address (3 letters or more), up to five US matches from Photon appear below the box; pick one with a tap or the arrow keys and Enter. Only real matches show: a house number must be on the street and in the town typed, and a town search lists towns, ZIP codes and streets rather than random houses. When a house number isn't in the map data, the street is offered instead, marked "Street only". Links into Learn more (**What to do**, **What these mean**) open the section they point to. Map filters are four on/off boxes, all on by default: Confirmed, Likely, Closed places and Clusters (clusters show from zoom 6). Past years sit behind an **I lived there in the past** switch. **Share these results** (a blue button with a share icon) opens the phone's share menu (or copies the text) with just the town and state, the concern level and score, and the link, never the street address; the page itself sends nothing. Text sizes are relative, so the browser's own text-size setting applies.

### Concern level

Each search opens with a concern level (no, low, mild, moderate, high, critical) and a 0-100 score. Points come from nearby places within 3 miles (weighted by confidence, status for the years asked about, source size, and distance: 1 / (1 + (miles / 0.4)²)), a mapped plume underfoot, the tract's 2020 outdoor-air percentile (nothing below the 75th, at most 1 point for TCE plus 0.5 for PCE), and county drinking-water violations (at most 1). The score is the population-weighted national percentile of that total: `scripts/calibrate.js` scores all 84,778 census tracts with the page's own `concernPoints()` and writes `site/data/concern.json`. Levels follow score bands (under 50 no, 80 low, 92 mild, 97 moderate, 99.5 high), but moderate needs at least 1 point, high needs 2 points with at least 1 from local sources (air and county water alone stop at moderate), and critical needs a direct pathway (a plume underfoot, or an active confirmed source within a quarter mile). Today about 54% of Americans live at "no," 26% "low," 12% "mild," 6% "moderate," 3% "high," and under 0.1% "critical" by tract. It is not a probability of Parkinson's.

### Clusters (LISA)

A map toggle and a line in each search card show whether an area's scores cluster. `scripts/lisa.js` runs Local Indicators of Spatial Association (local Moran's I; Anselin 1995) on every tract's log-scaled concern total: 8 nearest neighbors, row-standardized weights, 999 conditional permutations (seeded, so builds repeat), significant at p ≤ 0.01 and within a 5% Benjamini-Hochberg false discovery rate. A *cluster* tract scores above the mean among neighbors that do too; an *outlier* scores above the mean among neighbors below it. Results go to `site/data/lisa.json`. Today about 14% of Americans live in a cluster tract and about 100 tracts stand out. Clusters describe the area; they don't change the concern level, and they follow the records, so they form where states publish more.

Next: a monthly refresh workflow, then more states. See [docs/roadmap.md](docs/roadmap.md).

## Run it

Raw downloads are large (about 60 MB per TRI year and 560 MB for the drinking water file) and stay outside the repo. `fetch` skips files it already has.

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"
.venv\Scripts\solventmap fetch --data C:\solvent-data --years 1987-2024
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
