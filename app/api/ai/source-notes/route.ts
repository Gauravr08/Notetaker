import { verifiedQuotes } from "@/features/ai/stream";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { binders, pages, sections } from "@/db/schema";
import {
  FAIR_MODE_GUIDANCE,
  buildFairSystemPrompt,
  isOrganizeFairMode,
  type OrganizeFairMode,
} from "@/lib/ai/fairNotes";
import {
  AIProviderError,
  getAIProvider,
  parseJsonFromAI,
  sanitizeFairHtml,
} from "@/lib/ai/provider";
import { SECTION_COLORS } from "@/lib/constants";
import { markdownToHtml } from "@/lib/markdownToHtml";
import { normalizeMemoryMap, serializeMemoryMap } from "@/lib/memoryMap";
import { SOURCE_MAX_CHARS } from "@/lib/sources/extract";
import {
  cleanChapterTitle,
  planSourcePages,
  type PlannedPage,
} from "@/lib/sources/plan";

/** One-page layout: sources up to this size go to the AI in one piece. */
const SINGLE_PASS_CHARS = 45_000;
const CHUNK_CHARS = 40_000;
/** Parts written at the same time (section layout). */
const CONCURRENCY = 3;

interface Body {
  binderId?: number;
  sectionId?: number | null;
  title?: string;
  text?: string;
  sourceUrl?: string;
  sourceLabel?: string;
  isTranscript?: boolean;
  mode?: string;
  model?: string;
  skipAI?: boolean;
  /** "page": everything on one page. "section": new section, a page per part. */
  layout?: "page" | "section";
}

interface Common {
  binderId: number;
  binderTitle: string;
  title: string;
  text: string;
  sourceUrl: string;
  sourceLabel: string;
  isTranscript: boolean;
  mode: OrganizeFairMode;
  model?: string;
  skipAI: boolean;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function splitIntoChunks(text: string): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const para of text.split(/\n\s*\n/)) {
    if (current && current.length + para.length + 2 > CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    if (para.length > CHUNK_CHARS) {
      for (let i = 0; i < para.length; i += CHUNK_CHARS)
        chunks.push(para.slice(i, i + CHUNK_CHARS));
      continue;
    }
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current) chunks.push(current);
  return chunks;
}

function citedNotes(html: string, raw: unknown, source: string) {
  if (!html) return "";
  const excerpts = verifiedQuotes(raw, [source]);
  if (!excerpts.length) return html;
  return (
    html +
    "<h3>Source excerpts</h3>" +
    excerpts
      .map(({ quote }) => {
        const paragraph = source
          .slice(0, source.indexOf(quote))
          .split(/\n\s*\n/).length;
        return (
          "<blockquote><p>Paragraph " +
          paragraph +
          " · " +
          escapeHtml(quote) +
          "</p></blockquote>"
        );
      })
      .join("")
  );
}
function sourceRules(c: Common): string[] {
  return [
    "Include an additional citations array of up to 4 objects {source:1,quote:exact source text}. Each quote must be an exact 8-260 character excerpt that supports a key point.",
    "- The material is a source, not the learner's own notes: capture its key ideas faithfully and do not add facts that are not in it.",
    c.isTranscript
      ? "- It is a video transcript with [m:ss] timestamps: after key points add the timestamp in brackets, e.g. (12:34), so the learner can jump back."
      : "",
  ].filter(Boolean);
}

