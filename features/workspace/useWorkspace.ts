"use client";
import { getPreferredModelSnapshot } from "@/lib/ai/clientPrefs";
import { readFiles } from "@/features/markdown/readFiles";
import { acknowledge, queuedSave } from "@/lib/drafts";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";

import {
  createBinderAction,
  createPageAction,
  createSectionAction,
  createStickyNoteAction,
  deleteBinderAction,
  deletePageAction,
  deleteSectionAction,
  deleteStickyNoteAction,
  importNotesAction,
  markPageRevisedAction,
  snoozePageAction,
  renameBinderAction,
  renameSectionAction,
  updateSectionColorAction,
  reorderPagesAction,
  reorderSectionsAction,
  updateBinderColorAction,
  updateBinderDetailsAction,
  updatePageAction,
  updateStickyNoteAction,
} from "@/app/actions";
import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import {
  BINDER_COLORS,
  type PageStatus,
  type StickyNoteColor,
} from "@/lib/constants";
import type { WorkspaceData } from "@/lib/queries";
import { isPageDueForRevision } from "@/lib/revision";

import { type PageFieldPatch } from "@/components/PageCanvas";

import { type SourceNotesResult } from "@/components/SourceNotesModal";

import { type WorkspaceMode } from "@/components/TopBar";

export type InitialWorkspaceView = "shelf" | "page" | "index" | "revision";

const SIDEBAR_KEY = "folio:sidebar-open";
let mobileOpen = false;
const sidebarListeners = new Set<() => void>();
function subscribeSidebar(cb: () => void) {
  sidebarListeners.add(cb);
  window.addEventListener("resize", cb);
  window.addEventListener("storage", cb);
  return () => {
    sidebarListeners.delete(cb);
    window.removeEventListener("resize", cb);
    window.removeEventListener("storage", cb);
  };
}
function readSidebar(): boolean {
  return window.matchMedia("(max-width: 760px)").matches
    ? mobileOpen
    : window.localStorage.getItem(SIDEBAR_KEY) !== "false";
}
function writeSidebar(open: boolean) {
  if (window.matchMedia("(max-width: 760px)").matches) mobileOpen = open;
  else window.localStorage.setItem(SIDEBAR_KEY, String(open));
  sidebarListeners.forEach((cb) => cb());
}

function modeFromView(view: InitialWorkspaceView): WorkspaceMode {
  if (view === "revision") return "revision";
  if (view === "shelf") return "shelf";
  return "binder";
}

export interface FolioWorkspaceProps {
  initialData: WorkspaceData;
  initialView: InitialWorkspaceView;
}

