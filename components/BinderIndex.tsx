"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

import {
  BookOpen,
  BookOpenText,
  FilePlus2,
  FolderPlus,
  GripVertical,
  ListFilter,
  Search,
  SearchX,
  X,
} from "lucide-react";
import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import { ColorPicker } from "@/components/ui/ColorPicker";
import {
  SECTION_COLORS,
  TAB_COLOR_META,
  needsRewrite,
  stripHtml,
  type TabColor,
} from "@/lib/constants";
import { Button, EmptyState, StatusDot, cn } from "@/components/ui/primitives";
import {
  ConfirmDialog,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Modal,
} from "@/components/ui/overlays";

import {
  SortablePageRow,
  SortableSectionGroup,
  LoosePagesDropZone,
  writeExpanded,useExpandedSections,
} from "@/features/binders/SortableRows";
interface BinderIndexProps {
  binder: Binder | null;
  sections: Section[];
  pages: Page[];
  stickyNotes: StickyNote[];
  activeView: "index" | "page";
  activePageId: number | null;
  /** Kept for API compatibility — the Contents tab now lives in TopBar. */
  onSelectFrontIndex: () => void;
  /** Open "New page from a source" (link, file, YouTube). */
  onCreateFromSource?: () => void;
  onSelectPage: (pageId: number) => void;
  onCreateSection: (input: {
    binderId: number;
    title: string;
    color: string;
  }) => Promise<boolean>;
  onRenameSection: (id: number, title: string) => Promise<boolean>;
  onChangeSectionColor?: (id: number, color: string) => Promise<boolean>;
  onDeleteSection: (id: number) => Promise<boolean>;
  onCreatePage: (input: {
    binderId: number;
    sectionId: number | null;
    title?: string;
  }) => Promise<boolean>;
  onDeletePage: (id: number) => Promise<boolean>;
  onPreviewPagesReorder: (nextPages: Page[]) => void;
  onCommitPagesReorder: (nextPages: Page[]) => Promise<void>;
  onCommitSectionsReorder: (nextSections: Section[]) => Promise<void>;
  isPending: boolean;
}

function normalizePagesInBinder(
  orderedSections: Section[],
  allPages: Page[],
): Page[] {
  const result: Page[] = [];
  const seen = new Set<number>();

  for (const sec of orderedSections) {
    const secPages = allPages.filter((p) => p.sectionId === sec.id);
    secPages.forEach((p, idx) => {
      result.push({ ...p, sortOrder: idx });
      seen.add(p.id);
    });
  }

  const loosePages = allPages.filter((p) => !seen.has(p.id));
  loosePages.forEach((p, idx) => {
    result.push({ ...p, sectionId: null, sortOrder: idx });
  });

  return result;
}

/* ------------------------------------------------------------------ */
/* Page row                                                            */
/* ------------------------------------------------------------------ */

const TAB_FILTER_OPTIONS: ("all" | Exclude<TabColor, "none">)[] = [
  "all",
  "yellow",
  "red",
  "blue",
  "green",
];

/* ------------------------------------------------------------------ */
/* Sidebar                                                             */
/* ------------------------------------------------------------------ */

