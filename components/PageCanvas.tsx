"use client";

import { useAutoSave, type SaveState } from "@/features/editor/useAutoSave";
import { remember, dirty } from "@/lib/drafts";
import { useState, useSyncExternalStore } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ExternalLink,
  Eye,
  FileText,
  FilePlus2,
  FolderInput,
  Loader2,
  MoreHorizontal,
  Printer,
  Save,
  Sparkles,
  StickyNote as StickyNoteIcon,
} from "lucide-react";
import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import {
  PAGE_EDIT_MODES,
  PAGE_STATUS_META,
  PAPER_STYLES,
  STICKY_NOTE_META,
  TAB_COLOR_META,
  hasFairNotes,
  normalizeRichTextHtml,
  type PageEditMode,
  type PageStatus,
  type PaperStyle,
  type StickyNoteColor,
  type TabColor,
} from "@/lib/constants";
import { formatRelativeRevised } from "@/lib/revision";
import {
  parseMemoryMap,
  serializeMemoryMap,
  type MemoryMapData,
} from "@/lib/memoryMap";
import { MemoryMapView } from "./MemoryMapView";
import { OrganizeFairModal } from "./OrganizeFairModal";
import { PageEditor } from "./PageEditor";
import { RecallStudyView } from "./RecallStudyView";
import { StickyNotesPanel } from "./StickyNotesPanel";
import {
  Button,
  EmptyState,
  Segmented,
  Sheet,
  StatusDot,
  cn,
} from "./ui/primitives";
import {
  ConfirmDialog,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
} from "./ui/overlays";

export interface PageFieldPatch {
  title?: string;
  roughContent?: string;
  fairContent?: string;
  memoryMap?: string;
  tabColor?: TabColor;
  status?: PageStatus;
}

