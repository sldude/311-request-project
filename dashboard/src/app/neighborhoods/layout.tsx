// Shared frame for /neighborhoods and every /neighborhoods/<id> page:
// collapsible alphabetical list on the left, page content on the right.
import { Suspense } from "react";
import NsaSidebar from "@/components/NsaSidebar";
import { getNsaList } from "@/lib/neighborhood-data";

export default async function NeighborhoodsLayout({ children }: LayoutProps<"/neighborhoods">) {
  const list = await getNsaList();
  return (
    <div className="flex w-full flex-1">
      {/* Suspense: the sidebar reads ?category= from the URL, which is only known per request. */}
      <Suspense fallback={<div className="w-60 shrink-0" />}>
        <NsaSidebar list={list} />
      </Suspense>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
