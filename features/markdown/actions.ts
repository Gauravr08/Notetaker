"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { binders, pages, sections, stickyNotes } from "@/db/schema";
import { BINDER_COLORS, SECTION_COLORS } from "@/lib/constants";
import { parseMarkdownFile, type ImportedBinder } from "@/lib/importMarkdown";

import { type ActionResult } from "@/features/validation";

import {
  type ImportFile,
  MAX_IMPORT_CHARS,
  MAX_IMPORT_FILES,
} from "./readFiles";
import { enhancePdf } from "./study";
import { AIProviderError } from "@/lib/ai/provider";
import { planPdf } from "./plan";

function parseFile(file: ImportFile): ImportedBinder {
  return file.pdfPages
    ? planPdf(file.name, file.pdfTitle || file.name, file.pdfPages)
    : parseMarkdownFile(file.text, file.name);
}

/**
 * Import PDF, Markdown or text files. With `binderId`, everything goes into that binder
 * (sections matched by title, or created). Without it, each PDF or Folio export
 * becomes its own binder and all other Markdown files share one new binder.
 */
export async function importNotesAction(input: {
  files: ImportFile[];
  ai?: boolean;
  model?: string;
  binderId?: number;
}): Promise<
  ActionResult<{ binderId: number; binders: number; pages: number }>
