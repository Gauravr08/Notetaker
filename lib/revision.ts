import type { Page } from "@/db/schema";

export type RevisionFilter =
  "all" | "rough" | "reviewing" | "flagged" | "stale";

export const REVISION_FILTER_OPTIONS: {
  id: RevisionFilter;
  label: string;
}[] = [
  { id: "all", label: "All Due" },
  { id: "rough", label: "Rough / Unpolished" },
  { id: "reviewing", label: "Reviewing" },
  { id: "flagged", label: "Tricky & Revisit Flags" },
  { id: "stale", label: "Stale (7+ days)" },
];

export const STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;

export function isPageStale(page: Page, nowMs: number = Date.now()): boolean {
  if (page.status === "solid") return false;
  if (!page.lastRevisedAt) return true;
  const revisedMs = new Date(page.lastRevisedAt).getTime();
  return nowMs - revisedMs > STALE_THRESHOLD_MS;
}

export function isPageFlaggedForRevision(page: Page): boolean {
  return page.tabColor === "yellow" || page.tabColor === "red";
}

/** An explicit snooze wins over FSRS. Unscheduled pages use status and flags. */
export function isPageDueForRevision(
  page: Page,
  nowMs: number = Date.now(),
): boolean {
  // "Not today": snoozed pages leave the desk (and the due counts) until then.
  if (isPageSnoozed(page, nowMs)) return false;
  if (page.nextReviewAt) return new Date(page.nextReviewAt).getTime() <= nowMs;
  return page.status !== "solid" || isPageFlaggedForRevision(page);
}

export function matchesRevisionFilter(
  page: Page,
  filter: RevisionFilter,
  nowMs: number = Date.now(),
): boolean {
  if (!isPageDueForRevision(page, nowMs)) return false;

  switch (filter) {
    case "all":
      return true;
    case "rough":
      return page.status === "rough";
    case "reviewing":
      return page.status === "reviewing";
    case "flagged":
      return isPageFlaggedForRevision(page);
    case "stale":
      return isPageStale(page, nowMs);
  }
}

export function formatRelativeRevised(
  lastRevisedAt: Date | string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!lastRevisedAt) return "Never";
  const ts = new Date(lastRevisedAt).getTime();
  if (!Number.isFinite(ts)) return "Never";

  const diffMs = Math.max(0, nowMs - ts);
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return `${diffDays} days ago`;
}

/* ------------------------------------------------------------------ */
/* Snooze, daily set and progress                                      */
/* ------------------------------------------------------------------ */

/** Pages in one day's revision set: small enough to finish. */
export const DAILY_SET_SIZE = 8;

export const SNOOZE_OPTIONS = [
  { days: 1, label: "Tomorrow" },
  { days: 3, label: "In 3 days" },
  { days: 7, label: "Next week" },
] as const;

export function isPageSnoozed(page: Page, nowMs: number = Date.now()): boolean {
  if (!page.snoozedUntil) return false;
  return new Date(page.snoozedUntil).getTime() > nowMs;
}

/** Local midnight for `nowMs`, as epoch ms. */
export function startOfToday(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local calendar day key, e.g. "2026-12-06". */
export function todayKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Start of the local day `days` from now; snoozed pages return then. */
export function snoozeUntilMs(
  days: number,
  nowMs: number = Date.now(),
): number {
  const d = new Date(startOfToday(nowMs));
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export function wasRevisedToday(
  page: Page,
  nowMs: number = Date.now(),
): boolean {
  if (!page.lastRevisedAt) return false;
  return new Date(page.lastRevisedAt).getTime() >= startOfToday(nowMs);
}

/**
 * Lower is more urgent: Tricky, then Revisit, then Rough, then Reviewing,
 * then stale. Ties go to the page revised longest ago (never revised first).
 */
function revisionRank(page: Page): number {
  if (page.tabColor === "red") return 0;
  if (page.tabColor === "yellow") return 1;
  if (page.status === "rough") return 2;
  if (page.status === "reviewing") return 3;
  return 4;
}

export function compareRevisionPriority(a: Page, b: Page): number {
  const rank = revisionRank(a) - revisionRank(b);
  if (rank !== 0) return rank;
  const ta = a.lastRevisedAt ? new Date(a.lastRevisedAt).getTime() : 0;
  const tb = b.lastRevisedAt ? new Date(b.lastRevisedAt).getTime() : 0;
  return ta - tb;
}

/** The most urgent due pages not already revised today. */
export function pickDailySet(
  pages: Page[],
  size: number = DAILY_SET_SIZE,
  nowMs: number = Date.now(),
): Page[] {
  return pages
    .filter(
      (p) =>
        isPageDueForRevision(p, nowMs) &&
        (p.nextReviewAt || !wasRevisedToday(p, nowMs)),
    )
    .sort(compareRevisionPriority)
    .slice(0, size);
}
