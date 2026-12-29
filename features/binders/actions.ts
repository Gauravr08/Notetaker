"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { archive } from "@/lib/library";

import { db } from "@/db";
import { binders, sections, type Binder, type Section } from "@/db/schema";

import {
  type ActionResult,
  normalizeTitle,
  cleanColor,
} from "@/features/validation";

export async function createBinderAction(input: {
  title: string;
  color: string;
  description?: string;
}): Promise<ActionResult<Binder>> {
  const title = normalizeTitle(input.title);
  if (!title) {
    return { ok: false, error: "Binder title cannot be empty." };
  }

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${binders.sortOrder}), -1)`,
    })
    .from(binders);

  const [created] = await db
    .insert(binders)
    .values({
      title,
      color: cleanColor(input.color, "#FFD23F"),
      description: input.description?.trim() ?? "",
      sortOrder: Number(maxOrder) + 1,
    })
    .returning();

  revalidatePath("/");
  return { ok: true, data: created };
}

export async function renameBinderAction(input: {
  id: number;
  title: string;
}): Promise<ActionResult<Binder>> {
  const title = normalizeTitle(input.title);
  if (!title) {
    return { ok: false, error: "Binder title cannot be empty." };
  }

  const [updated] = await db
    .update(binders)
    .set({ title })
    .where(eq(binders.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Binder not found." };
  }

  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function updateBinderColorAction(input: {
  id: number;
  color: string;
}): Promise<ActionResult<Binder>> {
  if (!/^#[0-9a-f]{6}$/i.test(input.color.trim())) {
    return { ok: false, error: "Pick a valid colour." };
  }
  const [updated] = await db
    .update(binders)
    .set({ color: cleanColor(input.color, "#FFD23F") })
    .where(eq(binders.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Binder not found." };
  }

  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function updateBinderDetailsAction(input: {
  id: number;
  title?: string;
  description?: string;
}): Promise<ActionResult<Binder>> {
  const updates: Partial<typeof binders.$inferInsert> = {};

  if (input.title !== undefined) {
    const title = normalizeTitle(input.title);
    if (!title) {
      return { ok: false, error: "Binder title cannot be empty." };
    }
    updates.title = title;
  }

  if (input.description !== undefined) {
    updates.description = input.description.trim();
  }

  const [updated] = await db
    .update(binders)
    .set(updates)
    .where(eq(binders.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Binder not found." };
  }

  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function deleteBinderAction(
  id: number,
): Promise<ActionResult<{ id: number }>> {
  const deleted = archive("binder", id);

  if (!deleted) {
    return { ok: false, error: "Binder not found." };
  }

  revalidatePath("/");
  return { ok: true, data: { id } };
}

// ---------------------------------------------------------------------------
// Sections (Dividers)
// ---------------------------------------------------------------------------

export async function createSectionAction(input: {
  binderId: number;
  title: string;
  color?: string;
}): Promise<ActionResult<Section>> {
  const title = normalizeTitle(input.title);
  if (!title) {
    return { ok: false, error: "Section title cannot be empty." };
  }

  const [{ maxOrder }] = await db
    .select({
      maxOrder: sql<number>`coalesce(max(${sections.sortOrder}), -1)`,
    })
    .from(sections)
    .where(eq(sections.binderId, input.binderId));

  const [created] = await db
    .insert(sections)
    .values({
      binderId: input.binderId,
      title,
      color: cleanColor(input.color, "#5CA8FF"),
      sortOrder: Number(maxOrder) + 1,
    })
    .returning();

  revalidatePath("/");
  return { ok: true, data: created };
}

export async function renameSectionAction(input: {
  id: number;
  title: string;
}): Promise<ActionResult<Section>> {
  const title = normalizeTitle(input.title);
  if (!title) {
    return { ok: false, error: "Section title cannot be empty." };
  }

  const [updated] = await db
    .update(sections)
    .set({ title })
    .where(eq(sections.id, input.id))
    .returning();

  if (!updated) {
    return { ok: false, error: "Section not found." };
  }

  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function updateSectionColorAction(input: {
  id: number;
  color: string;
}): Promise<ActionResult<Section>> {
  if (!/^#[0-9a-f]{6}$/i.test(input.color.trim())) {
    return { ok: false, error: "Pick a valid colour." };
  }
  const [updated] = await db
    .update(sections)
    .set({ color: cleanColor(input.color, "#5CA8FF") })
    .where(eq(sections.id, input.id))
    .returning();
  if (!updated) {
    return { ok: false, error: "Section not found." };
  }
  revalidatePath("/");
  return { ok: true, data: updated };
}

export async function deleteSectionAction(
  id: number,
): Promise<ActionResult<{ id: number }>> {
  const [deleted] = await db
    .delete(sections)
    .where(eq(sections.id, id))
    .returning({ id: sections.id });

  if (!deleted) {
    return { ok: false, error: "Section not found." };
  }

  revalidatePath("/");
  return { ok: true, data: { id } };
}

export async function reorderSectionsAction(input: {
  binderId: number;
  orderedSectionIds: number[];
}): Promise<ActionResult<{ binderId: number }>> {
  db.transaction((tx) => {
    input.orderedSectionIds.forEach((sectionId, index) => {
      tx.update(sections)
        .set({ sortOrder: index })
        .where(
          and(
            eq(sections.id, sectionId),
            eq(sections.binderId, input.binderId),
          ),
        )
        .run();
    });
  });

  revalidatePath("/");
  return { ok: true, data: { binderId: input.binderId } };
}