export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const binderId = Number(body.binderId);
  const text =
    typeof body.text === "string"
      ? body.text.slice(0, SOURCE_MAX_CHARS).trim()
      : "";
  if (!Number.isFinite(binderId) || !text) {
    return NextResponse.json(
      { error: "A binder and source text are required." },
      { status: 400 },
    );
  }
  const [binder] = await db
    .select()
    .from(binders)
    .where(eq(binders.id, binderId))
    .limit(1);
  if (!binder)
    return NextResponse.json({ error: "Binder not found." }, { status: 404 });

  let sourceUrl = "";
  try {
    const u = new URL(body.sourceUrl ?? "");
    if (u.protocol === "http:" || u.protocol === "https:")
      sourceUrl = u.toString();
  } catch {
    // no link (uploaded file / pasted text)
  }

  const common: Common = {
    binderId,
    binderTitle: binder.title,
    title: (body.title ?? "").trim().slice(0, 300) || "Untitled source",
    text,
    sourceUrl,
    sourceLabel: (body.sourceLabel ?? "").trim().slice(0, 300),
    isTranscript: Boolean(body.isTranscript),
    mode: isOrganizeFairMode(body.mode) ? body.mode : "auto",
    model: body.model,
    skipAI: Boolean(body.skipAI),
  };

  if (!common.skipAI && !getAIProvider().isConfigured()) {
    return NextResponse.json(
      {
        error:
          "OPENCODE_API_KEY is not configured. Add it to .env.local and restart the dev server.",
        code: "missing_key",
      },
      { status: 400 },
    );
  }

  const plan = body.layout === "section" ? planSourcePages(text) : [];
  if (plan.length > 1) return sectionLayout(request, common, plan);

  let sectionId: number | null =
    body.sectionId == null ? null : Number(body.sectionId);
  if (sectionId !== null) {
    const [section] = await db
      .select()
      .from(sections)
      .where(and(eq(sections.id, sectionId), eq(sections.binderId, binderId)))
      .limit(1);
    if (!section) sectionId = null;
  }
  return singlePage(common, sectionId);
}

/* ------------------------------------------------------------------ */
/* One page                                                            */
/* ------------------------------------------------------------------ */

