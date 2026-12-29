"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { Binder, Page, Section } from "@/db/schema";
import { BINDER_COLORS, needsRewrite, readableTextOn } from "@/lib/constants";
import { ColorPicker } from "./ui/ColorPicker";
import { isPageDueForRevision } from "@/lib/revision";
import { ImportNotesButton } from "./ImportNotesButton";
import { Button, IconButton, cn } from "./ui/primitives";
import { ConfirmDialog, Menu, MenuItem, Modal } from "./ui/overlays";

interface ShelfHomeProps {
  binders: Binder[];
  allSections: Section[];
  summaries: import("@/features/workspace/summary").Summary[];
  allPages: Page[];
  revisionDueCount: number;
  isPending: boolean;
  onSelectBinder: (binderId: number) => void;
  onOpenRevisionDesk: () => void;
  onCreateBinder: (input: { title: string; color: string }) => Promise<boolean>;
  onRenameBinder: (id: number, title: string) => Promise<boolean>;
  onChangeBinderColor: (id: number, color: string) => Promise<boolean>;
  onDeleteBinder: (id: number) => Promise<boolean>;
  /** Import PDF, Markdown or text files as new binder(s). */
  onImportNotes?: (files: File[], ai?: boolean) => Promise<boolean>;
}

function formatRelative(date: Date | null | undefined): string {
  if (!date) return "never";
  const diffMs = Date.now() - new Date(date).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(date).toLocaleDateString();
}

