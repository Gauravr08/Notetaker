import { sqlite } from "@/db";
const db = sqlite.native;
export function studyData() {
  const now = Date.now();
  const start = now - 30 * 86400000;
  const quiz = db
    .prepare(
      "SELECT coalesce(sum(correct),0) correct,coalesce(sum(partial),0) partial,coalesce(sum(total),0) total FROM quiz_attempts WHERE answered>=?",
    )
    .get(start)!;
  const counts = db
    .prepare(
      "SELECT grade,count(*) n FROM reviews WHERE reviewed>=? GROUP BY grade",
    )
    .all(start);
  const trend = db
    .prepare(
      "SELECT date(reviewed/1000,'unixepoch','localtime') day,count(*) total FROM reviews WHERE reviewed>=? GROUP BY day ORDER BY day",
    )
    .all(start)
    .map((r) => ({ day: String(r.day), total: Number(r.total) }));
  const topics = db
    .prepare(
      "SELECT b.title,count(*) n,sum(r.grade IN ('good','easy','solid')) confident FROM reviews r JOIN pages p ON p.id=r.page JOIN binders b ON b.id=p.binder_id WHERE r.reviewed>=? GROUP BY b.id ORDER BY n DESC LIMIT 12",
    )
    .all(start)
    .map((r) => ({
      title: String(r.title),
      total: Number(r.n),
      confident: Number(r.confident),
    }));
  const difficult = db
    .prepare(
      "SELECT p.id,p.title,p.binder_id binder,count(*) n FROM reviews r JOIN pages p ON p.id=r.page WHERE r.reviewed>=? AND r.grade IN ('again','hard','rough','reviewing') GROUP BY p.id ORDER BY n DESC LIMIT 5",
    )
    .all(start)
    .map((r) => ({
      title: String(r.title),
      id: Number(r.id),
      binder: Number(r.binder),
      count: Number(r.n),
    }));
  const upcoming = db
    .prepare(
      "SELECT title,max(coalesce(next_review_at,0),coalesce(snoozed_until,0)) due FROM pages WHERE next_review_at>? OR snoozed_until>? ORDER BY due LIMIT 10",
    )
    .all(now, now)
    .map((row) => ({ title: String(row.title), due: Number(row.due) }));
  return {
    quiz: {
      correct: Number(quiz.correct),
      partial: Number(quiz.partial),
      total: Number(quiz.total),
    },
    trend,
    topics,
    difficult,
    upcoming,
    grades: counts.map((r) => ({ grade: String(r.grade), total: Number(r.n) })),
  };
}
