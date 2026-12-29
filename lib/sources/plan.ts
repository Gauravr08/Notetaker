/**
 * Splits a long source into pages for "New page from a source".
 * Pure: used by the server route and by the modal (to show the page count).
 */

/** Above this size a source is offered as a section with several pages. */
export const SPLIT_THRESHOLD_CHARS = 30_000;
/** Target page size: about 15-20 minutes of a lecture. */
const PAGE_TARGET_CHARS = 16_000;
const PAGE_MAX_CHARS = 24_000;

export interface PlannedPage {
  /** Chapter titles inside this page (from "## " headings), if any. */
  chapters: string[];
  text: string;
  /** First "[m:ss]" timestamp in the page, if any. */
  startStamp: string | null;
}

function firstStamp(text: string): string | null {
  return /\*\*\[((?:\d+:)?\d+:\d{2})\]\*\*/.exec(text)?.[1] ?? null;
}

function splitByParagraphs(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of text.split(/\n\s*\n/)) {
    if (cur && cur.length + para.length + 2 > max) {
      out.push(cur);
      cur = "";
    }
    if (para.length > max) {
      for (let i = 0; i < para.length; i += max) out.push(para.slice(i, i + max));
      continue;
    }
    cur = cur ? `${cur}\n\n${para}` : para;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Chapter title without the "Chapter 12:" prefix. */
export function cleanChapterTitle(heading: string): string {
  return heading.replace(/^chapter\s+\d+\s*[:.\-–]\s*/i, "").trim();
}

export function planSourcePages(text: string): PlannedPage[] {
  const body = text.trim();
  if (!body) return [];

  // Blocks: one per "## " heading (plus any text before the first heading).
  const blocks: { title: string | null; text: string }[] = [];
  for (const piece of body.split(/\n(?=## )/)) {
    const m = /^## (.+)\n?/.exec(piece);
    blocks.push({ title: m ? m[1].trim() : null, text: piece.trim() });
  }
  const hasChapters = blocks.filter((b) => b.title).length >= 2;

  if (!hasChapters) {
    const size = body.length <= PAGE_MAX_CHARS ? PAGE_MAX_CHARS : PAGE_TARGET_CHARS;
    return splitByParagraphs(body, size).map((t) => ({
      chapters: [],
      text: t,
      startStamp: firstStamp(t),
    }));
  }

  // Group consecutive chapters into pages of roughly PAGE_TARGET_CHARS.
  const pages: PlannedPage[] = [];
  let cur: PlannedPage | null = null;
  const close = () => {
    if (cur && cur.text.trim()) pages.push(cur);
    cur = null;
  };
  for (const block of blocks) {
    if (block.text.length > PAGE_MAX_CHARS) {
      // One huge chapter: its own pages.
      close();
      const parts = splitByParagraphs(block.text, PAGE_TARGET_CHARS);
      parts.forEach((t, i) => {
        const chapter = block.title
          ? parts.length > 1
            ? `${block.title} (part ${i + 1})`
            : block.title
          : null;
        pages.push({
          chapters: chapter ? [chapter] : [],
          text: t,
          startStamp: firstStamp(t),
        });
      });
      continue;
    }
    const c: PlannedPage | null = cur;
    if (c && c.text.length + block.text.length > PAGE_TARGET_CHARS) close();
    if (!cur) cur = { chapters: [], text: "", startStamp: null };
    const page: PlannedPage = cur;
    if (block.title) page.chapters.push(block.title);
    page.text = page.text ? `${page.text}\n\n${block.text}` : block.text;
    page.startStamp ??= firstStamp(block.text);
  }
  close();
  return pages;
}
