import "server-only";
import { transcriptToText } from "./transcript";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Text handed to the AI and stored in Rough is capped at this many chars. */
export const SOURCE_MAX_CHARS = 700_000;
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 25_000;
const USER_AGENT = "Mozilla/5.0 (compatible; FolioNotes/1.0; personal study notes)";

export type SourceKind = "web" | "pdf" | "youtube" | "file" | "transcript" | "text";

export interface ExtractedSource {
  kind: SourceKind;
  title: string;
  /** Markdown-ish plain text: paragraphs, "- " lists, "## " headings. */
  text: string;
  sourceUrl: string;
  sourceLabel: string;
  truncated: boolean;
  /** YouTube: the transcript has to be pasted or uploaded next. */
  needsTranscript?: boolean;
}

export class SourceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function finish(
  partial: Omit<ExtractedSource, "truncated" | "text"> & { text: string }
): ExtractedSource {
  const clean = partial.text.replace(/\u0000/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    ...partial,
    title: partial.title.trim().slice(0, 200) || "Untitled source",
    text: clean.slice(0, SOURCE_MAX_CHARS),
    truncated: clean.length > SOURCE_MAX_CHARS,
  };
}

/** PDFs give one line per visual line: rebuild paragraphs. */
function reflowPdfText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/(\w)-\n(?=[a-z])/g, "$1") // de-hyphenate line breaks
    .replace(/[ \t]+/g, " ");
  const blocks = text.split(/\n\s*\n/);
  const paragraphs: string[] = [];
  for (const block of blocks) {
    const joined = block.replace(/\s*\n\s*/g, " ").trim();
    if (!joined) continue;
    if (joined.length <= 1200) {
      paragraphs.push(joined);
      continue;
    }
    // No blank lines (common): split long runs at sentence ends.
    let current = "";
    for (const sentence of joined.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)) {
      if (current && current.length + sentence.length > 900) {
        paragraphs.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) paragraphs.push(current);
  }
  return paragraphs.join("\n\n");
}

/** Readable text from an HTML page (main article only, via Readability). */
async function htmlToText(html: string): Promise<{ title: string; text: string }> {
  const { parseHTML } = await import("linkedom");
  const { Readability } = await import("@mozilla/readability");
  const { document } = parseHTML(html);
  const pageTitle = document.querySelector("title")?.textContent?.trim() ?? "";
  const article = new Readability(document as unknown as Document, {
    charThreshold: 200,
  }).parse();
  const contentHtml = article?.content ?? document.body?.innerHTML ?? "";
  const { document: articleDoc } = parseHTML(`<!doctype html><html><body>${contentHtml}</body></html>`);

  const lines: string[] = [];
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      const text = (child.textContent ?? "").replace(/\s+/g, " ").trim();
      if (/^h[1-6]$/.test(tag)) {
        if (text) lines.push(`## ${text}`);
      } else if (tag === "p" || tag === "blockquote" || tag === "figcaption") {
        if (text) lines.push(tag === "blockquote" ? `> ${text}` : text);
      } else if (tag === "li") {
        if (text) lines.push(`- ${text}`);
      } else if (tag === "pre") {
        const code = child.textContent ?? "";
        if (code.trim()) lines.push("```\n" + code.trimEnd() + "\n```");
      } else if (tag === "tr") {
        const cells = Array.from(child.children).map((c) =>
          (c.textContent ?? "").replace(/\s+/g, " ").replaceAll("|", "/").trim()
        );
        if (cells.some(Boolean)) lines.push(`| ${cells.join(" | ")} |`);
      } else if (!["script", "style", "noscript", "svg", "nav", "footer"].includes(tag)) {
        walk(child);
      }
    }
  };
  walk(articleDoc.body as unknown as Element);

  // Separate list items/table rows with single newlines, the rest with blank lines.
  let out = "";
  lines.forEach((line, i) => {
    const prev = lines[i - 1] ?? "";
    const tight =
      (line.startsWith("- ") && prev.startsWith("- ")) ||
      (line.startsWith("| ") && prev.startsWith("| "));
    out += i === 0 ? line : tight ? `\n${line}` : `\n\n${line}`;
  });
  return { title: article?.title?.trim() || pageTitle, text: out };
}

