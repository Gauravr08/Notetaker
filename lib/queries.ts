import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import { shelfSummary, type Summary } from "@/features/workspace/summary";
import { groupByBinder, orderPagesForBinder } from "@/features/workspace/order";
import { db, sqlite } from "@/db";
import {
  binders,
  pages,
  sections,
  stickyNotes,
  type Binder,
  type Page,
  type Section,
  type StickyNote,
} from "@/db/schema";
import { isPageDueForRevision } from "./revision";

export interface WorkspaceData {
  summaries: Summary[];
  binders: Binder[];
  sections: Section[];
  pages: Page[];
  stickyNotes: StickyNote[];
  allSections: Section[];
  allPages: Page[];
  allStickyNotes: StickyNote[];
  activeBinderId: number | null;
  activePageId: number | null;
}

export async function getWorkspaceData(
  requestedBinderId?: number | null,
  requestedPageId?: number | null,
  revision = false,
): Promise<WorkspaceData> {
  const allBinders = await db
    .select()
    .from(binders)
    .orderBy(asc(binders.sortOrder), asc(binders.id));

  if (allBinders.length === 0) {
    return {
      summaries: [],
      binders: [],
      sections: [],
      pages: [],
      stickyNotes: [],
      allSections: [],
      allPages: [],
      allStickyNotes: [],
      activeBinderId: null,
      activePageId: null,
    };
  }

  const allSections = await db
    .select()
    .from(sections)
    .orderBy(asc(sections.sortOrder), asc(sections.id));

  // Only hydrate text for the open binder or a revision session.
  const summaries = revision
    ? []
    : shelfSummary(sqlite.native, requestedBinderId ?? -1, Date.now());
  const hydrate = sql`${pages.binderId} = ${requestedBinderId ?? -1}`;
  const rawAllPages = await db
    .select({
      ...getTableColumns(pages),
      roughContent: sql<string>`CASE WHEN ${hydrate} THEN ${pages.roughContent} ELSE '' END`,
      fairContent: sql<string>`CASE WHEN ${hydrate} THEN ${pages.fairContent} ELSE '' END`,
      memoryMap: sql<string>`CASE WHEN ${hydrate} THEN ${pages.memoryMap} ELSE '' END`,
    })
    .from(pages)
    .where(revision ? undefined : hydrate)
    .orderBy(asc(pages.sortOrder), asc(pages.id));

  const allStickyNotes = await db
    .select()
    .from(stickyNotes)
    .where(
      revision
        ? undefined
        : sql`${stickyNotes.pageId} IN (SELECT id FROM pages WHERE binder_id=${requestedBinderId ?? -1})`,
    )
    .orderBy(asc(stickyNotes.createdAt), asc(stickyNotes.id));

  // Order pages consistently per binder
  const allPages: Page[] = [];
  const groupedPages = groupByBinder(rawAllPages),
    groupedSections = groupByBinder(allSections);
  for (const b of allBinders) {
    const bSections = groupedSections.get(b.id) ?? [];
    const bPages = groupedPages.get(b.id) ?? [];
    allPages.push(...orderPagesForBinder(bSections, bPages));
  }

  const matchedBinder =
    requestedBinderId != null
      ? allBinders.find((b) => b.id === requestedBinderId)
      : undefined;
  // No binder requested (or it no longer exists): the client shows the Shelf.
  if (!matchedBinder) {
    return {
      summaries,
      binders: allBinders,
      sections: [],
      pages: [],
      stickyNotes: [],
      allSections,
      allPages,
      allStickyNotes,
      activeBinderId: null,
      activePageId: null,
    };
  }
  const activeBinder = matchedBinder;

  const binderSections = allSections.filter(
    (s) => s.binderId === activeBinder.id,
  );
  const binderPages = allPages.filter((p) => p.binderId === activeBinder.id);
  const binderPageIdSet = new Set(binderPages.map((p) => p.id));
  const binderStickyNotes = allStickyNotes.filter((n) =>
    binderPageIdSet.has(n.pageId),
  );

  const matchedPage =
    requestedPageId != null
      ? binderPages.find((p) => p.id === requestedPageId)
      : undefined;
  const activePageId = matchedPage?.id ?? binderPages[0]?.id ?? null;

  return {
    summaries,
    binders: allBinders,
    sections: binderSections,
    pages: binderPages,
    stickyNotes: binderStickyNotes,
    allSections,
    allPages,
    allStickyNotes,
    activeBinderId: activeBinder.id,
    activePageId,
  };
}

export async function getRevisionQueue(binderId?: number): Promise<Page[]> {
  const allSections = await db
    .select()
    .from(sections)
    .orderBy(asc(sections.sortOrder), asc(sections.id));

  const rawPages =
    binderId !== undefined
      ? await db
          .select()
          .from(pages)
          .where(eq(pages.binderId, binderId))
          .orderBy(asc(pages.sortOrder), asc(pages.id))
      : await db
          .select()
          .from(pages)
          .orderBy(asc(pages.sortOrder), asc(pages.id));

  const ordered =
    binderId !== undefined
      ? orderPagesForBinder(
          allSections.filter((s) => s.binderId === binderId),
          rawPages,
        )
      : rawPages;

  return ordered.filter((page) => isPageDueForRevision(page));
}

export async function getPageById(pageId: number): Promise<Page | null> {
  const [page] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  return page ?? null;
}

export async function getStickyNotesByPageId(
  pageId: number,
): Promise<StickyNote[]> {
  return db
    .select()
    .from(stickyNotes)
    .where(eq(stickyNotes.pageId, pageId))
    .orderBy(asc(stickyNotes.createdAt), asc(stickyNotes.id));
}
