"use client";
import { requestAI } from "@/lib/ai/request";

import { diffWordsWithSpace } from "diff";
import { lines, partialPreview } from "@/features/ai/stream";
import { stripHtml } from "@/lib/constants";
import { useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Loader2, Settings, Sparkles } from "lucide-react";
import type { OrganizeFairMode } from "@/app/api/ai/organize-fair/route";
import {
  getPreferredModelServerSnapshot,
  getPreferredModelSnapshot,
  subscribePreferredModel,
} from "@/lib/ai/clientPrefs";
import type { MemoryMapData } from "@/lib/memoryMap";
import { MemoryMapView } from "./MemoryMapView";
import { Modal } from "./ui/overlays";
import { Button, cn } from "./ui/primitives";

interface OrganizeFairModalProps {
  open: boolean;
  pageId: number;
  original: string;
  hasExistingFair: boolean;
  onClose: () => void;
  onOpenAISettings: () => void;
  onApply: (input: {
    mode: "replace" | "append";
    fairHtml: string;
    memoryMap: MemoryMapData | null;
  }) => Promise<void>;
}

const FOCUS_OPTIONS: Array<{
  id: OrganizeFairMode;
  label: string;
  desc: string;
}> = [
  {
    id: "coach",
    label: "Coach Me (I'll write it)",
    desc: "AI gives an outline & prompts. You write the notes: best for learning",
  },
  {
    id: "auto",
    label: "Smart Auto-Organize",
    desc: "Headings, bullets, callouts & recall highlights",
  },
  {
    id: "table",
    label: "Comparison / Reference Table",
    desc: "Structured editable TipTap table + key rules",
  },
  {
    id: "memory_map",
    label: "Visual Memory Map",
    desc: "Branching concept tree + concise summary",
  },
  {
    id: "cheat_sheet",
    label: "Step-by-Step Cheat Sheet",
    desc: "Numbered steps, checklists & pitfall warnings",
  },
];

