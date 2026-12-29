"use client";

import { useState } from "react";
import { Loader2, Zap } from "lucide-react";
import type { Binder } from "@/db/schema";
import { Modal } from "./ui/overlays";
import { Button } from "./ui/primitives";

const LAST_BINDER_KEY = "folio:quick-capture-binder";

interface QuickCaptureModalProps {
  binders: Binder[];
  /** Binder open right now, used as the default destination. */
  activeBinderId: number | null;
  onClose: () => void;
  /** Resolves true when saved. `binderId` null = create an "Inbox" binder. */
  onCapture: (input: {
    binderId: number | null;
    title: string;
    markdown: string;
  }) => Promise<boolean>;
}

function initialBinderId(binders: Binder[], activeBinderId: number | null) {
  if (activeBinderId !== null && binders.some((b) => b.id === activeBinderId)) {
    return activeBinderId;
  }
  const last = Number(window.localStorage.getItem(LAST_BINDER_KEY));
  if (binders.some((b) => b.id === last)) return last;
  return binders[0]?.id ?? null;
}

/**
 * Capture a thought in two keystrokes (Alt+N) without leaving the current
 * page. It lands as a rough page in the binder's Loose Pages, to be sorted
 * (or not) later.
 */
export function QuickCaptureModal({
  binders,
  activeBinderId,
  onClose,
  onCapture,
}: QuickCaptureModalProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [binderId, setBinderId] = useState<number | null>(() =>
    initialBinderId(binders, activeBinderId)
  );
  const [saving, setSaving] = useState(false);

  const canSave = (title.trim() || text.trim()) && !saving;

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!canSave) return;
    setSaving(true);
    // No title: the first line becomes the title (and is not repeated in
    // the note), unless it is too long to be a title.
    let finalTitle = title.trim();
    let body = text;
    if (!finalTitle) {
      const [first = "", ...rest] = text.trim().split("\n");
      const candidate = first.replace(/^(#+|[-*+]|\d+[.)])\s+/, "").trim();
      if (candidate.length <= 80) {
        finalTitle = candidate;
        body = rest.join("\n");
      } else {
        finalTitle = `${candidate.slice(0, 60).trimEnd()}…`;
      }
    }
    const ok = await onCapture({
      binderId,
      title: finalTitle || "Quick note",
      markdown: body,
    });
    setSaving(false);
    if (ok) {
      if (binderId !== null) {
        window.localStorage.setItem(LAST_BINDER_KEY, String(binderId));
      }
      onClose();
    }
  }

  return (
    <Modal open onClose={onClose} title="Quick capture" width="max-w-xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title (optional)"
          aria-label="Title"
          className="nb-input text-[15px] font-bold"
        />
        <textarea
          data-autofocus
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={"Dump the thought here. Sort it out later.\n\n- Markdown works: lists, **bold**, - [ ] tasks"}
          aria-label="Note"
          className="nb-input resize-y text-[14px] leading-relaxed"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex min-w-0 items-center gap-2 text-[13px] font-bold">
            <span className="shrink-0">Save to</span>
            {binders.length > 0 ? (
              <select
                value={binderId ?? ""}
                onChange={(e) => setBinderId(Number(e.target.value))}
                className="nb-input !h-9 !w-auto max-w-[220px] !py-0 text-[13px]"
              >
                {binders.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-normal text-muted">a new “Inbox” binder</span>
            )}
            <span className="shrink-0 font-normal text-muted">· Loose Pages</span>
          </label>

          <div className="flex items-center gap-2">
            <span className="hidden font-mono text-[11px] text-muted sm:inline">
              Ctrl+Enter
            </span>
            <Button type="submit" variant="primary" disabled={!canSave}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" strokeWidth={2.5} />
              )}
              Save note
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
