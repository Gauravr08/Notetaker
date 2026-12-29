import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { isPageDueForRevision, pickDailySet } from "../lib/revision.ts";
import { schedule } from "../features/revision/schedule.ts";
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync("drizzle")
    .filter((x) => x.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("drizzle/" + name, "utf8"));
  db.exec(
    "INSERT INTO binders(title,created_at) VALUES ('a',0),('b',0);INSERT INTO sections(binder_id,title) VALUES(1,'art');INSERT INTO pages(binder_id,section_id,title,updated_at) VALUES(1,1,'Paper',0)",
  );
  return db;
}
test("cross-binder moves fail atomically", () => {
  const db = setup();
  assert.throws(
    () => db.exec("UPDATE pages SET binder_id=2"),
    /another binder/,
  );
  assert.equal(db.prepare("select binder_id from pages").get().binder_id, 1);
});
test("removing section preserves page", () => {
  const db = setup();
  db.exec("DELETE FROM sections");
  assert.equal(
    db.prepare("select section_id from pages").get().section_id,
    null,
  );
});
test("history is bounded and search tracks edits and deletion", () => {
  const db = setup();
  for (let i = 0; i < 45; i++)
    db.prepare("UPDATE pages SET title=?").run("Colour " + i);
  assert.equal(db.prepare("select count(*) n from versions").get().n, 30);
  assert.equal(
    db
      .prepare("select title from search_pages where search_pages match 'col*'")
      .get().title,
    "Colour 44",
  );
  db.exec("DELETE FROM binders");
  assert.equal(db.prepare("select * from search_pages").get(), undefined);
});
test("solid pages return on due date", () => {
  const first = schedule(undefined, "good", new Date(0));
  const due = first.due.getTime();
  const page = { status: "solid", nextReviewAt: new Date(due) };
  assert.equal(isPageDueForRevision(page, due - 1), false);
  assert.equal(isPageDueForRevision(page, due), true);
  const next = schedule(JSON.stringify(first), "good", first.due);
  assert.equal(next.reps, 2);
  assert.ok(next.due > first.due);
  assert.ok(schedule(undefined, "easy", new Date(0)).due > first.due);
});
test("prioritize tricky pages", () => {
  const page = { status: "rough", tabColor: "red" };
  assert.deepEqual(pickDailySet([{ status: "rough" }, page], 1), [page]);
});

import {
  partialPreview,
  completionStream,
  verifiedQuotes,
} from "../features/ai/stream.ts";
import { shelfSummary } from "../features/workspace/summary.ts";
import { orderPagesForBinder } from "../features/workspace/order.ts";
test("UTF-8 stream split mid-character reconstructs visible preview", async () => {
  const text = JSON.stringify({ fairHtml: "<p>École</p>" });
  const event =
    "data: " +
    JSON.stringify({ choices: [{ delta: { content: text } }] }) +
    "\r\ndata: [DONE]\n";
  const data = new TextEncoder().encode(event);
  const stream = new ReadableStream({
    start(c) {
      for (const value of data) c.enqueue(Uint8Array.of(value));
      c.close();
    },
  });
  const result = await completionStream(stream, () => {});
  assert.equal(partialPreview(result), "École");
});
test("reject invented quotes and invalid source numbers", () => {
  const quote = "Example of contrast";
  assert.deepEqual(
    verifiedQuotes(
      [
        { quote, source: 1 },
        { quote, source: 3 },
        { source: 1, quote: "invented fact" },
      ],
      [quote],
    ),
    [{ quote, source: 1 }],
  );
});
test("invalid AI chunks fail closed", async () => {
  await assert.rejects(
    completionStream(new Response("data: invalid").body, () => {}),
  );
});
test("metadata summary matches due, snoozed and hidden pages", () => {
  const db = setup();
  db.exec(
    "UPDATE pages SET next_review_at=400, snoozed_until=500,rough_content='draft'",
  );
  const [row] = shelfSummary(db, -1, 300);
  assert.equal(row.due, 0);
  assert.equal(row.deadline, 500);
  assert.equal(row.toRewrite, 1);
  assert.equal(shelfSummary(db, -1, 501)[0].due, 1);
  assert.equal(shelfSummary(db, 1, 501).length, 0);
});
test("stable section order preserves loose and orphaned pages", () => {
  const pages = [null, 3, 1, 3, 8].map((sectionId, id) => ({ sectionId, id }));
  assert.deepEqual(
    orderPagesForBinder([{ id: 3 }, { id: 1 }], pages).map((p) => p.id),
    [1, 3, 2, 0, 4],
  );
});
test("FSRS persists JSON between reviews and respects snooze", () => {
  const first = schedule(undefined, "easy", new Date(0));
  const next = schedule(JSON.stringify(first), "again", first.due);
  assert.equal(next.lapses, 1);
  assert.equal(
    isPageDueForRevision(
      { status: "rough", nextReviewAt: first.due, snoozedUntil: next.due },
      +first.due,
    ),
    false,
  );
});

test("upgrade preserves scheduled reviews, manual snoozes and shelf counts", () => {
  const db = new DatabaseSync(":memory:");
  const migrations = readdirSync("drizzle")
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const f of migrations.slice(0, 5))
    db.exec(readFileSync("drizzle/" + f, "utf8"));
  db.exec(
    "INSERT INTO binders(title,created_at) VALUES ('Book',0); INSERT INTO pages(binder_id,title,updated_at,snoozed_until) VALUES(1,'Graded',0,500),(1,'Manual',0,600);INSERT INTO reviews(page,grade,reviewed,due) VALUES(1,'solid',0,500)",
  );
  for (const f of migrations.slice(5))
    db.exec(readFileSync("drizzle/" + f, "utf8"));
  const rows = db
    .prepare("SELECT next_review_at,snoozed_until FROM pages ORDER BY id")
    .all();
  assert.equal(rows[0].next_review_at, 500);
  assert.equal(rows[0].snoozed_until, null);
  assert.equal(rows[1].snoozed_until, 600);
  assert.equal(rows[1].next_review_at, null);
  assert.equal(shelfSummary(db, -1, 555)[0].due, 1);
  db.close();
});
