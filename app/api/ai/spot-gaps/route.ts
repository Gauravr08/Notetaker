import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import {
  AIProviderError,
  getAIProvider,
  parseJsonFromAI,
} from "@/lib/ai/provider";
import { stripHtml, type StickyNoteColor } from "@/lib/constants";
import { getStickyNotesByPageId } from "@/lib/queries";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      pageId?: number;
      model?: string;
    };

    const pageId = Number(body.pageId);
    if (!Number.isFinite(pageId) || pageId <= 0) {
      return NextResponse.json(
        { error: "Valid pageId is required." },
        { status: 400 }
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
    const fairPlain = stripHtml(page.fairContent);

    if (!roughPlain && !fairPlain) {
      return NextResponse.json(
        {
          error:
            "Write some notes in Rough Draft or Fair Notes first so AI can check for gaps.",
        },
        { status: 400 }
      );
    }

    const existingStickies = await getStickyNotesByPageId(page.id);

    const system = [
      "You are a sharp, practical study tutor inspecting a learner's notebook page for gaps, missing steps, vague rules, or common beginner mistakes.",
      "Respond ONLY with valid JSON matching:",
      '{ "tips": [{ "content": "Short actionable margin tip (1-2 sentences)", "color": "blue" | "pink" }] }',
      "Generate 1 or 2 concise, high-signal tips that are NOT already covered by existing sticky notes.",
      'Use "pink" for common mistakes/pitfalls and "blue" for missing steps/key clarifications.',
    ].join("\n");

    const prompt = [
      `Page Title: ${page.title}`,
      roughPlain ? `\n--- ROUGH DRAFT ---\n${roughPlain}` : "",
      fairPlain ? `\n--- FAIR NOTES ---\n${fairPlain}` : "",
      existingStickies.length > 0
        ? `\n--- EXISTING STICKY NOTES ---\n${existingStickies.map((s) => `- ${s.content}`).join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const provider = getAIProvider();
    const completion = await provider.generateCompletion({
      system,
      prompt,
      jsonMode: true,
      model: body.model,
      temperature: 0.4,
    });

    const parsed = parseJsonFromAI<{
      tips?: Array<{ content?: unknown; color?: unknown }>;
    }>(completion.text);

    const rawTips = Array.isArray(parsed.tips) ? parsed.tips.slice(0, 2) : [];
    const validTips = rawTips
      .map((item): { content: string; color: StickyNoteColor } | null => {
        const rawText =
          typeof item?.content === "string" ? item.content.trim() : "";
        if (!rawText) return null;
        const cleanText = rawText.replace(/^✨\s*AI\s*Tip:\s*/i, "").trim();
        const color: StickyNoteColor =
          item?.color === "pink" ? "pink" : "blue";
        return {
          content: `✨ AI Tip: ${cleanText}`,
          color,
        };
      })
      .filter((t): t is { content: string; color: StickyNoteColor } => t !== null);

    if (validTips.length === 0) {
      return NextResponse.json(
        { error: "AI did not return any margin tips. Try again." },
        { status: 502 }
      );
    }

    // Suggestions only: the learner decides which ones become sticky notes.
    return NextResponse.json({
      suggestions: validTips,
      model: completion.model,
    });
  } catch (err) {
    if (err instanceof AIProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    const msg =
      err instanceof Error ? err.message : "Failed to spot note gaps.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
