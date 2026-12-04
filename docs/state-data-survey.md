# State cleanup data: what each state publishes

Surveyed 2026-12-04. No national database lists state cleanup sites with the chemicals found at each one, so every
state needs its own adapter. Each source below was checked for: a bulk download or queryable service,
coordinates, and whether it names TCE or PCE. Counts come from querying the live services on that date.

The deciding question is whether a record says TCE or PCE. A site list without contaminants can't go on this map,
because we can't say the solvents are there.

## Tier 1: names TCE or PCE, with coordinates and a bulk download

| State | Source | Sites | Status |
|---|---|---|---|
| California | State Water Board GeoTracker sites (data.ca.gov) | 3,649 | Live |
| New Jersey | DEP Immediate Environmental Concern cases; Classification Exception Area polygons | 151 + 1,388 areas | Live |
| New York | DEC Environmental Remediation Sites, data.ny.gov `c6ci-rzpg` (`contaminants` column, one row per contaminant; lat/lon) | 1,398 name TCE or PCE (of 6,089) | **Next** |
| New Mexico | NMED Superfund Oversight (`CONTAMINANTS_OF_CONCERN`) and Voluntary Remediation (`CONTAMINATION_TYPE`) layers | about 95 TCE/PCE/chlorinated-solvent matches | Small; add with NY |

## Tier 2: state dry-cleaner cleanup programs (contamination confirmed; the solvent is usually PCE)

These list sites where the state confirmed dry-cleaning solvent contamination, like North Carolina's list.

| State | Source | Sites | Status |
|---|---|---|---|
| North Carolina | DEQ Dry-Cleaning Solvent Cleanup Act sites | 548 | Live |
| Florida | DEP Drycleaning Solvent Program Cleanup Sites (ArcGIS, status open/closed/on hold) | 1,289 | **Next** |
| Wisconsin | DNR Dry Cleaner Environmental Response Fund layer | 228 | Check what the records cover |
| Texas, Tennessee, South Carolina | State dry-cleaner programs | ? | PDF lists only; would need parsing |

## Tier 3: names a chemical class ("chlorinated solvents"), not TCE or PCE

Usable only with honest wording ("chlorinated solvents, which include TCE and PCE"), probably as a separate,
lighter layer. Decide before building.

| State | Source | Sites |
|---|---|---|
| Michigan | EGLE Part 201 sites (`Contaminants`: "Chlorinated Volatile and Semi Volatile Organic Compounds") | 4,082 of 19,065 |
| Vermont | ANR Hazardous Waste Sites (`Contaminants`: "Chlorinated Solvents") | 236 of 5,229 |

## Tier 4: contaminants only in PDFs or per-site pages

Possible with parsing, case by case.

| State | Where |
|---|---|
| Georgia | Hazardous Site Inventory PDFs list regulated substances per site |
| Arizona | WQARF Registry annual report lists contaminants per site (mostly PCE/TCE) |
| Washington | Cleanup and Tank Search site pages list contaminant classes by medium; no bulk export found |
| Massachusetts | An older release download included a chemicals table per release; current files need a manual check |
| Oregon | ECSI retired in 2024; data moved to Your DEQ Online |

## Tier 5: site lists without contaminants

Coordinates and downloads exist, but nothing says which chemicals. Not usable unless a contaminant table turns up.
Pennsylvania (Land Recycling, 23,694 locations), Illinois (Site Remediation Program, 6,618), Connecticut
(data.ct.gov `xcxg-6jqp`), Colorado, Indiana, Ohio, Texas (Voluntary Cleanup), Oklahoma and Nevada (brownfields).
Minnesota's remediation and groundwater atlas services timed out; fields unverified.

## Not yet checked

Alabama, Alaska, Arkansas, Delaware, Hawaii, Idaho, Iowa, Kansas, Kentucky, Louisiana, Maine, Maryland, Mississippi,
Missouri, Montana, Nebraska, New Hampshire, North Dakota, Rhode Island, South Dakota, Utah, Virginia, West Virginia,
Wyoming, DC and the territories.

## Order of work

1. New York (largest single gain), New Mexico.
2. Florida dry cleaners (same shape as North Carolina).
3. Decide on tier 3 wording, then Michigan and Vermont.
4. Massachusetts chemicals table; Georgia and Arizona PDFs.
5. Finish the unchecked states.
6. In search, say when a state's records aren't included, so an empty result isn't read as "nothing here."