function BinderForm({
  initialTitle,
  initialColor,
  submitLabel,
  isPending,
  onSubmit,
  onCancel,
}: {
  initialTitle: string;
  initialColor: string;
  submitLabel: string;
  isPending: boolean;
  onSubmit: (title: string, color: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [color, setColor] = useState(initialColor);
  const [previewColor, setPreviewColor] = useState<string | null>(null);
  const tile = previewColor ?? color;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onSubmit(title.trim(), color);
      }}
      className="space-y-5"
    >
      <label className="block space-y-2">
        <span className="nb-label">Name</span>
        <input
          className="nb-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. System Design Notes"
          data-autofocus
          maxLength={120}
        />
      </label>
      <div className="space-y-2">
        <span className="nb-label block">Colour</span>
        <ColorPicker
          presets={BINDER_COLORS}
          value={color}
          onChange={setColor}
          onPreview={setPreviewColor}
          label="Binder colour"
        />
      </div>
      <div
        aria-hidden
        className="flex h-16 items-end border-[3px] border-ink p-2 shadow-nb-sm"
        style={{ backgroundColor: tile, color: readableTextOn(tile) }}
      >
        <span className="truncate text-lg font-bold uppercase leading-none">
          {title.trim() || "Preview"}
        </span>
      </div>
      <div className="flex justify-end gap-3">
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={isPending || !title.trim()}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function ShelfHome({
  binders,
  allSections,
  summaries,
  allPages,
  revisionDueCount,
  isPending,
  onSelectBinder,
  onOpenRevisionDesk,
  onCreateBinder,
  onRenameBinder,
  onChangeBinderColor,
  onDeleteBinder,
  onImportNotes,
}: ShelfHomeProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [editing, setEditing] = useState<Binder | null>(null);
  const [deleting, setDeleting] = useState<Binder | null>(null);

  const stats = useMemo(() => {
    const map = new Map<
      number,
      {
        pages: number;
        sections: number;
        due: number;
        toRewrite: number;
        updated: Date | null;
      }
    >();
    for (const b of binders) {
      map.set(b.id, {
        pages: 0,
        sections: 0,
        due: 0,
        toRewrite: 0,
        updated: null,
      });
    }
    for (const summary of summaries) {
      const entry = map.get(summary.binderId);
      if (entry)
        Object.assign(entry, {
          ...summary,
          updated: new Date(summary.updated),
        });
    }
    for (const s of allSections) {
      const entry = map.get(s.binderId);
      if (entry) entry.sections += 1;
    }
    for (const p of allPages) {
      const entry = map.get(p.binderId);
      if (!entry) continue;
      entry.pages += 1;
      if (isPageDueForRevision(p)) entry.due += 1;
      if (needsRewrite(p)) entry.toRewrite += 1;
      const updated = p.updatedAt ? new Date(p.updatedAt) : null;
      if (updated && (!entry.updated || updated > entry.updated)) {
        entry.updated = updated;
      }
    }
    return map;
  }, [binders, allSections, allPages, summaries]);
  const totalPages = Array.from(stats.values()).reduce(
    (sum, s) => sum + s.pages,
    0,
  );

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 py-10 lg:px-10 lg:py-14">
        {/* Header */}
        <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="nb-label mb-2 text-muted">The shelf</p>
            <h1 className="text-5xl font-bold uppercase leading-[0.9] tracking-tight lg:text-6xl">
              Your binders
            </h1>
            <p className="mt-3 font-mono text-[13px] text-muted">
              {binders.length} binder{binders.length === 1 ? "" : "s"} ·{" "}
              {totalPages} page{totalPages === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {onImportNotes && (
              <ImportNotesButton
                onImport={onImportNotes}
                title="Create binders from PDFs, Markdown or text files"
              />
            )}
            <Button
              variant="primary"
              size="lg"
              onClick={() => setIsCreating(true)}
            >
              <Plus className="h-5 w-5" strokeWidth={2.5} />
              New binder
            </Button>
          </div>
        </div>

        {/* Revision callout */}
        {revisionDueCount > 0 && (
          <button
            type="button"
            onClick={onOpenRevisionDesk}
            className="group mb-10 flex w-full items-center justify-between gap-4 border-[3px] border-ink bg-nb-lilac px-6 py-5 text-left shadow-nb transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-nb-lg active:translate-x-1 active:translate-y-1 active:shadow-none"
          >
            <span className="flex items-center gap-4">
              <span className="flex h-12 w-12 items-center justify-center border-[3px] border-ink bg-surface">
                <Layers className="h-6 w-6" strokeWidth={2.5} />
              </span>
              <span>
                <span className="block text-xl font-bold uppercase leading-tight">
                  {revisionDueCount} page{revisionDueCount === 1 ? "" : "s"} due
                  for revision
                </span>
                <span className="block text-[14px]">
                  Work through your queue at the Revision Desk.
                </span>
              </span>
            </span>
            <ArrowRight
              className="h-7 w-7 shrink-0 transition-transform group-hover:translate-x-1"
              strokeWidth={2.5}
            />
          </button>
        )}

        {/* Binder grid */}
        <ul className="grid grid-cols-1 gap-8 sm:grid-cols-2 xl:grid-cols-3">
          {binders.map((binder) => {
            const s = stats.get(binder.id);
            return (
              <li key={binder.id} className="relative">
                <div className="group flex h-full flex-col border-[3px] border-ink bg-surface shadow-nb transition-all focus-within:-translate-x-0.5 focus-within:-translate-y-0.5 focus-within:shadow-nb-lg hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-nb-lg">
                  <button
                    type="button"
                    onClick={() => onSelectBinder(binder.id)}
                    className="flex flex-1 flex-col text-left outline-none"
                    aria-label={`Open ${binder.title}`}
                  >
                    <div
                      className="flex h-28 items-end border-b-[3px] border-ink p-4"
                      style={{
                        backgroundColor: binder.color,
                        color: readableTextOn(binder.color),
                      }}
                    >
                      <span className="font-mono text-[12px] font-bold uppercase">
                        {s?.pages ?? 0} pages · {s?.sections ?? 0} sections
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-2 p-5 pr-14">
                      <h2 className="line-clamp-2 text-2xl font-bold uppercase leading-tight tracking-tight">
                        {binder.title}
                      </h2>
                      {binder.description && (
                        <p className="line-clamp-2 text-[14px] text-muted">
                          {binder.description}
                        </p>
                      )}
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 font-mono text-[12px] whitespace-nowrap">
                        {(s?.due ?? 0) > 0 && (
                          <span className="border-2 border-ink bg-nb-yellow px-1.5 py-0.5 font-bold">
                            {s?.due} DUE
                          </span>
                        )}
                        {(s?.toRewrite ?? 0) > 0 && (
                          <span
                            title="Pages with a rough draft but no Fair notes yet"
                            className="border-2 border-ink bg-nb-lilac px-1.5 py-0.5 font-bold"
                          >
                            {s?.toRewrite} TO REWRITE
                          </span>
                        )}
                        <span className="text-muted">
                          edited {formatRelative(s?.updated)}
                        </span>
                      </div>
                    </div>
                  </button>
                </div>

                <Menu
                  align="end"
                  width="w-48"
                  className="!absolute bottom-4 right-4"
                  renderTrigger={(p) => (
                    <IconButton
                      size="sm"
                      label={`Options for ${binder.title}`}
                      {...p}
                    >
                      <MoreHorizontal className="h-4 w-4" strokeWidth={2.5} />
                    </IconButton>
                  )}
                >
                  <MenuItem
                    icon={<Pencil className="h-4 w-4" />}
                    onSelect={() => setEditing(binder)}
                  >
                    Rename &amp; colour
                  </MenuItem>
                  <MenuItem
                    danger
                    icon={<Trash2 className="h-4 w-4" />}
                    onSelect={() => setDeleting(binder)}
                  >
                    Delete binder
                  </MenuItem>
                </Menu>
              </li>
            );
          })}

          <li>
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className={cn(
                "flex h-full min-h-[260px] w-full flex-col items-center justify-center gap-3 border-[3px] border-dashed border-ink bg-transparent text-center transition-colors hover:bg-nb-yellow-soft",
              )}
            >
              <span className="flex h-14 w-14 items-center justify-center border-[3px] border-ink bg-nb-yellow shadow-nb-sm">
                <Plus className="h-7 w-7" strokeWidth={2.5} />
              </span>
              <span className="text-lg font-bold uppercase">New binder</span>
              {binders.length === 0 && (
                <span className="max-w-[16rem] text-[14px] text-muted">
                  Your shelf is empty. Make a binder for a subject you&apos;re
                  learning.
                </span>
              )}
            </button>
          </li>
        </ul>
      </div>

      <Modal
        open={isCreating}
        onClose={() => setIsCreating(false)}
        title="New binder"
      >
        <BinderForm
          initialTitle=""
          initialColor={BINDER_COLORS[0].hex}
          submitLabel="Create binder"
          isPending={isPending}
          onCancel={() => setIsCreating(false)}
          onSubmit={async (title, color) => {
            const ok = await onCreateBinder({ title, color });
            if (ok) setIsCreating(false);
          }}
        />
      </Modal>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit binder"
      >
        {editing && (
          <BinderForm
            key={editing.id}
            initialTitle={editing.title}
            initialColor={editing.color}
            submitLabel="Save"
            isPending={isPending}
            onCancel={() => setEditing(null)}
            onSubmit={async (title, color) => {
              let ok = true;
              if (title !== editing.title) {
                ok = await onRenameBinder(editing.id, title);
              }
              if (ok && color !== editing.color) {
                ok = await onChangeBinderColor(editing.id, color);
              }
              if (ok) setEditing(null);
            }}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete binder?"
        body={
          <>
            <strong>{deleting?.title}</strong> and all of its sections, pages
            and sticky notes will move to Trash.
          </>
        }
        confirmLabel="Delete binder"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          const ok = await onDeleteBinder(deleting.id);
          if (ok) setDeleting(null);
        }}
      />
    </main>
  );
}
