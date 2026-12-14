// About the data ("/about"): sources, update schedule, definitions, known data
// issues and how the numbers are built, written for a general audience.
// Live figures (totals, last update, request-type table) come from the database.
import Link from "next/link";
import { Suspense } from "react";
import TypeCatalog from "@/components/TypeCatalog";
import { getAboutStats, getTypeCatalog } from "@/lib/about-data";
import { CATEGORIES, type CategoryId } from "@/lib/categories";
import { CENSUS_NOTICE, NOT_ENDORSED } from "@/lib/credits";
import { fmtDate, fmtInt, fmtPct } from "@/lib/format";
import { MIN_POPULATION } from "@/lib/neighborhood-data";

const REPO = "https://github.com/sldude/311-request-project";
const OPEN_BALTIMORE = "https://data.baltimorecity.gov";
const LIVE_FEED =
  "https://services1.arcgis.com/UWYHeuuJISiGmgXx/arcgis/rest/services/311_Customer_Service_Requests_current/FeatureServer/0";

const SVI_DOWNLOAD = "https://www.atsdr.cdc.gov/place-health/php/svi/svi-data-documentation-download.html";

const SECTIONS = [
  ["what", "What this is"],
  ["types", "Find a request type"],
  ["sources", "Where the data comes from"],
  ["updates", "How it stays up to date"],
  ["definitions", "What the numbers mean"],
  ["issues", "Known data issues"],
  ["how", "How the numbers are built"],
  ["sharing", "Using and sharing"],
  ["credits", "Credits and terms"],
] as const;

const CATEGORY_ABOUT: Record<Exclude<CategoryId, "all">, string> = {
  complaint: "Problems reported by the public. The default view on most pages.",
  service: "Asking for a service, such as a bulk trash pickup.",
  city_initiated: "Work logged by city crews themselves.",
  info: "Questions answered by the 311 call center.",
  admin: "Billing, tickets, refunds and records requests.",
};
const CATEGORY_LIST = CATEGORIES.flatMap((c) => (c.id === "all" ? [] : [{ id: c.id, label: c.label, about: CATEGORY_ABOUT[c.id] }]));

export default function AboutPage() {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-8 px-6 py-6">
      <div>
        <h1 className="text-2xl font-semibold">About the data</h1>
        <p className="text-sm text-zinc-500">Where these numbers come from, what they mean, and where to be careful.</p>
      </div>
      <nav aria-label="On this page" className="rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mb-1 font-semibold">On this page</div>
        <ol className="grid list-decimal gap-x-8 gap-y-0.5 pl-5 sm:grid-cols-2">
          {SECTIONS.map(([id, title]) => (
            <li key={id}><a href={`#${id}`} className="text-blue-700 hover:underline dark:text-blue-400">{title}</a></li>
          ))}
        </ol>
      </nav>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <About />
      </Suspense>
    </main>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 space-y-3">
      <h2 className="border-b border-zinc-200 pb-1 text-xl font-semibold dark:border-zinc-800">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-zinc-800 dark:text-zinc-200">{children}</div>
    </section>
  );
}

/** A known issue: what happened, and what it means for the dashboard. */
function Issue({ title, children, effect }: { title: string; children: React.ReactNode; effect: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-1 text-sm">{children}</div>
      <div className="mt-2 text-sm text-zinc-600 dark:text-zinc-400"><b>On the dashboard:</b> {effect}</div>
    </div>
  );
}

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="text-blue-700 underline hover:no-underline dark:text-blue-400" target="_blank" rel="noreferrer">{children}</a>
);
const L = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="text-blue-700 underline hover:no-underline dark:text-blue-400">{children}</Link>
);