export function BinderIndex({
  binder,
  sections,
  pages,
  stickyNotes,
  activeView,
  activePageId,
  onCreateFromSource,
  onSelectPage,
  onCreateSection,
  onRenameSection,
  onChangeSectionColor,
  onDeleteSection,
  onCreatePage,
  onDeletePage,
  onPreviewPagesReorder,
  onCommitPagesReorder,
  onCommitSectionsReorder,
  isPending,
}: BinderIndexProps) {
  const [isCreatingSection, setIsCreatingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionColor, setNewSectionColor] = useState<string>(
    SECTION_COLORS[0].hex,
  );

  const [editingSectionId, setEditingSectionId] = useState<number | null>(null);
  const [recolorSection, setRecolorSection] = useState<Section | null>(null);
  const [recolorValue, setRecolorValue] = useState("#5CA8FF");
  const [editingSectionTitle, setEditingSectionTitle] = useState("");
  const [confirmDeleteSectionId, setConfirmDeleteSectionId] = useState<
    number | null
  >(null);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<number | null>(
    null,
  );
  const [activeDragItem, setActiveDragItem] = useState<
    { type: "section"; section: Section } | { type: "page"; page: Page } | null
  >(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [tabFilter, setTabFilter] = useState<"all" | Exclude<TabColor, "none">>(
    "all",
  );
  /** Show only pages with a rough draft but no Fair notes yet. */
  const [rewriteFilter, setRewriteFilter] = useState(false);
  const dragPagesSnapshotRef = useRef<Page[] | null>(null);

  const binderIdForMemory = binder?.id ?? null;
  const storedExpanded = useExpandedSections(binderIdForMemory);
  const activePageSectionId =
    pages.find((p) => p.id === activePageId)?.sectionId ?? null;
  const expandedSections = useMemo(
    () =>
      storedExpanded ??
      new Set(activePageSectionId !== null ? [activePageSectionId] : []),
    [storedExpanded, activePageSectionId],
  );

  function toggleSectionCollapsed(sectionId: number) {
    if (binderIdForMemory === null) return;
    const next = new Set(expandedSections);
    if (next.has(sectionId)) next.delete(sectionId);
    else next.add(sectionId);
    writeExpanded(binderIdForMemory, next);
  }

  // Opening a page from elsewhere (Contents, Revision Desk, a new page)
  // makes sure its section is open so the active row is visible.
  useEffect(() => {
    if (
      binderIdForMemory === null ||
      activePageSectionId === null ||
      storedExpanded === null ||
      storedExpanded.has(activePageSectionId)
    ) {
      return;
    }
    writeExpanded(binderIdForMemory, [...storedExpanded, activePageSectionId]);
    // Only react to the active page changing, not to manual toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePageId]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  if (!binder) {
    return (
      <aside
        aria-label="Binder pages"
        className="no-print flex h-full w-[300px] shrink-0 flex-col items-center justify-center border-r-[3px] border-ink bg-paper p-5"
      >
        <EmptyState
          className="px-5 py-8"
          icon={<BookOpen className="h-6 w-6" strokeWidth={2.5} />}
          title="No binder"
          body="Pick or create a binder on the shelf to see its sections and pages."
        />
      </aside>
    );
  }

  const activeBinder = binder;
  const pageNumberMap = new Map<number, number>();
  pages.forEach((p, index) => {
    pageNumberMap.set(p.id, index + 1);
  });

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isFiltered =
    normalizedQuery.length > 0 || tabFilter !== "all" || rewriteFilter;
  const toRewriteCount = pages.filter(needsRewrite).length;

  const stickyByPage = new Map<number, string>();
  if (normalizedQuery.length > 0) {
    for (const note of stickyNotes) {
      const prev = stickyByPage.get(note.pageId) ?? "";
      stickyByPage.set(note.pageId, `${prev} ${note.content}`);
    }
  }

  const visiblePages = isFiltered
    ? pages.filter((p) => {
        if (tabFilter !== "all" && p.tabColor !== tabFilter) {
          return false;
        }
        if (rewriteFilter && !needsRewrite(p)) {
          return false;
        }
        if (normalizedQuery.length > 0) {
          const haystack = [
            p.title,
            stripHtml(p.roughContent),
            stripHtml(p.fairContent),
            stickyByPage.get(p.id) ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(normalizedQuery)) {
            return false;
          }
        }
        return true;
      })
    : pages;

  const bySection = new Map<number | null, Page[]>();
  for (const p of visiblePages) {
    const list = bySection.get(p.sectionId);
    if (list) list.push(p);
    else bySection.set(p.sectionId, [p]);
  }
  const visibleSections = isFiltered
    ? sections.filter((s) => bySection.has(s.id))
    : sections;
  const unsectionedPages = bySection.get(null) ?? [];
  const activePage = pages.find((p) => p.id === activePageId) ?? null;
  const defaultSectionId = activePage?.sectionId ?? sections[0]?.id ?? null;

  const sectionPendingDelete =
    confirmDeleteSectionId !== null
      ? (sections.find((s) => s.id === confirmDeleteSectionId) ?? null)
      : null;
  const pagePendingDelete =
    confirmDeletePageId !== null
      ? (pages.find((p) => p.id === confirmDeletePageId) ?? null)
      : null;

  function clearFilters() {
    setSearchQuery("");
    setTabFilter("all");
    setRewriteFilter(false);
  }

  function selectPage(pageId: number) {
    setConfirmDeletePageId(null);
    onSelectPage(pageId);
  }

  function requestDeletePage(pageId: number) {
    setConfirmDeletePageId((prev) => (prev === pageId ? null : pageId));
  }

  async function confirmDeletePage() {
    if (confirmDeletePageId === null || isPending) return;
    const ok = await onDeletePage(confirmDeletePageId);
    if (ok) setConfirmDeletePageId(null);
  }

  async function confirmDeleteSection() {
    if (confirmDeleteSectionId === null || isPending) return;
    const ok = await onDeleteSection(confirmDeleteSectionId);
    if (ok) setConfirmDeleteSectionId(null);
  }

  async function handleCreateSectionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newSectionTitle.trim()) return;
    const ok = await onCreateSection({
      binderId: activeBinder.id,
      title: newSectionTitle.trim(),
      color: newSectionColor,
    });
    if (ok) {
      setNewSectionTitle("");
      setNewSectionColor(SECTION_COLORS[0].hex);
      setIsCreatingSection(false);
    }
  }

  async function handleRenameSectionSubmit(e: React.FormEvent, id: number) {
    e.preventDefault();
    if (!editingSectionTitle.trim()) return;
    const ok = await onRenameSection(id, editingSectionTitle.trim());
    if (ok) {
      setEditingSectionId(null);
      setEditingSectionTitle("");
    }
  }

  function resolveTargetSectionId(overId: string): number | null | undefined {
    if (overId === "section-drop-loose") return null;
    if (overId.startsWith("section-drop-")) {
      const parsed = Number(overId.replace("section-drop-", ""));
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    if (overId.startsWith("section-")) {
      const parsed = Number(overId.replace("section-", ""));
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    if (overId.startsWith("page-")) {
      const targetPageId = Number(overId.replace("page-", ""));
      const targetPage = pages.find((p) => p.id === targetPageId);
      return targetPage ? targetPage.sectionId : undefined;
    }
    return undefined;
  }

  function handleDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    if (id.startsWith("section-")) {
      const secId = Number(id.replace("section-", ""));
      const sec = sections.find((s) => s.id === secId);
      if (sec) setActiveDragItem({ type: "section", section: sec });
    } else if (id.startsWith("page-")) {
      dragPagesSnapshotRef.current = pages;
      const pageId = Number(id.replace("page-", ""));
      const pg = pages.find((p) => p.id === pageId);
      if (pg) setActiveDragItem({ type: "page", page: pg });
    }
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    if (!activeId.startsWith("page-") || activeId === overId) return;

    const draggedPageId = Number(activeId.replace("page-", ""));
    const draggedPage = pages.find((p) => p.id === draggedPageId);
    if (!draggedPage) return;

    const targetSectionId = resolveTargetSectionId(overId);
    if (targetSectionId === undefined) return;
    if (draggedPage.sectionId === targetSectionId) return;

    const withoutDragged = pages.filter((p) => p.id !== draggedPageId);
    const movedPage: Page = { ...draggedPage, sectionId: targetSectionId };

    let insertIdx = withoutDragged.length;
    if (overId.startsWith("page-")) {
      const overPageId = Number(overId.replace("page-", ""));
      const overIdx = withoutDragged.findIndex((p) => p.id === overPageId);
      if (overIdx !== -1) insertIdx = overIdx;
    } else {
      // Append at the end of the target section
      const lastInTarget = withoutDragged.reduce(
        (acc, p, idx) => (p.sectionId === targetSectionId ? idx : acc),
        -1,
      );
      if (lastInTarget !== -1) {
        insertIdx = lastInTarget + 1;
      }
    }

    const updated = [
      ...withoutDragged.slice(0, insertIdx),
      movedPage,
      ...withoutDragged.slice(insertIdx),
    ];
    onPreviewPagesReorder(normalizePagesInBinder(sections, updated));
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const dragged = activeDragItem;
    setActiveDragItem(null);

    const activeId = String(active.id);
    dragPagesSnapshotRef.current = null;

    if (activeId.startsWith("section-") && over) {
      const overId = String(over.id);
      const activeSecId = Number(activeId.replace("section-", ""));
      const targetSecId = resolveTargetSectionId(overId);
      if (typeof targetSecId === "number" && targetSecId !== activeSecId) {
        const oldIdx = sections.findIndex((s) => s.id === activeSecId);
        const newIdx = sections.findIndex((s) => s.id === targetSecId);
        if (oldIdx !== -1 && newIdx !== -1) {
          const nextSections = arrayMove(sections, oldIdx, newIdx).map(
            (s, idx) => ({ ...s, sortOrder: idx }),
          );
          void onCommitSectionsReorder(nextSections);
        }
      }
      return;
    }

    if (activeId.startsWith("page-")) {
      const draggedPageId = Number(activeId.replace("page-", ""));
      let nextPages = pages;

      if (over) {
        const overId = String(over.id);
        if (overId.startsWith("page-") && overId !== activeId) {
          const overPageId = Number(overId.replace("page-", ""));
          const oldIdx = pages.findIndex((p) => p.id === draggedPageId);
          const newIdx = pages.findIndex((p) => p.id === overPageId);
          if (oldIdx !== -1 && newIdx !== -1) {
            const targetSecId = pages[newIdx].sectionId;
            const moved = arrayMove(pages, oldIdx, newIdx).map((p) =>
              p.id === draggedPageId ? { ...p, sectionId: targetSecId } : p,
            );
            nextPages = normalizePagesInBinder(sections, moved);
          }
        } else {
          nextPages = normalizePagesInBinder(sections, pages);
        }
      } else if (dragged?.type === "page") {
        nextPages = normalizePagesInBinder(sections, pages);
      }

      onPreviewPagesReorder(nextPages);
      void onCommitPagesReorder(nextPages);
    }
  }

  const activeFilterMeta =
    tabFilter !== "all" ? TAB_COLOR_META[tabFilter] : null;

  return (
    <aside
      aria-label="Binder pages"
      className="no-print flex h-full w-[300px] shrink-0 flex-col border-r-[3px] border-ink bg-paper"
    >
      {/* Header: label + search + filter */}
      <div className="space-y-3 border-b-[3px] border-ink px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between">
          <span className="nb-label">Pages</span>
          <span className="font-mono text-[12px] text-muted">
            {isFiltered
              ? `${visiblePages.length}/${pages.length}`
              : pages.length}{" "}
            {pages.length === 1 ? "pg" : "pgs"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pages & stickies…"
              aria-label="Search binder pages"
              className="nb-input h-10 !pr-8 !pl-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                title="Clear search"
                className="absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center border-2 border-transparent hover:border-ink hover:bg-nb-yellow"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.5} />
              </button>
            )}
          </div>

          <Menu
            align="end"
            width="w-60"
            renderTrigger={(p) => (
              <Button
                onClick={p.onClick}
                aria-expanded={p["aria-expanded"]}
                aria-haspopup={p["aria-haspopup"]}
                aria-controls={p["aria-controls"]}
                variant={
                  activeFilterMeta || rewriteFilter ? "primary" : "neutral"
                }
                aria-label={
                  activeFilterMeta
                    ? `Filter by bookmark tab (active: ${activeFilterMeta.label})`
                    : "Filter by bookmark tab"
                }
                title={
                  activeFilterMeta
                    ? `Filtering: ${activeFilterMeta.label}`
                    : "Filter by bookmark tab"
                }
                className="h-10 shrink-0 !gap-1.5 !px-2.5"
              >
                <ListFilter className="h-4 w-4" strokeWidth={2.5} />
                {activeFilterMeta && (
                  <span
                    aria-hidden
                    className={cn(
                      "h-3.5 w-3.5 border-2 border-ink",
                      activeFilterMeta.swatchClass,
                    )}
                  />
                )}
              </Button>
            )}
          >
            <MenuLabel>Bookmark tab</MenuLabel>
            {TAB_FILTER_OPTIONS.map((opt) => {
              if (opt === "all") {
                return (
                  <MenuItem
                    key="all"
                    checked={tabFilter === "all"}
                    icon={
                      <span className="h-3.5 w-3.5 border-2 border-dashed border-ink" />
                    }
                    hint={pages.length}
                    onSelect={() => setTabFilter("all")}
                  >
                    All tabs
                  </MenuItem>
                );
              }
              const meta = TAB_COLOR_META[opt];
              return (
                <MenuItem
                  key={opt}
                  checked={tabFilter === opt}
                  icon={
                    <span
                      className={cn(
                        "h-3.5 w-3.5 border-2 border-ink",
                        meta.swatchClass,
                      )}
                    />
                  }
                  hint={pages.filter((p) => p.tabColor === opt).length}
                  onSelect={() =>
                    setTabFilter((prev) => (prev === opt ? "all" : opt))
                  }
                >
                  {meta.shortLabel}
                </MenuItem>
              );
            })}
            <MenuSeparator />
            <MenuLabel>Notes</MenuLabel>
            <MenuItem
              checked={rewriteFilter}
              icon={
                <span className="h-3.5 w-3.5 border-2 border-ink bg-nb-lilac" />
              }
              hint={toRewriteCount}
              onSelect={() => setRewriteFilter((v) => !v)}
            >
              Not rewritten yet
            </MenuItem>
          </Menu>
        </div>

        {/* Nudge: rough drafts that never became Fair notes */}
        {!isFiltered && toRewriteCount > 0 && (
          <button
            type="button"
            onClick={() => setRewriteFilter(true)}
            title="Pages with a rough draft but no Fair notes. Rewriting them in your own words is where the learning happens."
            className="flex items-center justify-between gap-2 border-2 border-ink bg-nb-lilac-soft px-2.5 py-1.5 text-left text-[12px] leading-snug hover:bg-nb-lilac"
          >
            <span>
              <strong>
                {toRewriteCount} page{toRewriteCount === 1 ? "" : "s"}
              </strong>{" "}
              still only rough. Rewrite them into Fair notes.
            </span>
            <span className="shrink-0 font-bold underline underline-offset-2">
              Show
            </span>
          </button>
        )}

        {isFiltered && (
          <div className="flex items-start justify-between gap-2 border-2 border-ink bg-nb-yellow-soft px-2.5 py-1.5 text-[12px] leading-snug">
            <span>Drag-and-drop is paused while a search or filter is on.</span>
            <button
              type="button"
              onClick={clearFilters}
              className="shrink-0 font-bold underline underline-offset-2 hover:no-underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Draggable Sections & Pages List */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {sections.length === 0 && pages.length === 0 ? (
          <EmptyState
            className="px-5 py-8"
            icon={<FilePlus2 className="h-6 w-6" strokeWidth={2.5} />}
            title="Empty binder"
            body="Add a section to organize topics, or create your first loose-leaf page."
          />
        ) : isFiltered && visiblePages.length === 0 ? (
          <EmptyState
            className="px-5 py-8"
            icon={<SearchX className="h-6 w-6" strokeWidth={2.5} />}
            title="No matches"
            body={
              rewriteFilter && !normalizedQuery && tabFilter === "all"
                ? "Every page with a rough draft has Fair notes. Nice work."
                : "Try a different keyword or clear the filters."
            }
            action={
              <Button size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <DndContext
            id="binder-index-dnd"
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={() => {
              setActiveDragItem(null);
              if (dragPagesSnapshotRef.current) {
                onPreviewPagesReorder(dragPagesSnapshotRef.current);
                dragPagesSnapshotRef.current = null;
              }
            }}
          >
            <SortableContext
              items={visibleSections.map((s) => `section-${s.id}`)}
              strategy={verticalListSortingStrategy}
            >
              {visibleSections.map((section) => {
                const sectionPages = bySection.get(section.id) ?? [];
                return (
                  <SortableSectionGroup
                    key={section.id}
                    section={section}
                    sectionPages={sectionPages}
                    pageNumberMap={pageNumberMap}
                    activeView={activeView}
                    activePageId={activePageId}
                    isFiltered={isFiltered}
                    isCollapsed={!expandedSections.has(section.id)}
                    isPageDragActive={activeDragItem?.type === "page"}
                    onToggleCollapsed={toggleSectionCollapsed}
                    isEditing={editingSectionId === section.id}
                    editingTitle={editingSectionTitle}
                    confirmDeletePageId={confirmDeletePageId}
                    isPending={isPending}
                    onEditingTitleChange={setEditingSectionTitle}
                    onStartRename={(sec) => {
                      setEditingSectionId(sec.id);
                      setEditingSectionTitle(sec.title);
                      setConfirmDeleteSectionId(null);
                    }}
                    onStartRecolor={
                      onChangeSectionColor
                        ? (sec) => {
                            setRecolorSection(sec);
                            setRecolorValue(sec.color);
                          }
                        : undefined
                    }
                    onCancelRename={() => setEditingSectionId(null)}
                    onSaveRename={handleRenameSectionSubmit}
                    onRequestDeleteSection={(id) =>
                      setConfirmDeleteSectionId((prev) =>
                        prev === id ? null : id,
                      )
                    }
                    onCreatePageInSection={(secId) =>
                      void onCreatePage({
                        binderId: activeBinder.id,
                        sectionId: secId,
                        title: "Untitled Page",
                      })
                    }
                    onSelectPage={selectPage}
                    onRequestDeletePage={requestDeletePage}
                  />
                );
              })}
            </SortableContext>

            {/* Unsectioned / Loose Pages */}
            {(unsectionedPages.length > 0 ||
              activeDragItem?.type === "page") && (
              <LoosePagesDropZone>
                <div className="flex h-10 items-center justify-between border-2 border-dashed border-ink bg-paper-deep px-3">
                  <span className="text-[13px] font-bold tracking-wide uppercase">
                    Loose Pages
                  </span>
                  <span className="font-mono text-[12px] text-muted">
                    {unsectionedPages.length}
                  </span>
                </div>
                <SortableContext
                  items={unsectionedPages.map((p) => `page-${p.id}`)}
                  strategy={verticalListSortingStrategy}
                >
                  {unsectionedPages.length === 0 ? (
                    <div className="ml-3 border-2 border-dashed border-ink/50 px-3 py-2 text-[13px] text-muted">
                      Drop page here to unfile from section
                    </div>
                  ) : (
                    <ul className="space-y-1 pl-3">
                      {unsectionedPages.map((p) => (
                        <SortablePageRow
                          key={p.id}
                          page={p}
                          pageNumber={pageNumberMap.get(p.id) ?? 1}
                          isActive={
                            activeView === "page" && p.id === activePageId
                          }
                          isDragDisabled={isFiltered}
                          isConfirmingDelete={confirmDeletePageId === p.id}
                          onSelectPage={selectPage}
                          onRequestDelete={requestDeletePage}
                        />
                      ))}
                    </ul>
                  )}
                </SortableContext>
              </LoosePagesDropZone>
            )}

            <DragOverlay>
              {activeDragItem?.type === "page" && (
                <div className="flex h-10 rotate-2 items-center gap-2 border-2 border-ink bg-surface px-2.5 text-[14px] font-bold shadow-nb">
                  <GripVertical className="h-4 w-4 shrink-0 text-muted" />
                  <span className="font-mono text-[12px] font-normal text-muted">
                    p.{pageNumberMap.get(activeDragItem.page.id) ?? 1}
                  </span>
                  <StatusDot status={activeDragItem.page.status} />
                  <span className="truncate">
                    {activeDragItem.page.title || "Untitled Page"}
                  </span>
                </div>
              )}
              {activeDragItem?.type === "section" && (
                <div className="flex h-10 rotate-2 items-center gap-2 border-2 border-ink bg-nb-yellow px-3 text-[13px] font-bold tracking-wide uppercase shadow-nb">
                  <span
                    style={{ backgroundColor: activeDragItem.section.color }}
                    className="h-4 w-4 shrink-0 border-2 border-ink"
                  />
                  <span className="truncate">
                    {activeDragItem.section.title}
                  </span>
                </div>
              )}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {/* Footer actions */}
      <div className="flex flex-wrap gap-2 border-t-[3px] border-ink bg-paper p-3">
        {onCreateFromSource && (
          <Button
            variant="dark"
            className="w-full"
            disabled={isPending}
            onClick={onCreateFromSource}
            title="AI notes from an article, paper, file or YouTube video"
          >
            <BookOpenText className="h-4 w-4" strokeWidth={2.5} />
            From a source
          </Button>
        )}
        <Button
          variant="primary"
          className="flex-1"
          disabled={isPending}
          onClick={() =>
            onCreatePage({
              binderId: activeBinder.id,
              sectionId: defaultSectionId,
              title: "Untitled Page",
            })
          }
        >
          <FilePlus2 className="h-4 w-4" strokeWidth={2.5} />
          Page
        </Button>
        <Button
          className="flex-1"
          onClick={() => {
            setIsCreatingSection(true);
            setConfirmDeleteSectionId(null);
          }}
        >
          <FolderPlus className="h-4 w-4" strokeWidth={2.5} />
          Section
        </Button>
      </div>

      {/* Change section colour */}
      <Modal
        open={recolorSection !== null}
        onClose={() => setRecolorSection(null)}
        title="Section colour"
      >
        {recolorSection && (
          <form
            className="space-y-5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onChangeSectionColor) return;
              const ok =
                recolorValue === recolorSection.color ||
                (await onChangeSectionColor(recolorSection.id, recolorValue));
              if (ok) setRecolorSection(null);
            }}
          >
            <div className="flex items-center gap-3 border-2 border-ink bg-paper p-3">
              <span
                aria-hidden
                className="h-5 w-5 shrink-0 border-2 border-ink"
                style={{ backgroundColor: recolorValue }}
              />
              <span className="truncate text-[14px] font-bold uppercase">
                {recolorSection.title}
              </span>
            </div>
            <ColorPicker
              presets={SECTION_COLORS}
              value={recolorValue}
              onChange={setRecolorValue}
              label="Section colour"
            />
            <div className="flex justify-end gap-3">
              <Button onClick={() => setRecolorSection(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={isPending}>
                Save colour
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* New Section modal */}
      <Modal
        open={isCreatingSection}
        onClose={() => setIsCreatingSection(false)}
        title="New section"
      >
        <form onSubmit={handleCreateSectionSubmit} className="space-y-5">
          <label className="block space-y-1.5">
            <span className="nb-label block">Name</span>
            <input
              type="text"
              value={newSectionTitle}
              onChange={(e) => setNewSectionTitle(e.target.value)}
              placeholder="e.g. Core Principles"
              autoFocus
              className="nb-input"
            />
          </label>
          <div className="space-y-2">
            <span className="nb-label block">Colour</span>
            <ColorPicker
              presets={SECTION_COLORS}
              value={newSectionColor}
              onChange={setNewSectionColor}
              label="Section colour"
            />
          </div>
          <div className="flex justify-end gap-3">
            <Button onClick={() => setIsCreatingSection(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isPending || !newSectionTitle.trim()}
            >
              Add section
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete confirmations */}
      <ConfirmDialog
        open={sectionPendingDelete !== null}
        title="Delete section?"
        body={
          <>
            <strong>{sectionPendingDelete?.title}</strong> will be removed. Its
            pages are kept and become loose pages.
          </>
        }
        confirmLabel="Delete section"
        onConfirm={() => void confirmDeleteSection()}
        onCancel={() => setConfirmDeleteSectionId(null)}
      />
      <ConfirmDialog
        open={pagePendingDelete !== null}
        title="Delete page?"
        body={
          <>
            Remove{" "}
            <strong>{pagePendingDelete?.title || "Untitled Page"}</strong> from
            this binder? You can restore it from Trash.
          </>
        }
        confirmLabel="Delete page"
        onConfirm={() => void confirmDeletePage()}
        onCancel={() => setConfirmDeletePageId(null)}
      />
    </aside>
  );
}
