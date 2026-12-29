export const BINDER_COLORS = [
  { name: "Highlighter", hex: "#FFD23F" },
  { name: "Bubblegum", hex: "#FF6B8B" },
  { name: "Sky", hex: "#5CA8FF" },
  { name: "Mint", hex: "#4ADE80" },
  { name: "Lilac", hex: "#B9A6FF" },
  { name: "Tangerine", hex: "#FF9F43" },
  { name: "Aqua", hex: "#2DD4BF" },
  { name: "Ink", hex: "#111111" },
] as const;

export const SECTION_COLORS = [
  { name: "Sky", hex: "#5CA8FF" },
  { name: "Mint", hex: "#4ADE80" },
  { name: "Highlighter", hex: "#FFD23F" },
  { name: "Bubblegum", hex: "#FF6B8B" },
  { name: "Lilac", hex: "#B9A6FF" },
  { name: "Tangerine", hex: "#FF9F43" },
] as const;

export type PageStatus = "rough" | "reviewing" | "solid";

export type PaperStyle = "plain" | "lined" | "dot-grid";

export type PageEditMode = "rough" | "fair" | "split";

export type TabColor = "none" | "yellow" | "red" | "blue" | "green";

export type StickyNoteColor = "yellow" | "pink" | "blue";

export const PAPER_STYLES: { id: PaperStyle; label: string }[] = [
  { id: "plain", label: "Plain" },
  { id: "lined", label: "Lined" },
  { id: "dot-grid", label: "Dot Grid" },
];

export const PAGE_EDIT_MODES: { id: PageEditMode; label: string }[] = [
  { id: "rough", label: "Rough Draft" },
  { id: "fair", label: "Fair Notes" },
  { id: "split", label: "Split Rewrite" },
];

export const TAB_COLOR_META: Record<
  TabColor,
  {
    label: string;
    shortLabel: string;
    swatchClass: string;
    flagBgClass: string;
    flagBorderClass: string;
    flagTextClass: string;
    stripHex: string;
  }
> = {
  none: {
    label: "None",
    shortLabel: "None",
    swatchClass: "bg-surface",
    flagBgClass: "bg-surface",
    flagBorderClass: "border-ink",
    flagTextClass: "text-ink",
    stripHex: "transparent",
  },
  yellow: {
    label: "Revisit",
    shortLabel: "Revisit",
    swatchClass: "bg-nb-yellow",
    flagBgClass: "bg-nb-yellow",
    flagBorderClass: "border-ink",
    flagTextClass: "text-ink",
    stripHex: "#FFD23F",
  },
  red: {
    label: "Tricky / Mistake",
    shortLabel: "Tricky",
    swatchClass: "bg-nb-pink",
    flagBgClass: "bg-nb-pink",
    flagBorderClass: "border-ink",
    flagTextClass: "text-ink",
    stripHex: "#FF6B8B",
  },
  blue: {
    label: "Key Rule",
    shortLabel: "Key Rule",
    swatchClass: "bg-nb-blue",
    flagBgClass: "bg-nb-blue",
    flagBorderClass: "border-ink",
    flagTextClass: "text-ink",
    stripHex: "#5CA8FF",
  },
  green: {
    label: "Cheat Sheet",
    shortLabel: "Cheat Sheet",
    swatchClass: "bg-nb-green",
    flagBgClass: "bg-nb-green",
    flagBorderClass: "border-ink",
    flagTextClass: "text-ink",
    stripHex: "#4ADE80",
  },
};

export const STICKY_NOTE_META: Record<
  StickyNoteColor,
  {
    label: string;
    cardClass: string;
    swatchClass: string;
  }
> = {
  yellow: {
    label: "Yellow",
    cardClass: "border-ink bg-nb-yellow text-ink",
    swatchClass: "bg-nb-yellow border-ink",
  },
  pink: {
    label: "Pink",
    cardClass: "border-ink bg-nb-pink-soft text-ink",
    swatchClass: "bg-nb-pink-soft border-ink",
  },
  blue: {
    label: "Blue",
    cardClass: "border-ink bg-nb-blue-soft text-ink",
    swatchClass: "bg-nb-blue-soft border-ink",
  },
};

export const PAGE_STATUS_META: Record<
  PageStatus,
  {
    label: string;
    description: string;
    dotClass: string;
    badgeClass: string;
  }
> = {
  rough: {
    label: "Rough",
    description: "First-pass capture & unpolished thoughts",
    dotClass: "bg-nb-yellow",
    badgeClass: "border-ink bg-nb-yellow text-ink",
  },
  reviewing: {
    label: "Reviewing",
    description: "Re-reading, refining, and testing clarity",
    dotClass: "bg-nb-blue",
    badgeClass: "border-ink bg-nb-blue text-ink",
  },
  solid: {
    label: "Solid",
    description: "Distilled and reliable reference",
    dotClass: "bg-nb-green",
    badgeClass: "border-ink bg-nb-green text-ink",
  },
};

/** Ink or white text, whichever reads better on a given fill colour. */
export function readableTextOn(hex: string): "#111111" | "#FFFFFF" {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#111111";
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.22 ? "#111111" : "#FFFFFF";
}

export function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasFairNotes(fairContent: string): boolean {
  return stripHtml(fairContent).length > 0;
}

/**
 * Captured but never processed: the page has a rough draft and no Fair
 * notes yet. Rewriting is where the learning happens.
 */
export function needsRewrite(page: {
  roughContent: string;
  fairContent: string;
}): boolean {
  return stripHtml(page.roughContent).length > 0 && !hasFairNotes(page.fairContent);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Converts legacy Phase 1 plain-text notes into clean HTML while leaving
 * existing TipTap HTML content untouched.
 */
export function normalizeRichTextHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (
    /^<(?:p|h[1-6]|ul|ol|blockquote|div|pre|hr|br|mark|strong|em|code|table|thead|tbody|tfoot|tr|th|td|colgroup|col)\b/i.test(
      trimmed
    )
  ) {
    return raw;
  }

  const lines = raw.split(/\r?\n/);
  const blocks: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: string[] = [];

  function flushList() {
    if (!listType || listItems.length === 0) return;
    blocks.push(`<${listType}>${listItems.join("")}</${listType}>`);
    listType = null;
    listItems = [];
  }

  for (const line of lines) {
    const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
    const orderedMatch = line.match(/^\s*\d+\.\s+(.+)$/);

    if (bulletMatch) {
      if (listType === "ol") flushList();
      listType = "ul";
      listItems.push(`<li><p>${escapeHtml(bulletMatch[1])}</p></li>`);
      continue;
    }

    if (orderedMatch) {
      if (listType === "ul") flushList();
      listType = "ol";
      listItems.push(`<li><p>${escapeHtml(orderedMatch[1])}</p></li>`);
      continue;
    }

    flushList();
    if (line.trim() === "") {
      continue;
    }
    blocks.push(`<p>${escapeHtml(line)}</p>`);
  }

  flushList();
  return blocks.join("");
}