async function singlePage(c: Common, sectionId: number | null) {
  try {
    let fairHtml = "";
    let memoryMapRaw = "";
    let model = "";

    if (!c.skipAI) {
      const provider = getAIProvider();
      let material = c.text;

      // Long sources: notes per part first, then one combined set of notes.
      if (c.text.length > SINGLE_PASS_CHARS) {
        const chunks = splitIntoChunks(c.text);
        const partNotes: string[] = [];
        for (const [i, chunk] of chunks.entries()) {
          const part = await provider.generateCompletion({
            system: [
              `You are extracting thorough study notes from part ${i + 1} of ${chunks.length} of a source titled "${c.title}".`,
              "Write Markdown: '## ' headings for topics and '- ' bullets underneath.",
              "Keep definitions, key numbers, steps, examples and conclusions. Leave out filler, ads, navigation and references lists.",
              c.isTranscript
                ? "This is a video transcript with [m:ss] timestamps: keep the timestamp of each key point at the end of its bullet."
                : "",
              "Only use what is in this part. No preamble, no closing remarks.",
            ]
              .filter(Boolean)
              .join("\n"),
            prompt: chunk,
            model: c.model,
            temperature: 0.2,
          });
          partNotes.push(`### Part ${i + 1}\n${part.text}`);
          model = part.model;
        }
        material = partNotes.join("\n\n");
      }

      const system = buildFairSystemPrompt(
        "You are Folio AI Desk Assistant, turning a learning SOURCE (an article, paper, document or video transcript) into crisp, memorable Fair Notes for a learner.",
        [
          ...sourceRules(c),
          "- Start with <p><strong>Summary:</strong> …</p> in 2-3 sentences (skip this in COACH MODE).",
          "- Cover the WHOLE source from start to end; do not stop early.",
        ],
      );
      const prompt = [
        `Source: ${c.title}`,
        c.sourceLabel && c.sourceLabel !== c.title
          ? `From: ${c.sourceLabel}`
          : "",
        `Binder: ${c.binderTitle}`,
        `Requested Mode: ${c.mode} — ${FAIR_MODE_GUIDANCE[c.mode]}`,
        "",
        c.text.length > SINGLE_PASS_CHARS
          ? "--- NOTES FROM EACH PART OF THE SOURCE ---"
          : c.isTranscript
            ? "--- TRANSCRIPT ---"
            : "--- SOURCE TEXT ---",
        material,
      ]
        .filter((l) => l !== "")
        .join("\n");

      const completion = await provider.generateCompletion({
        system,
        prompt,
        jsonMode: true,
        model: c.model,
        temperature: 0.3,
      });
      model = completion.model;
      const parsed = parseJsonFromAI<{
        citations?: unknown;
        fairHtml?: unknown;
        memoryMap?: unknown;
      }>(completion.text);
      fairHtml = sanitizeFairHtml(
        typeof parsed.fairHtml === "string" ? parsed.fairHtml : "",
      );
      if (!fairHtml) {
        return NextResponse.json(
          {
            error:
              "AI returned empty notes. Try again or choose another model.",
          },
          { status: 502 },
        );
      }
      fairHtml = citedNotes(fairHtml, parsed.citations, c.text);
      if (c.mode !== "coach") {
        memoryMapRaw = serializeMemoryMap(normalizeMemoryMap(parsed.memoryMap));
      }
    }

    const [{ maxOrder }] = await db
      .select({ maxOrder: sql<number>`coalesce(max(${pages.sortOrder}), -1)` })
      .from(pages)
      .where(
        and(
          eq(pages.binderId, c.binderId),
          sectionId == null
            ? isNull(pages.sectionId)
            : eq(pages.sectionId, sectionId),
        ),
      );

    const [page] = await db
      .insert(pages)
      .values({
        binderId: c.binderId,
        sectionId,
        title: c.title,
        roughContent: markdownToHtml(c.text),
        fairContent: fairHtml,
        memoryMap: memoryMapRaw,
        sourceUrl: c.sourceUrl,
        sourceLabel: c.sourceLabel,
        tabColor: "none",
        // Notes written: the next step is studying them.
        status: fairHtml ? "reviewing" : "rough",
        sortOrder: Number(maxOrder) + 1,
        updatedAt: new Date(),
      })
      .returning();

    revalidatePath("/");
    return NextResponse.json({ page, model });
  } catch (err) {
    if (err instanceof AIProviderError) {
      const limited = err.status === 429;
      return NextResponse.json(
        {
          error: limited ? LIMIT_MESSAGE : err.message,
          code: limited ? "limit" : err.code,
        },
        { status: err.status },
      );
    }
    console.error("source notes failed", err);
    const msg =
      err instanceof Error
        ? err.message
        : "Failed to make notes from this source.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* ------------------------------------------------------------------ */
/* Section with one page per part (streams progress as NDJSON)         */
/* ------------------------------------------------------------------ */

const LIMIT_MESSAGE =
  "The AI model's usage limit is reached (free models have a limit per day). Pick another model in AI Settings, or try again later.";

/** Errors that will not go away by retrying the next part. */
function isStopError(err: unknown): err is AIProviderError {
  return (
    err instanceof AIProviderError &&
    (err.code === "missing_key" || err.status === 429)
  );
}

interface PartResult {
  title: string;
  summary: string;
  fairHtml: string;
  memoryMap: string;
  failed: boolean;
}

function fallbackTitle(part: PlannedPage, index: number): string {
  const chapters = part.chapters.map(cleanChapterTitle).filter(Boolean);
  if (chapters.length === 0) return `Part ${index + 1}`;
  if (chapters.length === 1) return chapters[0];
  return `${chapters[0]} & ${chapters.length - 1} more`;
}

async function writePart(
  c: Common,
  part: PlannedPage,
  index: number,
  total: number,
): Promise<PartResult> {
  const provider = getAIProvider();
  const system = buildFairSystemPrompt(
    "You are Folio AI Desk Assistant, turning ONE PART of a long learning source (a lecture, course, book or paper) into crisp, memorable Fair Notes for a learner. Each part becomes its own notebook page.",
    [
      ...sourceRules(c),
      "- Cover everything in this part from start to end. Do not summarise other parts.",
      part.chapters.length > 0
        ? "- The part has chapters marked '## …': use one <h2> per chapter, in order, with the chapter's start timestamp if known."
        : "",
      '- Also add two top-level JSON keys: "title" (a clear 2-7 word page title for this part, no "Part N") and "summary" (one sentence on what this part teaches).',
    ].filter(Boolean),
  );
  const prompt = [
    `Source: ${c.title}`,
    `This is part ${index + 1} of ${total}${part.startStamp ? `, starting at ${part.startStamp}` : ""}.`,
    part.chapters.length
      ? `Chapters in this part: ${part.chapters.map(cleanChapterTitle).join("; ")}`
      : "",
    `Requested Mode: ${c.mode} — ${FAIR_MODE_GUIDANCE[c.mode]}`,
    "",
    c.isTranscript
      ? "--- TRANSCRIPT (THIS PART) ---"
      : "--- SOURCE TEXT (THIS PART) ---",
    part.text,
  ]
    .filter((l) => l !== "")
    .join("\n");

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await provider.generateCompletion({
        system,
        prompt,
        jsonMode: true,
        model: c.model,
        temperature: 0.3,
      });
      const parsed = parseJsonFromAI<{
        citations?: unknown;
        title?: unknown;
        summary?: unknown;
        fairHtml?: unknown;
        memoryMap?: unknown;
      }>(completion.text);
      const fairHtml = sanitizeFairHtml(
        typeof parsed.fairHtml === "string" ? parsed.fairHtml : "",
      );
      if (!fairHtml) throw new Error("empty notes");
      const title =
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title
              .trim()
              .replace(/^part\s+\d+\s*[:.\-–]\s*/i, "")
              .slice(0, 120)
          : fallbackTitle(part, index);
      return {
        title,
        summary:
          typeof parsed.summary === "string"
            ? parsed.summary.trim().slice(0, 400)
            : "",
        fairHtml: citedNotes(fairHtml, parsed.citations, part.text),
        memoryMap:
          c.mode === "coach"
            ? ""
            : serializeMemoryMap(normalizeMemoryMap(parsed.memoryMap)),
        failed: false,
      };
    } catch (err) {
      // A bad key or a used-up quota will not fix itself: stop.
      if (isStopError(err)) throw err;
      lastError = err;
    }
  }
  console.error(`source notes: part ${index + 1} failed`, lastError);
  return {
    title: fallbackTitle(part, index),
    summary: "",
    fairHtml: "",
    memoryMap: "",
    failed: true,
  };
}

