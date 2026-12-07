// "Social vulnerability" section of a neighborhood page: overall SVI score and its four
// themes as bars from 0 to 1, with a mark for the Baltimore average. Server component.
import { Card } from "@/components/ui";
import { SVI_SCORES, fmtSvi, type NsaSvi as Data } from "@/lib/svi-data";

export default function NsaSvi({ data }: { data: Data }) {
  const title = `Social Vulnerability Index, ${data.year}`;
  if (data.nsa.svi === null) {
    return (
      <Card title={title}>
        <p className="text-sm text-zinc-500">Not shown: this neighborhood has too few households (under 100).</p>
      </Card>
    );
  }
  return (
    <Card title={title}
      note={"A CDC/ATSDR score from 0 (least vulnerable) to 1 (most), ranked against Maryland's census tracts: 0.75 = more vulnerable " +
        "than about 75% of them. Approximate: the average of the tracts this neighborhood is in. Hover over a label to see what it measures."}>
      <div className="max-w-3xl space-y-2 text-sm">
        {SVI_SCORES.map((s) => {
          const x = data.nsa[s.id], city = data.city[s.id];
          return (
            <div key={s.id} className="flex items-center gap-3">
              <span className={`w-56 shrink-0 ${s.id === "svi" ? "font-semibold" : "text-zinc-500"}`} title={s.note}>{s.label}</span>
              <div className="relative h-3 min-w-16 flex-1 rounded-sm bg-zinc-100 dark:bg-zinc-800">
                {x !== null && <div className="h-3 rounded-sm bg-[#807dba]" style={{ width: `${x * 100}%` }} />}
                {city !== null && <div className="absolute -top-0.5 h-4 w-0.5 bg-zinc-700 dark:bg-zinc-200" style={{ left: `${city * 100}%` }} />}
              </div>
              <span className="w-28 shrink-0 text-right tabular-nums">
                <span className="font-medium">{fmtSvi(x)}</span>
                <span className="ml-2 text-xs text-zinc-400">city {fmtSvi(city)}</span>
              </span>
            </div>
          );
        })}
        <p className="text-[11px] text-zinc-500">
          <span className="mr-1 inline-block h-3 w-0.5 bg-zinc-700 align-middle dark:bg-zinc-200" />Baltimore average
        </p>
      </div>
    </Card>
  );
}
