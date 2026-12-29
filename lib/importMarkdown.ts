import {
  PAGE_STATUS_META,
  TAB_COLOR_META,
  type PageStatus,
  type StickyNoteColor,
  type TabColor,
} from "./constants";
import { markdownToHtml } from "./markdownToHtml";

export interface ImportedPage {
  title: string;
  roughHtml: string;
  fairHtml: string;
  status: PageStatus;
  tabColor: TabColor;
  stickies: { color: StickyNoteColor; content: string }[];
  sourceUrl?: string;
  sourceLabel?: string;
}

export interface ImportedBinder {
  title: string;
  description: string;
  /** Pages grouped by section title; `null` = loose pages. */
  groups: { sectionTitle: string | null; pages: ImportedPage[] }[];
  /** True when the file was a Folio "Export .md" file. */
  isFolioExport: boolean;
}

const LOOSE_PAGES_TITLE = "loose pages";
const STICKY_COLORS: StickyNoteColor[] = ["yellow", "pink", "blue"];

function stripFrontMatter(text: string): string {
  return text.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
}

function titleFromFileName(fileName: string): string {
  return (
    fileName
      .replace(/\.(md|markdown|txt)$/i, "")
      .replace(/[-_]+/g, " ")
      .trim() || "Imported page"
  );
}

function findStatus(label: string): PageStatus {
  const l = label.trim().toLowerCase();
  for (const [key, meta] of Object.entries(PAGE_STATUS_META)) {
    if (meta.label.toLowerCase() === l || key === l) return key as PageStatus;
  }
  return "rough";
}

function findTab(label: string): TabColor {
  const l = label.trim().toLowerCase();
  for (const [key, meta] of Object.entries(TAB_COLOR_META)) {
    if (meta.label.toLowerCase() === l || key === l) return key as TabColor;
  }
  return "none";
}

/** Folio export: "### p.3 — Title" page headings under "## Section". */
const FOLIO_PAGE = /^### p\.\d+\s+[—-]\s+(.*)$/;

function parseFolioExport(text: string, fileName: string): ImportedBinder {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let title = titleFromFileName(fileName);
  const descLines: string[] = [];
  const groups: ImportedBinder["groups"] = [];
  let group: ImportedBinder["groups"][number] | null = null;
  let page: ImportedPage | null = null;
  let block: "fair" | "rough" | "map" | "stickies" | null = null;
  let buffers: { fair: string[]; rough: string[] } = { fair: [], rough: [] };
  let seenSection = false;

  // Page notes can contain their own "## Heading" lines. A real section
  // heading is always followed by a page heading, the empty-section note,
  // another section heading, or the end of the file.
  const isSectionHeading = (idx: number): boolean => {
    if (!/^## /.test(lines[idx])) return false;
    let j = idx + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    if (j >= lines.length) return true;
    return (
      FOLIO_PAGE.test(lines[j]) ||
      lines[j].trim() === "*No pages in this section.*" ||
      isSectionHeading(j)
    );
  };

  const finishPage = () => {
    if (!page) return;
    page.fairHtml = markdownToHtml(buffers.fair.join("\n").trim());
    page.roughHtml = markdownToHtml(buffers.rough.join("\n").trim());
    page = null;
    block = null;
    buffers = { fair: [], rough: [] };
  };

  for (const [idx, line] of lines.entries()) {
    if (!seenSection && /^# /.test(line)) {
      title = line.slice(2).trim() || title;
      continue;
    }
    const section = isSectionHeading(idx) ? /^## (.*)$/.exec(line) : null;
    if (section) {
      finishPage();
      seenSection = true;
      const name = section[1].trim();
      group = {
        sectionTitle: name.toLowerCase() === LOOSE_PAGES_TITLE ? null : name,
        pages: [],
      };
      groups.push(group);
      continue;
    }
    if (!seenSection) {
      descLines.push(line);
      continue;
    }
    const pageHead = FOLIO_PAGE.exec(line);
    if (pageHead) {
      finishPage();
      if (!group) {
        group = { sectionTitle: null, pages: [] };
        groups.push(group);
      }
      page = {
        title: pageHead[1].trim() || "Untitled Page",
        roughHtml: "",
        fairHtml: "",
        status: "rough",
        tabColor: "none",
        stickies: [],
      };
      group.pages.push(page);
      continue;
    }
    if (!page) continue; // e.g. "*No pages in this section.*"

    const meta = /^\*Status: ([^|*]+)(?:\| Tab: ([^|*]+))?/.exec(line);
    if (meta && block === null) {
      page.status = findStatus(meta[1]);
      if (meta[2]) page.tabColor = findTab(meta[2]);
      continue;
    }
    const src = /^\*Source: (?:\[(.*)\]\((https?:\/\/[^)\s]+)\)|(.+))\*$/.exec(line);
    if (src && block === null) {
      if (src[2]) {
        page.sourceUrl = src[2];
        page.sourceLabel = src[1] ?? "";
      } else {
        page.sourceLabel = (src[3] ?? "").trim();
      }
      continue;
    }
    const sub = /^#### (.*)$/.exec(line);
    if (sub) {
      const name = sub[1].trim().toLowerCase();
      block = name.startsWith("fair")
        ? "fair"
        : name.startsWith("rough")
          ? "rough"
          : name.startsWith("memory")
            ? "map"
            : name.startsWith("margin") || name.startsWith("sticky")
              ? "stickies"
              : null;
      continue;
    }
    if (block === "fair" || block === "rough") {
      buffers[block].push(line);
    } else if (block === "stickies") {
      const sticky = /^- \*\*\[(\w+)\]\*\*\s+(.*)$/.exec(line);
      if (sticky) {
        const color = STICKY_COLORS.includes(sticky[1] as StickyNoteColor)
          ? (sticky[1] as StickyNoteColor)
          : "yellow";
        page.stickies.push({ color, content: sticky[2].trim() });
      }
    }
    // "map" blocks are skipped: memory maps are regenerated, not imported.
  }
  finishPage();

  return {
    title,
    description: descLines.join("\n").trim(),
    groups: groups.filter((g) => g.pages.length > 0 || g.sectionTitle !== null),
    isFolioExport: true,
  };
}

/** Any other Markdown file becomes one rough page. */
function parseGenericMarkdown(text: string, fileName: string): ImportedBinder {
  let body = text;
  let title = titleFromFileName(fileName);
  const h1 = /^\s*# (.+)$/m.exec(body);
  if (h1 && body.slice(0, h1.index).trim() === "") {
    title = h1[1].trim();
    body = body.slice(h1.index + h1[0].length);
  }
  return {
    title,
    description: "",
    groups: [
      {
        sectionTitle: null,
        pages: [
          {
            title,
            roughHtml: markdownToHtml(body.trim()),
            fairHtml: "",
            status: "rough",
            tabColor: "none",
            stickies: [],
          },
        ],
      },
    ],
    isFolioExport: false,
  };
}

export function parseMarkdownFile(text: string, fileName: string): ImportedBinder {
  const clean = stripFrontMatter(text);
  return /^### p\.\d+\s+[—-]\s+/m.test(clean)
    ? parseFolioExport(clean, fileName)
    : parseGenericMarkdown(clean, fileName);
}