async function About() {
  const [s, types] = await Promise.all([getAboutStats(), getTypeCatalog()]);
  const located = s.total - s.noLocation;
  const outside = located - s.inNeighborhood;

  return (
    <>
      <Section id="what" title="What this is">
        <p>
          Baltimore&apos;s 311 line takes requests for city services and reports of problems: potholes, trash,
          rats, dirty alleys, high grass, street lights, water leaks and much more. Each request is logged with a
          type, an address, the date it came in and, when the work is done, the date it was closed.
        </p>
        <p>
          This dashboard turns those records, <b>{fmtInt(s.total)} requests</b> from {s.firstMonth.slice(0, 4)} through{" "}
          {fmtDate(s.asOf)}, into trends, maps and comparisons: how many requests come in, where, how quickly the
          city closes them, and how neighborhoods compare.
        </p>
        <p>
          To show who lives in the places behind the requests, it adds two national sources. The Census Bureau&apos;s{" "}
          <b>American Community Survey (ACS)</b> covers income, poverty, education, internet access and more. The{" "}
          <b>Social Vulnerability Index (SVI)</b> from CDC/ATSDR scores how hard a disaster or disease outbreak could hit a
          community. You can map them next to 311 requests on the <L href="/relationships">Relationships</L> page, compare up to four
          neighborhoods on <L href="/compare">Compare</L>, or see them on any neighborhood&apos;s own page.
        </p>
        <p>
          This is an independent project built on public data, not an official product of the City of Baltimore or any
          other agency.
        </p>
      </Section>

      <Section id="types" title="Find a request type">
        <p>
          All {types.length} request types, sorted into the same categories as the buttons at the top of the other
          pages. To find one, look up its category here, then pick that category on the page you&apos;re using. The
          categories were reviewed by hand; the department comes from the agency recorded in the data.
        </p>
        <TypeCatalog rows={types} categories={CATEGORY_LIST} />
      </Section>

      <Section id="sources" title="Where the data comes from">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <b>311 requests:</b> the yearly &ldquo;311 Customer Service Requests&rdquo; files published on{" "}
            <A href={OPEN_BALTIMORE}>Open Baltimore</A>, the city&apos;s open data portal, for 2010 onward, plus the
            city&apos;s <A href={LIVE_FEED}>live 311 data feed</A> for the current year.
          </li>
          <li>
            <b>Neighborhoods:</b> the city&apos;s 279 official neighborhood boundaries (&ldquo;Neighborhood Statistical
            Areas&rdquo;) and the population, race, housing, household and age figures that come with them. The source
            doesn&apos;t state a year, but the population figures match the 2020 Census in almost every neighborhood.
          </li>
          <li>
            <b>Income, poverty, education, internet and similar figures:</b> the Census Bureau&apos;s{" "}
            <A href="https://www.census.gov/programs-surveys/acs">American Community Survey</A> (ACS), 2020–2024 five-year
            estimates. They are shown on the <L href="/relationships">Relationships</L> and <L href="/compare">Compare</L> pages and on
            each neighborhood&apos;s page.
          </li>
          <li>
            <b>Social vulnerability:</b> the 2022 <A href="https://www.atsdr.cdc.gov/place-health/php/svi/index.html">Social
            Vulnerability Index</A> (SVI) from CDC/ATSDR, ranked within Maryland, shown in the same places.
          </li>
        </ul>
        <p>Requests are matched to a neighborhood by their map location, not by the neighborhood name typed into the record.</p>
      </Section>

      <Section id="updates" title="How it stays up to date">
        <p>
          Once a day, an automatic job downloads new and changed requests from the city&apos;s live feed and updates the
          database: new requests are added and existing ones get their latest status. Once a week (Sundays) it re-checks
          every request from the current year. The summary tables behind the charts are refreshed right after each update.
          The job runs on GitHub&apos;s scheduler, which can start it a few hours late. Census survey figures are not part
          of this job; they are updated by hand when a new five-year release comes out, about once a year.
        </p>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-950">
          <div><b>Newest request in the data:</b> {fmtDate(s.asOf)}</div>
          {s.lastRun && (
            <div>
              <b>Last update:</b> {fmtDate(s.lastRun.finished.slice(0, 10))} at {s.lastRun.finished.slice(11)} (Baltimore time)
              {" "}· {fmtInt(s.lastRun.inserted)} new requests, {fmtInt(s.lastRun.updated)} updated
              {s.lastRun.mode === "full" ? " · weekly full re-check" : ""}
            </div>
          )}
          <div className="mt-1 text-zinc-500">Pages may show figures up to about an hour old (they are cached to keep the site fast).</div>
        </div>
      </Section>

      <Section id="definitions" title="What the numbers mean">
        <dl className="space-y-3">
          {[
            ["Request", "One record in the city's 311 system. Requests the city marked as deleted are left out everywhere."],
            ["Category", "Every request type is sorted into one of five groups, so pages can focus on problems residents report: complaints (problems reported by the public, the default view), service requests (asking for a service, such as a bulk trash pickup), city-initiated (work logged by city crews themselves), information calls (questions answered by the 311 call center), and administrative (billing, tickets, refunds, records requests). The full list is under “Find a request type” near the top of this page."],
            ["Department", "The city agency that usually handles a request type, based on the agency recorded in the data. If no single agency handles at least 60% of a type, it is shown as “Multiple”."],
            ["Type groups", "The city renamed some request types over the years. Renamed versions of the same type are combined into one group, so trends don't break when a name changes."],
            ["Closed", "A request whose status starts with “Closed”. This includes requests closed as duplicates or transferred to another agency."],
            ["Time to close", "From when the request was created to when it was closed. Only closed requests count, and duplicates and transfers are left out, since those are closed almost instantly because another request covers the problem. Impossible dates (closed before created, or in the future) are ignored."],
            ["Time ranges", "Close times are grouped as: under 4 hours, 4–24 hours, 1–2 days, 2–7 days, 1–2 weeks, 2–4 weeks, 1–3 months, and over 3 months. Medians shown for departments on the Performance page are estimated from these ranges; medians for individual request types are exact."],
            ["Requests per 1,000 residents", `Requests in a neighborhood divided by its population, times 1,000. Neighborhoods with fewer than ${fmtInt(MIN_POPULATION)} residents aren't rated this way, because a handful of requests would swing the rate wildly.`],
            ["Close time vs. city", "For each request type, a neighborhood's typical (median) close time is compared with the citywide typical time for the same type, and the comparisons are combined. So a neighborhood isn't rated slow just because it has more of the slow kinds of requests. The typical neighborhood comes out somewhat slower than the city, because instant bulk closures (see below) pull the citywide medians down."],
            ["Median close time", "The middle close time: half of the closed requests took less time, half took longer. Unlike an average, it isn't pulled up by a few requests that stayed open for months. The Neighborhoods and Relationships maps offer it once a single request type is selected, because over all types it would mostly show which neighborhoods have more of the slow kinds of requests."],
            ["Share vs. city", "How common a request type is in a neighborhood compared with the city as a whole. 2× means it makes up twice as large a share of that neighborhood's requests as it does citywide."],
            ["Dates and times", "All dates, months, weekdays and hours use Baltimore local time. The current year is always incomplete, so pages that compare close times default to the last full year: requests that are slow to close are still open, which makes the current year look faster than it will end up."],
          ].map(([term, text]) => (
            <div key={term}>
              <dt className="font-semibold">{term}</dt>
              <dd className="text-sm text-zinc-700 dark:text-zinc-300">{text}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="issues" title="Known data issues">
        <p>
          The city&apos;s data is detailed but not perfect. These are the issues we know about and how the dashboard
          handles them.
        </p>
        <Issue title="Most April–May 2025 requests are missing"
          effect="Changes vs. last year are overstated (marked ⚠), and the gap is shaded on monthly charts.">
          The city&apos;s 2025 file has only {fmtInt(14866)} requests for April and {fmtInt(31665)} for May, against roughly
          80,000–95,000 in the months around them. The missing requests aren&apos;t in the live feed either.
        </Issue>
        <Issue title="Some 2026 times are off by 5 hours"
          effect="Times on requests updated since mid-August 2026 were corrected by adding 5 hours; a few may still be off by several hours. Close times are unaffected. Single-request pages show a note when this applies.">
          Since about mid-August 2026, the city&apos;s data labels some times as UTC when they are really Eastern Standard
          Time, so they appear 5 hours early. The records carry no marker, so the correction is applied to every request
          with activity since mid-August 2026; it is right for roughly 9 in 10 of them.
        </Issue>
        <Issue title={`${fmtInt(s.noLocation)} requests have no map location (${fmtPct(s.noLocation / s.total)})`}
          effect="They count in citywide totals but not on maps or in any neighborhood. The Search page still finds them.">
          Most are information calls and office work, which aren&apos;t tied to a place. Where a request had no map location
          but its address matched other requests at the same address, the location was filled in from those (tested on
          known locations: usually exact, and within about 45 meters 95% of the time). A small number of obviously fake
          coordinates (round whole numbers) were removed.
        </Issue>
        <Issue title={`About ${fmtInt(Math.round(outside / 1000) * 1000)} located requests fall outside every neighborhood`}
          effect="They count citywide but not toward any neighborhood.">
          Most have real Baltimore County addresses just outside the city line; others sit in the harbor or on the edge of
          the city.
        </Issue>
        <Issue title="Crews log some work in bulk and close it instantly"
          effect="Types like high grass and weeds or rat rubout can look extremely fast. Comparing like with like (one request type at a time) avoids being misled, and the neighborhood speed rating compares each type with itself.">
          Some request types are entered by city crews themselves, often many at once, and closed the moment they&apos;re
          logged. Those close times measure record keeping, not how long residents waited.
        </Issue>
        <Issue title="Renamed and reorganized request types"
          effect="Year-over-year changes for affected types are marked “new”, and renamed types are grouped.">
          Types are renamed, split and retired over time. For example, in 2025 the transportation department&apos;s
          parking complaints moved to an internal safety-officer log, so the complaint version appears to drop sharply.
        </Issue>
        <Issue title={`City Hall used as a placeholder address (${fmtInt(s.cityHall)} requests)`}
          effect="200 N Holliday St tops address lists; its requests are mostly not about City Hall.">
          Requests without a real address are often recorded at City Hall, 200 N Holliday St.
        </Issue>
        <Issue title="Old requests never marked closed"
          effect="The Performance page shows open requests by age so these stand out; many “open for years” requests were likely just never updated.">
          Tens of thousands of requests from past years still show as open. Some may be genuinely unresolved, but most
          were probably never updated in the city&apos;s system.
        </Issue>
        <Issue title="Population figures are from one point in time"
          effect="Requests per 1,000 residents use the same population for every year, so they can be off where a neighborhood has grown or shrunk.">
          The neighborhood population figures come with the city&apos;s neighborhood file and appear to be 2020 Census counts.
        </Issue>
        <Issue title="Income, poverty and similar figures are survey estimates"
          effect="Each figure has a margin of error (±). Those with a large one are striped on maps and marked “uncertain” in tables. Neighborhoods under 100 households have no figures.">
          The American Community Survey reaches only some households, and combines five years of answers. The Census Bureau
          publishes it for small areas (block groups), not for Baltimore&apos;s neighborhoods, so this site adds those areas
          up. Where one crosses a neighborhood line, it is split by where the homes are, which assumes households are
          similar throughout the area. Lower-income neighborhoods have large margins more often. Unemployment, rent burden
          and overcrowding are left out because they were too unreliable at this level.
        </Issue>
        <Issue title="Neighborhood vulnerability scores are approximate"
          effect="Small differences between neighboring areas mean little. The index is built from census survey data, so it will resemble the income and poverty maps.">
          The Social Vulnerability Index ranks census tracts, which are often larger than a neighborhood. Each neighborhood gets
          the average of its tracts, weighted by where its homes are, so neighborhoods in the same tract get the same score.
        </Issue>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <b>Reporting is not the same as need.</b> 311 counts show where people report problems. Some communities call
          311 less even where problems are worse, so request counts, and comparisons between neighborhoods, show patterns
          to look into, not causes.
        </p>
      </Section>

      <Section id="how" title="How the numbers are built">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li><b>Collect:</b> download the city&apos;s yearly files (2010–2026) and, daily, the live feed.</li>
          <li><b>Clean:</b> put all years into one consistent format: the same column names, dates converted to one time
            standard, statuses tidied, deleted requests flagged.</li>
          <li><b>Locate:</b> remove fake coordinates, fill in missing locations from matching addresses, and match every
            located request to the neighborhood it falls inside.</li>
          <li><b>Store:</b> load everything into a database ({fmtInt(located)} requests with a location, {fmtInt(s.noLocation)} without).</li>
          <li><b>Summarize:</b> pre-compute monthly counts, close times and other summaries, so pages load in about a second
            instead of scanning millions of rows each time. They are refreshed after every daily update.</li>
          <li><b>Show:</b> this website reads the summaries (and, for Search, individual requests) with a read-only account.</li>
        </ol>
        <p>The code for every step is public on <A href={REPO}>GitHub</A>.</p>
      </Section>

      <Section id="sharing" title="Using and sharing">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Every view has its own web address: the category, year, neighborhood, map choice or search you picked is in
            the URL, so you can copy the link to share exactly what you see.</li>
          <li>The underlying 311 data is public; you can download the originals from{" "}
            <A href={OPEN_BALTIMORE}>Open Baltimore</A>.</li>
          <li>To look up a single request, use <L href="/search">Search</L> with its number (e.g. 26-01025521) or address.</li>
          <li>Spotted something that looks wrong? Open an issue on <A href={`${REPO}/issues`}>GitHub</A>.</li>
        </ul>
      </Section>

      <Section id="credits" title="Credits and terms">
        <p>{CENSUS_NOTICE} {NOT_ENDORSED}</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <b>City of Baltimore:</b> 311 requests from <A href={OPEN_BALTIMORE}>Open Baltimore</A>; neighborhood boundaries
            from the Department of Planning. The city provides its data for information only and does not guarantee that it
            is complete or accurate.
          </li>
          <li>
            <b>U.S. Census Bureau:</b> American Community Survey, 2020–2024 five-year estimates by block group, and 2020
            Census housing counts and block boundaries. The originals are free at <A href="https://data.census.gov">data.census.gov</A>.
          </li>
          <li>
            <b>CDC/ATSDR:</b> Social Vulnerability Index scores by census tract, available{" "}
            <A href={SVI_DOWNLOAD}>on the agency&apos;s website</A> at no charge. Citation: Centers for Disease Control and
            Prevention/ Agency for Toxic Substances and Disease Registry/ Geospatial Research, Analysis, and Services Program.
            CDC/ATSDR Social Vulnerability Index 2022 Database Maryland. {SVI_DOWNLOAD.replace("https://www.", "")}. Accessed
            on December 7, 2026.
          </li>
          <li>
            <b>Background maps:</b> <A href="https://openfreemap.org">OpenFreeMap</A>,{" "}
            <A href="https://www.openmaptiles.org">OpenMapTiles</A> and{" "}
            <A href="https://www.openstreetmap.org/copyright">OpenStreetMap</A> contributors.
          </li>
        </ul>
        <p>
          The Census Bureau and CDC/ATSDR do not publish these figures for Baltimore&apos;s neighborhoods. The neighborhood
          versions here are this project&apos;s own estimates, calculated from their published areas, so any errors in them
          are ours. <a href="#issues" className="text-blue-700 underline hover:no-underline dark:text-blue-400">Known data
          issues</a> explains how far to trust them.
        </p>
      </Section>
    </>
  );
}