> {
  const files = Array.isArray(input.files) ? input.files : [];
  if (files.length === 0) {
    return {
      ok: false,
      error: "Choose a PDF, Markdown or text file to import.",
    };
  }
  if (files.length > MAX_IMPORT_FILES) {
    return {
      ok: false,
      error: `Import at most ${MAX_IMPORT_FILES} files at a time.`,
    };
  }
  for (const f of files) {
    if (
      typeof f?.text !== "string" ||
      typeof f?.name !== "string" ||
      (f.pdfTitle !== undefined && typeof f.pdfTitle !== "string")
    ) {
      return { ok: false, error: "Invalid file." };
    }
    if (
      f.pdfPages !== undefined &&
      (!Array.isArray(f.pdfPages) ||
        !f.pdfPages.length ||
        f.pdfPages.some(
          (p, i) =>
            p?.number !== i + 1 ||
            typeof p.text !== "string" ||
            typeof p.heading !== "string" ||
            typeof p.raw !== "string",
        ) ||
        f.pdfPages.reduce((n, p) => n + p.text.length, 0) > MAX_IMPORT_CHARS ||
        JSON.stringify(f.pdfPages).length > 15000000)
    )
      return { ok: false, error: "Invalid or oversized PDF." };
    if (f.text.length > MAX_IMPORT_CHARS) {
      return { ok: false, error: `"${f.name}" is too large to import.` };
    }
  }

  const parsed = files.map(parseFile);
  if (input.ai === true) {
    if (input.model !== undefined && typeof input.model !== "string")
      return { ok: false, error: "Invalid AI model." };
    try {
      for (const [i, file] of files.entries()) {
        if (file.pdfPages)
          await enhancePdf(parsed[i], file.pdfPages, input.model);
      }
    } catch (error) {
      const reason =
        error instanceof AIProviderError && error.code === "missing_key"
          ? error.message
          : error instanceof AIProviderError && error.status === 429
            ? "AI request limit reached. Wait a minute or import without AI."
            : "AI could not complete and verify the study notes. Try a smaller PDF or import without AI.";
      return { ok: false, error: "No files saved. " + reason };
    }
  }
  const pageCount = parsed.reduce(
    (n, b) => n + b.groups.reduce((m, g) => m + g.pages.length, 0),
    0,
  );
  if (pageCount === 0) {
    return { ok: false, error: "No pages found in the selected files." };
  }

  // Which binder each parsed file goes into.
  type Target = { existingId?: number; title: string; description: string };
  const targets: { target: Target; sources: ImportedBinder[] }[] = [];
  if (input.binderId != null) {
    const [existing] = await db
      .select()
      .from(binders)
      .where(eq(binders.id, input.binderId))
      .limit(1);
    if (!existing) return { ok: false, error: "Binder not found." };
    targets.push({
      target: {
        existingId: existing.id,
        title: existing.title,
        description: "",
      },
      sources: parsed,
    });
  } else {
    for (const b of parsed.filter(
      (p, i) => p.isFolioExport || files[i].pdfPages,
    )) {
      targets.push({
        target: { title: b.title, description: b.description },
        sources: [b],
      });
    }
    const generic = parsed.filter(
      (p, i) => !p.isFolioExport && !files[i].pdfPages,
    );
    if (generic.length > 0) {
      targets.push({
        target: {
          title: generic.length === 1 ? generic[0].title : "Imported notes",
          description: "",
        },
        sources: generic,
      });
    }
  }

  const now = new Date();
  const firstBinderId = db.transaction((tx) => {
    let firstId = -1;
    const { maxBinder } = tx
      .select({
        maxBinder: sql<number>`coalesce(max(${binders.sortOrder}), -1)`,
      })
      .from(binders)
      .get()!;
    let binderOrder = Number(maxBinder);

    targets.forEach(({ target, sources }, targetIdx) => {
      let binderId = target.existingId;
      if (binderId == null) {
        binderOrder += 1;
        binderId = tx
          .insert(binders)
          .values({
            title: target.title.slice(0, 200) || "Imported notes",
            description: target.description.slice(0, 2000),
            color: BINDER_COLORS[targetIdx % BINDER_COLORS.length].hex,
            sortOrder: binderOrder,
            createdAt: now,
          })
          .returning()
          .get().id;
      }
      if (firstId === -1) firstId = binderId;

      const existingSections = tx
        .select()
        .from(sections)
        .where(eq(sections.binderId, binderId))
        .all();
      const sectionByTitle = new Map(
        existingSections.map((s) => [s.title.trim().toLowerCase(), s.id]),
      );
      let sectionOrder = existingSections.reduce(
        (m, s) => Math.max(m, s.sortOrder),
        -1,
      );
      const nextPageOrder = new Map<number | null, number>();
      const pageOrder = (sectionId: number | null) => {
        if (!nextPageOrder.has(sectionId)) {
          const { maxOrder } = tx
            .select({
              maxOrder: sql<number>`coalesce(max(${pages.sortOrder}), -1)`,
            })
            .from(pages)
            .where(
              and(
                eq(pages.binderId, binderId!),
                sectionId == null
                  ? isNull(pages.sectionId)
                  : eq(pages.sectionId, sectionId),
              ),
            )
            .get()!;
          nextPageOrder.set(sectionId, Number(maxOrder));
        }
        const next = nextPageOrder.get(sectionId)! + 1;
        nextPageOrder.set(sectionId, next);
        return next;
      };

      for (const source of sources) {
        for (const group of source.groups) {
          let sectionId: number | null = null;
          if (group.sectionTitle) {
            const key = group.sectionTitle.trim().toLowerCase();
            sectionId = sectionByTitle.get(key) ?? null;
            if (sectionId == null) {
              sectionOrder += 1;
              sectionId = tx
                .insert(sections)
                .values({
                  binderId,
                  title: group.sectionTitle.slice(0, 200),
                  color:
                    SECTION_COLORS[sectionOrder % SECTION_COLORS.length].hex,
                  sortOrder: sectionOrder,
                })
                .returning()
                .get().id;
              sectionByTitle.set(key, sectionId);
            }
          }
          for (const page of group.pages) {
            const pageId = tx
              .insert(pages)
              .values({
                binderId,
                sectionId,
                title: page.title.slice(0, 300) || "Untitled Page",
                roughContent: page.roughHtml,
                fairContent: page.fairHtml,
                memoryMap: "",
                tabColor: page.tabColor,
                status: page.status,
                sourceUrl: /^https?:\/\//i.test(page.sourceUrl ?? "")
                  ? page.sourceUrl!.slice(0, 2000)
                  : "",
                sourceLabel: (page.sourceLabel ?? "").slice(0, 300),
                sortOrder: pageOrder(sectionId),
                updatedAt: now,
              })
              .returning()
              .get().id;
            for (const sticky of page.stickies) {
              tx.insert(stickyNotes)
                .values({
                  pageId,
                  content: sticky.content.slice(0, 5000),
                  color: sticky.color,
                  createdAt: now,
                })
                .run();
            }
          }
        }
      }
    });
    return firstId;
  });

  revalidatePath("/");
  return {
    ok: true,
    data: {
      binderId: firstBinderId,
      binders: targets.filter((t) => t.target.existingId == null).length,
      pages: pageCount,
    },
  };
}
