import { verifiedQuotes } from "@/features/ai/stream";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { binders, pages, sections } from "@/db/schema";
import {
  AIProviderError,
  getAIProvider,
  parseJsonFromAI,
  sanitizeFairHtml,
} from "@/lib/ai/provider";
import {
  FAIR_MODE_GUIDANCE,
  buildFairSystemPrompt,
  type OrganizeFairMode,
} from "@/lib/ai/fairNotes";
import { stripHtml } from "@/lib/constants";
import { normalizeMemoryMap } from "@/lib/memoryMap";
import { getStickyNotesByPageId } from "@/lib/queries";

export type { OrganizeFairMode } from "@/lib/ai/fairNotes";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      pageId?: number;
      mode?: OrganizeFairMode;
      customPrompt?: string;
      model?: string;
    };

    const pageId = Number(body.pageId);
    if (!Number.isFinite(pageId) || pageId <= 0) {
      return NextResponse.json(
        { error: "Valid pageId is required." },
        { status: 400 },
      );
    }

    const [page] = await db
      .select()
      .from(pages)
      .where(eq(pages.id, pageId))
      .limit(1);

    if (!page) {
      return NextResponse.json({ error: "Page not found." }, { status: 404 });
    }

    const roughPlain = stripHtml(page.roughContent);
    if (!roughPlain) {
      return NextResponse.json(
        {
          error:
            "This page's Rough Draft is empty. Add some rough notes first so AI has material to organize.",
        },
        { status: 400 },
      );
    }

    const [binder] = await db
      .select()
      .from(binders)
      .where(eq(binders.id, page.binderId))
      .limit(1);

    const section =
      page.sectionId != null
        ? ((
            await db
              .select()
              .from(sections)
              .where(eq(sections.id, page.sectionId))
              .limit(1)
          )[0] ?? null)
        : null;

    const pageStickies = await getStickyNotesByPageId(page.id);
    const mode: OrganizeFairMode = body.mode ?? "auto";
    const customPrompt = body.customPrompt?.trim() || "";

    const modeGuidance = FAIR_MODE_GUIDANCE;

    const sources = [roughPlain, ...pageStickies.map((n) => n.content)];
    const system = buildFairSystemPrompt(
      "You are Folio AI Desk Assistant, helping a learner turn messy Rough Draft notebook scribbles into crisp, memorable Fair Notes.",
      [
        "Add a citations array as another top-level JSON property. For each key point give {source:1,quote:'exact excerpt from the source, 8-260 characters'}. Use integer source numbers shown below and exact text only. Do not invent quotes.",
      ],
    );

    const prompt = [
      `Binder: ${binder?.title ?? "Notebook"}`,
      `Section: ${section?.title ?? "Loose Pages"}`,
      `Page Title: ${page.title}`,
      `Requested Mode: ${mode} — ${modeGuidance[mode]}`,
      customPrompt ? `User Instruction: ${customPrompt}` : "",
      "",
      "--- SOURCE 1: ROUGH DRAFT NOTES ---",
      roughPlain,
      "",
      pageStickies.length > 0
        ? [
            "--- MARGIN STICKY NOTES ---",
            ...pageStickies.map(
              (n, i) => `Source ${i + 2}: (${n.color}) ${n.content}`,
            ),
          ].join("\n")
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const provider = getAIProvider();
    async function generate(onToken?: (token: string) => void) {
      const completion = await provider.generateCompletion({
        onToken,
        signal: request.signal,
        system,
        prompt,
        jsonMode: true,
        model: body.model,
        temperature: 0.3,
      });

      const parsed = parseJsonFromAI<{
        citations?: unknown;
        fairHtml?: unknown;
        memoryMap?: unknown;
      }>(completion.text);

      const rawHtml =
        typeof parsed.fairHtml === "string" ? parsed.fairHtml : "";
      const fairHtml = sanitizeFairHtml(rawHtml);
      if (!fairHtml) {
        return NextResponse.json(
          { error: "AI returned empty Fair Notes HTML. Please try again." },
          { status: 502 },
        );
      }

      // Coach mode is an outline to fill in: never replace the memory map.
      const memoryMap =
        mode === "coach" ? null : normalizeMemoryMap(parsed.memoryMap);

      return NextResponse.json({
        fairHtml,
        memoryMap,
        model: completion.model,
        citations: verifiedQuotes(parsed.citations, sources),
        sourceLabel: page?.sourceLabel || page?.title,
        sourceUrl: page?.sourceUrl?.match(/^https?:\/\//i)
          ? page.sourceUrl
          : "",
      });
    }
    if (!request.headers.get("accept")?.includes("application/x-ndjson"))
      return await generate();
    return new Response(
      new ReadableStream({
        async start(controller) {
          const encoder = new TextEncoder();
          const send = (data: unknown) => {
            if (!request.signal.aborted)
              controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
          };
          try {
            const result = await generate((token) => send({ token }));
            send({ result: await result.json() });
          } catch (error) {
            send({
              result: {
                error:
                  error instanceof AIProviderError
                    ? error.message
                    : "Preview interrupted. Try again.",
                code: error instanceof AIProviderError ? error.code : undefined,
              },
            });
          } finally {
            if (!request.signal.aborted) controller.close();
          }
        },
      }),
      {
        headers: {
          "Content-Type": "application/x-ndjson",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (err) {
    if (err instanceof AIProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const msg =
      err instanceof Error ? err.message : "Failed to organize Fair Notes.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
