"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";
import { archive } from "@/lib/library";

import { db, sqlite, snapshot } from "@/db";
import { pages, type Page } from "@/db/schema";
import { type PageStatus, type TabColor } from "@/lib/constants";

import { markdownToHtml } from "@/lib/markdownToHtml";
import { getPageById } from "@/lib/queries";

import { type ActionResult, normalizeTitle } from "@/features/validation";

function validSection(section: number | null | undefined, binder: number) {
  return (
    section == null ||
    !!sqlite.native
      .prepare("SELECT 1 FROM sections WHERE id=? AND binder_id=?")
      .get(section, binder)
  );
}
export async function createPageAction(input: {
  binderId: number;
  sectionId: number | null;
  title?: string;
  /** Quick capture: Markdown for the rough draft (converted on the server). */
  roughMarkdown?: string;
}): Promise<ActionResult<Page>> {
  const title = normalizeTitle(input.title ?? "", "Untitled Page")!;

  if (!validSection(input.sectionId, input.binderId))
    return { ok: false, error: "Invalid section." };
  const sectionPredicate =
    input.sectionId != null
      ? eq(pages.sectionId, input.sectionId)
      : isNull(pages.sectionId);

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${pages.sortOrder}), -1)`,
    })
    .from(pages)
    .where(and(eq(pages.binderId, input.binderId), sectionPredicate));

  const now = new Date();
  const [created] = await db
    .insert(pages)
    .values({
      binderId: input.binderId,
      sectionId: input.sectionId,
      title,
      roughContent: input.roughMarkdown
        ? markdownToHtml(input.roughMarkdown.slice(0, 200_000))
        : "",
      fairContent: "",
      memoryMap: "",
      tabColor: "none",
      status: "rough",
      sortOrder: Number(maxOrder) + 1,
      updatedAt: now,
    })
    .returning();

  revalidatePath("/");
  return { ok: true, data: created };
}

export async function selectPageAction(
  pageId: number,
): Promise<ActionResult<Page>> {
  const page = await getPageById(pageId);
  if (!page) {
    return { ok: false, error: "Page not found." };
  }
  return { ok: true, data: page };
}

export async function updatePageAction(input: {
  id: number;
  title?: string;
  roughContent?: string;
  fairContent?: string;
  memoryMap?: string;
  tabColor?: TabColor;
  status?: PageStatus;
  sectionId?: number | null;
}): Promise<ActionResult<Page>> {
  if (
    !Number.isSafeInteger(input.id) ||
    (input.status !== undefined &&
      !["rough", "solid", "reviewing"].includes(input.status)) ||
    (input.tabColor !== undefined &&
      !["none", "red", "blue", "green", "yellow"].includes(input.tabColor)) ||
    [input.title, input.roughContent, input.fairContent, input.memoryMap].some(
      (v) => v !== undefined && (typeof v !== "string" || v.length > 4000000),
    )
  )
    return {
      ok: false,
      error: "Invalid page data or content over 4 million characters.",
    };
  if (
    input.sectionId != null &&
    !validSection(
      input.sectionId,
      Number(
        sqlite.native
          .prepare("SELECT binder_id FROM pages WHERE id=?")
          .get(input.id)?.binder_id,
      ),
    )
  )
    return { ok: false, error: "Invalid section." };
  snapshot(sqlite.native);
  const updates: Partial<typeof pages.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    updates.title = trimmed.length > 0 ? trimmed : "Untitled Page";
  }
  if (input.roughContent !== undefined) {
    updates.roughContent = input.roughContent;
  }
  if (input.fairContent !== undefined) {
    updates.fairContent = input.fairContent;
  }
  if (input.memoryMap !== undefined) {
    updates.memoryMap = input.memoryMap;
  }
  if (input.tabColor !== undefined) {
    updates.tabColor = input.tabColor;
    if (input.tabColor === "red" || input.tabColor === "yellow")
      updates.nextReviewAt = null;
  }
  if (input.status !== undefined) {
    updates.status = input.status;
    updates.nextReviewAt = null;
    if (input.status === "reviewing" || input.status === "solid") {
      updates.lastRevisedAt = new Date();
    }
  }
  if (input.sectionId !== undefined) {
    updates.sectionId = input.sectionId;
  }

  const [updated] = await db
    .update(pages)
    .set(updates)
    .where(eq(pages.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Page not found." };
  }

  return { ok: true, data: updated };
}

export async function deletePageAction(
  id: number,
): Promise<ActionResult<{ id: number }>> {
  const deleted = archive("page", id);

  if (!deleted) {
    return { ok: false, error: "Page not found." };
  }

  revalidatePath("/");
  return { ok: true, data: { id } };
}

export async function reorderPagesAction(input: {
  binderId: number;
  updates: { id: number; sectionId: number | null; sortOrder: number }[];
}): Promise<ActionResult<{ binderId: number }>> {
  if (input.updates.some((x) => !validSection(x.sectionId, input.binderId)))
    return { ok: false, error: "Invalid section." };
  db.transaction((tx) => {
    for (const item of input.updates) {
      tx.update(pages)
        .set({
          sectionId: item.sectionId,
          sortOrder: item.sortOrder,
        })
        .where(and(eq(pages.id, item.id), eq(pages.binderId, input.binderId)))
        .run();
    }
  });

  revalidatePath("/");
  return { ok: true, data: { binderId: input.binderId } };
}
