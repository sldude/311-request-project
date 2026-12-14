// Year filter: recent years as buttons, the rest (back to 2010) in an "Earlier years" menu.
import EarlierYears from "@/components/EarlierYears";
import { Pills } from "@/components/ui";

const BUTTONS = 6; // newest years shown as buttons
const POPULATION_YEAR = 2020; // the neighborhood population figures appear to be 2020 Census counts

type Props = {
  year: number;
  years: number[]; // every year with data, newest first
  currentYear: number; // the year still in progress
  link: (y: number) => string;
};

export default function YearPicker({ year, years, currentYear, link }: Props) {
  const earlier = years.slice(BUTTONS);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Pills label="Year" current={String(year)} link={(y) => link(Number(y))}
        options={years.slice(0, BUTTONS).map((y) => [String(y), y === currentYear ? `${y} so far` : String(y)] as const)} />
      {earlier.length > 0 && <EarlierYears current={year} options={earlier.map((y) => ({ year: y, href: link(y) }))} />}
    </div>
  );
}

/** Relationships and Compare mix 311 with other data, so they say what the year applies to. */
export const YEAR_311_LABEL = "311 request year";
export const YEAR_311_NOTE = "Population, census and vulnerability data don't change with this year.";

/** Caution for per-resident rates of older years; empty from 2020 on. */
export const olderRateNote = (year: number) =>
  year < POPULATION_YEAR
    ? `Per-resident rates use population figures that appear to be from ${POPULATION_YEAR}, so ${year} rates are approximate.` : "";
