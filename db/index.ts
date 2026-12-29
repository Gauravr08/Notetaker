import { DatabaseSync, type StatementSync } from "node:sqlite";
import {
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
} from "drizzle-orm";
// Type-only: the runtime module imports the better-sqlite3 package.
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

import { BetterSQLiteSession } from "drizzle-orm/better-sqlite3/session";
import { BaseSQLiteDatabase, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { readMigrationFiles } from "drizzle-orm/migrator";
import fs from "node:fs";
import path from "path";
import * as schema from "./schema";

/**
 * Uses Node's built-in `node:sqlite` (shipped inside the signed node.exe)
 * instead of the native better-sqlite3 addon, which Windows Smart App Control
 * blocks. A thin adapter exposes the subset of the better-sqlite3 API that
 * drizzle's better-sqlite3 driver relies on.
 */

type Params = unknown[];

function wrapStatement(db: DatabaseSync, sql: string) {
  let objStmt: StatementSync | undefined;
  let rawStmt: StatementSync | undefined;
  const obj = () => (objStmt ??= db.prepare(sql));
  const raw = () => {
    if (!rawStmt) {
      rawStmt = db.prepare(sql);
      rawStmt.setReturnArrays(true);
    }
    return rawStmt;
  };

  return {
    run: (...p: Params) => obj().run(...(p as never[])),
    get: (...p: Params) => obj().get(...(p as never[])),
    all: (...p: Params) => obj().all(...(p as never[])),
    raw: () => ({
      get: (...p: Params) => raw().get(...(p as never[])),
      all: (...p: Params) => raw().all(...(p as never[])),
    }),
  };
}

function createClient(file: string) {
  const db = new DatabaseSync(file);
  let depth = 0;

  const runTx =
    <A extends unknown[], R>(fn: (...args: A) => R, begin: string) =>
    (...args: A): R => {
      // Nested calls fall back to savepoints, like better-sqlite3.
      const sp = `nsp${depth}`;
      db.exec(depth === 0 ? begin : `SAVEPOINT ${sp}`);
      depth++;
      try {
        const result = fn(...args);
        db.exec(depth === 1 ? "COMMIT" : `RELEASE ${sp}`);
        depth--;
        return result;
      } catch (err) {
        depth--;
        db.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw err;
      }
    };

  return {
    native: db,
    prepare: (sql: string) => wrapStatement(db, sql),
    exec: (sql: string) => db.exec(sql),
    pragma: (p: string) => db.exec(`PRAGMA ${p}`),
    close: () => db.close(),
    transaction: <A extends unknown[], R>(fn: (...args: A) => R) => ({
      deferred: runTx(fn, "BEGIN DEFERRED"),
      immediate: runTx(fn, "BEGIN IMMEDIATE"),
      exclusive: runTx(fn, "BEGIN EXCLUSIVE"),
    }),
  };
}

type Client = ReturnType<typeof createClient>;

const dbPath = path.join(
  /* turbopackIgnore: true */ process.cwd(),
  process.env.FOLIO_DEMO === "1"
    ? process.env.FOLIO_TEST === "1"
      ? "test-results/browser-test.db"
      : "walkthrough.db"
    : "local.db",
);
export function snapshot(native: DatabaseSync, manual = false) {
  const dir = dbPath + ".backups";
  fs.mkdirSync(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(
    dir,
    manual ? "manual-" + crypto.randomUUID() + ".db" : day + ".db",
  );
  if (!fs.existsSync(file)) {
    const temp = file + "." + crypto.randomUUID();
    native.prepare("VACUUM INTO ?").run(temp);
    try {
      fs.renameSync(temp, file);
    } catch (e) {
      if (!fs.existsSync(file)) throw e;
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  return file;
}

const globalForDb = globalThis as unknown as {
  sqlite: Client | undefined;
};

const sqlite =
  globalForDb.sqlite ??
  createClient(
    process.env.NEXT_PHASE === "phase-production-build" ? ":memory:" : dbPath,
  );
sqlite.pragma("busy_timeout = 5000");
const journalRow = sqlite.native.prepare("PRAGMA journal_mode").get() as
  { journal_mode?: string } | undefined;
if (journalRow?.journal_mode?.toLowerCase() !== "wal") {
  sqlite.pragma("journal_mode = WAL");
}
sqlite.pragma("foreign_keys = ON");

if (process.env.NODE_ENV !== "production") {
  globalForDb.sqlite = sqlite;
}

// Same steps as drizzle's better-sqlite3 `drizzle()`, minus its package import.
function createDb() {
  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(
    schema,
    createTableRelationsHelpers,
  );
  const relationalSchema = {
    fullSchema: schema,
    schema: tables.tables,
    tableNamesMap: tables.tableNamesMap,
  };
  const session = new BetterSQLiteSession(
    sqlite as unknown as ConstructorParameters<typeof BetterSQLiteSession>[0],
    dialect,
    relationalSchema,
  );
  return new BaseSQLiteDatabase(
    "sync",
    dialect,
    session,
    relationalSchema,
  ) as unknown as BetterSQLite3Database<typeof schema>;
}

export const db = createDb();
export { sqlite };

/**
 * Create / update tables from the SQL files in ./drizzle (made with
 * `npx drizzle-kit generate`). A fresh local.db starts empty — no seed data.
 */
function ensureSchema() {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  const tableExists = (name: string) =>
    sqlite.native
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(name) !== undefined;

  if (tableExists("pages")) snapshot(sqlite.native);
  // Acquire the writer lock before reading the journal. Next may start multiple workers.
  sqlite
    .transaction(() => {
      const legacy =
        tableExists("binders") && !tableExists("__drizzle_migrations");
      sqlite.exec(
        "CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)",
      );
      const last = Number(
        sqlite.native
          .prepare("SELECT max(created_at) stamp FROM __drizzle_migrations")
          .get()?.stamp ?? 0,
      );
      const record = sqlite.native.prepare(
        "INSERT INTO __drizzle_migrations(hash,created_at) VALUES(?,?)",
      );
      for (const [i, migration] of readMigrationFiles({
        migrationsFolder,
      }).entries()) {
        if (migration.folderMillis <= last) continue;
        if (!legacy || i !== 0)
          for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
    })
    .immediate();
}

ensureSchema();
if (process.env.FOLIO_DEMO === "1")
  sqlite
    .transaction(() => {
      if (
        sqlite.native
          .prepare("SELECT 1 FROM sqlite_sequence WHERE name='binders'")
          .get()
      )
        return;
      sqlite.exec(`
 INSERT INTO binders(title,color,description,created_at) VALUES
 ('Design studio','#2563EB','Typography, grids and visual hierarchy',unixepoch()*1000),
 ('Field journal','#059669','Outdoor observations and sketches',unixepoch()*1000),
 ('Learning lab','#B45309','Experiments in memory and recall',unixepoch()*1000);
 INSERT INTO sections(binder_id,title) VALUES(1,'Foundations'),(1,'Practice');
 INSERT INTO pages(binder_id,section_id,title,rough_content,fair_content,updated_at) VALUES
 (1,1,'Visual hierarchy','<h2>What catches the eye?</h2><p>Look at the poster from across the room. Which word stands out first?</p><ul><li>Scale and contrast</li><li>Space around the headline</li></ul>','<h2>Three levers</h2><p><strong>Scale</strong> establishes order. Contrast directs attention. Space groups related ideas.</p><blockquote>Try the squint test.</blockquote>',unixepoch()*1000),
 (1,1,'Typography basics','<p>Read [[Visual hierarchy]] before choosing type sizes.</p>','<p>Compare two weights of the same font.</p>',unixepoch()*1000),
 (1,2,'Poster exercise','<p>Sketch three layouts with the same copy.</p>','',unixepoch()*1000),
 (2,NULL,'Coastal light','<p>Sketch the shadows before sunset.</p>','',unixepoch()*1000),
 (3,NULL,'Active recall','<p>Close the book and explain the idea from memory.</p>','',unixepoch()*1000);
`);
    })
    .immediate();
