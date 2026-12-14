# Baltimore 311 Dashboard

An interactive look at more than 13 million Baltimore 311 requests from 2010 to today: what people report, where, how
quickly the city closes it, and how neighborhoods compare. Census survey data (ACS) and the Social Vulnerability Index
(SVI) add context about who lives in each neighborhood.

**Live site: https://311-request-project-henna.vercel.app**

This is an independent project, not an official City of Baltimore product.

**Contents:** [What you can do](#what-you-can-do) · [Data sources](#data-sources) · [Methodology](#methodology) ·
[Limitations](#limitations) · [Project layout](#project-layout) · [Running it yourself](#running-it-yourself) ·
[Credits](#credits)

## What you can do

| Page | What it shows |
|---|---|
| Overview | Citywide totals, monthly trends and the most common request types |
| Neighborhoods | A map and rankings of all 279 neighborhoods, with a detailed page for each |
| Compare | Up to four neighborhoods side by side |
| Performance | How long requests take to close, by department and type |
| Relationships | Any two maps next to each other: 311 (each map with its own request type), demographics, ACS or SVI, plus a scatter plot of the two with a regression line and R² |
| Search | Individual requests by number, address, type, neighborhood, status or date |
| About the data | Definitions, known issues and credits, in plain language |

## Data sources

| Source | Used for | Level | Updated |
|---|---|---|---|
| [Open Baltimore](https://data.baltimorecity.gov) 311 Customer Service Requests, yearly files and live feed | Requests | Single request | Daily |
| City of Baltimore, Neighborhood Statistical Areas (NSAs) | Boundaries, population, race, age, housing | 279 neighborhoods | Fixed |
| U.S. Census Bureau, [American Community Survey](https://www.census.gov/programs-surveys/acs) 2020–2024 (5-year) | Income, poverty, SNAP, home value and age, internet, vehicles, English, education, health insurance | Block group | By hand, about yearly |
| U.S. Census Bureau, 2020 Census blocks | Where homes are, to fit census areas to neighborhoods | Block | Fixed |
| CDC/ATSDR, [Social Vulnerability Index](https://www.atsdr.cdc.gov/place-health/php/svi/index.html) 2022, ranked within Maryland | Overall score and four themes | Census tract | By hand |

## Methodology

```mermaid
flowchart LR
  A[Yearly 311 files] --> B[Clean] --> C[Fill in locations] --> D[Match to neighborhoods] --> E[(PostgreSQL)]
  L[Live 311 feed, daily] --> M[Same cleaning and matching rules] --> E
  F[ACS block groups] --> H[Estimate per neighborhood]
  G[SVI tracts] --> H
  K[2020 Census blocks] --> H
  H --> E
  E --> I[Summary tables] --> J[Dashboard]
  E -->|ACS, SVI, search| J
```

### 1. Clean the 311 records

- The yearly files come in three column layouts. All are mapped to one, with empty text treated as missing.
- Dates are stored in UTC and shown in Baltimore time.
- From about mid-August 2026, the source labels some times as UTC when they are really Eastern Standard Time. Records
  with activity since then get 5 hours added and are flagged. Where it can be checked, this is right about 90% of the time.
- Requests the city marked as deleted are left out of every figure.

### 2. Fill in missing locations

- Placeholder coordinates (whole degrees) are treated as missing.
- Addresses are put in a standard form, then matched to requests at the same address that do have coordinates.
- A match is used only if all known points for that address are within 200 m of their middle point.
- Requests that still have no location count in citywide totals, but not in any neighborhood.

### 3. Match requests to neighborhoods

Each request belongs to the neighborhood its map point falls in, not the neighborhood name typed into the record. Points
outside every neighborhood count only citywide.

### 4. Sort the request types

More than 400 request types were reviewed by hand and saved in
[`reference/sr_type_categories.csv`](reference/sr_type_categories.csv):

- **Category:** complaint, service request, city-initiated, information or administrative. Most pages open on complaints.
- **Type group:** joins types the city renamed, so trends don't break.
- **Department:** the agency that handles most requests of that type, or "Multiple" if none handles at least 60%.

### 5. Calculate the 311 measures

| Measure | How it is calculated |
|---|---|
| Closed | Status starts with "Closed", including duplicates and transfers |
| Time to close | Created to closed. Leaves out duplicates, transfers and impossible dates |
| Requests per 1,000 residents | Requests ÷ population × 1,000, for neighborhoods with at least 500 residents |
| Share vs. city | A type's share of a neighborhood's requests ÷ its share citywide |
| Close time vs. city | Each type's median close time compared with the city's median for the same type, then combined |

**Close time vs. city** avoids calling a neighborhood slow just because it has more of the slow kinds of requests. It is a
weighted geometric mean, over request types, of:

```
(neighborhood median hours + 1) / (city median hours + 1)
```

Each type is weighted by its number of closed requests, up to 100, so one type logged in bulk can't decide the result. A
type needs at least 5 closed requests in the neighborhood to count.

### 6. Estimate ACS figures for neighborhoods

The Census Bureau doesn't publish the ACS for Baltimore's neighborhoods, so these are this project's own estimates:

1. Assign each 2020 Census block to the neighborhood it overlaps most.
2. Split each block group's counts between neighborhoods by where its occupied homes are. Year built uses all homes.
3. Add up the counts, then calculate percentages from the totals. Percentages are never averaged.
4. Estimate medians (income, home value) from the added-up brackets.
5. Estimate margins of error with the Census Bureau's approximation formulas.

A figure is marked uncertain if its margin of error is over 15 percentage points, or over 50% of the value for a median.
Neighborhoods with fewer than 100 households get no figures. Unemployment, rent burden and overcrowding were calculated
but aren't shown, because they were too unreliable at this level.

### 7. Estimate SVI scores for neighborhoods

Scores run from 0 (least vulnerable) to 1 (most vulnerable) compared with other Maryland census tracts. A neighborhood
gets the average of its tracts, weighted by how many of its occupied homes are in each. This covers the overall score and
all four themes: socioeconomic status, household characteristics, racial and ethnic minority status, and housing type and
transportation.

### 8. Keep it up to date

A [GitHub Actions job](.github/workflows/update-311.yml) downloads new and changed requests every day and re-checks the
whole current year on Sundays. It uses the same cleaning rules as the yearly files, saves each update completely or not at
all, then refreshes the summary tables.

## Limitations

- **Reporting is not need.** 311 shows where people report problems. Some communities call less even where problems are worse.
- **Similar maps don't prove a cause.** They show patterns worth looking into.
- **Most April–May 2025 requests are missing** from the city's data, so changes from 2025 to 2026 are overstated.
- **Some close times reflect record keeping.** Crews log some work in bulk and close it immediately.
- **Population is fixed.** Every year's rates use the same figures, which appear to be 2020 Census counts.
- **ACS estimates assume** that households are alike throughout a block group. The margins of error don't include the
  error this adds.
- **SVI averages are approximate.** Ranks don't average exactly, and neighborhoods inside the same tract get the same score.

The [About page](https://311-request-project-henna.vercel.app/about#issues) has the full list.

## Project layout

```
pipeline/      Python scripts that clean, match and load the data (each explains itself at the top)
reference/     Hand-reviewed request types and fixed neighborhood ids
notebooks/     Data checks for the first stages
neighborhood_gdb/  The city's neighborhood boundaries
dashboard/     The website (Next.js, MapLibre, ECharts)
.github/       The daily update job
data/          Raw and processed data (not in git)
```

## Running it yourself

You need Python 3.14, Node.js, and a PostgreSQL database that supports PostGIS. The commands are for Windows; on Mac or
Linux, use `.venv/bin/python`. The scripts and website are set up for Amazon RDS in `us-east-2` and check its certificate,
so another host or region needs a different certificate file in `dashboard/certs/`.

**Set up**

1. Run `python -m venv .venv`, then `.venv/Scripts/python -m pip install -r requirements.txt`.
2. Copy `.env.example` to `.env` and fill it in. The ACS step needs a free
   [Census API key](https://api.census.gov/data/key_signup.html).
3. Put the yearly 311 CSV files from Open Baltimore in `data/raw/`.
4. Download the 2022 SVI file (Maryland, census tracts, CSV) from
   [CDC/ATSDR](https://www.atsdr.cdc.gov/place-health/php/svi/svi-data-documentation-download.html) and save it as
   `data/raw/svi/2022/MARYLAND.csv`.

**Build the database.** Run these in order, each as `.venv/Scripts/python pipeline/<script>`:

| Step | Script | What it does |
|---|---|---|
| 1 | `convert_raw.py` | Converts the CSV files to Parquet |
| 2 | `standardize.py` | Cleans them into one table |
| 3 | `fill_locations.py` | Fills in missing locations |
| 4 | `split_located.py` | Separates requests with and without a location |
| 5 | `spatial_join.py` | Matches requests to neighborhoods |
| 6 | `db_setup.py` | Prepares the database and its logins |
| 7 | `load_db.py` | Loads the requests and neighborhoods |
| 8 | `db_setup.py` (again) | Gives the daily update access to the new tables |
| 9 | `dashboard_setup.py` | Builds the summary tables and search indexes |
| 10 | `download_acs.py` | Downloads the ACS and 2020 Census data |
| 11 | `acs_neighborhoods.py` | Estimates ACS figures per neighborhood |
| 12 | `load_acs.py` | Loads the ACS estimates |
| 13 | `load_svi.py` | Estimates SVI scores per neighborhood and loads them |

After reloading everything with `load_db.py --replace`, run `dashboard_setup.py --rebuild-history`.

**Start the website.** Copy `dashboard/.env.example` to `dashboard/.env.local`, fill in the read-only login, then:

```
cd dashboard
npm install
npm run dev
```

Open http://localhost:3000.

## Credits

- **311 requests and neighborhoods:** City of Baltimore, through Open Baltimore. Neighborhood boundaries are from the
  Department of Planning.
- **ACS and 2020 Census:** U.S. Census Bureau. This product uses the Census Bureau Data API but is not endorsed or
  certified by the Census Bureau.
- **SVI:** Centers for Disease Control and Prevention/ Agency for Toxic Substances and Disease Registry/ Geospatial
  Research, Analysis, and Services Program. CDC/ATSDR Social Vulnerability Index 2022 Database Maryland.
  https://www.atsdr.cdc.gov/place-health/php/svi/svi-data-documentation-download.html. Accessed on December 7, 2026.
  Available from the agency's website at no charge.
- **Background maps:** OpenFreeMap, OpenMapTiles and OpenStreetMap contributors.

This project is not endorsed by the City of Baltimore, CDC, ATSDR, HHS or the U.S. Government. Neighborhood ACS and SVI
figures are this project's own estimates.
