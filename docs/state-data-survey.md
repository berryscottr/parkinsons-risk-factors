# State cleanup data: what each state publishes

Surveyed 2026-12-04. No national database lists state cleanup sites with the chemicals found at each one, so every
state needs its own adapter. Each source below was checked for: a bulk download or queryable service,
coordinates, and whether it names TCE or PCE. Counts come from querying the live services on that date.

The deciding question is whether a record says TCE or PCE. A site list without contaminants can't go on this map,
because we can't say the solvents are there.

How states were found: the state environmental agency's own open data and GIS pages, then a search of every public
ArcGIS Online item for each remaining state (8,715 items) for layers with a contaminant or chemical field that names
TCE or PCE. A state that publishes only on its own website, outside ArcGIS, could still have been missed.

## Confirmed: names TCE or PCE, with coordinates and a bulk download

| State | Source | Sites on the map |
|---|---|---|
| New Jersey | DEP Immediate Environmental Concern cases; Classification Exception Area polygons | 151 + 1,388 areas |
| New Mexico | NMED Superfund Oversight (`CONTAMINANTS_OF_CONCERN`) and Voluntary Remediation (`CONTAMINATION_TYPE`) layers | 52 |
| Georgia | EPD Hazardous Site Inventory layer (`2025_HSI`, a new layer each July) plus each site's summary PDF, which lists regulated substances | 265 of 453 |
| Arizona | ADEQ Voluntary Remediation Program layer (`COCS`) | 34 |
| Missouri | DNR Site Inventory, Hazardous Waste Program cleanup sites (`CONTAMINS`, by medium) | 124 of 4,218 |
| Tennessee | Department of Health site-specific investigations (`Chemicals`), with links to its health reports | 46 of 132 |

## Likely: names TCE or PCE, but only as possible

The source itself hedges, so these count as likely (decided 2026-12-04).

| State | Source | Sites on the map |
|---|---|---|
| California | State Water Board GeoTracker sites; the field is *potential* contaminants of concern | 3,649 |
| New York | DEC Environmental Remediation Sites, data.ny.gov `c6ci-rzpg`; the dataset describes its contaminants as wastes "known or thought to be disposed" | 1,392 (of 6,089) |

## Likely: dry-cleaner cleanup programs (contamination confirmed; the solvent is usually PCE)

| State | Source | Sites on the map |
|---|---|---|
| North Carolina | DEQ Dry-Cleaning Solvent Cleanup Act sites | 548 |
| Florida | DEP Drycleaning Solvent Program Cleanup Sites | 1,289 |
| Wisconsin | DNR Dry Cleaner Environmental Response Fund (state-funded dry-cleaning solvent cleanups) | 228 |
| Arizona | Voluntary Remediation dry cleaners whose record doesn't name the chemical | 8 |
| Texas, South Carolina | State dry-cleaner programs | PDF lists only; not yet parsed |

## Likely: names a chemical group, not TCE or PCE

Shown as "likely" with the wording "a chemical group that includes TCE and PCE. The record doesn't say which ones."
Never counted as confirmed.

| State | Source | Sites on the map |
|---|---|---|
| Michigan | EGLE Part 201 sites ("Chlorinated Volatile and Semi Volatile Organic Compounds") | 4,082 of 19,065 |
| Vermont | ANR Hazardous Waste Sites ("Chlorinated Solvents") | 235 of 5,229 |
| Indiana | IDEM Restricted Sites, recorded land-use limits ("Chlorinated Compounds"; one point per site at the center of the restricted area) | 155 of 6,854 polygons |

## Has the data, but not in a form we can use yet

| State | What exists | What's needed |
|---|---|---|
| Massachusetts | Release data with a chemicals table per release | mass.gov blocks automated downloads; manual download or a data request |
| Washington | Ecology lists contaminants per cleanup site (Cleanup and Tank Search); its official GIS layer has none | An export from Ecology. A consultant's 2021 copy with contaminants exists on ArcGIS Online, but it is third-party and out of date |
| Wyoming | A 2021 copy of the DEQ Voluntary Remediation Program list with contaminants, republished by a nonprofit | An official, current source from WDEQ |
| Hawaii | A geocoded copy of the Department of Health HEER site list with contaminants, posted by an individual account | An official, current source from HEER |
| Oregon | ECSI retired in 2024; data moved to Your DEQ Online. DEQ's brownfield layer names TCE/PCE at 4 of 139 sites | A bulk export from Your DEQ Online |

## Site lists without contaminants

Coordinates and downloads exist, but nothing says which chemicals. Pennsylvania (Land Recycling, 23,694 locations),
Illinois (Site Remediation Program, 6,618), Connecticut (data.ct.gov `xcxg-6jqp`), Colorado, Ohio, Texas (Voluntary
Cleanup), Oklahoma, Nevada (NDEP corrective actions name 1,1,1-trichloroethane but not TCE or PCE) and Kentucky
(brownfield inventory, one site). Minnesota's remediation and groundwater atlas services timed out; fields unverified.

## Nothing usable found

No state-published layer that names TCE or PCE turned up for Alabama, Alaska (only an EPA layer of Native land-claim
sites), Arkansas, Delaware, Idaho, Iowa, Kansas (storage tanks only), Louisiana, Maine, Maryland, Mississippi, Montana,
Nebraska, New Hampshire, North Dakota, Rhode Island, South Dakota, Utah, Virginia, West Virginia, DC and the territories.
Federal records (EPA TRI and Superfund) still cover these states.

## Order of work

1. Done: CA, NJ, NC, NY, NM, FL, MI, VT, GA, AZ, MO, TN, WI, IN.
2. Ask Massachusetts and Washington for exports; look for official Wyoming, Hawaii and Oregon sources.
3. Parse the Texas and South Carolina dry-cleaner PDFs.
4. Re-run this survey once a year; Georgia's layer URL changes every July.
