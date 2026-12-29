"use client";
import { requestAI } from "@/lib/ai/request";

import { useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Check,
  Loader2,
  Plus,
  Settings,
  Sparkles,
  StickyNote as StickyNoteIcon,
  Trash2,
  X,
} from "lucide-react";
import type { StickyNote } from "@/db/schema";
import {
  getPreferredModelServerSnapshot,
  getPreferredModelSnapshot,
  subscribePreferredModel,
} from "@/lib/ai/clientPrefs";
import { STICKY_NOTE_META, type StickyNoteColor } from "@/lib/constants";
import { Badge, Button, IconButton, cn } from "./ui/primitives";
import { Drawer } from "./ui/overlays";

interface StickyNotesPanelProps {
  pageId: number;
  notes: StickyNote[];
  onCreateNote: (input: {
    pageId: number;
    content: string;
    color: StickyNoteColor;
  }) => Promise<boolean>;
  onUpdateNote: (input: {
    id: number;
    content?: string;
    color?: StickyNoteColor;
  }) => Promise<boolean>;
  onDeleteNote: (id: number) => Promise<boolean>;
  /** @deprecated AI tips are now reviewed and saved through onCreateNote. */
  onStickyNotesAdded?: (notes: StickyNote[]) => void;
  onOpenAISettings?: () => void;
  onClose: () => void;
  /** Shown under the drawer title, e.g. the page title. */
  pageTitle?: string;
}

const STICKY_COLORS: StickyNoteColor[] = ["yellow", "pink", "blue"];

function StickyColorPicker({
  value,
  onChange,
  size = "md",
  label,
}: {
  value: StickyNoteColor;
  onChange: (c: StickyNoteColor) => void;
  size?: "sm" | "md";
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-1.5">
      {STICKY_COLORS.map((c) => {
        const meta = STICKY_NOTE_META[c];
        const selected = value === c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(c)}
            title={meta.label}
            aria-label={`${meta.label} sticky note`}
            className={cn(
              "border-2 border-ink transition-transform",
              meta.swatchClass,
              size === "sm" ? "h-5 w-5" : "h-7 w-7",
              selected
                ? "translate-x-px translate-y-px outline-2 outline-offset-1 outline-ink"
                : "shadow-nb-xs hover:-translate-x-px hover:-translate-y-px"
            )}
          />
        );
      })}
    </div>
  );
}

/**
 * Sticky notes for one page, presented as a right-hand slide-over drawer.
 * Render it only while open; closing calls `onClose`.
 */