async function pdfToText(bytes: Uint8Array): Promise<{ title: string; text: string; pages: number }> {
  const { extractText, getDocumentProxy, getMeta } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  let title = "";
  try {
    const meta = await getMeta(pdf);
    const t = (meta.info as unknown as Record<string, unknown> | undefined)?.Title;
    title = typeof t === "string" ? t.trim() : "";
  } catch {
    // no metadata
  }
  return { title, text: reflowPdfText(Array.isArray(text) ? text.join("\n\n") : text), pages: totalPages };
}

/* ------------------------------------------------------------------ */
/* Transcripts (YouTube "Show transcript" copy, .vtt, .srt)            */
/* ------------------------------------------------------------------ */

export { transcriptToText };

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

export function youTubeId(url: URL): string | null {
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  if (host === "youtu.be") return url.pathname.slice(1).split("/")[0] || null;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const m = /^\/(shorts|live|embed)\/([\w-]{6,})/.exec(url.pathname);
    if (m) return m[2];
  }
  return null;
}

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Only public http(s) addresses: never the local machine or local network. */
async function assertPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SourceError("Only http(s) links can be read.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new SourceError("Links to this computer or the local network can't be read.");
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new SourceError("Couldn't find that website. Check the link.");
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new SourceError("Links to this computer or the local network can't be read.");
  }
}

async function fetchPublic(startUrl: URL): Promise<{ res: Response; finalUrl: URL }> {
  let url = startUrl;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).catch((err: unknown) => {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      throw new SourceError(timedOut ? "The website took too long to respond." : "Couldn't reach that website.", 502);
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    return { res, finalUrl: url };
  }
  throw new SourceError("Too many redirects.", 502);
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_DOWNLOAD_BYTES) throw new SourceError("That file is too large (over 25 MB).");
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DOWNLOAD_BYTES) {
      await reader.cancel();
      throw new SourceError("That file is too large (over 25 MB).");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

const isPdfBytes = (b: Uint8Array) =>
  b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

export async function extractFromUrl(rawUrl: string): Promise<ExtractedSource> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new SourceError("That doesn't look like a valid link.");
  }

  // YouTube: title from the official oEmbed endpoint; transcript comes from the user.
  const videoId = youTubeId(url);
  if (videoId) {
    const canonical = `https://www.youtube.com/watch?v=${videoId}`;
    let title = "YouTube video";
    try {
      const r = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonical)}`,
        { signal: AbortSignal.timeout(10_000) }
      );
      if (r.ok) {
        const j = (await r.json()) as { title?: string; author_name?: string };
        if (j.title) title = j.author_name ? `${j.title} (${j.author_name})` : j.title;
      }
    } catch {
      // title stays generic
    }
    return {
      ...finish({ kind: "youtube", title, text: "", sourceUrl: canonical, sourceLabel: title }),
      needsTranscript: true,
    };
  }

  // arXiv: read the full paper PDF, and take the real title from the
  // abstract page (the PDF itself usually has no title metadata).
  let knownTitle = "";
  const arxivId = /(^|\.)arxiv\.org$/.test(url.hostname)
    ? /^\/(?:abs|pdf)\/(.+?)(?:\.pdf)?$/.exec(url.pathname)?.[1]
    : undefined;
  if (arxivId) {
    try {
      const abs = await fetchPublic(new URL(`https://arxiv.org/abs/${arxivId}`));
      if (abs.res.ok) {
        const html = new TextDecoder().decode(await readCapped(abs.res));
        const meta = /<meta\s+name="citation_title"\s+content="([^"]+)"/i.exec(html)?.[1];
        if (meta) {
          const { parseHTML } = await import("linkedom");
          // decode HTML entities in the title
          knownTitle = parseHTML(`<p>${meta}</p>`).document.querySelector("p")?.textContent?.trim() ?? "";
        }
      }
    } catch {
      // fall back to the PDF's own title
    }
    url = new URL(`https://arxiv.org/pdf/${arxivId}`);
  }

  const { res, finalUrl } = await fetchPublic(url);
  if (!res.ok) {
    throw new SourceError(
      res.status === 401 || res.status === 403
        ? "That page needs a login or blocks automated reading. Download it and use the File tab, or paste the text."
        : `The website answered with an error (${res.status}).`,
      502
    );
  }
  const bytes = await readCapped(res);
  const type = (res.headers.get("content-type") ?? "").toLowerCase();

  if (type.includes("pdf") || isPdfBytes(bytes)) {
    const pdf = await pdfToText(bytes);
    if (!pdf.text.trim()) {
      throw new SourceError("This PDF has no readable text (it may be scanned images).");
    }
    const fallbackTitle = decodeURIComponent(finalUrl.pathname.split("/").pop() ?? "").replace(/\.pdf$/i, "");
    const title = knownTitle || pdf.title || fallbackTitle || finalUrl.hostname;
    return finish({ kind: "pdf", title, text: pdf.text, sourceUrl: rawUrl.trim(), sourceLabel: title });
  }

  const body = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (type.includes("html") || /^\s*<(!doctype|html)/i.test(body)) {
    const page = await htmlToText(body);
    if (page.text.trim().length < 200) {
      throw new SourceError(
        "Couldn't find readable text on that page (it may need JavaScript or a login). Paste the text instead."
      );
    }
    const title = page.title || finalUrl.hostname;
    return finish({ kind: "web", title, text: page.text, sourceUrl: rawUrl.trim(), sourceLabel: title });
  }
  if (type.startsWith("text/") || type.includes("markdown") || type === "") {
    const title = decodeURIComponent(finalUrl.pathname.split("/").pop() ?? "") || finalUrl.hostname;
    return finish({ kind: "web", title, text: body, sourceUrl: rawUrl.trim(), sourceLabel: title });
  }
  throw new SourceError(`Can't read this kind of file (${type || "unknown type"}).`);
}

