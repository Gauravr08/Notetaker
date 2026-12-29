import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const binders = sqliteTable("binders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  color: text("color").notNull().default("#B45309"),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sections = sqliteTable("sections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  binderId: integer("binder_id")
    .notNull()
    .references(() => binders.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  color: text("color").notNull().default("#2563EB"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  binderId: integer("binder_id")
    .notNull()
    .references(() => binders.id, { onDelete: "cascade" }),
  sectionId: integer("section_id").references(() => sections.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  roughContent: text("rough_content").notNull().default(""),
  fairContent: text("fair_content").notNull().default(""),
  memoryMap: text("memory_map").notNull().default(""),
  /** Where the notes came from: a web/YouTube URL ("" if none). */
  sourceUrl: text("source_url").notNull().default(""),
  /** Display name of the source: page/video title or uploaded file name. */
  sourceLabel: text("source_label").notNull().default(""),
  tabColor: text("tab_color", {
    enum: ["none", "yellow", "red", "blue", "green"],
  })
    .notNull()
    .default("none"),
  status: text("status", {
    enum: ["rough", "reviewing", "solid"],
  })
    .notNull()
    .default("rough"),
  sortOrder: integer("sort_order").notNull().default(0),
  lastRevisedAt: integer("last_revised_at", { mode: "timestamp_ms" }),
  /** Hidden from the Revision Desk until this time ("Not today"). */
  nextReviewAt: integer("next_review_at", { mode: "timestamp_ms" }),
  snoozedUntil: integer("snoozed_until", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const stickyNotes = sqliteTable("sticky_notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pageId: integer("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  content: text("content").notNull().default(""),
  color: text("color", {
    enum: ["yellow", "pink", "blue"],
  })
    .notNull()
    .default("yellow"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type Binder = typeof binders.$inferSelect;
export type NewBinder = typeof binders.$inferInsert;
export type Section = typeof sections.$inferSelect;
export type NewSection = typeof sections.$inferInsert;
export type Page = typeof pages.$inferSelect;
export type NewPage = typeof pages.$inferInsert;
export type StickyNote = typeof stickyNotes.$inferSelect;
export type NewStickyNote = typeof stickyNotes.$inferInsert;