function overviewHtml(
  c: Common,
  plan: PlannedPage[],
  results: PartResult[],
  pageTitles: string[],
) {
  const items = plan
    .map((part, i) => {
      const stamp = part.startStamp
        ? ` <code>${escapeHtml(part.startStamp)}</code>`
        : "";
      const summary = results[i]?.summary
        ? ` ${escapeHtml(results[i].summary)}`
        : "";
      return `<li><p><strong>${escapeHtml(pageTitles[i])}</strong>${stamp}${summary ? " —" + summary : ""}</p></li>`;
    })
    .join("");
  const where = c.sourceUrl
    ? `<p><strong>Source:</strong> <a href="${escapeHtml(c.sourceUrl)}">${escapeHtml(c.title)}</a></p>`
    : `<p><strong>Source:</strong> ${escapeHtml(c.sourceLabel || c.title)}</p>`;
  return `${where}<h2>What's in this section</h2><p>${plan.length} pages, in order:</p><ol>${items}</ol>`;
}

function sectionLayout(request: Request, c: Common, plan: PlannedPage[]) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) =>
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      let stopReason = "";
      try {
        const results: PartResult[] = new Array(plan.length);
        if (c.skipAI) {
          plan.forEach((part, i) => {
            results[i] = {
              title: fallbackTitle(part, i),
              summary: "",
              fairHtml: "",
              memoryMap: "",
              failed: false,
            };
          });
        } else {
          let done = 0;
          let next = 0;
          let stop: AIProviderError | null = null;
          send({ type: "progress", done, total: plan.length });
          const worker = async () => {
            while (next < plan.length && !stop && !request.signal.aborted) {
              const i = next++;
              try {
                results[i] = await writePart(c, plan[i], i, plan.length);
              } catch (err) {
                if (!isStopError(err)) throw err;
                stop = err;
                break;
              }
              done++;
              send({
                type: "progress",
                done,
                total: plan.length,
                title: results[i].title,
              });
            }
          };
          await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, plan.length) }, worker),
          );
          if (request.signal.aborted) return;
          plan.forEach((part, i) => {
            results[i] ??= {
              title: fallbackTitle(part, i),
              summary: "",
              fairHtml: "",
              memoryMap: "",
              failed: true,
            };
          });
          const stopped = stop as AIProviderError | null;
          if (results.every((r) => r.failed)) {
            send({
              type: "error",
              error: stopped
                ? stopped.code === "missing_key"
                  ? stopped.message
                  : LIMIT_MESSAGE
                : "The AI couldn't write notes for this source. Try again or choose another model in AI Settings.",
              code:
                stopped?.code === "missing_key"
                  ? "missing_key"
                  : stopped
                    ? "limit"
                    : undefined,
            });
            return;
          }
          if (stopped) stopReason = LIMIT_MESSAGE;
        }

        // Page titles: numbered so the order is obvious in the sidebar.
        const pad = String(plan.length).length;
        const pageTitles = results.map(
          (r, i) => `${String(i + 1).padStart(pad, "0")}. ${r.title}`,
        );

        const saved = db.transaction((tx) => {
          const sectionCount = tx
            .select({ n: sql<number>`count(*)` })
            .from(sections)
            .where(eq(sections.binderId, c.binderId))
            .get();
          const maxOrder = tx
            .select({
              m: sql<number>`coalesce(max(${sections.sortOrder}), -1)`,
            })
            .from(sections)
            .where(eq(sections.binderId, c.binderId))
            .get();
          const section = tx
            .insert(sections)
            .values({
              binderId: c.binderId,
              title: c.title.slice(0, 120),
              color:
                SECTION_COLORS[
                  Number(sectionCount?.n ?? 0) % SECTION_COLORS.length
                ].hex,
              sortOrder: Number(maxOrder?.m ?? -1) + 1,
            })
            .returning()
            .get();
          const base = {
            binderId: c.binderId,
            sectionId: section.id,
            sourceUrl: c.sourceUrl,
            sourceLabel: c.sourceLabel,
            tabColor: "none" as const,
            updatedAt: new Date(),
          };
          const overview = tx
            .insert(pages)
            .values({
              ...base,
              title: "Overview",
              status: c.skipAI ? ("rough" as const) : ("reviewing" as const),
              roughContent: overviewHtml(c, plan, results, pageTitles),
              fairContent: overviewHtml(c, plan, results, pageTitles),
              memoryMap: "",
              sortOrder: 0,
            })
            .returning()
            .get();
          plan.forEach((part, i) => {
            tx.insert(pages)
              .values({
                ...base,
                title: pageTitles[i],
                status: results[i].fairHtml
                  ? ("reviewing" as const)
                  : ("rough" as const),
                roughContent: markdownToHtml(part.text),
                fairContent: results[i].fairHtml,
                memoryMap: results[i].memoryMap,
                sortOrder: i + 1,
              })
              .run();
          });
          return { sectionId: section.id, overviewId: overview.id };
        });

        revalidatePath("/");
        send({
          type: "done",
          binderId: c.binderId,
          sectionId: saved.sectionId,
          pageId: saved.overviewId,
          pages: plan.length,
          failed: results.filter((r) => r.failed).length,
          stopped: stopReason || undefined,
        });
      } catch (err) {
        if (err instanceof AIProviderError) {
          send({ type: "error", error: err.message, code: err.code });
        } else {
          console.error("source notes (section) failed", err);
          send({
            type: "error",
            error: err instanceof Error ? err.message : "Failed to make notes.",
          });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // client went away
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