interface PageCanvasProps {
  binder: Binder | null;
  section: Section | null;
  sections: Section[];
  page: Page | null;
  pageNumber: number | null;
  stickyNotes: StickyNote[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  onUpdatePageFields: (id: number, patch: PageFieldPatch) => Promise<boolean>;
  onMarkPageRevised: (pageId: number, status: PageStatus) => Promise<boolean>;
  onMovePageToSection: (
    pageId: number,
    targetSectionId: number | null,
  ) => Promise<void>;
  onNudgePage: (pageId: number, direction: "up" | "down") => Promise<void>;
  onCreateStickyNote: (input: {
    pageId: number;
    content: string;
    color: StickyNoteColor;
  }) => Promise<boolean>;
  onUpdateStickyNote: (input: {
    id: number;
    content?: string;
    color?: StickyNoteColor;
  }) => Promise<boolean>;
  onDeleteStickyNote: (id: number) => Promise<boolean>;
  onStickyNotesAdded?: (notes: StickyNote[]) => void;
  onOpenAISettings?: () => void;
  onCreateFirstPage: () => Promise<void>;
}

const PAPER_STORAGE_KEY = "folio:paper-style";
const paperListeners = new Set<() => void>();

function subscribePaperStyle(callback: () => void) {
  paperListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PAPER_STORAGE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    paperListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function getPaperStyleSnapshot(): PaperStyle {
  if (typeof window === "undefined") return "plain";
  const val = window.localStorage.getItem(PAPER_STORAGE_KEY);
  if (val === "lined" || val === "dot-grid" || val === "plain") {
    return val;
  }
  return "plain";
}

function getPaperStyleServerSnapshot(): PaperStyle {
  return "plain";
}

function setStoredPaperStyle(next: PaperStyle) {
  window.localStorage.setItem(PAPER_STORAGE_KEY, next);
  for (const listener of paperListeners) {
    listener();
  }
}

const TAB_OPTIONS: TabColor[] = ["none", "yellow", "red", "blue", "green"];

const EDIT_MODE_SHORT_LABEL: Record<PageEditMode, string> = {
  rough: "Rough",
  fair: "Fair",
  split: "Split",
};

export function PageCanvas({
  binder,
  section,
  sections,
  page,
  pageNumber,
  stickyNotes,
  canMoveUp,
  canMoveDown,
  onUpdatePageFields,
  onMarkPageRevised,
  onMovePageToSection,
  onNudgePage,
  onCreateStickyNote,
  onUpdateStickyNote,
  onDeleteStickyNote,
  onStickyNotesAdded,
  onOpenAISettings,
  onCreateFirstPage,
}: PageCanvasProps) {
  const {
    title,
    latestRef,
    titleTimerRef,
    saveRough,
    saveFair,
    saveTitle,
    handleTitleChange,
    titleSaveState,
    roughSaveState,
    fairSaveState,
    setFairSaveState,
    setRoughSaveState,
  } = useAutoSave(page, onUpdatePageFields);
  const [roughContent, setRoughContent] = useState(page?.roughContent ?? "");
  const [fairContent, setFairContent] = useState(page?.fairContent ?? "");
  const [memoryMap, setMemoryMap] = useState<MemoryMapData | null>(() =>
    parseMemoryMap(page?.memoryMap),
  );
  const [status, setStatus] = useState<PageStatus>(page?.status ?? "rough");
  const [tabColor, setTabColor] = useState<TabColor>(page?.tabColor ?? "none");
  // Pages with Fair notes open on Fair; Rough is one click away.
  const [editMode, setEditMode] = useState<PageEditMode>(() =>
    hasFairNotes(page?.fairContent ?? "") ? "fair" : "rough",
  );
  const [recallMode, setRecallMode] = useState(false);
  const [fairVersion, setFairVersion] = useState(0);
  const [confirmCopyOpen, setConfirmCopyOpen] = useState(false);
  const [organizeModalOpen, setOrganizeModalOpen] = useState(false);
  const [showStickyPanel, setShowStickyPanel] = useState(false);
  const [markingRevised, setMarkingRevised] = useState(false);

  const paperStyle = useSyncExternalStore(
    subscribePaperStyle,
    getPaperStyleSnapshot,
    getPaperStyleServerSnapshot,
  );

  async function handleStatusChange(nextStatus: PageStatus) {
    if (!page) return;
    setStatus(nextStatus);
    await onUpdatePageFields(page.id, { status: nextStatus });
  }

  async function handleQuickMarkRevised() {
    if (!page || markingRevised) return;
    setMarkingRevised(true);
    const nextStatus: PageStatus = status === "rough" ? "reviewing" : status;
    setStatus(nextStatus);
    await onMarkPageRevised(page.id, nextStatus);
    setMarkingRevised(false);
  }

  async function handleTabColorChange(nextTab: TabColor) {
    if (!page) return;
    setTabColor(nextTab);
    await onUpdatePageFields(page.id, { tabColor: nextTab });
  }

  async function performCopyRoughToFair() {
    if (!page) return;
    const html = normalizeRichTextHtml(latestRef.current.roughContent);
    setFairContent(html);
    latestRef.current.fairContent = html;
    if (page) remember(page.id, "fairContent", html);
    setFairVersion((v) => v + 1);
    setConfirmCopyOpen(false);
    return saveFair(html);
  }

  function handleCopyRoughToFairClick() {
    if (hasFairNotes(latestRef.current.fairContent)) {
      setConfirmCopyOpen(true);
      return;
    }
    void performCopyRoughToFair();
  }

  async function handleManualSaveAll() {
    if (!page) return;
    await Promise.all([
      saveTitle(latestRef.current.title),
      saveRough(latestRef.current.roughContent),
      saveFair(latestRef.current.fairContent),
    ]);
  }

  async function handleMemoryMapChange(nextMap: MemoryMapData | null) {
    if (!page) return;
    setMemoryMap(nextMap);
    const serialized = serializeMemoryMap(nextMap);
    setFairSaveState("saving");
    const ok = await onUpdatePageFields(page.id, { memoryMap: serialized });
    setFairSaveState(ok && !dirty(page.id, "fairContent") ? "saved" : "dirty");
  }

  async function handleApplyOrganizedFair(input: {
    mode: "replace" | "append";
    fairHtml: string;
    memoryMap: MemoryMapData | null;
  }) {
    if (!page) return;
    const nextHtml =
      input.mode === "append" && hasFairNotes(latestRef.current.fairContent)
        ? `${normalizeRichTextHtml(latestRef.current.fairContent)}${input.fairHtml}`
        : input.fairHtml;

    const nextMap = input.memoryMap ?? memoryMap;
    setFairContent(nextHtml);
    latestRef.current.fairContent = nextHtml;
    remember(page.id, "fairContent", nextHtml);
    setMemoryMap(nextMap);
    setFairVersion((v) => v + 1);
    setFairSaveState("saving");
    const ok = await onUpdatePageFields(page.id, {
      fairContent: nextHtml,
      memoryMap: serializeMemoryMap(nextMap),
    });
    setFairSaveState(ok && !dirty(page.id, "fairContent") ? "saved" : "dirty");
  }

  if (!binder || !page) {
    return (
      <main className="flex h-full min-w-0 flex-1 items-center justify-center overflow-y-auto bg-paper p-8">
        <EmptyState
          icon={
            binder ? (
              <FilePlus2 className="h-7 w-7" strokeWidth={2.5} />
            ) : (
              <BookOpen className="h-7 w-7" strokeWidth={2.5} />
            )
          }
          title={binder ? "No pages yet" : "Open a binder"}
          body={
            binder
              ? "Insert a fresh sheet to start jotting rough notes and organize them into solid takeaways."
              : "Pick a binder from the switcher in the top bar, or create one on the shelf."
          }
          action={
            binder ? (
              <Button variant="primary" onClick={onCreateFirstPage}>
                <FilePlus2 className="h-4 w-4" strokeWidth={2.5} />
                <span>Insert first page</span>
              </Button>
            ) : undefined
          }
        />
      </main>
    );
  }

  const paperClass =
    paperStyle === "lined"
      ? "paper-lined"
      : paperStyle === "dot-grid"
        ? "paper-dot-grid"
        : "paper-plain";

  const activeTabMeta = TAB_COLOR_META[tabColor];
  const combinedSaveState: SaveState =
    titleSaveState === "saving" ||
    roughSaveState === "saving" ||
    fairSaveState === "saving"
      ? "saving"
      : titleSaveState === "dirty" ||
          roughSaveState === "dirty" ||
          fairSaveState === "dirty"
        ? "dirty"
        : titleSaveState === "saved" ||
            roughSaveState === "saved" ||
            fairSaveState === "saved"
          ? "saved"
          : "idle";

  const showCopyButton =
    !recallMode && (editMode === "split" || !hasFairNotes(fairContent));

  const recallHtml =
    editMode === "fair"
      ? fairContent
      : editMode === "split"
        ? hasFairNotes(fairContent)
          ? fairContent
          : roughContent
        : roughContent;

  const isWide = editMode === "split" && !recallMode;
  const sectionLabel = section ? section.title : "Loose pages";
  const lastRevisedLabel = formatRelativeRevised(page.lastRevisedAt);

  function renderSaveBadge(state: SaveState) {
    if (state === "saving") {
      return (
        <span className="inline-flex items-center gap-1 font-mono text-[12px] text-muted">
          <Loader2 className="h-3 w-3 animate-spin" />
          Saving…
        </span>
      );
    }
    if (state === "dirty") {
      return <span className="font-mono text-[12px] text-muted">Editing</span>;
    }
    if (state === "saved") {
      return (
        <span className="inline-flex items-center gap-1 font-mono text-[12px] font-bold text-ink">
          <Check className="h-3 w-3" strokeWidth={3} />
          Saved
        </span>
      );
    }
    return null;
  }

  function renderEditorHeader(
    label: string,
    state: SaveState,
    extraAction?: React.ReactNode,
  ) {
    return (
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink pb-2">
        <span className="nb-label text-[12px]">{label}</span>
        <div className="flex items-center gap-2">
          {extraAction}
          {renderSaveBadge(state)}
        </div>
      </div>
    );
  }

  return (
    <main className="print-scroll-area h-full min-w-0 flex-1 overflow-y-auto bg-paper">
      <div
        className={cn(
          "mx-auto flex min-h-full w-full flex-col px-6 py-8 lg:px-10",
          isWide ? "max-w-6xl" : "max-w-3xl",
        )}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void handleManualSaveAll();
          }
        }}
      >
        {/* Row 1: meta line + Notes + More */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 font-mono text-[12px] font-bold tracking-wide text-muted uppercase">
            <span
              aria-hidden
              style={{ backgroundColor: section?.color ?? binder.color }}
              className="h-3 w-3 shrink-0 border-2 border-ink"
            />
            <span className="truncate">
              {sectionLabel}
              {pageNumber !== null ? ` · p.${pageNumber}` : ""}
            </span>
            {page.sourceUrl ? (
              <a
                href={page.sourceUrl}
                target="_blank"
                rel="noreferrer noopener"
                title={page.sourceUrl}
                className="ml-1 inline-flex min-w-0 shrink items-center gap-1 border-2 border-ink bg-surface px-1.5 py-0.5 normal-case text-ink hover:bg-nb-yellow-soft"
              >
                <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={2.5} />
                <span className="max-w-[220px] truncate">
                  Source: {page.sourceLabel || new URL(page.sourceUrl).hostname}
                </span>
              </a>
            ) : page.sourceLabel ? (
              <span
                title={page.sourceLabel}
                className="ml-1 inline-flex min-w-0 shrink items-center gap-1 border-2 border-ink bg-surface px-1.5 py-0.5 normal-case text-ink"
              >
                <FileText className="h-3 w-3 shrink-0" strokeWidth={2.5} />
                <span className="max-w-[220px] truncate">
                  Source: {page.sourceLabel}
                </span>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              pressed={showStickyPanel}
              onClick={() => setShowStickyPanel((v) => !v)}
              title="Open margin sticky notes"
            >
              <StickyNoteIcon className="h-4 w-4" strokeWidth={2.5} />
              <span>Notes ({stickyNotes.length})</span>
            </Button>

            <Menu
              align="end"
              width="w-72"
              renderTrigger={({ open, ...p }) => (
                <Button
                  {...p}
                  size="sm"
                  aria-label="More page actions"
                  title="More page actions"
                  className={cn("!px-2", open && "!bg-nb-yellow")}
                >
                  <MoreHorizontal className="h-4 w-4" strokeWidth={2.5} />
                </Button>
              )}
            >
              <div className="max-h-[70vh] overflow-y-auto">
                <MenuLabel>Paper style</MenuLabel>
                {PAPER_STYLES.map((style) => (
                  <MenuItem
                    key={style.id}
                    checked={paperStyle === style.id}
                    onSelect={() => setStoredPaperStyle(style.id)}
                  >
                    {style.label}
                  </MenuItem>
                ))}

                <MenuSeparator />
                <MenuLabel>Move to section</MenuLabel>
                {sections.map((sec) => (
                  <MenuItem
                    key={sec.id}
                    checked={page.sectionId === sec.id}
                    icon={
                      <span
                        aria-hidden
                        style={{ backgroundColor: sec.color }}
                        className="h-3 w-3 border-2 border-ink"
                      />
                    }
                    onSelect={() => {
                      if (page.sectionId !== sec.id) {
                        void onMovePageToSection(page.id, sec.id);
                      }
                    }}
                  >
                    {sec.title}
                  </MenuItem>
                ))}
                <MenuItem
                  checked={page.sectionId === null}
                  icon={<FolderInput className="h-4 w-4" />}
                  onSelect={() => {
                    if (page.sectionId !== null) {
                      void onMovePageToSection(page.id, null);
                    }
                  }}
                >
                  Loose pages
                </MenuItem>

                <MenuSeparator />
                <MenuItem
                  icon={<ArrowUp className="h-4 w-4" />}
                  disabled={!canMoveUp}
                  onSelect={() => void onNudgePage(page.id, "up")}
                >
                  Move up
                </MenuItem>
                <MenuItem
                  icon={<ArrowDown className="h-4 w-4" />}
                  disabled={!canMoveDown}
                  onSelect={() => void onNudgePage(page.id, "down")}
                >
                  Move down
                </MenuItem>

                <MenuSeparator />
                {showCopyButton && (
                  <MenuItem
                    icon={<ArrowRight className="h-4 w-4" />}
                    onSelect={handleCopyRoughToFairClick}
                  >
                    Copy Rough → Fair
                  </MenuItem>
                )}
                <MenuItem
                  icon={<Save className="h-4 w-4" />}
                  disabled={combinedSaveState === "saving"}
                  hint="Ctrl+S"
                  onSelect={() => void handleManualSaveAll()}
                >
                  Save now
                </MenuItem>
                <MenuItem
                  icon={<Printer className="h-4 w-4" />}
                  onSelect={() => window.print()}
                >
                  Print
                </MenuItem>
              </div>
            </Menu>
          </div>
        </div>

        {/* Row 2: title */}
        <input
          type="text"
          value={title}
          readOnly={recallMode}
          onChange={(e) => handleTitleChange(e.target.value)}
          onBlur={() => {
            if (titleTimerRef.current) {
              void saveTitle(latestRef.current.title);
            }
          }}
          placeholder="Untitled page"
          aria-label="Page title"
          className="mt-3 w-full min-w-0 border-b-[3px] border-transparent bg-transparent pb-1 text-3xl font-bold tracking-tight text-ink placeholder:text-faint focus:border-ink focus:outline-none lg:text-4xl"
        />

        {/* Row 3: controls */}
        <div className="no-print mt-5 flex flex-wrap items-center gap-3">
          <Segmented
            label="Draft mode"
            size="sm"
            value={editMode}
            onChange={setEditMode}
            options={PAGE_EDIT_MODES.map((mode) => ({
              id: mode.id,
              label: EDIT_MODE_SHORT_LABEL[mode.id],
              title: mode.label,
            }))}
          />

          <Button
            size="sm"
            pressed={recallMode}
            onClick={() => setRecallMode((v) => !v)}
            title="Cover & reveal recall mode"
          >
            {recallMode ? (
              <Eye className="h-4 w-4" strokeWidth={2.5} />
            ) : (
              <Sparkles className="h-4 w-4" strokeWidth={2.5} />
            )}
            <span>Recall</span>
          </Button>

          <Button
            size="sm"
            onClick={() => void handleQuickMarkRevised()}
            disabled={markingRevised}
            title="Log a revision review right now"
          >
            <CheckCheck className="h-4 w-4" strokeWidth={2.5} />
            <span>Mark revised</span>
          </Button>

          <Menu
            width="w-64"
            renderTrigger={({ open, ...p }) => (
              <Button
                {...p}
                size="sm"
                className={open ? "!bg-nb-yellow" : undefined}
                aria-label={`Page status: ${PAGE_STATUS_META[status].label}`}
              >
                <StatusDot status={status} />
                <span>{PAGE_STATUS_META[status].label}</span>
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.5} />
              </Button>
            )}
          >
            <MenuLabel>Revision status</MenuLabel>
            {(["rough", "reviewing", "solid"] as const).map((option) => (
              <MenuItem
                key={option}
                checked={status === option}
                icon={<StatusDot status={option} />}
                onSelect={() => void handleStatusChange(option)}
              >
                <span title={PAGE_STATUS_META[option].description}>
                  {PAGE_STATUS_META[option].label}
                </span>
              </MenuItem>
            ))}
          </Menu>

          <Menu
            width="w-60"
            renderTrigger={({ open, ...p }) => (
              <Button
                {...p}
                size="sm"
                className={open ? "!bg-nb-yellow" : undefined}
                aria-label={`Tab flag: ${activeTabMeta.label}`}
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-3 w-3 shrink-0 border-2 border-ink",
                    activeTabMeta.swatchClass,
                  )}
                />
                <span>
                  {tabColor === "none" ? "No flag" : activeTabMeta.shortLabel}
                </span>
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.5} />
              </Button>
            )}
          >
            <MenuLabel>Tab flag</MenuLabel>
            {TAB_OPTIONS.map((opt) => {
              const meta = TAB_COLOR_META[opt];
              return (
                <MenuItem
                  key={opt}
                  checked={tabColor === opt}
                  icon={
                    <span
                      aria-hidden
                      className={cn(
                        "h-3.5 w-3.5 border-2 border-ink",
                        meta.swatchClass,
                      )}
                    />
                  }
                  onSelect={() => void handleTabColorChange(opt)}
                >
                  {meta.label}
                </MenuItem>
              );
            })}
          </Menu>

          <div className="ml-auto flex flex-col items-end gap-0.5 text-right">
            <span aria-live="polite" className="min-h-[18px]">
              {renderSaveBadge(combinedSaveState) ?? (
                <span className="font-mono text-[12px] text-muted">
                  Auto-save on
                </span>
              )}
            </span>
            <span className="font-mono text-[12px] text-muted">
              Revised: {lastRevisedLabel}
            </span>
          </div>
        </div>

        {/* Sheet */}
        <Sheet className="mt-6 flex flex-1 flex-col">
          <div
            className={cn(
              "print-paper-body flex flex-1 flex-col px-6 py-6 lg:px-10 lg:py-8",
              paperClass,
            )}
          >
            {/* Print-only Metadata Header */}
            <div className="print-only mb-2 text-xs text-muted">
              {binder.title} / {section ? section.title : "Loose Pages"}
              {pageNumber !== null ? ` • p.${pageNumber}` : ""} • Status:{" "}
              {PAGE_STATUS_META[status].label}
              {tabColor !== "none" ? ` • Tab: ${activeTabMeta.label}` : ""}
            </div>

            {/* Study Mode vs Editor Modes */}
            {recallMode ? (
              <div className="flex flex-1 flex-col">
                <div className="no-print mb-3 flex items-center justify-between border-b-2 border-ink pb-2">
                  <span className="nb-label text-[12px]">
                    Recall study (
                    {editMode === "rough" ? "Rough Draft" : "Fair Notes"})
                  </span>
                </div>
                {editMode !== "rough" && memoryMap && (
                  <MemoryMapView data={memoryMap} readOnly />
                )}
                <RecallStudyView
                  key={`recall-${page.id}-${editMode}`}
                  html={recallHtml}
                />
              </div>
            ) : (
              <>
                {editMode === "rough" && (
                  <div className="flex flex-1 flex-col">
                    {renderEditorHeader("Rough Draft", roughSaveState)}
                    <PageEditor
                      key={`${page.id}-rough-single`}
                      initialContent={roughContent}
                      placeholder="Capture raw practice notes, errors, examples, or messy thoughts..."
                      onContentChange={(html) => {
                        setRoughContent(html);
                        latestRef.current.roughContent = html;
                        if (page) remember(page.id, "roughContent", html);
                      }}
                      onDirtyChange={(dirty) => {
                        if (dirty) setRoughSaveState("dirty");
                      }}
                      onAutoSave={async (html) => {
                        latestRef.current.roughContent = html;
                        return saveRough(html);
                      }}
                    />
                  </div>
                )}

                {editMode === "fair" && (
                  <div className="flex flex-1 flex-col">
                    {renderEditorHeader(
                      "Fair Notes (Distilled Reference)",
                      fairSaveState,
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setOrganizeModalOpen(true)}
                        className="!h-7 !text-[11px]"
                      >
                        <Sparkles className="h-3 w-3" strokeWidth={2.5} />
                        <span>Organize Fair from Rough</span>
                      </Button>,
                    )}
                    {memoryMap && (
                      <MemoryMapView
                        data={memoryMap}
                        onChange={(next) => void handleMemoryMapChange(next)}
                      />
                    )}
                    <PageEditor
                      key={`${page.id}-fair-single-${fairVersion}`}
                      initialContent={fairContent}
                      placeholder="Rewrite and distill your key takeaways, rules, and clean examples here..."
                      onContentChange={(html) => {
                        setFairContent(html);
                        latestRef.current.fairContent = html;
                        if (page) remember(page.id, "fairContent", html);
                      }}
                      onDirtyChange={(dirty) => {
                        if (dirty) setFairSaveState("dirty");
                      }}
                      onAutoSave={async (html) => {
                        latestRef.current.fairContent = html;
                        return saveFair(html);
                      }}
                    />
                  </div>
                )}

                {editMode === "split" && (
                  <div className="grid flex-1 grid-cols-1 xl:grid-cols-2">
                    {/* Left: Rough Draft */}
                    <section className="flex min-w-0 flex-col pb-6 xl:pr-6 xl:pb-0">
                      {renderEditorHeader("Rough Draft", roughSaveState)}
                      <PageEditor
                        key={`${page.id}-rough-split`}
                        initialContent={roughContent}
                        placeholder="Raw notes & observations..."
                        onContentChange={(html) => {
                          setRoughContent(html);
                          latestRef.current.roughContent = html;
                          if (page) remember(page.id, "roughContent", html);
                        }}
                        onDirtyChange={(dirty) => {
                          if (dirty) setRoughSaveState("dirty");
                        }}
                        onAutoSave={async (html) => {
                          latestRef.current.roughContent = html;
                          return saveRough(html);
                        }}
                      />
                    </section>

                    {/* Right: Fair Notes */}
                    <section className="flex min-w-0 flex-col border-t-[3px] border-ink pt-6 xl:border-t-0 xl:border-l-[3px] xl:pt-0 xl:pl-6">
                      {renderEditorHeader(
                        "Fair Notes",
                        fairSaveState,
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => setOrganizeModalOpen(true)}
                          className="!h-7 !text-[11px]"
                        >
                          <Sparkles className="h-3 w-3" strokeWidth={2.5} />
                          <span>Organize Fair</span>
                        </Button>,
                      )}
                      {memoryMap && (
                        <MemoryMapView
                          data={memoryMap}
                          onChange={(next) => void handleMemoryMapChange(next)}
                        />
                      )}
                      <PageEditor
                        key={`${page.id}-fair-split-${fairVersion}`}
                        initialContent={fairContent}
                        placeholder="Distilled, clean reference notes..."
                        onContentChange={(html) => {
                          setFairContent(html);
                          latestRef.current.fairContent = html;
                          if (page) remember(page.id, "fairContent", html);
                        }}
                        onDirtyChange={(dirty) => {
                          if (dirty) setFairSaveState("dirty");
                        }}
                        onAutoSave={async (html) => {
                          latestRef.current.fairContent = html;
                          return saveFair(html);
                        }}
                      />
                    </section>
                  </div>
                )}
              </>
            )}

            {/* Print-only Margin Sticky Notes Section */}
            {stickyNotes.length > 0 && (
              <section className="print-only mt-6 border-t border-ink pt-4">
                <h4 className="mb-2 text-xs font-semibold tracking-wider uppercase">
                  Margin Sticky Notes
                </h4>
                <ul className="space-y-2">
                  {stickyNotes.map((note) => (
                    <li
                      key={note.id}
                      className={`border p-2.5 text-xs ${STICKY_NOTE_META[note.color].cardClass}`}
                    >
                      {note.content}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </Sheet>

        {/* Footer line */}
        <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] text-muted">
          <span>
            {sectionLabel}
            {pageNumber !== null ? ` · p.${pageNumber}` : ""} · Rough & Fair
            auto-save independently
          </span>
          <span>
            Paper: {PAPER_STYLES.find((s) => s.id === paperStyle)?.label}
          </span>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCopyOpen}
        title="Replace Fair Notes?"
        body="Fair Notes already has content. Replace it with your current Rough Draft?"
        confirmLabel="Replace Fair Notes"
        onConfirm={() => void performCopyRoughToFair()}
        onCancel={() => setConfirmCopyOpen(false)}
      />

      {/* Organize Fair from Rough AI Modal */}
      {organizeModalOpen && page && (
        <OrganizeFairModal
          open
          pageId={page.id}
          original={fairContent}
          hasExistingFair={hasFairNotes(fairContent)}
          onClose={() => setOrganizeModalOpen(false)}
          onOpenAISettings={() => onOpenAISettings?.()}
          onApply={handleApplyOrganizedFair}
        />
      )}

      {/* Margin Sticky Notes drawer (portal) */}
      {showStickyPanel && page && (
        <StickyNotesPanel
          key={`sticky-${page.id}`}
          pageId={page.id}
          notes={stickyNotes}
          pageTitle={title}
          onCreateNote={onCreateStickyNote}
          onUpdateNote={onUpdateStickyNote}
          onDeleteNote={onDeleteStickyNote}
          onStickyNotesAdded={onStickyNotesAdded}
          onOpenAISettings={onOpenAISettings}
          onClose={() => setShowStickyPanel(false)}
        />
      )}
    </main>
  );
}
