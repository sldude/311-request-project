// "Who lives here" section of a neighborhood page: population & age, race &
// ethnicity, housing and households, each next to the Baltimore-wide figure.
// Server component; bars are plain HTML (no chart library needed).
import { Card } from "@/components/ui";
import { RACE_GROUPS } from "@/lib/equity-data";
import { fmtInt } from "@/lib/format";
import { AGE_BAND_LABELS, medianFromBands, type DemoCounts } from "@/lib/neighborhood-data";

const NSA_BAR = "#2563eb";
const CITY_BAR = "#a1a1aa";
const RENT = "#0d9488", OWN = "#99f6e4";

const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

function Stat({ label, value, city }: { label: string; value: string; city?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-zinc-100 py-1 text-sm last:border-0 dark:border-zinc-900">
      <span className="text-zinc-500">{label}</span>
      <span className="text-right">
        <span className="font-medium tabular-nums">{value}</span>
        {city !== undefined && <span className="ml-2 text-xs text-zinc-400 tabular-nums">city {city}</span>}
      </span>
    </div>
  );
}

/** One horizontal 100% bar made of coloured segments, labelled when wide enough. */
function StackedBar({ label, parts }: { label: string; parts: { color: string; share: number; name: string; darkText?: boolean }[] }) {
  return (
    <div className="text-xs">
      <div className="mb-0.5 text-zinc-500">{label}</div>
      <div className="flex h-5 w-full overflow-hidden rounded">
        {parts.filter((p) => p.share > 0).map((p) => (
          <div key={p.name} title={`${p.name}: ${pct(p.share)}`} style={{ width: `${p.share * 100}%`, background: p.color }}
            className={`flex items-center justify-center border-r-2 border-white text-[11px] font-medium last:border-r-0 dark:border-zinc-950 ${p.darkText ? "text-zinc-900" : "text-white"}`}>
            {p.share >= 0.08 ? pct(p.share) : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

function SubHead({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-sm font-semibold">{children}</h3>;
}

export default function NsaDemographics({ nsa, city }: { nsa: DemoCounts; city: DemoCounts }) {
  if (nsa.population === 0) {
    return (
      <Card title="Who lives here">
        <p className="text-sm text-zinc-500">No residents are recorded for this neighborhood (e.g. a park or industrial area).</p>
      </Card>
    );
  }
  const races = (d: DemoCounts) => RACE_GROUPS.map((g) => ({ color: g.color, name: g.label, share: share(d[g.id], d.population) ?? 0 }));
  const ageShares = (d: DemoCounts) => d.ages.map((a) => share(a, d.population) ?? 0);
  const nAge = ageShares(nsa), cAge = ageShares(city);
  const maxAge = Math.max(...nAge, ...cAge, 0.01);
  const cityMedian = medianFromBands(city.ages);
  const tenure = (d: DemoCounts) => [
    { color: RENT, name: "Renters", share: share(d.renters, d.occupied) ?? 0 },
    { color: OWN, name: "Owners", share: share(d.owners, d.occupied) ?? 0, darkText: true },
  ];

  return (
    <Card title="Who lives here"
      note="From the city's neighborhood file (the figures appear to be 2020 Census counts). Grey “city” values are Baltimore as a whole.">
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
        {/* Population & age */}
        <div>
          <SubHead>Population &amp; age</SubHead>
          <Stat label="Residents" value={fmtInt(nsa.population)} city={fmtInt(city.population)} />
          <Stat label="Median age" value={nsa.medAge === null ? "—" : `${Math.round(nsa.medAge)}`}
            city={cityMedian === null ? undefined : `≈ ${Math.round(cityMedian)}`} />
          <Stat label="Under 18" value={pct(nAge[0])} city={pct(cAge[0])} />
          <Stat label="65 and older" value={pct(nAge[6] + nAge[7])} city={pct(cAge[6] + cAge[7])} />
          <div className="mt-3 space-y-1">
            {AGE_BAND_LABELS.map((l, i) => (
              <div key={l} className="flex items-center gap-2 text-xs" title={`${l}: ${pct(nAge[i])} here, ${pct(cAge[i])} citywide`}>
                <span className="w-12 shrink-0 text-zinc-500">{l}</span>
                <div className="flex-1 space-y-0.5">
                  <div className="h-2 rounded-r" style={{ width: `${(nAge[i] / maxAge) * 100}%`, background: NSA_BAR }} />
                  <div className="h-1 rounded-r" style={{ width: `${(cAge[i] / maxAge) * 100}%`, background: CITY_BAR }} />
                </div>
                <span className="w-8 text-right tabular-nums">{pct(nAge[i])}</span>
              </div>
            ))}
            <div className="flex gap-3 pt-1 text-[11px] text-zinc-500">
              <span><span className="mr-1 inline-block h-2 w-3 rounded-sm align-middle" style={{ background: NSA_BAR }} />this neighborhood</span>
              <span><span className="mr-1 inline-block h-1 w-3 rounded-sm align-middle" style={{ background: CITY_BAR }} />Baltimore</span>
            </div>
          </div>
        </div>

        {/* Race & ethnicity */}
        <div>
          <SubHead>Race &amp; ethnicity</SubHead>
          <div className="space-y-2">
            <StackedBar label="This neighborhood" parts={races(nsa)} />
            <StackedBar label="Baltimore" parts={races(city)} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
            {RACE_GROUPS.map((g) => (
              <span key={g.id}>
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: g.color }} />
                {g.label} {pct(share(nsa[g.id], nsa.population))}
              </span>
            ))}
          </div>
          <div className="mt-3">
            <Stat label="Hispanic/Latino (any race)" value={pct(share(nsa.hispanic, nsa.population))}
              city={pct(share(city.hispanic, city.population))} />
          </div>
        </div>

        {/* Housing */}
        <div>
          <SubHead>Housing</SubHead>
          <Stat label="Housing units" value={fmtInt(nsa.units)} />
          <Stat label="Vacant" value={pct(share(nsa.vacant, nsa.units))} city={pct(share(city.vacant, city.units))} />
          <Stat label="Occupied homes rented" value={pct(share(nsa.renters, nsa.occupied))}
            city={pct(share(city.renters, city.occupied))} />
          <div className="mt-3 space-y-2">
            <StackedBar label="Occupied homes: this neighborhood" parts={tenure(nsa)} />
            <StackedBar label="Baltimore" parts={tenure(city)} />
            <div className="flex gap-3 text-[11px] text-zinc-500">
              <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: RENT }} />rented</span>
              <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: OWN }} />owned</span>
            </div>
          </div>
        </div>

        {/* Households */}
        <div>
          <SubHead>Households</SubHead>
          <Stat label="Households" value={fmtInt(nsa.households)} />
          <Stat label="With children under 18" value={pct(share(nsa.withKids, nsa.households))}
            city={pct(share(city.withKids, city.households))} />
          <Stat label="One person living alone" value={pct(share(nsa.alone, nsa.households))}
            city={pct(share(city.alone, city.households))} />
          <Stat label="Residents per household"
            value={nsa.households ? (nsa.population / nsa.households).toFixed(1) : "—"}
            city={(city.population / city.households).toFixed(1)} />
          <p className="mt-2 text-[11px] text-zinc-500">
            Residents per household counts everyone, including people in group housing (dorms, nursing homes), so it can run high.
          </p>
        </div>
      </div>
    </Card>
  );
}
