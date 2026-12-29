import { NextResponse } from "next/server";
import {
  SourceError,
  extractFromFile,
  extractFromText,
  extractFromUrl,
} from "@/lib/sources/extract";

/**
 * Step 1 of "New page from source": read a link, an uploaded file or pasted
 * text and return its plain text (no AI involved).
 *
 * - multipart/form-data with `file`
 * - JSON `{ url }`
 * - JSON `{ text, title?, sourceUrl?, isTranscript? }`
 */
export async function POST(request: Request) {
  try {
    const type = request.headers.get("content-type") ?? "";
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Choose a file first." },
          { status: 400 },
        );
      }
      if (file.size > 25 * 1024 * 1024)
        throw new SourceError("PDF exceeds 25 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (form.get("layout") === "binder") {
        const { extractBook } = await import("@/features/markdown/pdf");
        try {
          const book = await extractBook(bytes);
          if (!book.pages.some((p) => p.text.trim()))
            throw new SourceError(
              "This PDF has no readable text. Run OCR on scanned pages first.",
            );
          return NextResponse.json({ book });
        } catch (e) {
          if (e instanceof SourceError) throw e;
          throw new SourceError(
            e instanceof Error && e.message === "PDF_TOO_LONG"
              ? "Split this PDF into smaller files."
              : "Could not read PDF. Check that it is valid and unlocked.",
          );
        }
      }
      const source = await extractFromFile(file.name, bytes);
      // A caption file for a YouTube video keeps the video's link and title.
      const linkedUrl = form.get("sourceUrl");
      const linkedTitle = form.get("title");
      if (typeof linkedUrl === "string" && linkedUrl)
        source.sourceUrl = linkedUrl;
      if (typeof linkedTitle === "string" && linkedTitle) {
        source.title = linkedTitle;
        source.sourceLabel = linkedTitle;
      }
      return NextResponse.json({ source });
    }

    const body = (await request.json()) as {
      url?: string;
      text?: string;
      title?: string;
      sourceUrl?: string;
      isTranscript?: boolean;
    };
    if (typeof body.url === "string" && body.url.trim()) {
      return NextResponse.json({ source: await extractFromUrl(body.url) });
    }
    if (typeof body.text === "string") {
      return NextResponse.json({
        source: extractFromText({
          text: body.text,
          title: body.title,
          sourceUrl: body.sourceUrl,
          isTranscript: body.isTranscript,
        }),
      });
    }
    return NextResponse.json(
      { error: "Give a link, a file or some text." },
      { status: 400 },
    );
  } catch (err) {
    if (err instanceof SourceError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("source extract failed", err);
    return NextResponse.json(
      {
        error: "Couldn't read that source. Try another link or paste the text.",
      },
      { status: 500 },
    );
  }
}
