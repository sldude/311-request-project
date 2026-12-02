import Link from "next/link";

// Pages not built yet are shown greyed out so the planned layout is visible.
const NAV = [
  { href: "/", label: "Overview", ready: true },
  { href: "/neighborhoods", label: "Neighborhoods", ready: false },
  { href: "/performance", label: "Performance", ready: false },
  { href: "/equity", label: "Equity", ready: false },
  { href: "/search", label: "Search", ready: false },
  { href: "/about", label: "About the data", ready: false },
];

export default function SiteHeader() {
  return (
    <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3">
        <Link href="/" className="text-lg font-semibold">Baltimore 311</Link>
        <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {NAV.map((n) =>
            n.ready ? (
              <Link key={n.href} href={n.href} className="hover:underline">{n.label}</Link>
            ) : (
              <span key={n.href} className="cursor-default text-zinc-400 dark:text-zinc-600" title="Coming soon">
                {n.label}
              </span>
            ),
          )}
        </nav>
      </div>
    </header>
  );
}
