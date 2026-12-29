"use client";

import { useStudyPage } from "@/features/revision/useStudyPage";
import { remember } from "@/lib/drafts";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  AlarmClock,
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  ExternalLink,
  Plus,
  Shuffle,
  Sparkles,
  StickyNote as StickyNoteIcon,
} from "lucide-react";
import type { Binder, Page, Section, StickyNote } from "@/db/schema";
import {
  TAB_COLOR_META,
  hasFairNotes,
  type PageStatus,
  type StickyNoteColor,
} from "@/lib/constants";
import {
  REVISION_FILTER_OPTIONS,
  SNOOZE_OPTIONS,
  compareRevisionPriority,
  formatRelativeRevised,
  isPageSnoozed,
  matchesRevisionFilter,
  pickDailySet,
  snoozeUntilMs,
  todayKey,
  wasRevisedToday,
  type RevisionFilter,
} from "@/lib/revision";
import type { PageFieldPatch } from "./PageCanvas";
import { parseMemoryMap, serializeMemoryMap } from "@/lib/memoryMap";
import { BrainDumpPanel } from "./BrainDumpPanel";
import { MemoryMapView } from "./MemoryMapView";
import { PageEditor } from "./PageEditor";
import { QuizMePanel } from "./QuizMePanel";
import { RecallStudyView } from "./RecallStudyView";
import { StickyNotesPanel } from "./StickyNotesPanel";
import {
  Button,
  Chip,
  EmptyState,
  FlagBadge,
  Segmented,
  Sheet,
  StatusBadge,
  StatusDot,
  cn,
} from "./ui/primitives";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./ui/overlays";

interface RevisionDeskProps {
  clock: number;
  hydratedBinder: number | null;
  binders: Binder[];
  allSections: Section[];
  allPages: Page[];
  allStickyNotes: StickyNote[];
  initialBinderFilterId: number | "all";
  onMarkRevised: (
    pageId: number,
    status: PageStatus,
    options?: { clearRevisionFlags?: boolean; easy?: boolean },
  ) => Promise<boolean>;
  onSnoozePage: (pageId: number, untilMs: number | null) => Promise<boolean>;
  onUpdatePageFields: (id: number, patch: PageFieldPatch) => Promise<boolean>;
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
  onOpenInBinder: (binderId: number, pageId: number) => void;
  onExitRevisionDesk: () => void;
}

/** Short chip labels; the full description stays available as a tooltip. */
const FILTER_CHIP_LABEL: Record<RevisionFilter, string> = {
  all: "All due",
  rough: "Rough",
  reviewing: "Reviewing",
  flagged: "Flagged",
  stale: "Stale 7+ days",
};

/* ---------- Today's set: picked once per day, kept in localStorage ---------- */

const DAILY_SET_KEY = "folio:daily-set";
const dailySetListeners = new Set<() => void>();

function subscribeDailySet(cb: () => void) {
  dailySetListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    dailySetListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/** Today's picked page ids, or null if nothing was picked today yet. */
function readDailySet(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { date?: unknown; ids?: unknown };
    if (parsed.date !== todayKey() || !Array.isArray(parsed.ids)) return null;
    return parsed.ids.filter((n): n is number => typeof n === "number");
  } catch {
    return null;
  }
}

function writeDailySet(ids: number[]) {
  window.localStorage.setItem(
    DAILY_SET_KEY,
    JSON.stringify({ date: todayKey(), ids: Array.from(new Set(ids)) }),
  );
  dailySetListeners.forEach((cb) => cb());
}

const QUEUE_MODE_OPTIONS = [
  {
    id: "today",
    label: "Today",
    title: "A small set of the most urgent pages",
  },
  { id: "all", label: "All due", title: "Every page that needs revision" },
] as const;

/** Mixed review rotates through these, one per page. */
type StudyMode = "recall" | "dump" | "quiz";
const MIX_SEQUENCE: StudyMode[] = ["recall", "dump", "quiz"];
const STUDY_MODE_LABEL: Record<StudyMode, string> = {
  recall: "Cover & reveal",
  dump: "Brain dump",
  quiz: "Quiz Me",
};

const VIEW_OPTIONS = [
  { id: "fair", label: "Fair", title: "Fair notes" },
  { id: "rough", label: "Rough", title: "Rough draft" },
  { id: "split", label: "Split", title: "Rough and fair side by side" },
] as const;

