import { Suspense } from "react";
import { connection } from "next/server";
import {
  FolioWorkspace,
  type InitialWorkspaceView,
} from "@/components/FolioWorkspace";
import { getWorkspaceData } from "@/lib/queries";

interface HomePageProps {
  searchParams: Promise<{
    binder?: string | string[];
    page?: string | string[];
    view?: string | string[];
  }>;
}

function parsePositiveInt(
  value: string | string[] | undefined
): number | null {
  const single = Array.isArray(value) ? value[0] : value;
  if (!single) return null;
  const parsed = Number.parseInt(single, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function WorkspaceLoader({
  searchParams,
}: {
  searchParams: HomePageProps["searchParams"];
}) {
  await connection();
  const resolved = await searchParams;
  const binderId = parsePositiveInt(resolved.binder);
  const pageId = parsePositiveInt(resolved.page);
  const viewParam = Array.isArray(resolved.view)
    ? resolved.view[0]
    : resolved.view;
  const initialView: InitialWorkspaceView =
    viewParam === "revision"
      ? "revision"
      : binderId === null
        ? "shelf"
        : viewParam === "index"
          ? "index"
          : "page";
  const data = await getWorkspaceData(binderId, pageId, initialView==="revision");

  return <FolioWorkspace initialData={data} initialView={initialView} />;
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-paper">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b-[3px] border-ink bg-surface px-4">
        <div className="h-9 w-9 border-[3px] border-ink bg-nb-yellow" />
        <div className="h-5 w-24 animate-pulse bg-ink/15" />
        <div className="ml-auto h-8 w-40 animate-pulse border-2 border-ink/30" />
      </div>
      <div className="mx-auto w-full max-w-6xl flex-1 px-10 py-14">
        <div className="h-12 w-80 animate-pulse bg-ink/10" />
        <div className="mt-10 grid grid-cols-3 gap-8">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-64 animate-pulse border-[3px] border-ink/25 bg-surface/60"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function HomePage({ searchParams }: HomePageProps) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <WorkspaceLoader searchParams={searchParams} />
    </Suspense>
  );
}
