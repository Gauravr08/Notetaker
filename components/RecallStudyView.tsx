"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, Highlighter, Pilcrow } from "lucide-react";
import { normalizeRichTextHtml, stripHtml } from "@/lib/constants";

export type RecallStyle = "highlights" | "paragraphs";

interface RecallStudyViewProps {
  html: string;
  emptyMessage?: string;
}

export function RecallStudyView({
  html,
  emptyMessage = "Nothing written in this view yet to study.",
}: RecallStudyViewProps) {
  const [recallStyle, setRecallStyle] = useState<RecallStyle>("highlights");
  const containerRef = useRef<HTMLDivElement | null>(null);

  const normalizedHtml = useMemo(() => normalizeRichTextHtml(html), [html]);
  const hasAnyText = useMemo(
    () => stripHtml(normalizedHtml).length > 0,
    [normalizedHtml]
  );
  const hasHighlights = useMemo(
    () => /<mark\b/i.test(normalizedHtml),
    [normalizedHtml]
  );

  const markup = useMemo(() => ({ __html: normalizedHtml }), [normalizedHtml]);

  function clearAllRevealed() {
    const root = containerRef.current;
    if (!root) return;
    root.querySelectorAll("[data-revealed]").forEach((el) => {
      el.removeAttribute("data-revealed");
    });
  }

  function revealAllItems() {
    const root = containerRef.current;
    if (!root) return;
    const selector =
      recallStyle === "highlights"
        ? "mark"
        : ".ProseMirror > p, .ProseMirror > ul, .ProseMirror > ol, .ProseMirror > blockquote";
    root.querySelectorAll(selector).forEach((el) => {
      el.setAttribute("data-revealed", "true");
    });
  }

  useEffect(() => {
    clearAllRevealed();
  }, [recallStyle, normalizedHtml]);

  function handleContainerClick(e: React.MouseEvent<HTMLDivElement>) {
    const root = containerRef.current;
    if (!root) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (recallStyle === "highlights") {
      const markEl = target.closest("mark");
      if (markEl && root.contains(markEl)) {
        const current = markEl.getAttribute("data-revealed") === "true";
        if (current) {
          markEl.removeAttribute("data-revealed");
        } else {
          markEl.setAttribute("data-revealed", "true");
        }
      }
      return;
    }

    // Cover Paragraphs mode: toggle the top-level body block (not headings)
    const blockEl = target.closest(
      ".ProseMirror > p, .ProseMirror > ul, .ProseMirror > ol, .ProseMirror > blockquote"
    );
    if (blockEl && root.contains(blockEl)) {
      const current = blockEl.getAttribute("data-revealed") === "true";
      if (current) {
        blockEl.removeAttribute("data-revealed");
      } else {
        blockEl.setAttribute("data-revealed", "true");
      }
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* Recall Mode Control Bar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 border-2 border-ink bg-nb-lilac-soft p-2 shadow-nb-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Recall masking style"
            className="inline-flex items-center border-2 border-ink bg-surface"
          >
            <button
              type="button"
              onClick={() => setRecallStyle("highlights")}
              aria-pressed={recallStyle === "highlights"}
              className={`inline-flex h-8 items-center gap-1.5 px-2.5 text-[13px] font-bold transition-colors ${
                recallStyle === "highlights"
                  ? "bg-ink text-white"
                  : "hover:bg-nb-yellow-soft"
              }`}
            >
              <Highlighter className="h-3.5 w-3.5" />
              <span>Cover Highlights</span>
            </button>
            <button
              type="button"
              onClick={() => setRecallStyle("paragraphs")}
              aria-pressed={recallStyle === "paragraphs"}
              className={`inline-flex h-8 items-center gap-1.5 border-l-2 border-ink px-2.5 text-[13px] font-bold transition-colors ${
                recallStyle === "paragraphs"
                  ? "bg-ink text-white"
                  : "hover:bg-nb-yellow-soft"
              }`}
            >
              <Pilcrow className="h-3.5 w-3.5" />
              <span>Cover Paragraphs</span>
            </button>
          </div>

          <span className="text-[13px] font-medium">
            Click any covered block to reveal
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearAllRevealed}
            className="nb-btn h-8 px-2.5"
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>Cover All</span>
          </button>
          <button
            type="button"
            onClick={revealAllItems}
            className="nb-btn h-8 px-2.5"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Reveal All</span>
          </button>
        </div>
      </div>

      {recallStyle === "highlights" && hasAnyText && !hasHighlights && (
        <div className="no-print mb-4 border-2 border-ink bg-nb-yellow-soft px-3 py-2 text-[13px]">
          No highlighted phrases (<code>&lt;mark&gt;</code>) on this sheet yet.
          Switch to <strong>Cover Paragraphs</strong> to hide body paragraphs
          under headings.
        </div>
      )}

      {!hasAnyText ? (
        <div className="border-[3px] border-dashed border-ink p-8 text-center text-[14px] text-muted">
          {emptyMessage}
        </div>
      ) : (
        <div
          ref={containerRef}
          data-recall-style={recallStyle}
          onClick={handleContainerClick}
          className="recall-container flex-1 select-none"
        >
          <div
            className="ProseMirror"
            dangerouslySetInnerHTML={markup}
          />
        </div>
      )}
    </div>
  );
}
