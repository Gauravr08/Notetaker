"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { stickyNotes, type StickyNote } from "@/db/schema";
import { type StickyNoteColor } from "@/lib/constants";

import { getStickyNotesByPageId } from "@/lib/queries";

import { type ActionResult } from "@/features/validation";

export async function getStickyNotesAction(
  pageId: number,
): Promise<ActionResult<StickyNote[]>> {
  const notes = await getStickyNotesByPageId(pageId);
  return { ok: true, data: notes };
}

export async function createStickyNoteAction(input: {
  pageId: number;
  content: string;
  color?: StickyNoteColor;
}): Promise<ActionResult<StickyNote>> {
  const trimmed = input.content.trim();
  if (!trimmed) {
    return { ok: false, error: "Sticky note cannot be empty." };
  }

  const [created] = await db
    .insert(stickyNotes)
    .values({
      pageId: input.pageId,
      content: trimmed,
      color: input.color ?? "yellow",
      createdAt: new Date(),
    })
    .returning();

  revalidatePath("/");
  return { ok: true, data: created };
}

export async function updateStickyNoteAction(input: {
  id: number;
  content?: string;
  color?: StickyNoteColor;
}): Promise<ActionResult<StickyNote>> {
  const updates: Partial<typeof stickyNotes.$inferInsert> = {};

  if (input.content !== undefined) {
    const trimmed = input.content.trim();
    if (!trimmed) {
      return { ok: false, error: "Sticky note cannot be empty." };
    }
    updates.content = trimmed;
  }
  if (input.color !== undefined) {
    updates.color = input.color;
  }

  const [updated] = await db
    .update(stickyNotes)
    .set(updates)
    .where(eq(stickyNotes.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Sticky note not found." };
  }

  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function deleteStickyNoteAction(
  id: number,
): Promise<ActionResult<{ id: number }>> {
  const [deleted] = await db
    .delete(stickyNotes)
    .where(eq(stickyNotes.id, id))
    .returning({ id: stickyNotes.id });

  if (!deleted) {
    return { ok: false, error: "Sticky note not found." };
  }

  revalidatePath("/");
  return { ok: true, data: { id } };
}
