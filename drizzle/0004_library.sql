CREATE INDEX pages_binder_order ON pages(binder_id,section_id,sort_order);
--> statement-breakpoint
CREATE INDEX sections_binder_order ON sections(binder_id,sort_order);
--> statement-breakpoint
CREATE INDEX sticky_page ON sticky_notes(page_id);
--> statement-breakpoint
CREATE TABLE archive(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL, saved INTEGER DEFAULT (unixepoch()*1000));
--> statement-breakpoint
CREATE TABLE versions(id INTEGER PRIMARY KEY, page INTEGER, title TEXT, rough TEXT, fair TEXT, map TEXT, saved INTEGER DEFAULT (unixepoch()*1000));
--> statement-breakpoint
CREATE INDEX version_page ON versions(page,id);
--> statement-breakpoint
CREATE TRIGGER remember BEFORE UPDATE OF title, rough_content, fair_content, memory_map ON pages
WHEN NEW.title<>OLD.title OR NEW.rough_content<>OLD.rough_content OR NEW.fair_content<>OLD.fair_content OR NEW.memory_map<>OLD.memory_map
BEGIN
 INSERT INTO versions(page,title,rough,fair,map) VALUES(OLD.id,OLD.title,OLD.rough_content,OLD.fair_content,OLD.memory_map);
 DELETE FROM versions WHERE page=OLD.id AND id NOT IN (SELECT id FROM versions WHERE page=OLD.id ORDER BY id DESC LIMIT 30);
END;
--> statement-breakpoint
CREATE TABLE reviews(id INTEGER PRIMARY KEY,page INTEGER,grade TEXT,reviewed INTEGER,due INTEGER);
--> statement-breakpoint
CREATE INDEX review_page ON reviews(page,id);
--> statement-breakpoint
CREATE TABLE labels(page INTEGER,tag TEXT,PRIMARY KEY(page,tag));
--> statement-breakpoint
CREATE VIRTUAL TABLE search_pages USING fts5(title,rough_content,fair_content,tokenize='unicode61');
--> statement-breakpoint
INSERT INTO search_pages(rowid,title,rough_content,fair_content) SELECT id,title,rough_content,fair_content FROM pages;
--> statement-breakpoint
CREATE TRIGGER search_insert AFTER INSERT ON pages BEGIN
 INSERT INTO search_pages(rowid,title,rough_content,fair_content) VALUES(NEW.id,NEW.title,NEW.rough_content,NEW.fair_content);
END;
--> statement-breakpoint
CREATE TRIGGER search_update AFTER UPDATE OF title,rough_content,fair_content ON pages BEGIN
 DELETE FROM search_pages WHERE rowid=OLD.id;
 INSERT INTO search_pages(rowid,title,rough_content,fair_content) VALUES(NEW.id,NEW.title,NEW.rough_content,NEW.fair_content);
END;
--> statement-breakpoint
CREATE TRIGGER search_delete AFTER DELETE ON pages BEGIN DELETE FROM search_pages WHERE rowid=OLD.id; END;
--> statement-breakpoint
CREATE TRIGGER check_section_INSERT BEFORE INSERT ON pages
WHEN NEW.section_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sections WHERE id=NEW.section_id AND binder_id=NEW.binder_id)
BEGIN SELECT RAISE(ABORT,'Section belongs to another binder'); END;
--> statement-breakpoint
CREATE TRIGGER check_section_UPDATE BEFORE UPDATE ON pages
WHEN NEW.section_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sections WHERE id=NEW.section_id AND binder_id=NEW.binder_id)
BEGIN SELECT RAISE(ABORT,'Section belongs to another binder'); END;
