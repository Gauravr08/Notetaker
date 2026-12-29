import type { DatabaseSync } from "node:sqlite";
export type Summary = {
  binderId: number;
  pages: number;
  toRewrite: number;
  updated: number;
  due: number;
  deadline: number | null;
};
export function shelfSummary(db: DatabaseSync, exclude: number, now: number) {
  return db
    .prepare(
      "WITH stats AS (SELECT binder_id,updated_at,rewrite,CASE WHEN snoozed_until>? THEN max(snoozed_until,coalesce(next_review_at,0)) WHEN next_review_at IS NOT NULL THEN next_review_at WHEN status!='solid' OR tab_color IN ('yellow','red') THEN 0 END deadline FROM pages p JOIN page_summary s ON s.id=p.id WHERE binder_id<>?) SELECT binder_id binderId,count(*) pages,sum(rewrite) toRewrite,max(updated_at) updated,count(CASE WHEN deadline<=? THEN 1 END) due,min(CASE WHEN deadline>? THEN deadline END) deadline FROM stats GROUP BY binder_id",
    )
    .all(now, exclude, now, now)
    .map((r) => ({ ...r })) as Summary[];
}
