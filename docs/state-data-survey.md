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
| Tennessee | Department of Health site-specific investigations (`Chemicals`), linked to the program page (the layer's report links are dead) | 46 of 132 |
| Nevada | NDEP corrective action release events whose free-text `ContaminantDesc` names TCE or PCE | 27 of 3,955 |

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
| South Carolina | DES Drycleaning Facility Restoration Trust Fund priority list (PDF, April 2023), tiers I-III only (ranked for cleanup); addresses geocoded with the US Census Geocoder | 202 |
| Texas | TCEQ Dry Cleaner Remediation Program priority list (PDF) | Not yet: TCEQ's website was down (IT outage) on 2026-12-04 |

## Likely: dry cleaners on state lists that don't record chemicals

These lists name the business but not the chemicals. A dry cleaner on a state cleanup list points to PCE, so these
go on the map as likely. Matched by the state's own site type where it has one (Illinois), otherwise by name:
dry-cleaning words, excluding carpet, sewer, car-wash and similar "cleaners."

| State | Source | Sites on the map |
|---|---|---|
| Illinois | EPA Site Remediation Program (`SiteType` = Dry Cleaner, or a dry-cleaner name with no type) | 930 of 6,618 |
| Connecticut | DEEP list of contaminated or potentially contaminated sites (data.ct.gov `xcxg-6jqp`); fuel-tank, PCB and Property Transfer Form I/II cases skipped | 324 sites |
| Pennsylvania | DEP Land Recycling cleanup locations | 10 of 23,694 |
| Nevada | NDEP corrective action releases listed as "Solvents" at a dry cleaner | 22 |
| Oklahoma | DEQ brownfields typed "former dry cleaner" | 4 |
| Ohio | EPA Voluntary Action Program "no further action" sites, 2019 on (brownfield grant projects left out: most are Phase I assessments) | 5 |
| Kentucky | Brownfield inventory, former dry cleaners whose known contamination is dry-cleaning chemicals | 2 |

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

Coordinates and downloads exist, but nothing says which chemicals. Their dry cleaners are on the map (above); other
sites aren't. Colorado's public layers (brownfields, land-use controls) had no dry cleaners by name; Texas's
Voluntary Cleanup list is on TCEQ's site, which was down. Minnesota's remediation and
groundwater atlas services timed out; fields unverified.

## National EPA data checked (2026-12-04)

- Brownfields (ACRES, shown in Cleanups in My Community): contaminants are reported only as categories such as "VOCs,"
  which also covers gasoline chemicals. Not usable, even as likely.
- RCRA corrective action: no chemicals per site in the public data.

## Nothing usable found

No state-published layer that names TCE or PCE turned up for Alabama, Alaska (only an EPA layer of Native land-claim
sites), Arkansas, Delaware, Idaho, Iowa, Kansas (storage tanks only), Louisiana, Maine, Maryland, Mississippi, Montana,
Nebraska, New Hampshire, North Dakota, Rhode Island, South Dakota, Utah, Virginia, West Virginia, DC and the territories.
Federal records (EPA TRI and Superfund) still cover these states.

## Order of work

1. Done: CA, NJ, NC, NY, NM, FL, MI, VT, GA, AZ, MO, TN, WI, IN; dry cleaners in IL, CT, PA, NV, OH, KY, OK, SC; NV named records.
2. Ask Massachusetts and Washington for exports; look for official Wyoming, Hawaii and Oregon sources.
3. Texas dry-cleaner and Voluntary Cleanup lists once TCEQ's site is back.
4. Re-run this survey once a year; Georgia's layer URL changes every July.
