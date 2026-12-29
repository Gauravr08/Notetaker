"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  Ellipsis,
  GripVertical,
  Palette,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { Page, Section } from "@/db/schema";

import { TAB_COLOR_META, hasFairNotes } from "@/lib/constants";
import { IconButton, StatusDot, cn } from "@/components/ui/primitives";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/overlays";

interface SortablePageRowProps {
  page: Page;
  pageNumber: number;
  isActive: boolean;
  isDragDisabled: boolean;
  isConfirmingDelete: boolean;
  onSelectPage: (pageId: number) => void;
  onRequestDelete: (pageId: number) => void;
}

export function SortablePageRow({
  page,
  pageNumber,
  isActive,
  isDragDisabled,
  isConfirmingDelete,
  onSelectPage,
  onRequestDelete,
}: SortablePageRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `page-${page.id}`,
    disabled: isDragDisabled,
    data: { type: "page", page },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const tabMeta = TAB_COLOR_META[page.tabColor];
  const hasFair = hasFairNotes(page.fairContent);
  const title = page.title || "Untitled Page";

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "group flex h-10 items-center gap-1 border-2 pr-1 pl-0.5 transition-colors",
        isDragging
          ? "border-dashed border-ink bg-surface opacity-40"
          : isActive
            ? "border-ink bg-nb-yellow shadow-nb-xs"
            : "border-transparent hover:border-ink hover:bg-nb-yellow-soft",
        isDragDisabled && "pl-2",
      )}
    >
      {!isDragDisabled && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag ${title}`}
          title="Drag to reorder or move between sections"
          className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-muted transition-colors hover:text-ink active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}

      <button
        type="button"
        onClick={() => onSelectPage(page.id)}
        aria-current={isActive ? "page" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="w-8 shrink-0 font-mono text-[12px] text-muted">
          p.{pageNumber}
        </span>
        <StatusDot status={page.status} />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[14px]",
            isActive ? "font-bold" : "font-medium",
          )}
        >
          {title}
        </span>
        {hasFair && (
          <span
            title="Has Fair Notes written"
            className="inline-flex h-5 shrink-0 items-center border-2 border-ink bg-nb-green px-1 font-mono text-[11px] leading-none font-bold uppercase"
          >
            Fair
          </span>
        )}
        {page.tabColor !== "none" && (
          <span
            role="img"
            aria-label={`Tab: ${tabMeta.label}`}
            title={`Bookmark tab: ${tabMeta.label}`}
            className={cn(
              "h-3.5 w-3.5 shrink-0 border-2 border-ink",
              tabMeta.flagBgClass,
            )}
          />
        )}
      </button>

      <button
        type="button"
        onClick={() => onRequestDelete(page.id)}
        aria-label={`Delete ${title}`}
        title="Delete page"
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center border-2 border-transparent transition hover:border-ink hover:bg-nb-pink focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100",
          isActive || isConfirmingDelete ? "opacity-100" : "opacity-0",
        )}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Expanded-section memory (per binder, persisted in localStorage)     */
/* ------------------------------------------------------------------ */

const expandedListeners = new Set<() => void>();
const expandedKey = (binderId: number) => `folio:expanded-sections:${binderId}`;

function subscribeExpanded(cb: () => void) {
  expandedListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    expandedListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function writeExpanded(binderId: number, ids: Iterable<number>) {
  window.localStorage.setItem(
    expandedKey(binderId),
    JSON.stringify(Array.from(new Set(ids))),
  );
  expandedListeners.forEach((cb) => cb());
}

/**
 * Which sections are expanded. `null` until the user has toggled anything
 * in this binder; then only the active page's section starts open.
 */
export function useExpandedSections(binderId: number | null) {
  const raw = useSyncExternalStore(
    subscribeExpanded,
    () =>
      binderId === null
        ? null
        : window.localStorage.getItem(expandedKey(binderId)),
    () => null,
  );
  return useMemo<Set<number> | null>(() => {
    if (raw === null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? new Set(parsed.filter((n): n is number => typeof n === "number"))
        : null;
    } catch {
      return null;
    }
  }, [raw]);
}

/* ------------------------------------------------------------------ */
/* Section group                                                       */
/* ------------------------------------------------------------------ */

interface SortableSectionGroupProps {
  section: Section;
  sectionPages: Page[];
  pageNumberMap: Map<number, number>;
  activeView: "index" | "page";
  activePageId: number | null;
  isFiltered: boolean;
  /** Pages hidden (user collapsed the section). */
  isCollapsed: boolean;
  /** A page is being dragged — collapsed sections open while hovered. */
  isPageDragActive: boolean;
  onToggleCollapsed: (sectionId: number) => void;
  isEditing: boolean;
  editingTitle: string;
  confirmDeletePageId: number | null;
  isPending: boolean;
  onEditingTitleChange: (title: string) => void;
  onStartRename: (sec: Section) => void;
  onStartRecolor?: (sec: Section) => void;
  onCancelRename: () => void;
  onSaveRename: (e: React.FormEvent, id: number) => void;
  onRequestDeleteSection: (id: number) => void;
  onCreatePageInSection: (sectionId: number) => void;
  onSelectPage: (pageId: number) => void;
  onRequestDeletePage: (pageId: number) => void;
}

export function SortableSectionGroup({
  section,
  sectionPages,
  pageNumberMap,
  activeView,
  activePageId,
  isFiltered,
  isCollapsed,
  isPageDragActive,
  onToggleCollapsed,
  isEditing,
  editingTitle,
  confirmDeletePageId,
  isPending,
  onEditingTitleChange,
  onStartRename,
  onStartRecolor,
  onCancelRename,
  onSaveRename,
  onRequestDeleteSection,
  onCreatePageInSection,
  onSelectPage,
  onRequestDeletePage,
}: SortableSectionGroupProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `section-${section.id}`,
    disabled: isFiltered,
    data: { type: "section", section },
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `section-drop-${section.id}`,
    data: { type: "section-drop", sectionId: section.id },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // Searching/filtering always shows matches; dragging a page over a closed
  // section opens it so the page can be dropped at a precise position.
  const showPages = isFiltered || !isCollapsed || (isPageDragActive && isOver);
  const pagesRegionId = `section-pages-${section.id}`;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "space-y-1.5 transition",
        isDragging && "opacity-45",
        isOver &&
          "bg-nb-yellow-soft outline-2 outline-offset-2 outline-ink outline-dashed",
      )}
    >
      {/* Section header */}
      <div className="flex h-10 items-center gap-1.5 border-2 border-ink bg-surface pr-1 pl-1">
        {isEditing ? (
          <form
            onSubmit={(e) => onSaveRename(e, section.id)}
            className="flex min-w-0 flex-1 items-center gap-1"
          >
            <input
              type="text"
              value={editingTitle}
              onChange={(e) => onEditingTitleChange(e.target.value)}
              autoFocus
              aria-label="Section name"
              onKeyDown={(e) => {
                if (e.key === "Escape") onCancelRename();
              }}
              className="nb-input h-8 min-w-0 flex-1 !py-1 !text-[13px]"
            />
            <IconButton
              type="submit"
              label="Save section name"
              size="sm"
              variant="primary"
              className="!h-8 !w-8 shrink-0"
            >
              <Check className="h-4 w-4" strokeWidth={2.5} />
            </IconButton>
            <IconButton
              label="Cancel"
              size="sm"
              variant="ghost"
              onClick={onCancelRename}
              className="shrink-0"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </IconButton>
          </form>
        ) : (
          <>
            {!isFiltered && (
              <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={`Drag section ${section.title}`}
                title="Drag to reorder section"
                className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-muted transition-colors hover:text-ink active:cursor-grabbing"
              >
                <GripVertical className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleCollapsed(section.id)}
              aria-expanded={showPages}
              aria-controls={pagesRegionId}
              title={showPages ? "Collapse section" : "Expand section"}
              className={cn(
                "flex h-full min-w-0 flex-1 items-center gap-1.5 pl-1 text-left outline-none hover:bg-nb-yellow-soft focus-visible:bg-nb-yellow-soft",
                isFiltered && "ml-1.5",
              )}
            >
              <span
                aria-hidden
                style={{ backgroundColor: section.color }}
                className="h-4 w-4 shrink-0 border-2 border-ink"
              />
              <span className="min-w-0 flex-1 truncate text-[13px] font-bold tracking-wide uppercase">
                {section.title}
              </span>
              <span className="shrink-0 pr-1 font-mono text-[12px] text-muted">
                {sectionPages.length}
              </span>
            </button>

            <Menu
              align="end"
              width="w-56"
              renderTrigger={(p) => (
                <button
                  type="button"
                  onClick={p.onClick}
                  aria-expanded={p["aria-expanded"]}
                  aria-haspopup={p["aria-haspopup"]}
                  aria-controls={p["aria-controls"]}
                  aria-label={`Section actions for ${section.title}`}
                  title="Section actions"
                  className={cn(
                    "flex h-7 w-7 items-center justify-center border-2 transition-colors",
                    p.open
                      ? "border-ink bg-nb-yellow"
                      : "border-transparent hover:border-ink hover:bg-nb-yellow-soft",
                  )}
                >
                  <Ellipsis className="h-4 w-4" strokeWidth={2.5} />
                </button>
              )}
            >
              <MenuItem
                icon={<Plus className="h-4 w-4" />}
                disabled={isPending}
                onSelect={() => onCreatePageInSection(section.id)}
              >
                Add page here
              </MenuItem>
              <MenuItem
                icon={<Pencil className="h-4 w-4" />}
                onSelect={() => onStartRename(section)}
              >
                Rename section
              </MenuItem>
              {onStartRecolor && (
                <MenuItem
                  icon={<Palette className="h-4 w-4" />}
                  onSelect={() => onStartRecolor(section)}
                >
                  Change colour
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 className="h-4 w-4" />}
                onSelect={() => onRequestDeleteSection(section.id)}
              >
                Delete section…
              </MenuItem>
            </Menu>
          </>
        )}
      </div>

      {/* Pages inside section */}
      <div ref={setDropRef} id={pagesRegionId} className="min-h-[8px]">
        {/* Animated height: grid rows 0fr <-> 1fr, content fades/slides */}
        <div
          className={cn(
            "grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            showPages ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div
            inert={!showPages}
            aria-hidden={!showPages}
            className="min-h-0 overflow-hidden"
          >
            <div
              className={cn(
                "pr-1.5 pb-1.5 pt-0.5 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                showPages
                  ? "translate-y-0 opacity-100"
                  : "-translate-y-2 opacity-0",
              )}
            >
              <SortableContext
                items={sectionPages.map((p) => `page-${p.id}`)}
                strategy={verticalListSortingStrategy}
              >
                {sectionPages.length === 0 ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => onCreatePageInSection(section.id)}
                    className="ml-3 flex h-9 w-[calc(100%-0.75rem)] items-center gap-2 border-2 border-dashed border-ink/50 px-2.5 text-left text-[13px] text-muted transition-colors hover:border-ink hover:bg-nb-yellow-soft hover:text-ink disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Add or drop page in {section.title}
                    </span>
                  </button>
                ) : (
                  <ul className="space-y-1 pl-3">
                    {sectionPages.map((p) => (
                      <SortablePageRow
                        key={p.id}
                        page={p}
                        pageNumber={pageNumberMap.get(p.id) ?? 1}
                        isActive={
                          activeView === "page" && p.id === activePageId
                        }
                        isDragDisabled={isFiltered || !showPages}
                        isConfirmingDelete={confirmDeletePageId === p.id}
                        onSelectPage={onSelectPage}
                        onRequestDelete={onRequestDeletePage}
                      />
                    ))}
                  </ul>
                )}
              </SortableContext>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoosePagesDropZone({
  children,
}: {
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "section-drop-loose",
    data: { type: "section-drop", sectionId: null },
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "space-y-1.5 transition",
        isOver &&
          "bg-nb-yellow-soft outline-2 outline-offset-2 outline-ink outline-dashed",
      )}
    >
      {children}
    </div>
  );
}