export function RevisionDesk({
  clock,
  hydratedBinder,
  binders,
  allSections,
  allPages,
  allStickyNotes,
  initialBinderFilterId,
  onMarkRevised,
  onSnoozePage,
  onUpdatePageFields,
  onCreateStickyNote,
  onUpdateStickyNote,
  onDeleteStickyNote,
  onStickyNotesAdded,
  onOpenAISettings,
  onOpenInBinder,
  onExitRevisionDesk,
}: RevisionDeskProps) {
  const [binderFilter, setBinderFilter] = useState<number | "all">(
    initialBinderFilterId,
  );
  const [queueFilter, setQueueFilter] = useState<RevisionFilter>("all");
  const [queueMode, setQueueMode] = useState<"today" | "all">("today");
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null);
  const [viewTab, setViewTab] = useState<"fair" | "rough" | "split">("fair");
  const [recallMode, setRecallMode] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [dumpOpen, setDumpOpen] = useState(false);
  const [dumpCompared, setDumpCompared] = useState(false);
  const [mixMode, setMixMode] = useState(false);
  const [mixStep, setMixStep] = useState(0);
  const [showStickyPanel, setShowStickyPanel] = useState(false);
  const [isActing, setIsActing] = useState(false);

  // Map each page to its true p.N number within its binder
  const pageNumberMap = useMemo(() => {
    const map = new Map<number, number>();
    const perBinderCounter = new Map<number, number>();
    for (const p of allPages) {
      const next = (perBinderCounter.get(p.binderId) ?? 0) + 1;
      perBinderCounter.set(p.binderId, next);
      map.set(p.id, next);
    }
    return map;
  }, [allPages]);

  const binderMap = useMemo(() => {
    const map = new Map<number, Binder>();
    for (const b of binders) map.set(b.id, b);
    return map;
  }, [binders]);

  const sectionMap = useMemo(() => {
    const map = new Map<number, Section>();
    for (const s of allSections) map.set(s.id, s);
    return map;
  }, [allSections]);

  // Today's set: picked once per day so finishing pages actually shrinks it.
  const storedDailyRaw = useSyncExternalStore(
    subscribeDailySet,
    () => window.localStorage.getItem(DAILY_SET_KEY),
    () => null,
  );
  const storedDailyIds = useMemo(
    () => readDailySet(storedDailyRaw),
    [storedDailyRaw],
  );
  const dailyIds = useMemo(
    () => storedDailyIds ?? pickDailySet(allPages).map((p) => p.id),
    [storedDailyIds, allPages],
  );
  useEffect(() => {
    if (storedDailyIds === null) writeDailySet(dailyIds);
  }, [storedDailyIds, dailyIds]);

  const inScope = (page: Page) =>
    binderFilter === "all" || page.binderId === binderFilter;

  const allDue = useMemo(
    () =>
      allPages
        .filter((p) => inScope(p) && matchesRevisionFilter(p, "all", clock))
        .sort(compareRevisionPriority),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allPages, binderFilter, clock],
  );

  /** Today's pages still to do (in scope, ignoring the chip filter). */
  const todayRemaining = useMemo(() => {
    const byId = new Map(allDue.map((p) => [p.id, p]));
    const ids = new Set(dailyIds);
    for (const p of allDue)
      if (p.nextReviewAt && wasRevisedToday(p)) ids.add(p.id);
    return [...ids]
      .map((id) => byId.get(id))
      .filter(
        (p): p is Page =>
          p !== undefined && (!!p.nextReviewAt || !wasRevisedToday(p)),
      );
  }, [allDue, dailyIds]);

  const doneToday = useMemo(
    () => allPages.filter((p) => inScope(p) && wasRevisedToday(p)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allPages, binderFilter, clock],
  );

  const snoozedPages = useMemo(
    () => allPages.filter((p) => inScope(p) && isPageSnoozed(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allPages, binderFilter, clock],
  );

  const queue = useMemo(() => {
    const source = queueMode === "today" ? todayRemaining : allDue;
    return source.filter((page) => matchesRevisionFilter(page, queueFilter));
  }, [queueMode, todayRemaining, allDue, queueFilter]);

  const backlogOutsideToday = allDue.filter(
    (p) => (p.nextReviewAt || !wasRevisedToday(p)) && !dailyIds.includes(p.id),
  );

  function addMoreToToday(count = 5) {
    const extra = pickDailySet(backlogOutsideToday, count).map((p) => p.id);
    if (extra.length === 0) return;
    writeDailySet([...dailyIds, ...extra]);
    setQueueMode("today");
    setQueueFilter("all");
    setSelectedPageId(extra[0]);
  }

  const progressTotal = doneToday + todayRemaining.length;
  const progressPct =
    progressTotal === 0 ? 0 : Math.round((doneToday / progressTotal) * 100);

  const activeIndex = useMemo(() => {
    if (queue.length === 0) return -1;
    if (selectedPageId !== null) {
      const found = queue.findIndex((p) => p.id === selectedPageId);
      if (found !== -1) return found;
    }
    return 0;
  }, [queue, selectedPageId]);

  const [expanded, toggle] = useState(false);
  const {
    page: activePage,
    loading,
    failed,
  } = useStudyPage(
    activeIndex >= 0 ? queue[activeIndex] : null,
    hydratedBinder,
  );
  const block = Math.max(0, Math.floor(activeIndex / 50) * 50);
  const activeBinder = activePage
    ? (binderMap.get(activePage.binderId) ?? null)
    : null;
  const activeSection =
    activePage?.sectionId != null
      ? (sectionMap.get(activePage.sectionId) ?? null)
      : null;
  const activeStickyNotes = useMemo(() => {
    if (!activePage) return [];
    return allStickyNotes.filter((n) => n.pageId === activePage.id);
  }, [allStickyNotes, activePage]);

  const scopeBinder =
    binderFilter === "all" ? null : (binderMap.get(binderFilter) ?? null);

  function applyStudyMode(mode: StudyMode | null) {
    setRecallMode(mode === "recall");
    setDumpOpen(mode === "dump");
    setQuizOpen(mode === "quiz");
    setDumpCompared(false);
  }

  function selectQueuePage(pageId: number) {
    toggle(false);
    setSelectedPageId(pageId);
    setViewTab("fair");
    setDumpCompared(false);
    if (mixMode) {
      // A different way of practising on each page keeps review from
      // turning into passive re-reading.
      const next = (mixStep + 1) % MIX_SEQUENCE.length;
      setMixStep(next);
      applyStudyMode(MIX_SEQUENCE[next]);
    }
  }

  function toggleMixMode() {
    if (mixMode) {
      setMixMode(false);
      applyStudyMode(null);
    } else {
      setMixMode(true);
      setMixStep(0);
      applyStudyMode(MIX_SEQUENCE[0]);
    }
  }

  function handlePrev() {
    if (activeIndex <= 0) return;
    selectQueuePage(queue[activeIndex - 1].id);
  }

  function handleNext() {
    if (activeIndex === -1 || activeIndex >= queue.length - 1) return;
    selectQueuePage(queue[activeIndex + 1].id);
  }

  async function handleRevisionAction(
    targetStatus: PageStatus,
    options?: { clearRevisionFlags?: boolean; easy?: boolean },
  ) {
    if (!activePage || isActing) return;
    setIsActing(true);

    // Pre-compute the neighbor page to focus after this item is updated/removed
    const nextCandidate =
      queue[activeIndex + 1]?.id ?? queue[activeIndex - 1]?.id ?? null;

    const ok = await onMarkRevised(activePage.id, targetStatus, options);
    setIsActing(false);

    if (!ok) return;

    if (targetStatus === "solid") {
      // If page drops out of queue (or even if flagged), advance cleanly
      if (nextCandidate !== null) {
        selectQueuePage(nextCandidate);
      }
      return;
    }

    // For Keep Rough / Still Reviewing: move to next page in queue if available
    if (activeIndex < queue.length - 1) {
      selectQueuePage(queue[activeIndex + 1].id);
    }
  }

  async function handleSnooze(days: number) {
    if (!activePage || isActing) return;
    setIsActing(true);
    const nextCandidate =
      queue[activeIndex + 1]?.id ?? queue[activeIndex - 1]?.id ?? null;
    const ok = await onSnoozePage(activePage.id, snoozeUntilMs(days));
    setIsActing(false);
    if (ok && nextCandidate !== null) selectQueuePage(nextCandidate);
  }

  async function wakeAllSnoozed() {
    for (const p of snoozedPages) {
      if (!(await onSnoozePage(p.id, null))) return;
    }
  }

  const activeRecallHtml =
    activePage == null
      ? ""
      : viewTab === "rough"
        ? activePage.roughContent
        : hasFairNotes(activePage.fairContent)
          ? activePage.fairContent
          : activePage.roughContent;

  return (
    <div className="revision-layout flex h-full min-w-0 flex-1 overflow-hidden bg-paper">
      <button
        className="queue-toggle"
        aria-expanded={expanded}
        aria-controls="review-queue"
        onClick={() => toggle(!expanded)}
      >
        {expanded ? "Hide queue" : "Review queue · " + queue.length}
      </button>
      {/* ---------------- Queue column ---------------- */}
      <aside
        id="review-queue"
        data-open={expanded}
        aria-label="Revision queue"
        className="no-print flex h-full w-[300px] shrink-0 flex-col border-r-[3px] border-ink bg-paper"
      >
        <div className="flex flex-col gap-4 border-b-[3px] border-ink p-5">
          <div className="flex items-center justify-between gap-2">
            <Segmented
              size="sm"
              label="Revision queue size"
              value={queueMode}
              options={QUEUE_MODE_OPTIONS.map((o) => ({
                ...o,
                label:
                  o.id === "today"
                    ? `Today · ${todayRemaining.length}`
                    : `All due · ${allDue.length}`,
              }))}
              onChange={(id) => {
                setQueueMode(id);
                setSelectedPageId(null);
              }}
            />
          </div>

          {/* Progress: what's done today, not just what's left */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap text-[12px]">
              <span className="font-bold uppercase tracking-wide">
                {doneToday} revised today
              </span>
              <span className="font-mono text-muted">
                {todayRemaining.length} left
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Today's revision progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
              className="h-3 border-2 border-ink bg-surface"
            >
              <div
                className="h-full bg-nb-green transition-[width] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <Menu
            width="w-full"
            renderTrigger={({ open, ...p }) => (
              <Button
                {...p}
                size="sm"
                pressed={open}
                aria-label="Filter revision queue by binder"
                className="w-full justify-between"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {scopeBinder && (
                    <span
                      aria-hidden
                      style={{ backgroundColor: scopeBinder.color }}
                      className="h-3 w-3 shrink-0 border-2 border-ink"
                    />
                  )}
                  <span className="truncate">
                    {scopeBinder ? scopeBinder.title : "All binders"}
                  </span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
              </Button>
            )}
          >
            <MenuLabel>Scope</MenuLabel>
            <MenuItem
              checked={binderFilter === "all"}
              onSelect={() => {
                setBinderFilter("all");
                setSelectedPageId(null);
              }}
            >
              All binders
            </MenuItem>
            {binders.length > 0 && <MenuSeparator />}
            {binders.map((b) => (
              <MenuItem
                key={b.id}
                checked={binderFilter === b.id}
                icon={
                  <span
                    aria-hidden
                    style={{ backgroundColor: b.color }}
                    className="h-3.5 w-3.5 border-2 border-ink"
                  />
                }
                onSelect={() => {
                  setBinderFilter(b.id);
                  setSelectedPageId(null);
                }}
              >
                {b.title}
              </MenuItem>
            ))}
          </Menu>

          <div
            role="group"
            aria-label="Revision queue filter"
            className="flex flex-wrap gap-2"
          >
            {REVISION_FILTER_OPTIONS.map((opt) => (
              <Chip
                key={opt.id}
                active={queueFilter === opt.id}
                title={opt.label}
                onClick={() => {
                  setQueueFilter(opt.id);
                  setSelectedPageId(null);
                }}
              >
                {FILTER_CHIP_LABEL[opt.id] ?? opt.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {queue.length === 0 ? (
            <div className="border-2 border-dashed border-ink bg-surface p-4 text-center text-[13px] text-muted">
              {queueMode === "today" && queueFilter === "all"
                ? "Today's set is done."
                : "No pages match this revision filter."}
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {block > 0 && (
                <li>
                  <Button onClick={() => selectQueuePage(queue[block - 1].id)}>
                    Previous 50
                  </Button>
                </li>
              )}
              {queue.slice(block, block + 50).map((p) => {
                const binder = binderMap.get(p.binderId);
                const sec =
                  p.sectionId != null ? sectionMap.get(p.sectionId) : null;
                const pNum = pageNumberMap.get(p.id) ?? 1;
                const isActive = activePage?.id === p.id;
                const tabMeta = TAB_COLOR_META[p.tabColor];

                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => selectQueuePage(p.id)}
                      aria-current={isActive ? "true" : undefined}
                      className={cn(
                        "relative flex w-full flex-col gap-1.5 overflow-hidden border-2 border-ink px-3 py-2.5 text-left transition-colors",
                        isActive
                          ? "bg-nb-yellow shadow-nb-sm"
                          : "bg-surface hover:bg-nb-yellow-soft",
                        p.tabColor !== "none" && "pr-5",
                      )}
                    >
                      {p.tabColor !== "none" && (
                        <span
                          aria-hidden
                          title={tabMeta.label}
                          style={{ backgroundColor: tabMeta.stripHex }}
                          className="absolute top-0 right-0 bottom-0 w-2 border-l-2 border-ink"
                        />
                      )}

                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="flex min-w-0 items-center gap-1.5 font-bold">
                          {binder && (
                            <span
                              aria-hidden
                              style={{ backgroundColor: binder.color }}
                              className="h-3 w-3 shrink-0 border-2 border-ink"
                            />
                          )}
                          <span className="truncate uppercase">
                            {binder?.title ?? "Binder"}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono font-bold">
                          p.{pNum}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <StatusDot status={p.status} />
                        <span className="min-w-0 flex-1 truncate text-[15px] font-bold">
                          {p.title || "Untitled Page"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
                        <span className="truncate">
                          {sec ? sec.title : "Loose Pages"}
                        </span>
                        <span className="shrink-0 font-mono">
                          {formatRelativeRevised(p.lastRevisedAt)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
              {block + 50 < queue.length && (
                <li>
                  <Button onClick={() => selectQueuePage(queue[block + 50].id)}>
                    Next 50
                  </Button>
                </li>
              )}
            </ul>
          )}

          {queueMode === "today" &&
            queue.length > 0 &&
            backlogOutsideToday.length > 0 && (
              <button
                type="button"
                onClick={() => addMoreToToday()}
                className="mt-3 flex w-full items-center justify-center gap-1.5 border-2 border-dashed border-ink px-3 py-2 text-[12px] font-bold hover:bg-nb-yellow-soft"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                Add {Math.min(5, backlogOutsideToday.length)} more to today
              </button>
            )}
        </div>

        {snoozedPages.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-t-[3px] border-ink px-4 py-2.5 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <AlarmClock className="h-3.5 w-3.5" aria-hidden />
              {snoozedPages.length} snoozed
            </span>
            <button
              type="button"
              onClick={() => void wakeAllSnoozed()}
              className="font-bold underline decoration-2 underline-offset-2 hover:bg-nb-yellow-soft"
            >
              Bring back
            </button>
          </div>
        )}
      </aside>

      {/* ---------------- Main study area ---------------- */}
      {loading ? (
        <main className="m-auto p-6" role="status">
          {failed
            ? "Could not load this page. Select another or reload."
            : "Opening study notes…"}
        </main>
      ) : !activePage ? (
        <main className="flex min-w-0 flex-1 items-center justify-center overflow-y-auto p-8">
          <EmptyState
            icon={<CheckCircle2 className="h-7 w-7" aria-hidden />}
            title={
              queueMode === "today" && backlogOutsideToday.length > 0
                ? "Today's set is done!"
                : "All caught up!"
            }
            body={
              queueMode === "today" && backlogOutsideToday.length > 0
                ? `You revised ${doneToday} page${doneToday === 1 ? "" : "s"} today. That's enough to stay on track. Stop here, or take on a few more.`
                : queueFilter === "all" && binderFilter === "all"
                  ? "Every page across your binders is solid and recently revised."
                  : "No pages need attention under the current filter."
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                {queueMode === "today" && backlogOutsideToday.length > 0 && (
                  <Button variant="dark" onClick={() => addMoreToToday()}>
                    <Plus className="h-4 w-4" aria-hidden />
                    Add {Math.min(5, backlogOutsideToday.length)} more
                  </Button>
                )}
                {(queueFilter !== "all" || binderFilter !== "all") && (
                  <Button
                    onClick={() => {
                      setQueueFilter("all");
                      setBinderFilter("all");
                    }}
                  >
                    Show all due
                  </Button>
                )}
                <Button variant="primary" onClick={onExitRevisionDesk}>
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  Return to binder
                </Button>
              </div>
            }
          />
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto">
            <div
              className={cn(
                "mx-auto flex min-h-full flex-col gap-5 px-5 py-6 lg:px-8 lg:py-8",
                viewTab === "split" && !recallMode ? "max-w-6xl" : "max-w-4xl",
              )}
            >
              {/* Row 1: meta + secondary actions */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-bold tracking-wide uppercase">
                  {activeBinder && (
                    <span
                      aria-hidden
                      style={{ backgroundColor: activeBinder.color }}
                      className="h-3.5 w-3.5 shrink-0 border-2 border-ink"
                    />
                  )}
                  <span className="truncate">
                    {activeBinder?.title ?? "Binder"}
                  </span>
                  <span aria-hidden className="text-muted">
                    ·
                  </span>
                  <span className="truncate">
                    {activeSection ? activeSection.title : "Loose Pages"}
                  </span>
                  <span aria-hidden className="text-muted">
                    ·
                  </span>
                  <span className="font-mono normal-case">
                    p.{pageNumberMap.get(activePage.id) ?? 1}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <Button
                    size="sm"
                    pressed={showStickyPanel}
                    onClick={() => setShowStickyPanel((v) => !v)}
                  >
                    <StickyNoteIcon className="h-4 w-4" aria-hidden />
                    <span>
                      Notes{" "}
                      <span className="font-mono">
                        ({activeStickyNotes.length})
                      </span>
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      onOpenInBinder(activePage.binderId, activePage.id)
                    }
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden />
                    <span>Open in binder</span>
                  </Button>
                </div>
              </div>

              {/* Row 2: title */}
              <div className="flex flex-col gap-2">
                <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
                  {activePage.title || "Untitled Page"}
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={activePage.status} />
                  <FlagBadge tab={activePage.tabColor} />
                  <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-muted">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    Last revised:{" "}
                    {formatRelativeRevised(activePage.lastRevisedAt)}
                  </span>
                </div>
              </div>

              {/* Row 3: view mode + recall + Quiz Me */}
              <div className="no-print flex flex-wrap items-center gap-3">
                <Segmented
                  label="Revision content view"
                  value={viewTab}
                  options={[...VIEW_OPTIONS]}
                  onChange={(id) => setViewTab(id)}
                />
                <Button
                  pressed={recallMode}
                  onClick={() => setRecallMode((v) => !v)}
                >
                  {recallMode ? (
                    <Eye className="h-4 w-4" aria-hidden />
                  ) : (
                    <Sparkles className="h-4 w-4" aria-hidden />
                  )}
                  <span>Recall</span>
                </Button>
                <Button
                  variant={quizOpen ? "primary" : "neutral"}
                  pressed={quizOpen}
                  onClick={() => setQuizOpen((v) => !v)}
                >
                  <Sparkles className="h-4 w-4" aria-hidden />
                  <span>Quiz Me</span>
                </Button>
                <Button
                  pressed={dumpOpen}
                  onClick={() => {
                    setDumpOpen((v) => !v);
                    setDumpCompared(false);
                  }}
                  title="Write everything you remember with the notes hidden, then compare"
                >
                  <Brain className="h-4 w-4" aria-hidden />
                  <span>Brain dump</span>
                </Button>
                <Button
                  variant={mixMode ? "dark" : "ghost"}
                  onClick={toggleMixMode}
                  title="Switch practice style on every page: cover & reveal, brain dump, quiz"
                >
                  <Shuffle className="h-4 w-4" aria-hidden />
                  <span>
                    {mixMode
                      ? `Mixed · ${STUDY_MODE_LABEL[MIX_SEQUENCE[mixStep]]}`
                      : "Mix it up"}
                  </span>
                </Button>
              </div>

              {dumpOpen && (
                <BrainDumpPanel
                  key={`dump-${activePage.id}`}
                  pageTitle={activePage.title || "this page"}
                  compared={dumpCompared}
                  onCompare={() => setDumpCompared(true)}
                  onRetry={() => setDumpCompared(false)}
                  onClose={() => {
                    setDumpOpen(false);
                    setDumpCompared(false);
                  }}
                />
              )}

              {quizOpen && (
                <QuizMePanel
                  key={`quiz-${activePage.id}`}
                  pageId={activePage.id}
                  onOpenAISettings={() => onOpenAISettings?.()}
                  onClose={() => setQuizOpen(false)}
                  onSaveMisses={async (misses) => {
                    const pageId = activePage.id;
                    for (const m of misses) {
                      const ok = await onCreateStickyNote({
                        pageId,
                        color: "pink",
                        content: `Quiz ${m.verdict === "missed" ? "miss" : "partial"}: ${m.question}${
                          m.detail ? `\nYou missed: ${m.detail}` : ""
                        }`,
                      });
                      if (!ok) return false;
                    }
                    // Back into the queue: flag Revisit unless already flagged.
                    if (
                      activePage.tabColor === "none" ||
                      activePage.tabColor === "blue" ||
                      activePage.tabColor === "green"
                    ) {
                      return onUpdatePageFields(pageId, { tabColor: "yellow" });
                    }
                    return true;
                  }}
                />
              )}

              {/* Working sheet (hidden during a brain dump until "Compare") */}
              {dumpOpen && !dumpCompared ? (
                <div className="no-print flex flex-1 items-center justify-center border-[3px] border-dashed border-ink bg-paper-deep p-10 text-center text-[14px] font-bold text-muted">
                  Notes hidden. Recall first, then compare.
                </div>
              ) : (
                <Sheet className="flex flex-1 flex-col">
                  <div className="flex flex-1 flex-col p-5 lg:p-8">
                    {!recallMode &&
                      (viewTab === "fair" || viewTab === "split") &&
                      (() => {
                        const mapData = parseMemoryMap(activePage.memoryMap);
                        return mapData ? (
                          <MemoryMapView
                            data={mapData}
                            onChange={(next) =>
                              void onUpdatePageFields(activePage.id, {
                                memoryMap: serializeMemoryMap(next),
                              })
                            }
                          />
                        ) : null;
                      })()}
                    {recallMode ? (
                      <RecallStudyView
                        key={`rev-recall-${activePage.id}-${viewTab}`}
                        html={activeRecallHtml}
                        emptyMessage="No notes written on this page yet to study."
                      />
                    ) : viewTab === "fair" ? (
                      hasFairNotes(activePage.fairContent) ? (
                        <PageEditor
                          key={`rev-fair-${activePage.id}`}
                          initialContent={activePage.fairContent}
                          placeholder="Fair Notes..."
                          onContentChange={(html) =>
                            remember(activePage.id, "fairContent", html)
                          }
                          onAutoSave={async (html) => {
                            return onUpdatePageFields(activePage.id, {
                              fairContent: html,
                            });
                          }}
                        />
                      ) : (
                        <div className="flex flex-1 flex-col gap-5">
                          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-2 border-ink bg-nb-yellow-soft px-4 py-3 text-[14px]">
                            <span className="min-w-0 flex-1">
                              No fair notes written yet for this page. Peek at
                              the rough draft or write your fair notes below.
                            </span>
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                onClick={() => setViewTab("rough")}
                              >
                                Peek rough
                              </Button>
                              <Button
                                size="sm"
                                variant="dark"
                                onClick={() => setViewTab("split")}
                              >
                                Open split
                              </Button>
                            </div>
                          </div>
                          <PageEditor
                            key={`rev-fair-empty-${activePage.id}`}
                            initialContent={activePage.fairContent}
                            placeholder="Distill your clean Fair Notes here..."
                            onContentChange={(html) =>
                              remember(activePage.id, "fairContent", html)
                            }
                            onAutoSave={async (html) => {
                              return onUpdatePageFields(activePage.id, {
                                fairContent: html,
                              });
                            }}
                          />
                        </div>
                      )
                    ) : viewTab === "rough" ? (
                      <PageEditor
                        key={`rev-rough-${activePage.id}`}
                        initialContent={activePage.roughContent}
                        placeholder="Rough Draft notes..."
                        onContentChange={(html) =>
                          remember(activePage.id, "roughContent", html)
                        }
                        onAutoSave={async (html) => {
                          return onUpdatePageFields(activePage.id, {
                            roughContent: html,
                          });
                        }}
                      />
                    ) : (
                      <div className="-m-5 grid flex-1 grid-cols-1 lg:-m-8 lg:grid-cols-2">
                        <section className="flex min-w-0 flex-col gap-3 p-5 lg:p-6">
                          <div className="flex items-center gap-2 border-b-2 border-ink pb-2">
                            <span
                              aria-hidden
                              className="h-3 w-3 border-2 border-ink bg-nb-yellow"
                            />
                            <span className="nb-label">Rough draft</span>
                          </div>
                          <PageEditor
                            key={`rev-split-rough-${activePage.id}`}
                            initialContent={activePage.roughContent}
                            placeholder="Rough notes..."
                            onContentChange={(html) =>
                              remember(activePage.id, "roughContent", html)
                            }
                            onAutoSave={async (html) => {
                              return onUpdatePageFields(activePage.id, {
                                roughContent: html,
                              });
                            }}
                          />
                        </section>
                        <section className="flex min-w-0 flex-col gap-3 border-t-[3px] border-ink p-5 lg:border-t-0 lg:border-l-[3px] lg:p-6">
                          <div className="flex items-center gap-2 border-b-2 border-ink pb-2">
                            <span
                              aria-hidden
                              className="h-3 w-3 border-2 border-ink bg-nb-green"
                            />
                            <span className="nb-label">Fair notes</span>
                          </div>
                          <PageEditor
                            key={`rev-split-fair-${activePage.id}`}
                            initialContent={activePage.fairContent}
                            placeholder="Fair notes..."
                            onContentChange={(html) =>
                              remember(activePage.id, "fairContent", html)
                            }
                            onAutoSave={async (html) => {
                              return onUpdatePageFields(activePage.id, {
                                fairContent: html,
                              });
                            }}
                          />
                        </section>
                      </div>
                    )}
                  </div>
                </Sheet>
              )}
            </div>
          </div>

          {/* Sticky footer action bar */}
          <footer className="no-print flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-[3px] border-ink bg-surface px-5 py-3 lg:px-8">
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                onClick={handlePrev}
                disabled={activeIndex <= 0}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                <span>Prev</span>
              </Button>
              <span
                className="font-mono text-[13px] font-bold"
                aria-label={`Page ${activeIndex + 1} of ${queue.length}`}
              >
                {activeIndex + 1} / {queue.length}
              </span>
              <Button
                size="sm"
                onClick={handleNext}
                disabled={activeIndex >= queue.length - 1}
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Menu
                side="top"
                align="end"
                width="w-48"
                renderTrigger={({ open, ...p }) => (
                  <Button
                    {...p}
                    variant="ghost"
                    pressed={open}
                    disabled={isActing}
                    title="Hide this page from the desk for a while"
                  >
                    <AlarmClock className="h-4 w-4" aria-hidden />
                    <span>Not today</span>
                  </Button>
                )}
              >
                <MenuLabel>Bring it back</MenuLabel>
                {SNOOZE_OPTIONS.map((o) => (
                  <MenuItem
                    key={o.days}
                    onSelect={() => void handleSnooze(o.days)}
                  >
                    {o.label}
                  </MenuItem>
                ))}
              </Menu>
              <Button
                disabled={isActing}
                onClick={() => void handleRevisionAction("rough")}
              >
                <StatusDot status="rough" />
                <span>Again</span>
              </Button>
              <Button
                variant="info"
                disabled={isActing}
                onClick={() => void handleRevisionAction("reviewing")}
              >
                <span>Hard</span>
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                variant="success"
                size="lg"
                disabled={isActing}
                title="Marks the page Solid and clears its Revisit / Tricky flag, and schedules another review"
                onClick={() =>
                  void handleRevisionAction("solid", {
                    clearRevisionFlags: true,
                  })
                }
              >
                <Check className="h-5 w-5" aria-hidden />
                <span>Good</span>
              </Button>
              <Button
                disabled={isActing}
                onClick={() =>
                  void handleRevisionAction("solid", {
                    clearRevisionFlags: true,
                    easy: true,
                  })
                }
              >
                Easy
              </Button>
            </div>
          </footer>

          {showStickyPanel && (
            <StickyNotesPanel
              key={`rev-sticky-${activePage.id}`}
              pageId={activePage.id}
              notes={activeStickyNotes}
              pageTitle={activePage.title || "Untitled Page"}
              onCreateNote={onCreateStickyNote}
              onUpdateNote={onUpdateStickyNote}
              onDeleteNote={onDeleteStickyNote}
              onStickyNotesAdded={onStickyNotesAdded}
              onOpenAISettings={onOpenAISettings}
              onClose={() => setShowStickyPanel(false)}
            />
          )}
        </main>
      )}
    </div>
  );
}
