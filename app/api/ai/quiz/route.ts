import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, sqlite } from "@/db";
import { pages } from "@/db/schema";
import {
  AIProviderError,
  getAIProvider,
  parseJsonFromAI,
} from "@/lib/ai/provider";
import { hasFairNotes, stripHtml } from "@/lib/constants";
import { getStickyNotesByPageId } from "@/lib/queries";

/** Lowercase, straight quotes, single spaces: for "is this quote really in the notes?" */
function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/^[\s"'.,;:…-]+|[\s"'.,;:…-]+$/g, "")
    .trim();
}

/**
 * The quote from the notes a question is based on, only if it really is in
 * the notes. An empty string means the AI's quote could not be found, a sign
 * the question may not come from this page.
 */
function verifiedSource(rawSource: unknown, notes: string): string {
  if (typeof rawSource !== "string") return "";
  const quote = rawSource.trim();
  const needle = normalizeForMatch(quote);
  if (needle.length < 6) return "";
  return normalizeForMatch(notes).includes(needle) ? quote : "";
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: "generate" | "grade" | "replace";
      pageId?: number;
      model?: string;
      /** For "replace": questions to avoid repeating (incl. the rejected one). */
      avoid?: string[];
      questions?: Array<{ id: string; question: string }>;
      answers?: Array<{ id: string; answer: string }>;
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

    const primaryNotes = hasFairNotes(page.fairContent)
      ? stripHtml(page.fairContent)
      : stripHtml(page.roughContent);

    if (!primaryNotes) {
      return NextResponse.json(
        {
          error:
            "This page has no notes yet to generate recall questions from.",
        },
        { status: 400 },
      );
    }

    const stickies = await getStickyNotesByPageId(page.id);
    const contextBlock = [
      `Page Title: ${page.title}`,
      "",
      hasFairNotes(page.fairContent)
        ? "--- FAIR NOTES ---"
        : "--- ROUGH DRAFT ---",
      primaryNotes,
      stickies.length > 0
        ? `\n--- MARGIN STICKY NOTES ---\n${stickies.map((s) => `- ${s.content}`).join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const provider = getAIProvider();

    if (body.action === "grade") {
      const questions = Array.isArray(body.questions) ? body.questions : [];
      const answers = Array.isArray(body.answers) ? body.answers : [];
      if (questions.length === 0) {
        return NextResponse.json(
          { error: "No quiz questions provided to grade." },
          { status: 400 },
        );
      }

      const answerMap = new Map(
        answers.map((a) => [a.id, (a.answer ?? "").trim()]),
      );

      const system = [
        "You are grading active-recall answers strictly against the learner's own notebook page.",
        "Respond ONLY with valid JSON matching:",
        "{",
        '  "summary": "Brief 1-sentence overall assessment",',
        '  "results": [',
        '    { "id": "q1", "verdict": "correct" | "partial" | "missed", "feedback": "What they got right", "missedDetail": "Specific detail from their notes they missed (empty string if complete)" }',
        "  ]",
        "}",
      ].join("\n");

      const prompt = [
        contextBlock,
        "",
        "--- QUESTIONS & USER ANSWERS ---",
        ...questions.map(
          (q) =>
            `[${q.id}] Question: ${q.question}\nUser Answer: ${answerMap.get(q.id) || "(blank)"}`,
        ),
      ].join("\n");

      const completion = await provider.generateCompletion({
        system,
        prompt,
        jsonMode: true,
        model: body.model,
        temperature: 0.2,
      });

      const parsed = parseJsonFromAI<{
        summary?: unknown;
        results?: Array<{
          id?: unknown;
          verdict?: unknown;
          feedback?: unknown;
          missedDetail?: unknown;
        }>;
      }>(completion.text);

      const results = (Array.isArray(parsed.results) ? parsed.results : []).map(
        (r, idx) => ({
          id:
            typeof r.id === "string" && r.id
              ? r.id
              : (questions[idx]?.id ?? `q${idx + 1}`),
          verdict:
            r.verdict === "correct" || r.verdict === "partial"
              ? r.verdict
              : "missed",
          feedback:
            typeof r.feedback === "string"
              ? r.feedback.trim()
              : "Checked against your notes.",
          missedDetail:
            typeof r.missedDetail === "string" ? r.missedDetail.trim() : "",
        }),
      );

      if (
        results.length !== questions.length ||
        new Set(results.map((r) => r.id)).size !== questions.length ||
        results.some((r) => !questions.some((q) => q.id === r.id))
      )
        return NextResponse.json(
          { error: "Incomplete quiz grading. Try again." },
          { status: 502 },
        );
      sqlite.native
        .prepare(
          "INSERT INTO quiz_attempts(page,correct,partial,total,answered) VALUES(?,?,?,?,?)",
        )
        .run(
          pageId,
          results.filter((r) => r.verdict === "correct").length,
          results.filter((r) => r.verdict === "partial").length,
          results.length,
          Date.now(),
        );
      return NextResponse.json({
        summary:
          typeof parsed.summary === "string"
            ? parsed.summary.trim()
            : "Recall check complete.",
        results,
        model: completion.model,
      });
    }

    // Default action: generate (or "replace" one rejected question)
    const isReplace = body.action === "replace";
    const avoid = (Array.isArray(body.avoid) ? body.avoid : [])
      .filter((q): q is string => typeof q === "string" && q.trim() !== "")
      .slice(0, 10);

    const system = [
      isReplace
        ? "You are an active-recall coach writing ONE replacement practical 'why / how / what happens if' question strictly grounded in the learner's notebook page."
        : "You are an active-recall coach creating 2 to 3 practical 'why / how / what happens if' questions strictly grounded in the learner's notebook page.",
      "Do NOT ask trivia outside the provided notes. Every question must be answerable from the notes alone.",
      'For each question, "source" must be an EXACT short quote (5-25 words, copied character for character) from the notes that contains the answer.',
      "Respond ONLY with valid JSON matching:",
      '{ "questions": [{ "id": "q1", "question": "...", "hint": "Optional 1-phrase cue", "source": "exact quote from the notes" }] }',
    ].join("\n");

    const prompt = [
      contextBlock,
      "",
      isReplace
        ? "Write 1 new active-recall question about a DIFFERENT point of these notes."
        : "Generate 2-3 focused active-recall questions testing understanding of these notes.",
      avoid.length > 0
        ? `\nDo NOT repeat or rephrase these questions (the learner rejected or already has them):\n${avoid.map((q) => `- ${q}`).join("\n")}`
        : "",
    ].join("\n");

    const completion = await provider.generateCompletion({
      system,
      prompt,
      jsonMode: true,
      model: body.model,
      temperature: 0.4,
    });

    const parsed = parseJsonFromAI<{
      questions?: Array<{
        id?: unknown;
        question?: unknown;
        hint?: unknown;
        source?: unknown;
      }>;
    }>(completion.text);

    // Ids must be unique across replacements, so they are made here.
    const stamp = Date.now().toString(36);
    const questions = (Array.isArray(parsed.questions) ? parsed.questions : [])
      .slice(0, isReplace ? 1 : 3)
      .map((q, idx) => {
        const text = typeof q.question === "string" ? q.question.trim() : "";
        if (!text) return null;
        return {
          id: `q${idx + 1}-${stamp}`,
          question: text,
          hint: typeof q.hint === "string" ? q.hint.trim() : "",
          source: verifiedSource(q.source, primaryNotes),
        };
      })
      .filter(
        (
          q,
        ): q is {
          id: string;
          question: string;
          hint: string;
          source: string;
        } => q !== null,
      );

    if (questions.length === 0) {
      return NextResponse.json(
        { error: "AI could not generate recall questions. Please try again." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      questions,
      model: completion.model,
    });
  } catch (err) {
    if (err instanceof AIProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const msg = err instanceof Error ? err.message : "Failed to run AI quiz.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