export function StickyNotesPanel({
  pageId,
  notes,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onOpenAISettings,
  onClose,
  pageTitle,
}: StickyNotesPanelProps) {
  const preferredModel = useSyncExternalStore(
    subscribePreferredModel,
    getPreferredModelSnapshot,
    getPreferredModelServerSnapshot
  );

  const [composerText, setComposerText] = useState("");
  const [composerColor, setComposerColor] = useState<StickyNoteColor>("yellow");
  const [submitting, setSubmitting] = useState(false);

  const [spottingGaps, setSpottingGaps] = useState(false);
  const [gapError, setGapError] = useState<string | null>(null);
  const [gapMissingKey, setGapMissingKey] = useState(false);
  const [gapSuggestions, setGapSuggestions] = useState<
    { key: string; content: string; color: StickyNoteColor }[]
  >([]);
  const [keepingKey, setKeepingKey] = useState<string | null>(null);

  async function keepSuggestion(key: string) {
    const s = gapSuggestions.find((g) => g.key === key);
    if (!s || keepingKey) return;
    setKeepingKey(key);
    const ok = await onCreateNote({ pageId, content: s.content, color: s.color });
    setKeepingKey(null);
    if (ok) setGapSuggestions((prev) => prev.filter((g) => g.key !== key));
  }

  async function keepAllSuggestions() {
    for (const s of gapSuggestions) {
      // Sequential so notes keep their order.
      await keepSuggestion(s.key);
    }
  }

  function dismissSuggestion(key: string) {
    setGapSuggestions((prev) => prev.filter((g) => g.key !== key));
  }

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const ok = await onCreateNote({
      pageId,
      content: trimmed,
      color: composerColor,
    });
    setSubmitting(false);
    if (ok) {
      setComposerText("");
    }
  }

  async function handleSpotGaps() {
    if (spottingGaps) return;
    setSpottingGaps(true);
    setGapError(null);
    setGapMissingKey(false);

    try {
      const res = await requestAI("/api/ai/spot-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageId,
          model: preferredModel || undefined,
        }),
      });
      const data = (await res.json()) as {
        suggestions?: { content: string; color: StickyNoteColor }[];
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.suggestions) {
        setGapError(data.error || "Could not analyze page for gaps.");
        setGapMissingKey(data.code === "missing_key");
        return;
      }

      const stamp = Date.now();
      setGapSuggestions((prev) => [
        ...prev,
        ...data.suggestions!.map((s, i) => ({ ...s, key: `${stamp}-${i}` })),
      ]);
    } catch {
      setGapError("Network error while contacting OpenCode AI.");
    } finally {
      setSpottingGaps(false);
    }
  }

  async function handleSaveEdit(note: StickyNote) {
    const trimmed = editingText.trim();
    if (!trimmed || trimmed === note.content) {
      setEditingId(null);
      return;
    }
    setSavingId(note.id);
    const ok = await onUpdateNote({ id: note.id, content: trimmed });
    setSavingId(null);
    if (ok) {
      setEditingId(null);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Sticky notes (${notes.length})`}
      subtitle={pageTitle}
    >
      {/* AI Spot Gaps Action Bar */}
      <div className="border-b-[3px] border-ink bg-nb-lilac-soft px-5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-bold uppercase tracking-wide">
              AI Gap Check
            </p>
            <p className="text-[11px] text-muted">
              Spot missing steps or beginner traps
            </p>
          </div>
          <Button
            size="sm"
            variant="primary"
            disabled={spottingGaps}
            onClick={() => void handleSpotGaps()}
          >
            {spottingGaps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2.5} />
            )}
            <span>{spottingGaps ? "Checking…" : "Spot Gaps"}</span>
          </Button>
        </div>

        {gapError && (
          <div className="mt-2.5 flex flex-col gap-2 border-2 border-ink bg-nb-pink-soft p-2.5 text-[12px]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{gapError}</span>
            </div>
            {gapMissingKey && onOpenAISettings && (
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenAISettings();
                }}
                className="self-start !h-7"
              >
                <Settings className="h-3 w-3" />
                Open AI Settings
              </Button>
            )}
          </div>
        )}

        {gapSuggestions.length > 0 && (
          <div className="mt-3 space-y-2.5" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-bold">
                {gapSuggestions.length} suggestion
                {gapSuggestions.length === 1 ? "" : "s"}. Keep what&apos;s
                right for your notes.
              </p>
              {gapSuggestions.length > 1 && (
                <Button
                  size="sm"
                  className="!h-7 shrink-0"
                  disabled={keepingKey !== null}
                  onClick={() => void keepAllSuggestions()}
                >
                  Keep all
                </Button>
              )}
            </div>
            {gapSuggestions.map((s) => (
              <div
                key={s.key}
                className={cn(
                  "border-2 border-dashed border-ink p-3",
                  STICKY_NOTE_META[s.color].cardClass
                )}
              >
                <p className="text-[13px] font-medium leading-relaxed">
                  {s.content}
                </p>
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="!h-7"
                    onClick={() => dismissSuggestion(s.key)}
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Dismiss
                  </Button>
                  <Button
                    size="sm"
                    variant="dark"
                    className="!h-7"
                    disabled={keepingKey !== null}
                    onClick={() => void keepSuggestion(s.key)}
                  >
                    {keepingKey === s.key ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    )}
                    Keep
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleAddSubmit}
        className="space-y-3 border-b-[3px] border-ink bg-surface p-5"
      >
        <textarea
          value={composerText}
          onChange={(e) => setComposerText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleAddSubmit(e);
            }
          }}
          rows={3}
          data-autofocus
          placeholder="A reminder, open question or mnemonic…"
          aria-label="New sticky note content"
          className="nb-input resize-none leading-relaxed"
        />
        <div className="flex items-center justify-between gap-3">
          <StickyColorPicker
            value={composerColor}
            onChange={setComposerColor}
            label="New sticky note colour"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={submitting || !composerText.trim()}
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            Add note
          </Button>
        </div>
        <p className="font-mono text-[11px] text-muted">Ctrl + Enter to add</p>
      </form>

      {/* Notes */}
      <div className="space-y-5 p-5">
        {notes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border-[3px] border-dashed border-ink p-6 text-center">
            <StickyNoteIcon className="h-7 w-7" strokeWidth={2.5} />
            <p className="text-[14px] text-muted">
              No sticky notes on this page yet.
            </p>
          </div>
        ) : (
          notes.map((note) => {
            const meta = STICKY_NOTE_META[note.color];
            const isEditing = editingId === note.id;
            const isAiTip = note.content.startsWith("✨ AI Tip:");

            return (
              <div
                key={note.id}
                className={cn("border-[3px] p-4 shadow-nb", meta.cardClass)}
              >
                {isAiTip && !isEditing && (
                  <div className="mb-2">
                    <Badge className="bg-surface">
                      <Sparkles className="h-3 w-3" />
                      AI Tutor Tip
                    </Badge>
                  </div>
                )}

                {isEditing ? (
                  <div className="space-y-3">
                    <textarea
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onBlur={() => void handleSaveEdit(note)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveEdit(note);
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setEditingId(null);
                        }
                      }}
                      rows={4}
                      autoFocus
                      aria-label="Edit sticky note"
                      className="nb-input resize-none leading-relaxed"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px]">
                        {savingId === note.id ? "Saving…" : "Esc to cancel"}
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="dark"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void handleSaveEdit(note)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditingText(note.content);
                      }}
                      title="Click to edit"
                      className="block w-full whitespace-pre-wrap break-words text-left text-[15px] font-medium leading-relaxed"
                    >
                      {note.content}
                    </button>

                    <div className="mt-4 flex items-center justify-between border-t-2 border-ink pt-3">
                      <StickyColorPicker
                        size="sm"
                        value={note.color}
                        onChange={(c) => void onUpdateNote({ id: note.id, color: c })}
                        label="Sticky note colour"
                      />
                      <IconButton
                        size="sm"
                        label="Delete sticky note"
                        onClick={() => void onDeleteNote(note.id)}
                        className="hover:!bg-nb-pink"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={2.5} />
                      </IconButton>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </Drawer>
  );
}
