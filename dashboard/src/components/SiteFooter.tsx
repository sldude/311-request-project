import Link from "next/link";
import { CENSUS_NOTICE, NOT_ENDORSED } from "@/lib/credits";

/** Data credits and the notices the sources ask for, on every page. Details: /about#credits. */
export default function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mx-auto max-w-7xl space-y-1.5 px-6 py-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
        <p>
          Data: City of Baltimore (Open Baltimore), U.S. Census Bureau (American Community Survey 2020–2024), CDC/ATSDR
          (Social Vulnerability Index 2022). Neighborhood figures from the last two are this project&apos;s own estimates.
        </p>
        <p>{CENSUS_NOTICE} {NOT_ENDORSED}</p>
        <p><Link href="/about#credits" className="underline hover:no-underline">Credits and terms</Link></p>
      </div>
    </footer>
  );
}