export function OrganizeFairModal({
  open,
  pageId,
  original,
  hasExistingFair,
  onClose,
  onOpenAISettings,
  onApply,
}: OrganizeFairModalProps) {
  const preferredModel = useSyncExternalStore(
    subscribePreferredModel,
    getPreferredModelSnapshot,
    getPreferredModelServerSnapshot,
  );

  const [focus, setFocus] = useState<OrganizeFairMode>("auto");
  const [customPrompt, setCustomPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState(false);
  const [excluded, exclude] = useState<number[]>([]);
  const [blocks, setBlocks] = useState<string[]>([]);
  const selected = blocks.filter((_, i) => !excluded.includes(i)).join("");
  const [live, stream] = useState("");
  const [preview, setPreview] = useState<{
    fairHtml: string;
    memoryMap: MemoryMapData | null;
    model: string;
    citations: { source: number; quote: string }[];
    sourceUrl?: string;
    sourceLabel?: string;
  } | null>(null);

  const controller = useRef<AbortController | null>(null);
  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setPreview(null);
    stream("");
    setError(null);
    setMissingKey(false);

    try {
      controller.current = new AbortController();
      const res = await requestAI("/api/ai/organize-fair", {
        method: "POST",
        signal: controller.current.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        body: JSON.stringify({
          pageId,
          mode: focus,
          customPrompt: customPrompt.trim() || undefined,
          model: preferredModel || undefined,
        }),
      });
      let payload: unknown;
      if (
        res.body &&
        res.headers.get("content-type")?.includes("application/x-ndjson")
      ) {
        let raw = "";
        for await (const line of lines(res.body)) {
          const event = JSON.parse(line);
          if (event.token) {
            raw += event.token;
            const partial = partialPreview(raw);
            if (partial) stream(partial);
          }
          if (event.result) payload = event.result;
        }
      } else payload = await res.json();
      const data = (payload ?? {}) as {
        citations?: { source: number; quote: string }[];
        sourceUrl?: string;
        sourceLabel?: string;
        fairHtml?: string;
        memoryMap?: MemoryMapData | null;
        model?: string;
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.fairHtml) {
        setError(data.error || "Could not generate Fair Notes preview.");
        setMissingKey(data.code === "missing_key");
        return;
      }

      const doc = new DOMParser().parseFromString(data.fairHtml, "text/html");
      const sections = Array.from(doc.body.children, (el) => el.outerHTML);
      setBlocks(sections.length ? sections : [data.fairHtml]);
      exclude([]);
      setPreview({
        fairHtml: data.fairHtml,
        memoryMap: data.memoryMap ?? null,
        model: data.model ?? "",
        citations: data.citations ?? [],
        sourceUrl: data.sourceUrl,
        sourceLabel: data.sourceLabel,
      });
    } catch {
      setError(
        controller.current?.signal.aborted
          ? "Generation stopped."
          : "Could not finish the preview. Try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmApply(applyMode: "replace" | "append") {
    if (!preview || applying || !selected) return;
    setApplying(true);
    await onApply({
      mode: applyMode,
      fairHtml: selected,
      memoryMap: preview.memoryMap,
    });
    setApplying(false);
    setPreview(null);
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        controller.current?.abort();
        onClose();
      }}
      title="Organize Fair from Rough"
      width="max-w-3xl"
    >
      <div className="max-h-[78vh] space-y-5 overflow-y-auto pr-1">
        {/* Focus & Custom Prompt Form */}
        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {FOCUS_OPTIONS.map((opt) => {
              const selected = focus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFocus(opt.id)}
                  className={cn(
                    "border-2 border-ink p-3 text-left transition-colors",
                    selected
                      ? "bg-nb-yellow shadow-nb-xs"
                      : "bg-paper hover:bg-nb-yellow-soft",
                  )}
                >
                  <div className="text-[13px] font-bold uppercase">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[12px] text-muted">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <label className="nb-label block" htmlFor="organize-custom-prompt">
              Optional instruction
            </label>
            <input
              id="organize-custom-prompt"
              type="text"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder='e.g. "Compare techniques in a table" or "Focus on edge cases"'
              className="nb-input"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-muted">
              Uses Rough Draft, title, section & sticky notes as context
            </span>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" strokeWidth={2.5} />
              )}
              <span>{preview ? "Regenerate preview" : "Generate preview"}</span>
            </Button>
          </div>
        </form>

        {/* Friendly Error / Missing API Key Prompt */}
        {error && (
          <div className="flex flex-wrap items-start justify-between gap-3 border-2 border-ink bg-nb-pink-soft p-3.5 text-[13px]">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={2.5}
              />
              <span>{error}</span>
            </div>
            {missingKey && (
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenAISettings();
                }}
              >
                <Settings className="h-3.5 w-3.5" />
                AI Settings
              </Button>
            )}
          </div>
        )}

        {/* Generated Preview */}
        {loading && (
          <div className="border-2 p-3">
            <p role="status" className="nb-label">
              Writing Fair Notes…
            </p>
            <p className="max-h-40 overflow-auto">{live}</p>
            <Button size="sm" onClick={() => controller.current?.abort()}>
              Stop
            </Button>
          </div>
        )}
        {preview && (
          <div className="space-y-4 border-t-[3px] border-ink pt-4">
            <div className="flex items-center justify-between">
              <span className="nb-label">
                {focus === "coach" ? "Your outline" : "Preview"}
              </span>
              {preview.model && (
                <span className="font-mono text-[11px] text-muted">
                  Model: {preview.model}
                </span>
              )}
            </div>

            {focus === "coach" && (
              <p className="border-2 border-ink bg-nb-lilac-soft px-3 py-2 text-[13px]">
                <strong>Your turn.</strong> Add this outline, then answer each
                prompt in your own words without looking at the rough draft
                first. Peek only when you&apos;re stuck.
              </p>
            )}

            {original && (
              <details open className="border-2 p-3">
                <summary className="cursor-pointer font-bold">
                  Compare changes · removed and added text
                </summary>
                <p className="max-h-48 overflow-auto pt-2">
                  {diffWordsWithSpace(
                    stripHtml(original),
                    stripHtml(selected),
                    { maxEditLength: 3000, timeout: 150 },
                  )?.map((part, i) =>
                    part.added ? (
                      <ins key={i} className="bg-nb-green-soft">
                        {part.value}
                      </ins>
                    ) : part.removed ? (
                      <del key={i} className="bg-nb-pink-soft">
                        {part.value}
                      </del>
                    ) : (
                      part.value
                    ),
                  ) ?? stripHtml(original)}
                </p>
              </details>
            )}
            <section className="space-y-2 border-l-4 border-ink pl-3">
              <h3 className="nb-label">Source excerpts</h3>
              {preview.sourceUrl && (
                <a
                  className="underline"
                  target="_blank"
                  rel="noreferrer"
                  href={preview.sourceUrl}
                >
                  {preview.sourceLabel}
                </a>
              )}
              {preview.citations.length === 0 && (
                <p>
                  No matching excerpts returned. Check the draft before
                  applying.
                </p>
              )}
              {preview.citations.map((c, i) => (
                <blockquote key={i}>
                  <b>
                    {c.source === 1
                      ? "Rough draft"
                      : "Margin note " + (c.source - 1)}
                  </b>{" "}
                  “{c.quote}”
                </blockquote>
              ))}
            </section>
            {preview.memoryMap && (
              <MemoryMapView data={preview.memoryMap} readOnly />
            )}

            {blocks.length > 1 && (
              <details>
                <summary className="cursor-pointer font-bold">
                  Choose which blocks to apply ·{" "}
                  {blocks.length - excluded.length} of {blocks.length}
                </summary>
                {blocks.map((block, i) => (
                  <label key={i} className="flex gap-3 py-2">
                    <input
                      type="checkbox"
                      checked={!excluded.includes(i)}
                      onChange={() =>
                        exclude((old) =>
                          old.includes(i)
                            ? old.filter((n) => n !== i)
                            : [...old, i],
                        )
                      }
                    />
                    {stripHtml(block).slice(0, 160) || "Block " + (i + 1)}
                  </label>
                ))}
              </details>
            )}
            <div className="border-[3px] border-ink bg-surface p-5">
              <div
                className="ProseMirror !min-h-0"
                dangerouslySetInnerHTML={{ __html: selected }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button onClick={onClose} disabled={applying}>
                Cancel
              </Button>
              {hasExistingFair && (
                <Button
                  variant="info"
                  disabled={applying || !selected}
                  onClick={() => void handleConfirmApply("append")}
                >
                  Append Below Existing
                </Button>
              )}
              <Button
                variant="success"
                disabled={applying || !selected}
                onClick={() => void handleConfirmApply("replace")}
              >
                {hasExistingFair
                  ? "Replace Fair Notes"
                  : focus === "coach"
                    ? "Add outline to Fair Notes"
                    : "Add to Fair Notes"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
