"use server";
import { studyData } from "@/features/revision/analytics";
import { sqlite } from "@/db";
import { restore } from "@/lib/library";
const sql = sqlite.native;
export async function librarySearch(query: string, page: number | null) {
  const q = query.trim().slice(0, 120);
  const terms = q
    .match(/[\p{L}\p{N}]+/gu)
    ?.map((t) => '"' + t + '"*')
    .join(" AND ");
  const source = q.startsWith("#")
    ? "JOIN labels l ON l.page=p.id WHERE l.tag=?"
    : q === "@links"
      ? "WHERE instr(p.rough_content||p.fair_content,'[['||(SELECT title FROM pages WHERE id=?)||']]')>0"
      : terms
        ? "JOIN search_pages ON search_pages.rowid=p.id WHERE search_pages MATCH ? ORDER BY rank"
        : "ORDER BY p.updated_at DESC";
  const args = q.startsWith("#")
    ? [q.slice(1).toLowerCase()]
    : q === "@links"
      ? [page]
      : terms
        ? [terms]
        : [];
  return sql
    .prepare(
      "SELECT p.id,p.title,b.title binder,p.binder_id parent FROM pages p JOIN binders b ON p.binder_id=b.id " +
        source +
        " LIMIT 40",
    )
    .all(...args)
    .map((row) => ({ ...row })) as {
    id: number;
    title: string;
    binder: string;
    parent: number;
  }[];
}
export async function loadStudy() {
  return studyData();
}
export async function libraryInfo(page: number | null) {
  return {
    archive: sql
      .prepare("SELECT id,title,kind,saved FROM archive ORDER BY id DESC")
      .all()
      .map((row) => ({ ...row })) as {
      id: number;
      title: string;
      kind: string;
      saved: number;
    }[],
    history: sql
      .prepare(
        "SELECT id,title,saved,substr(rough||' '||fair,1,240) sample FROM versions WHERE page=? ORDER BY id DESC",
      )
      .all(page)
      .map((row) => ({ ...row })) as {
      id: number;
      title: string;
      saved: number;
      sample: string;
    }[],
    tags: sql
      .prepare("SELECT tag FROM labels WHERE page=?")
      .all(page)
      .map((x) => String(x.tag)),
  };
}
export async function restoreItem(id: number, version: boolean) {
  if (!Number.isSafeInteger(id)) return "Invalid item.";
  if (!version) return restore(id);
  const v = sql.prepare("SELECT * FROM versions WHERE id=?").get(id);
  if (!v) return "Version unavailable.";
  sql
    .prepare(
      "UPDATE pages SET title=?,rough_content=?,fair_content=?,memory_map=?,updated_at=? WHERE id=?",
    )
    .run(v.title, v.rough, v.fair, v.map, Date.now(), v.page);
  return "";
}
export async function setTags(id: number, value: string) {
  const tags = [
    ...new Set(value.toLowerCase().match(/[\p{L}\p{N}_-]{1,32}/gu)),
  ].slice(0, 15);
  sqlite
    .transaction(() => {
      sql.prepare("DELETE FROM labels WHERE page=?").run(id);
      for (const tag of tags)
        sql.prepare("INSERT INTO labels VALUES(?,?)").run(id, tag);
    })
    .immediate();
  return tags;
}
