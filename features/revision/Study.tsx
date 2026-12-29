import { useEffect, useState } from "react";
import { loadStudy } from "@/app/library";
export function Study() {
  const [data, set] = useState<Awaited<ReturnType<typeof loadStudy>>>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    loadStudy()
      .then(set)
      .catch(() => fail(true));
  }, []);
  if (!data)
    return (
      <p role="status">
        {failed ? "Study records unavailable." : "Loading reviews…"}
      </p>
    );
  const { trend, grades, topics, quiz, difficult, upcoming } = data;
  const total = trend.reduce((sum, t) => sum + t.total, 0);
  const max = Math.max(1, ...trend.map((t) => t.total));
  return (
    <section className="space-y-4">
      <h3 className="nb-label">Study activity · Last 30 days</h3>
      <div className="grid grid-cols-3 gap-2 text-sm">
        {[
          [total, "Reviews"],
          [trend.length, "Active days"],
          [
            quiz.total
              ? Math.round((100 * quiz.correct) / quiz.total) + "%"
              : "—",
            "Quiz accuracy",
          ],
        ].map(([value, title]) => (
          <div key={title} className="border-2 bg-nb-yellow-soft p-2">
            <b className="block text-2xl">{value}</b>
            {title}
          </div>
        ))}
      </div>
      {quiz.total > 0 && (
        <p>
          {quiz.correct} correct and {quiz.partial} partial out of {quiz.total}{" "}
          questions.
        </p>
      )}
      {total > 0 ? (
        <>
          <p>{grades.map((g) => g.grade + " · " + g.total).join(" / ")}</p>
          <details>
            <summary className="cursor-pointer font-bold">
              Reviews by study day
            </summary>
            {trend.map((t) => (
              <div key={t.day} className="flex items-center gap-3 py-1 text-sm">
                {t.day}
                <meter
                  aria-label={t.day}
                  value={t.total}
                  max={max}
                  className="flex-1"
                />
                {t.total}
              </div>
            ))}
          </details>
          <h3 className="nb-label">Good or Easy by binder</h3>
          {topics.map((t, i) => (
            <div key={i}>
              <div className="flex justify-between gap-2">
                <span>{t.title}</span>
                <b>
                  {t.confident} / {t.total}
                </b>
              </div>
              <progress
                aria-label={t.title}
                className="w-full accent-green-700"
                value={t.confident}
                max={t.total}
              />
            </div>
          ))}
          {!!difficult.length && (
            <h3 className="nb-label">Most Again or Hard ratings</h3>
          )}
          {difficult.map((d) => (
            <a
              className="block underline"
              key={d.id}
              href={"/?binder=" + d.binder + "&page=" + d.id}
            >
              {d.title} · {d.count}
            </a>
          ))}
        </>
      ) : (
        <p>
          Grade a page on the revision desk to start tracking your study
          activity.
        </p>
      )}
      <h3 className="nb-label">Upcoming reviews</h3>
      {upcoming.map((r, i) => (
        <div
          key={i}
          className="flex flex-wrap justify-between gap-2 border-b pb-2"
        >
          {r.title}
          <time>{new Date(r.due).toLocaleString()}</time>
        </div>
      ))}
      {!upcoming.length && <p>No upcoming reviews.</p>}
    </section>
  );
}
