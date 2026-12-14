// "Income, housing and access" section of a neighborhood page: the same ACS measures as the
// Relationships map, with margins of error, next to the Baltimore-wide figure. Server component.
import { Card } from "@/components/ui";
import { ACS_MEASURES, fmtAcs, fmtAcsMargin, type NsaAcs as Data } from "@/lib/acs-data";

const GROUPS = [...new Set(ACS_MEASURES.map((m) => m.group))];

export default function NsaAcs({ data }: { data: Data }) {
  const title = `Income, housing and access, ${data.year - 4}–${data.year}`;
  if (ACS_MEASURES.every((m) => data.nsa[m.id].value === null)) {
    return (
      <Card title={title}>
        <p className="text-sm text-zinc-500">Not shown: this neighborhood has too few households (under 100) for survey estimates.</p>
      </Card>
    );
  }
  const anyUncertain = ACS_MEASURES.some((m) => data.nsa[m.id].value !== null && !data.nsa[m.id].ok);
  return (
    <Card title={title}
      note={"Estimates based on the Census Bureau's American Community Survey. ± is the margin of error: the true figure is " +
        "probably within that range. Hover over a label for its definition." +
        (anyUncertain ? " Figures marked “uncertain” have a large margin; treat them as a rough guide." : "")}>
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g}>
            <h3 className="mb-2 text-sm font-semibold">{g}</h3>
            {ACS_MEASURES.filter((m) => m.group === g).map((m) => {
              const v = data.nsa[m.id], city = data.city[m.id].value;
              return (
                <div key={m.id} className="flex items-baseline justify-between gap-3 border-b border-zinc-100 py-1 text-sm last:border-0 dark:border-zinc-900">
                  <span className="text-zinc-500" title={m.note}>{m.label}</span>
                  <span className="text-right tabular-nums">
                    {v.value !== null && !v.ok && <span className="mr-2 text-xs text-amber-700 dark:text-amber-400">uncertain</span>}
                    <span className="font-medium">{v.value === null ? "—" : fmtAcs(m.id, v)}</span>
                    {v.moe !== null && <span className="ml-1 text-xs text-zinc-500">± {fmtAcsMargin(m.id, v.moe)}</span>}
                    {city !== null && <span className="ml-2 text-xs text-zinc-400">city {fmtAcs(m.id, data.city[m.id])}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Card>
  );
}