/* ------------------------------------------------------------------ */
/* Uploaded files                                                      */
/* ------------------------------------------------------------------ */

export async function extractFromFile(name: string, bytes: Uint8Array): Promise<ExtractedSource> {
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw new SourceError("That file is too large (over 25 MB).");
  const lower = name.toLowerCase();
  const baseTitle = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();

  if (lower.endsWith(".pdf") || isPdfBytes(bytes)) {
    const pdf = await pdfToText(bytes);
    if (!pdf.text.trim()) throw new SourceError("This PDF has no readable text (it may be scanned images).");
    return finish({ kind: "file", title: pdf.title || baseTitle, text: pdf.text, sourceUrl: "", sourceLabel: name });
  }
  if (lower.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    if (!value.trim()) throw new SourceError("That Word document has no text.");
    return finish({ kind: "file", title: baseTitle, text: value, sourceUrl: "", sourceLabel: name });
  }
  if (lower.endsWith(".doc")) {
    throw new SourceError("Old .doc files aren't supported. Save it as .docx or PDF first.");
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (lower.endsWith(".vtt") || lower.endsWith(".srt")) {
    return finish({ kind: "transcript", title: baseTitle, text: transcriptToText(text), sourceUrl: "", sourceLabel: name });
  }
  if (/\.(txt|md|markdown)$/.test(lower)) {
    return finish({ kind: "file", title: baseTitle, text, sourceUrl: "", sourceLabel: name });
  }
  throw new SourceError("Supported files: PDF, Word (.docx), .txt, .md, and caption files (.vtt, .srt).");
}

/** Pasted text, e.g. a YouTube transcript or an article you copied. */
export function extractFromText(input: {
  text: string;
  title?: string;
  sourceUrl?: string;
  isTranscript?: boolean;
}): ExtractedSource {
  const raw = input.text ?? "";
  if (!raw.trim()) throw new SourceError("Paste some text first.");
  let sourceUrl = "";
  if (input.sourceUrl?.trim()) {
    try {
      const u = new URL(input.sourceUrl.trim());
      if (u.protocol === "http:" || u.protocol === "https:") sourceUrl = u.toString();
    } catch {
      // ignore invalid link
    }
  }
  const text = input.isTranscript ? transcriptToText(raw) : raw;
  const title = input.title?.trim() || raw.trim().split("\n")[0].slice(0, 80);
  return finish({
    kind: input.isTranscript ? "transcript" : "text",
    title,
    text,
    sourceUrl,
    sourceLabel: input.title?.trim() || (sourceUrl ? new URL(sourceUrl).hostname : "Pasted text"),
  });
}
