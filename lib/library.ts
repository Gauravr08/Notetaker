import { sqlite, snapshot } from "@/db";
const sql = sqlite.native;
type Row = Record<string, string | number | null>;
const tables = ["binders", "sections", "pages", "sticky_notes"] as const;
type Bundle = Record<(typeof tables)[number], Row[]>;

export function archive(kind: "binder" | "page", id: number) {
  snapshot(sql);
  return sqlite
    .transaction(() => {
      const binder = kind === "binder";
      const rows = (query: string) => sql.prepare(query).all(id) as Row[];
      const where = binder ? "binder_id=?" : "id=?";
      const data: Bundle = {
        binders: binder ? rows("SELECT * FROM binders WHERE id=?") : [],
        sections: binder
          ? rows("SELECT * FROM sections WHERE binder_id=?")
          : [],
        pages: rows("SELECT * FROM pages WHERE " + where),
        sticky_notes: rows(
          "SELECT * FROM sticky_notes WHERE page_id IN (SELECT id FROM pages WHERE " +
            where +
            ")",
        ),
      };
      const item = binder ? data.binders[0] : data.pages[0];
      if (!item) return false;
      sql
        .prepare("INSERT INTO archive(kind,title,payload) VALUES(?,?,?)")
        .run(kind, item.title, JSON.stringify(data));
      sql
        .prepare(
          binder
            ? "DELETE FROM binders WHERE id=?"
            : "DELETE FROM pages WHERE id=?",
        )
        .run(id);
      return true;
    })
    .immediate();
}

export function restore(id: number) {
  return sqlite
    .transaction(() => {
      const entry = sql
        .prepare("SELECT payload FROM archive WHERE id=?")
        .get(id);
      if (!entry) return "Already restored.";
      const data = JSON.parse(String(entry.payload)) as Bundle;
      for (const table of tables) {
        const columns = sql
          .prepare("PRAGMA table_info(" + table + ")")
          .all()
          .map((c) => String(c.name));
        for (const row of data[table]) {
          if (table === "pages") {
            if (
              !sql
                .prepare("SELECT 1 FROM binders WHERE id=?")
                .get(row.binder_id)
            )
              return "Restore the parent binder first.";
            if (
              !sql
                .prepare("SELECT 1 FROM sections WHERE id=?")
                .get(row.section_id)
            )
              row.section_id = null;
          }
          const keys = columns.filter((k) => Object.hasOwn(row, k));
          sql
            .prepare(
              "INSERT INTO " +
                table +
                " (" +
                keys.join(",") +
                ") VALUES (" +
                keys.map(() => "?").join(",") +
                ")",
            )
            .run(...keys.map((k) => row[k]));
        }
      }
      sql.prepare("DELETE FROM archive WHERE id=?").run(id);
      return "";
    })
    .immediate();
}
