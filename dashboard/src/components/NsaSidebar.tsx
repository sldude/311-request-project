"use client";
// Collapsible alphabetical list of all neighborhoods, with a filter box.
// Keeps the current ?category= when jumping between neighborhoods.
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "nsaSidebarOpen";

export default function NsaSidebar({ list }: { list: { id: number; name: string }[] }) {
  const pathname = usePathname();
  const category = useSearchParams().get("category");
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState("");
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Start closed on small screens or if the user closed it last time.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser-only settings after mount
    setOpen(saved !== null ? saved === "1" : window.innerWidth >= 1024);
  }, []);
  const toggle = () => setOpen((o) => { localStorage.setItem(STORAGE_KEY, o ? "0" : "1"); return !o; });

  // Scroll the current neighborhood into view in the list.
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest" }); }, [pathname, open]);

  const activeId = Number(pathname.split("/")[2]);
  const q = filter.trim().toLowerCase();
  const shown = q ? list.filter((n) => n.name.toLowerCase().includes(q)) : list;
  const suffix = category ? `?category=${encodeURIComponent(category)}` : "";

  if (!open) {
    return (
      <button onClick={toggle} title="Show neighborhood list"
        className="sticky top-0 h-fit shrink-0 border-r border-zinc-200 px-2 py-3 text-sm text-blue-700 [writing-mode:vertical-rl] hover:bg-zinc-100 dark:border-zinc-800 dark:text-blue-400 dark:hover:bg-zinc-900">
        ☰ Neighborhoods
      </button>
    );
  }

  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 p-2 dark:border-zinc-800">
        <Link href={`/neighborhoods${suffix}`} className="text-sm font-semibold hover:underline">
          All neighborhoods ({list.length})
        </Link>
        <button onClick={toggle} title="Hide list" className="rounded px-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900">«</button>
      </div>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" aria-label="Filter neighborhoods"
        className="m-2 rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
      <nav className="flex-1 overflow-y-auto pb-4 text-sm">
        {shown.map((n) => (
          <Link key={n.id} href={`/neighborhoods/${n.id}${suffix}`} ref={n.id === activeId ? activeRef : undefined}
            className={`block px-3 py-0.5 ${n.id === activeId
              ? "bg-blue-600 text-white"
              : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"}`}>
            {n.name}
          </Link>
        ))}
        {shown.length === 0 && <p className="px-3 text-zinc-500">No match.</p>}
      </nav>
    </aside>
  );
}
