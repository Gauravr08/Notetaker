import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { shelfSummary } from "../features/workspace/summary.ts";
import { orderPagesForBinder } from "../features/workspace/order.ts";
const db = new DatabaseSync(":memory:");
for (const f of readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("drizzle/" + f, "utf8"));
const insert = db.prepare(
  "INSERT INTO pages(binder_id,title,rough_content,updated_at) VALUES(?,?,?,?)",
);
const body = "A short example to review. ".repeat(40);
db.exec("BEGIN");
for (let i = 0; i < 100; i++)
  db.prepare("INSERT INTO binders(title,created_at) VALUES(?,0)").run(
    "Book " + i,
  );
for (let i = 0; i < 10000; i++)
  insert.run(1 + (i % 100), "Lecture " + i, body, i);
db.exec("COMMIT");
function measure(label, fn) {
  const samples = [];
  let result;
  for (let i = 0; i < 12; i++) {
    const start = performance.now();
    result = fn();
    samples.push(performance.now() - start);
  }
  console.log(
    label,
    "median ms",
    samples.sort((a, b) => a - b)[6].toFixed(2),
    "JSON bytes",
    Buffer.byteLength(JSON.stringify(result)),
  );
  return result;
}
const rows = measure("Shelf", () => shelfSummary(db, -1, Date.now()));
assert.equal(
  rows.reduce((n, row) => n + row.pages, 0),
  10000,
);
assert.equal(rows.length, 100);
const search = db.prepare(
  "select rowid from search_pages where search_pages match ? limit 40",
);
assert.equal(measure("FTS", () => search.all("Lecture AND 7890")).length, 1);
const sections = Array.from({ length: 200 }, (_, id) => ({ id }));
const pages = Array.from({ length: 10000 }, (_, id) => ({
  id,
  sectionId: id % 200,
}));
assert.equal(
  measure("Ordering", () => orderPagesForBinder(sections, pages)).length,
  10000,
);
db.close();
