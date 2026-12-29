import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import {
  PAGE_STATUS_META,
  TAB_COLOR_META,
  hasFairNotes,
  stripHtml,
} from "./constants";
import { memoryMapToMarkdown } from "./memoryMap";
import { formatRelativeRevised } from "./revision";

function decodeEntities(text: string): string {
  return text
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

function inlineHtmlToMarkdown(html: string): string {
  let out = html;
  out = out.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**");
  out = out.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, "**$1**");
  out = out.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "*$1*");
  out = out.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, "*$1*");
  out = out.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, "==$1==");
  out = out.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`");
  out = out.replace(/<br\s*\/?>/gi, "\n");
  out = out.replace(/<[^>]+>/g, "");
  return decodeEntities(out).trim();
}

/**
 * Converts TipTap HTML or Phase 1 plain text into readable Markdown.
 */
export function htmlToMarkdown(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (!/^<[a-z]/i.test(trimmed)) {
    return trimmed;
  }

  let md = trimmed;

  // Tables
  md = md.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const rows: string[][] = [];
    const rowMatches = tableInner.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    for (const rowHtml of rowMatches) {
      const cells: string[] = [];
      const cellMatches = rowHtml.match(/<(?:th|td)[^>]*>[\s\S]*?<\/(?:th|td)>/gi) ?? [];
      for (const cellHtml of cellMatches) {
        cells.push(inlineHtmlToMarkdown(cellHtml).replace(/\|/g, "\\|"));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return "";
    const colCount = Math.max(...rows.map((r) => r.length));
    const padRow = (r: string[]) =>
      `| ${Array.from({ length: colCount }, (_, i) => r[i] ?? "").join(" | ")} |`;
    const header = padRow(rows[0]);
    const separator = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;
    const body = rows.slice(1).map(padRow);
    return `${[header, separator, ...body].join("\n")}\n\n`;
  });

  // Task list items
  md = md.replace(
    /<li[^>]*data-checked="(true|false)"[^>]*>([\s\S]*?)<\/li>/gi,
    (_m, checked: string, inner: string) => {
      const box = checked === "true" ? "[x]" : "[ ]";
      const text = inlineHtmlToMarkdown(inner);
      return `- ${box} ${text}\n`;
    }
  );

  // Ordered lists
  md = md.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner: string) => {
    let idx = 1;
    const items = inner.replace(
      /<li[^>]*>([\s\S]*?)<\/li>/gi,
      (_lm, liInner: string) => `${idx++}. ${inlineHtmlToMarkdown(liInner)}\n`
    );
    return `${items}\n`;
  });

  // Bullet / task lists wrappers
  md = md.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner: string) => {
    if (inner.includes("- [")) {
      return `${inner.replace(/<[^>]+>/g, "")}\n`;
    }
    const items = inner.replace(
      /<li[^>]*>([\s\S]*?)<\/li>/gi,
      (_lm, liInner: string) => `- ${inlineHtmlToMarkdown(liInner)}\n`
    );
    return `${items}\n`;
  });

  // Headings
  md = md.replace(
    /<h1[^>]*>([\s\S]*?)<\/h1>/gi,
    (_m, inner: string) => `# ${inlineHtmlToMarkdown(inner)}\n\n`
  );
  md = md.replace(
    /<h2[^>]*>([\s\S]*?)<\/h2>/gi,
    (_m, inner: string) => `## ${inlineHtmlToMarkdown(inner)}\n\n`
  );
  md = md.replace(
    /<h3[^>]*>([\s\S]*?)<\/h3>/gi,
    (_m, inner: string) => `### ${inlineHtmlToMarkdown(inner)}\n\n`
  );

  // Blockquotes
  md = md.replace(
    /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_m, inner: string) => {
      const lines = inlineHtmlToMarkdown(inner)
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => `> ${line}`)
        .join("\n");
      return `${lines}\n\n`;
    }
  );

  // Paragraphs
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, inner: string) => {
    const text = inlineHtmlToMarkdown(inner);
    return text ? `${text}\n\n` : "\n";
  });

  // Cleanup any remaining tags
  md = md.replace(/<[^>]+>/g, "");
  md = decodeEntities(md);
  return md.replace(/\n{3,}/g, "\n\n").trim();
}

export function binderToMarkdown(input: {
  binder: Binder;
  sections: Section[];
  pages: Page[];
  stickyNotes: StickyNote[];
}): string {
  const { binder, sections, pages, stickyNotes } = input;
  const lines: string[] = [];

  lines.push(`# ${binder.title}`);
  if (binder.description.trim()) {
    lines.push("", binder.description.trim());
  }
  lines.push("");

  const pageNumberMap = new Map<number, number>();
  pages.forEach((p, idx) => pageNumberMap.set(p.id, idx + 1));

  const appendPage = (page: Page) => {
    const num = pageNumberMap.get(page.id) ?? 1;
    const statusLabel = PAGE_STATUS_META[page.status].label;
    const tabLabel =
      page.tabColor !== "none"
        ? ` | Tab: ${TAB_COLOR_META[page.tabColor].label}`
        : "";
    const revisedLabel = formatRelativeRevised(page.lastRevisedAt);

    lines.push(`### p.${num} — ${page.title || "Untitled Page"}`);
    lines.push(
      `*Status: ${statusLabel}${tabLabel} | Last revised: ${revisedLabel}*`
    );
    if (page.sourceUrl) {
      const label = (page.sourceLabel || page.sourceUrl).replace(/[[\]]/g, "");
      lines.push(`*Source: [${label}](${page.sourceUrl})*`);
    } else if (page.sourceLabel) {
      lines.push(`*Source: ${page.sourceLabel}*`);
    }
    lines.push("");

    if (hasFairNotes(page.fairContent)) {
      lines.push("#### Fair Notes", "", htmlToMarkdown(page.fairContent), "");
    }

    const mapMd = memoryMapToMarkdown(page.memoryMap);
    if (mapMd) {
      lines.push("#### Memory Map", "", mapMd, "");
    }

    if (stripHtml(page.roughContent).length > 0) {
      lines.push("#### Rough Draft", "", htmlToMarkdown(page.roughContent), "");
    }

    const pageStickies = stickyNotes.filter((n) => n.pageId === page.id);
    if (pageStickies.length > 0) {
      lines.push("#### Margin Sticky Notes", "");
      for (const note of pageStickies) {
        lines.push(`- **[${note.color}]** ${note.content}`);
      }
      lines.push("");
    }
  };

  for (const section of sections) {
    const secPages = pages.filter((p) => p.sectionId === section.id);
    lines.push(`## ${section.title}`, "");
    if (secPages.length === 0) {
      lines.push("*No pages in this section.*", "");
    } else {
      for (const page of secPages) {
        appendPage(page);
      }
    }
  }

  const loosePages = pages.filter((p) => p.sectionId === null);
  if (loosePages.length > 0) {
    lines.push("## Loose Pages", "");
    for (const page of loosePages) {
      appendPage(page);
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "folio-binder";
}

export function downloadBinderMarkdown(input: {
  binder: Binder;
  sections: Section[];
  pages: Page[];
  stickyNotes: StickyNote[];
}): void {
  const markdown = binderToMarkdown(input);
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${slugifyFilename(input.binder.title)}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
