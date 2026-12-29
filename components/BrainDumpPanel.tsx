"use client";

import { useState } from "react";
import { Brain, Eye, RotateCcw, X } from "lucide-react";
import { Button } from "./ui/primitives";

/**
 * Free recall ("brain dump"): write everything you remember about the page
 * with the notes hidden, then reveal the notes and compare. No AI needed.
 * The parent hides the notes until `compared` is true.
 */
export function BrainDumpPanel({
  pageTitle,
  compared,
  onCompare,
  onRetry,
  onClose,
}: {
  pageTitle: string;
  compared: boolean;
  onCompare: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <section
      aria-label="Brain dump"
      className="no-print border-[3px] border-ink bg-surface p-5 shadow-nb"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink pb-3">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4" strokeWidth={2.5} />
          <h3 className="text-[14px] font-bold uppercase tracking-wide">
            Brain dump: free recall
          </h3>
        </div>
        <Button size="sm" onClick={onClose} aria-label="Close brain dump">
          <X className="h-3.5 w-3.5" strokeWidth={2.5} />
        </Button>
      </div>

      <p className="mt-3 text-[13px]">
        {compared ? (
          <>
            <strong>Now compare.</strong> Your notes are shown below. What
            did you miss or get wrong? Add those as sticky notes so they come
            back next time.
          </>
        ) : (
          <>
            Notes are hidden. Write everything you remember about{" "}
            <strong>{pageTitle}</strong>: key ideas, steps, examples. Messy
            is fine; the effort of recalling is what makes it stick.
          </>
        )}
      </p>

      <textarea
        autoFocus
        rows={6}
        value={text}
        readOnly={compared}
        onChange={(e) => setText(e.target.value)}
        placeholder="Start typing from memory…"
        aria-label="What you remember"
        className="nb-input mt-3 resize-y text-[14px] leading-relaxed read-only:bg-paper"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-[12px] text-muted">
          {words} word{words === 1 ? "" : "s"}
        </span>
        {compared ? (
          <Button
            size="sm"
            onClick={() => {
              setText("");
              onRetry();
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.5} />
            Try again
          </Button>
        ) : (
          <Button
            size="sm"
            variant="dark"
            disabled={words === 0}
            onClick={onCompare}
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={2.5} />
            Compare with my notes
          </Button>
        )}
      </div>
    </section>
  );
}
