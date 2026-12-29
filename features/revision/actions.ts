"use server";

import { eq, sql } from "drizzle-orm";

import { schedule } from "@/features/revision/schedule";
import { db, sqlite } from "@/db";
import { pages, type Page } from "@/db/schema";
import { type PageStatus } from "@/lib/constants";

import { type ActionResult } from "@/features/validation";

export async function markPageRevisedAction(input: {
  pageId: number;
  status: PageStatus;
  easy?: boolean;
  clearRevisionFlags?: boolean;
}): Promise<ActionResult<Page>> {
  if (!["rough", "reviewing", "solid"].includes(input.status))
    return { ok: false, error: "Invalid grade." };
  const updated = db.transaction((tx) => {
    const now = new Date();
    const grade =
      input.status === "rough"
        ? "again"
        : input.status === "reviewing"
          ? "hard"
          : input.easy
            ? "easy"
            : "good";
    const previous = sqlite.native
      .prepare("SELECT state FROM review_cards WHERE page=?")
      .get(input.pageId);
    const card = schedule(previous?.state as string | undefined, grade, now);
    const row = tx
      .update(pages)
      .set({
        status: input.status,
        updatedAt: now,
        lastRevisedAt: now,
        snoozedUntil: null,
        nextReviewAt: card.due,
        ...(input.clearRevisionFlags
          ? {
              tabColor: sql`CASE WHEN tab_color IN ('yellow','red') THEN 'none' ELSE tab_color END`,
            }
          : {}),
      })
      .where(eq(pages.id, input.pageId))
      .returning()
      .get();
    if (row) {
      sqlite.native
        .prepare(
          "INSERT INTO review_cards(page,state) VALUES(?,?) ON CONFLICT(page) DO UPDATE SET state=excluded.state",
        )
        .run(row.id, JSON.stringify(card));
      sqlite.native
        .prepare("INSERT INTO reviews(page,grade,reviewed,due) VALUES(?,?,?,?)")
        .run(row.id, grade, now.getTime(), card.due.getTime());
    }
    return row;
  });
  if (!updated) {
    return { ok: false, error: "Page not found." };
  }

  return { ok: true, data: updated };
}

export async function snoozePageAction(input: {
  pageId: number;
  untilMs: number | null;
}): Promise<ActionResult<Page>> {
  if (input.untilMs !== null && !Number.isFinite(input.untilMs)) {
    return { ok: false, error: "Invalid snooze time." };
  }
  const [updated] = await db
    .update(pages)
    .set({
      snoozedUntil: input.untilMs === null ? null : new Date(input.untilMs),
    })
    .where(eq(pages.id, input.pageId))
    .returning();

  if (!updated) {
    return { ok: false, error: "Page not found." };
  }

  return { ok: true, data: updated };
}
