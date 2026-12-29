"use client";

import { useState } from "react";
import { Check, Download, FileCheck2, FilePlus2, Loader2 } from "lucide-react";
import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import { PAGE_STATUS_META, hasFairNotes } from "@/lib/constants";
import { downloadBinderMarkdown } from "@/lib/exportMarkdown";
import { ImportNotesButton } from "./ImportNotesButton";
import {
  Badge,
  Button,
  EmptyState,
  FlagBadge,
  StatusBadge,
  cn,
} from "./ui/primitives";

interface FrontIndexSheetProps {
  binder: Binder;
  sections: Section[];
  pages: Page[];
  stickyNotes: StickyNote[];
  onSelectPage: (pageId: number) => void;
  onUpdateBinderDetails: (input: {
    id: number;
    title: string;
    description: string;
  }) => Promise<boolean>;
  onCreateFirstPage: () => Promise<void>;
  /** Import PDF, Markdown or text files into this binder. */
  onImportNotes?: (files: File[], ai?: boolean) => Promise<boolean>;
}

export function FrontIndexSheet({
  binder,
  sections,
  pages,
  stickyNotes,
  onSelectPage,
  onUpdateBinderDetails,
  onCreateFirstPage,
  onImportNotes,
}: FrontIndexSheetProps) {
  const [title, setTitle] = useState(binder.title);
  const [description, setDescription] = useState(binder.description);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">(
    "idle"
  );

  const pageNumberMap = new Map<number, number>();
  pages.forEach((p, idx) => {
    pageNumberMap.set(p.id, idx + 1);
  });

  const roughCount = pages.filter((p) => p.status === "rough").length;
  const reviewingCount = pages.filter((p) => p.status === "reviewing").length;
  const solidCount = pages.filter((p) => p.status === "solid").length;
  const unsectionedPages = pages.filter((p) => p.sectionId === null);

  async function saveDetails(nextTitle: string, nextDesc: string) {
    const trimmedTitle = nextTitle.trim() || binder.title;
    const trimmedDesc = nextDesc.trim();
    if (
      trimmedTitle === binder.title &&
      trimmedDesc === binder.description
    ) {
      return;
    }
    setSaveState("saving");
    const ok = await onUpdateBinderDetails({
      id: binder.id,
      title: trimmedTitle,
      description: trimmedDesc,
    });
    if (ok) {
      setTitle(trimmedTitle);
      setSaveState("saved");
    } else {
      setSaveState("idle");
    }
  }

  function formatDate(d: Date | string) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(new Date(d));
  }

  const statTiles: { label: string; value: number; className: string }[] = [
    { label: sections.length === 1 ? "Section" : "Sections", value: sections.length, className: "bg-surface" },
    { label: pages.length === 1 ? "Page" : "Pages", value: pages.length, className: "bg-surface" },
    { label: "Solid", value: solidCount, className: PAGE_STATUS_META.solid.dotClass },
    { label: "Reviewing", value: reviewingCount, className: PAGE_STATUS_META.reviewing.dotClass },
    { label: "Rough", value: roughCount, className: PAGE_STATUS_META.rough.dotClass },
  ];

  function renderIndexRows(list: Page[]) {
    return (
      <ul>
        {list.map((page) => {
          const num = pageNumberMap.get(page.id) ?? 1;
          const hasFair = hasFairNotes(page.fairContent);
          return (
            <li
              key={page.id}
              className="border-b-2 border-ink last:border-b-0"
            >
              <button
                type="button"
                onClick={() => onSelectPage(page.id)}
                className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-nb-yellow-soft focus-visible:bg-nb-yellow-soft"
              >
                <span className="w-12 shrink-0 font-mono text-[13px] font-bold text-muted">
                  p.{num}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">
                  {page.title || "Untitled Page"}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <FlagBadge tab={page.tabColor} />
                  {hasFair && (
                    <Badge className="bg-nb-green-soft">
                      <FileCheck2 className="h-3 w-3" aria-hidden />
                      Fair
                    </Badge>
                  )}
                  <StatusBadge status={page.status} />
                </span>
                <span className="hidden w-16 shrink-0 text-right font-mono text-[12px] text-muted sm:inline">
                  {formatDate(page.updatedAt)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <main className="print-scroll-area h-full min-w-0 flex-1 overflow-y-auto bg-paper">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
        {/* Binder cover */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden
                style={{ backgroundColor: binder.color }}
                className="h-4 w-4 shrink-0 border-2 border-ink"
              />
              <span className="nb-label">Contents</span>
            </div>

            <div className="no-print flex items-center gap-3">
              <span
                aria-live="polite"
                className="inline-flex items-center gap-1.5 font-mono text-[12px] text-muted"
              >
                {saveState === "saving" && (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Saving…
                  </>
                )}
                {saveState === "saved" && (
                  <>
                    <Check className="h-3.5 w-3.5 text-ink" aria-hidden />
                    Saved
                  </>
                )}
              </span>
              {onImportNotes && (
                <ImportNotesButton
                  size="sm"
                  onImport={onImportNotes}
                  title="Add pages to this binder from PDFs, Markdown or text files. Folio exports keep their sections, status and stickies."
                />
              )}
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  downloadBinderMarkdown({
                    binder,
                    sections,
                    pages,
                    stickyNotes,
                  })
                }
              >
                <Download className="h-4 w-4" aria-hidden />
                <span>Export .md</span>
              </Button>
            </div>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void saveDetails(title, description)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
            aria-label="Binder title"
            className="w-full border-0 bg-transparent text-4xl font-bold tracking-tight text-ink uppercase focus:outline-none lg:text-5xl"
          />

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => void saveDetails(title, description)}
            rows={2}
            placeholder="Add a short description of what belongs in this binder..."
            aria-label="Binder description"
            className="nb-input w-full resize-none text-[15px] leading-relaxed"
          />
        </section>

        {/* Stat tiles */}
        <section
          aria-label="Binder summary"
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
        >
          {statTiles.map((tile) => (
            <div
              key={tile.label}
              className={cn(
                "flex flex-col gap-1 border-[3px] border-ink px-4 py-3 shadow-nb-sm",
                tile.className
              )}
            >
              <span className="font-mono text-3xl font-bold leading-none text-ink lg:text-4xl">
                {tile.value}
              </span>
              <span className="nb-label">{tile.label}</span>
            </div>
          ))}
        </section>

        {/* Table of contents */}
        <section aria-label="Table of contents" className="flex flex-col gap-6">
          {pages.length === 0 && sections.length === 0 ? (
            <EmptyState
              icon={<FilePlus2 className="h-6 w-6" aria-hidden />}
              title="No sections or pages yet"
              body="This binder is empty. Insert a first page to get started."
              action={
                <Button variant="primary" onClick={onCreateFirstPage}>
                  <FilePlus2 className="h-4 w-4" aria-hidden />
                  <span>Insert first page</span>
                </Button>
              }
            />
          ) : (
            <>
              {sections.map((section) => {
                const secPages = pages.filter(
                  (p) => p.sectionId === section.id
                );
                return (
                  <section
                    key={section.id}
                    className="border-[3px] border-ink bg-surface shadow-nb"
                  >
                    <div className="flex items-center justify-between gap-3 border-b-[3px] border-ink px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden
                          style={{ backgroundColor: section.color }}
                          className="h-6 w-6 shrink-0 border-2 border-ink"
                        />
                        <h3 className="truncate text-[15px] font-bold tracking-wide uppercase">
                          {section.title}
                        </h3>
                      </div>
                      <span className="shrink-0 font-mono text-[12px] text-muted">
                        {secPages.length}{" "}
                        {secPages.length === 1 ? "page" : "pages"}
                      </span>
                    </div>
                    {secPages.length === 0 ? (
                      <p className="px-4 py-3 text-[13px] text-muted italic">
                        Empty section — drag or add pages here.
                      </p>
                    ) : (
                      renderIndexRows(secPages)
                    )}
                  </section>
                );
              })}

              {unsectionedPages.length > 0 && (
                <section className="border-[3px] border-dashed border-ink bg-surface">
                  <div className="flex items-center justify-between gap-3 border-b-[3px] border-ink px-4 py-3">
                    <h3 className="text-[15px] font-bold tracking-wide uppercase">
                      Loose Pages
                    </h3>
                    <span className="font-mono text-[12px] text-muted">
                      {unsectionedPages.length}
                    </span>
                  </div>
                  {renderIndexRows(unsectionedPages)}
                </section>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