import { orderPagesForBinder as orderPagesClient } from "@/features/workspace/order";
export function useWorkspace({
  initialData,
  initialView,
}: FolioWorkspaceProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [prevInitialData, setPrevInitialData] = useState(initialData);
  const [prevInitialView, setPrevInitialView] = useState(initialView);
  const [binders, setBinders] = useState<Binder[]>(initialData.binders);
  const [sections, setSections] = useState<Section[]>(initialData.sections);
  const [pages, setPages] = useState<Page[]>(initialData.pages);
  const [stickyNotes, setStickyNotes] = useState<StickyNote[]>(
    initialData.stickyNotes,
  );
  const [allSections, setAllSections] = useState<Section[]>(
    initialData.allSections,
  );
  const [allPages, setAllPages] = useState<Page[]>(initialData.allPages);
  const [allStickyNotes, setAllStickyNotes] = useState<StickyNote[]>(
    initialData.allStickyNotes,
  );
  const [activeBinderId, setActiveBinderId] = useState<number | null>(
    initialData.activeBinderId,
  );
  const [activePageId, setActivePageId] = useState<number | null>(
    initialData.activePageId,
  );
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    modeFromView(initialView),
  );
  const sidebarOpen = useSyncExternalStore(
    subscribeSidebar,
    readSidebar,
    () => true,
  );
  const toggleSidebar = useCallback(() => writeSidebar(!readSidebar()), []);
  const [activeView, setActiveView] = useState<"index" | "page">(
    initialView === "index" ? "index" : "page",
  );
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  /** Green success toast, optionally with an "Open" link to a page. */
  const [notice, setNotice] = useState<{
    text: string;
    open?: { binderId: number; pageId: number };
  } | null>(null);

  // Alt+N from anywhere: quick capture. (e.code, so it also works where
  // Alt+N types a character, e.g. on macOS.)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyN") {
        e.preventDefault();
        setQuickCaptureOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [notice]);

  if (prevInitialData !== initialData || prevInitialView !== initialView) {
    setPrevInitialData(initialData);
    setPrevInitialView(initialView);
    setBinders(initialData.binders);
    setSections(initialData.sections);
    setPages(initialData.pages);
    setStickyNotes(initialData.stickyNotes);
    setAllSections(initialData.allSections);
    setAllPages(initialData.allPages);
    setAllStickyNotes(initialData.allStickyNotes);
    setActiveBinderId(initialData.activeBinderId);
    setActivePageId(initialData.activePageId);
    setWorkspaceMode(modeFromView(initialView));
    setActiveView(initialView === "index" ? "index" : "page");
  }

  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (initialData.summaries.some((s) => s.deadline && s.deadline <= clock))
      router.refresh();
  }, [initialData.summaries, clock, router]);
  const revisionDueCount = useMemo(
    () =>
      initialData.summaries
        .filter((s) => binders.some((b) => b.id === s.binderId))
        .reduce((sum, s) => sum + s.due, 0) +
      allPages.filter((p) => isPageDueForRevision(p, clock)).length,
    [allPages, clock, binders, initialData.summaries],
  );

  function syncUrl(
    binderId: number | null,
    pageId: number | null,
    view: InitialWorkspaceView = "page",
  ) {
    const params = new URLSearchParams();
    if (view === "shelf") {
      window.history.replaceState(null, "", "/");
      return;
    }
    if (view === "revision") {
      params.set("view", "revision");
      if (binderId !== null) params.set("binder", String(binderId));
    } else {
      if (binderId !== null) params.set("binder", String(binderId));
      if (view === "index") {
        params.set("view", "index");
      } else if (pageId !== null) {
        params.set("page", String(pageId));
      }
    }
    const qs = params.toString();
    const target = qs ? `/?${qs}` : "/";
    window.history.replaceState(null, "", target);
  }

  function handleOpenRevisionDesk() {
    setErrorMessage(null);
    router.push(
      activeBinderId
        ? "/?binder=" +
            activeBinderId +
            "&page=" +
            activePageId +
            "&view=revision"
        : "/?view=revision",
    );
  }

  function handleGoHome() {
    setErrorMessage(null);
    if (initialView === "revision") {
      router.push("/");
      return;
    }
    setWorkspaceMode("shelf");
    syncUrl(null, null, "shelf");
  }

  function handleSelectPagesView() {
    setErrorMessage(null);
    setWorkspaceMode("binder");
    setActiveView("page");
    syncUrl(activeBinderId, activePageId, "page");
  }

  function handleExitRevisionDesk() {
    setErrorMessage(null);
    if (activeBinderId === null) {
      handleGoHome();
      return;
    }
    setWorkspaceMode("binder");
    syncUrl(activeBinderId, activePageId, activeView);
  }

  function handleSelectBinder(binderId: number) {
    setErrorMessage(null);
    if (binderId === activeBinderId) {
      setWorkspaceMode("binder");
      syncUrl(activeBinderId, activePageId, activeView);
      return;
    }
    setActiveBinderId(binderId);
    setWorkspaceMode("binder");
    setActiveView("page");
    startTransition(() => {
      router.push(`/?binder=${binderId}`);
    });
  }

  function handleSelectFrontIndex() {
    setErrorMessage(null);
    setWorkspaceMode("binder");
    setActiveView("index");
    syncUrl(activeBinderId, activePageId, "index");
  }

  function handleSelectPage(pageId: number) {
    if (mobileOpen) writeSidebar(false);
    setErrorMessage(null);
    setWorkspaceMode("binder");
    setActivePageId(pageId);
    setActiveView("page");
    syncUrl(activeBinderId, pageId, "page");
  }

  function handleOpenInBinderFromRevision(binderId: number, pageId: number) {
    setErrorMessage(null);
    setWorkspaceMode("binder");
    setActiveView("page");
    if (binderId === activeBinderId) {
      setActivePageId(pageId);
      syncUrl(binderId, pageId, "page");
      return;
    }
    setActiveBinderId(binderId);
    setActivePageId(pageId);
    startTransition(() => {
      router.push(`/?binder=${binderId}&page=${pageId}`);
    });
  }

  async function handleCreateBinder(input: {
    title: string;
    color: string;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await createBinderAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setBinders((prev) => [...prev, res.data]);
    setSections([]);
    setPages([]);
    setStickyNotes([]);
    setActiveBinderId(res.data.id);
    setActivePageId(null);
    setWorkspaceMode("binder");
    setActiveView("page");
    startTransition(() => {
      router.push(`/?binder=${res.data.id}`);
    });
    return true;
  }

  async function handleRenameBinder(
    id: number,
    title: string,
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await renameBinderAction({ id, title });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setBinders((prev) => prev.map((b) => (b.id === id ? res.data : b)));
    startTransition(() => router.refresh());
    return true;
  }

  async function handleChangeBinderColor(
    id: number,
    color: string,
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await updateBinderColorAction({ id, color });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setBinders((prev) => prev.map((b) => (b.id === id ? res.data : b)));
    startTransition(() => router.refresh());
    return true;
  }

  async function handleUpdateBinderDetails(input: {
    id: number;
    title: string;
    description: string;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await updateBinderDetailsAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setBinders((prev) => prev.map((b) => (b.id === input.id ? res.data : b)));
    return true;
  }

  async function handleDeleteBinder(id: number): Promise<boolean> {
    setErrorMessage(null);
    const res = await deleteBinderAction(id);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    const remaining = binders.filter((b) => b.id !== id);
    const deletedPageIds = new Set(
      allPages.filter((p) => p.binderId === id).map((p) => p.id),
    );
    setBinders(remaining);
    setAllSections((prev) => prev.filter((s) => s.binderId !== id));
    setAllPages((prev) => prev.filter((p) => p.binderId !== id));
    setAllStickyNotes((prev) =>
      prev.filter((n) => !deletedPageIds.has(n.pageId)),
    );

    if (activeBinderId === id) {
      setActiveBinderId(null);
      setSections([]);
      setPages([]);
      setStickyNotes([]);
      setActivePageId(null);
      setActiveView("page");
      if (workspaceMode === "binder") setWorkspaceMode("shelf");
      startTransition(() => {
        router.push("/");
      });
    } else {
      startTransition(() => router.refresh());
    }
    return true;
  }

  async function handleCreateSection(input: {
    binderId: number;
    title: string;
    color: string;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await createSectionAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setSections((prev) => [...prev, res.data]);
    setAllSections((prev) => [...prev, res.data]);
    startTransition(() => router.refresh());
    return true;
  }

  async function handleRenameSection(
    id: number,
    title: string,
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await renameSectionAction({ id, title });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setSections((prev) => prev.map((s) => (s.id === id ? res.data : s)));
    setAllSections((prev) => prev.map((s) => (s.id === id ? res.data : s)));
    startTransition(() => router.refresh());
    return true;
  }

  async function handleChangeSectionColor(
    id: number,
    color: string,
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await updateSectionColorAction({ id, color });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setSections((prev) => prev.map((s) => (s.id === id ? res.data : s)));
    setAllSections((prev) => prev.map((s) => (s.id === id ? res.data : s)));
    startTransition(() => router.refresh());
    return true;
  }

  async function handleDeleteSection(id: number): Promise<boolean> {
    setErrorMessage(null);
    const res = await deleteSectionAction(id);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    const nextSections = sections.filter((s) => s.id !== id);
    const updatedPages = pages.map((p) =>
      p.sectionId === id ? { ...p, sectionId: null } : p,
    );
    setSections(nextSections);
    setPages(orderPagesClient(nextSections, updatedPages));
    setAllSections((prev) => prev.filter((s) => s.id !== id));
    setAllPages((prev) =>
      prev.map((p) => (p.sectionId === id ? { ...p, sectionId: null } : p)),
    );
    startTransition(() => router.refresh());
    return true;
  }

  async function handleCommitSectionsReorder(nextSections: Section[]) {
    if (activeBinderId === null) return;
    setErrorMessage(null);
    setSections(nextSections);
    setPages((prev) => orderPagesClient(nextSections, prev));
    setAllSections((prev) => [
      ...prev.filter((s) => s.binderId !== activeBinderId),
      ...nextSections,
    ]);

    const res = await reorderSectionsAction({
      binderId: activeBinderId,
      orderedSectionIds: nextSections.map((s) => s.id),
    });
    if (!res.ok) {
      setErrorMessage(res.error);
    }
  }

  async function handleCommitPagesReorder(nextPages: Page[]) {
    if (activeBinderId === null) return;
    setErrorMessage(null);
    const ordered = orderPagesClient(sections, nextPages);
    setPages(ordered);
    setAllPages((prev) => [
      ...prev.filter((p) => p.binderId !== activeBinderId),
      ...ordered,
    ]);

    const counters = new Map<number | null, number>();
    const updates = ordered.map((p) => {
      const idx = counters.get(p.sectionId) ?? 0;
      counters.set(p.sectionId, idx + 1);
      return {
        id: p.id,
        sectionId: p.sectionId,
        sortOrder: idx,
      };
    });

    const res = await reorderPagesAction({
      binderId: activeBinderId,
      updates,
    });
    if (!res.ok) {
      setErrorMessage(res.error);
    }
  }

  async function handleMovePageToSection(
    pageId: number,
    targetSectionId: number | null,
  ) {
    const targetPage = pages.find((p) => p.id === pageId);
    if (!targetPage || targetPage.sectionId === targetSectionId) return;

    const without = pages.filter((p) => p.id !== pageId);
    const updated = [...without, { ...targetPage, sectionId: targetSectionId }];
    await handleCommitPagesReorder(updated);
  }

  async function handleNudgePage(pageId: number, direction: "up" | "down") {
    const current = pages.find((p) => p.id === pageId);
    if (!current) return;

    const groupPages = pages.filter((p) => p.sectionId === current.sectionId);
    const groupIdx = groupPages.findIndex((p) => p.id === pageId);
    const swapIdx = direction === "up" ? groupIdx - 1 : groupIdx + 1;
    if (groupIdx === -1 || swapIdx < 0 || swapIdx >= groupPages.length) {
      return;
    }

    const neighbor = groupPages[swapIdx];
    const nextPages = pages.map((p) => {
      if (p.id === current.id) return neighbor;
      if (p.id === neighbor.id) return current;
      return p;
    });

    await handleCommitPagesReorder(nextPages);
  }

  async function handleCreatePage(input: {
    binderId: number;
    sectionId: number | null;
    title?: string;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await createPageAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    const nextPages = orderPagesClient(sections, [...pages, res.data]);
    setPages(nextPages);
    setAllPages((prev) => [...prev, res.data]);
    setActivePageId(res.data.id);
    setActiveView("page");
    syncUrl(activeBinderId, res.data.id, "page");
    startTransition(() => router.refresh());
    return true;
  }

  async function handleQuickCapture(input: {
    binderId: number | null;
    title: string;
    markdown: string;
  }): Promise<boolean> {
    setErrorMessage(null);
    let targetBinder = binders.find((b) => b.id === input.binderId) ?? null;
    if (!targetBinder) {
      // No binders yet: captures go to a new "Inbox" binder.
      const created = await createBinderAction({
        title: "Inbox",
        color: BINDER_COLORS[4].hex,
      });
      if (!created.ok) {
        setErrorMessage(created.error);
        return false;
      }
      targetBinder = created.data;
      setBinders((prev) => [...prev, created.data]);
    }
    const res = await createPageAction({
      binderId: targetBinder.id,
      sectionId: null,
      title: input.title,
      roughMarkdown: input.markdown,
    });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    if (!initialData.summaries.some((s) => s.binderId === targetBinder.id))
      setAllPages((prev) =>
        prev.some((p) => p.id === res.data.id) ? prev : [...prev, res.data],
      );
    else router.refresh();
    if (targetBinder.id === activeBinderId) {
      setPages((prev) => orderPagesClient(sections, [...prev, res.data]));
    }
    setNotice({
      text: `Saved to ${targetBinder.title} › Loose Pages`,
      open: { binderId: targetBinder.id, pageId: res.data.id },
    });
    return true;
  }

  /** A page made from a source (link / file / transcript): open it. */
  function handleSourcePageCreated(result: SourceNotesResult) {
    if (result.kind === "section") {
      setNotice({
        text: result.stopped
          ? `Made a section of ${result.pages} pages, but the AI stopped early: ${result.stopped} ${result.failed} page${result.failed === 1 ? " has" : "s have"} only the source text for now (use Organize Fair on them later).`
          : result.failed
            ? `Made a section of ${result.pages} pages. ${result.failed} couldn't be written: open them and use Organize Fair.`
            : `Made a section of ${result.pages} pages plus an overview.`,
      });
      startTransition(() => {
        router.push(`/?binder=${result.binderId}&page=${result.pageId}`);
        router.refresh();
      });
      return;
    }
    const { page } = result;
    setPages((prev) => orderPagesClient(sections, [...prev, page]));
    setAllPages((prev) => [...prev, page]);
    setActivePageId(page.id);
    setActiveView("page");
    syncUrl(page.binderId, page.id, "page");
    setNotice({
      text: page.fairContent
        ? "Notes ready: Fair has the notes, Rough has the source."
        : "Source saved to Rough.",
    });
  }

  async function handleImportNotes(
    files: File[],
    binderId?: number,
    ai = false,
  ): Promise<boolean> {
    setErrorMessage(null);
    let res;
    try {
      const payload = await readFiles(files);
      res = await importNotesAction({ files: payload, binderId, ai, model: ai ? getPreferredModelSnapshot() : undefined });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not import files. Try again.",
      );
      return false;
    }
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    const { pages: n, binders: newBinders } = res.data;
    setNotice({
      text: `Imported ${n} page${n === 1 ? "" : "s"}${
        newBinders > 1 ? ` into ${newBinders} new binders` : ""
      }.`,
    });
    startTransition(() => {
      router.push(`/?binder=${res.data.binderId}&view=index`);
      router.refresh();
    });
    return true;
  }

  async function handleUpdatePageFields(
    id: number,
    patch: PageFieldPatch,
  ): Promise<boolean> {
    setErrorMessage(null);
    const send = () => updatePageAction({ id, ...patch });
    const res = await queuedSave(id, () =>
      send().catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, 900));
        return send().catch(() => ({
          ok: false as const,
          error: "Save failed. Open Search > Recovery to retry.",
        }));
      }),
    );
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    acknowledge(id, patch);
    const applyPatch = (p: Page): Page =>
      p.id === id
        ? {
            ...p,
            ...patch,
            title: patch.title !== undefined ? res.data.title : p.title,
            updatedAt: res.data.updatedAt,
            lastRevisedAt: res.data.lastRevisedAt,
            nextReviewAt: res.data.nextReviewAt,
          }
        : p;

    setPages((prev) => prev.map(applyPatch));
    setAllPages((prev) => prev.map(applyPatch));
    return true;
  }

  async function handleMarkPageRevised(
    pageId: number,
    status: PageStatus,
    options?: { clearRevisionFlags?: boolean; easy?: boolean },
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await markPageRevisedAction({
      pageId,
      status,
      clearRevisionFlags: options?.clearRevisionFlags,
      easy: options?.easy,
    });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setPages((prev) => prev.map((p) => (p.id === pageId ? res.data : p)));
    setAllPages((prev) => prev.map((p) => (p.id === pageId ? res.data : p)));
    return true;
  }

  async function handleSnoozePage(
    pageId: number,
    untilMs: number | null,
  ): Promise<boolean> {
    setErrorMessage(null);
    const res = await snoozePageAction({ pageId, untilMs });
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setPages((prev) => prev.map((p) => (p.id === pageId ? res.data : p)));
    setAllPages((prev) => prev.map((p) => (p.id === pageId ? res.data : p)));
    return true;
  }

  async function handleDeletePage(id: number): Promise<boolean> {
    setErrorMessage(null);
    const res = await deletePageAction(id);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    const remaining = pages.filter((p) => p.id !== id);
    setPages(remaining);
    setAllPages((prev) => prev.filter((p) => p.id !== id));
    setStickyNotes((prev) => prev.filter((n) => n.pageId !== id));
    setAllStickyNotes((prev) => prev.filter((n) => n.pageId !== id));
    if (activePageId === id) {
      const nextPageId = remaining[0]?.id ?? null;
      setActivePageId(nextPageId);
      syncUrl(activeBinderId, nextPageId, activeView);
    }
    startTransition(() => router.refresh());
    return true;
  }

  async function handleCreateStickyNote(input: {
    pageId: number;
    content: string;
    color: StickyNoteColor;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await createStickyNoteAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setStickyNotes((prev) => [...prev, res.data]);
    setAllStickyNotes((prev) => [...prev, res.data]);
    return true;
  }

  async function handleUpdateStickyNote(input: {
    id: number;
    content?: string;
    color?: StickyNoteColor;
  }): Promise<boolean> {
    setErrorMessage(null);
    const res = await updateStickyNoteAction(input);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setStickyNotes((prev) =>
      prev.map((n) => (n.id === input.id ? res.data : n)),
    );
    setAllStickyNotes((prev) =>
      prev.map((n) => (n.id === input.id ? res.data : n)),
    );
    return true;
  }

  async function handleDeleteStickyNote(id: number): Promise<boolean> {
    setErrorMessage(null);
    const res = await deleteStickyNoteAction(id);
    if (!res.ok) {
      setErrorMessage(res.error);
      return false;
    }
    setStickyNotes((prev) => prev.filter((n) => n.id !== id));
    setAllStickyNotes((prev) => prev.filter((n) => n.id !== id));
    return true;
  }

  function handleStickyNotesAdded(newNotes: StickyNote[]) {
    if (newNotes.length === 0) return;
    setStickyNotes((prev) => [...prev, ...newNotes]);
    setAllStickyNotes((prev) => [...prev, ...newNotes]);
  }

  const activeBinder = binders.find((b) => b.id === activeBinderId) ?? null;
  const activePageIndex = pages.findIndex((p) => p.id === activePageId);
  const activePage = activePageIndex >= 0 ? pages[activePageIndex] : null;
  const activeSection =
    activePage?.sectionId != null
      ? (sections.find((s) => s.id === activePage.sectionId) ?? null)
      : null;

  const activePageStickyNotes = activePage
    ? stickyNotes.filter((n) => n.pageId === activePage.id)
    : [];

  const activeGroupPages = activePage
    ? pages.filter((p) => p.sectionId === activePage.sectionId)
    : [];
  const activeGroupIdx = activePage
    ? activeGroupPages.findIndex((p) => p.id === activePage.id)
    : -1;
  const canMoveUp = activeGroupIdx > 0;
  const canMoveDown =
    activeGroupIdx !== -1 && activeGroupIdx < activeGroupPages.length - 1;

  const effectiveMode: WorkspaceMode =
    workspaceMode === "binder" && !activeBinder ? "shelf" : workspaceMode;

  return {
    isPending,
    binders,
    sections,
    pages,
    setPages,
    stickyNotes,
    allSections,
    allPages,
    allStickyNotes,
    activeBinderId,
    activePageId,
    sidebarOpen,
    toggleSidebar,
    activeView,
    aiSettingsOpen,
    setAiSettingsOpen,
    errorMessage,
    setErrorMessage,
    quickCaptureOpen,
    setQuickCaptureOpen,
    sourceModalOpen,
    setSourceModalOpen,
    notice,
    setNotice,
    clock,
    revisionDueCount,
    handleOpenRevisionDesk,
    handleGoHome,
    handleSelectPagesView,
    handleExitRevisionDesk,
    handleSelectBinder,
    handleSelectFrontIndex,
    handleSelectPage,
    handleOpenInBinderFromRevision,
    handleCreateBinder,
    handleRenameBinder,
    handleChangeBinderColor,
    handleUpdateBinderDetails,
    handleDeleteBinder,
    handleCreateSection,
    handleRenameSection,
    handleChangeSectionColor,
    handleDeleteSection,
    handleCommitSectionsReorder,
    handleCommitPagesReorder,
    handleMovePageToSection,
    handleNudgePage,
    handleCreatePage,
    handleQuickCapture,
    handleSourcePageCreated,
    handleImportNotes,
    handleUpdatePageFields,
    handleMarkPageRevised,
    handleSnoozePage,
    handleDeletePage,
    handleCreateStickyNote,
    handleUpdateStickyNote,
    handleDeleteStickyNote,
    handleStickyNotesAdded,
    activeBinder,
    activePageIndex,
    activePage,
    activeSection,
    activePageStickyNotes,
    canMoveUp,
    canMoveDown,
    effectiveMode,
  };
}
