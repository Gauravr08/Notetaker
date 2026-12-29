CREATE TABLE IF NOT EXISTS page_summary(id INTEGER PRIMARY KEY,rewrite INTEGER NOT NULL);
--> statement-breakpoint
INSERT OR REPLACE INTO page_summary SELECT id,rough_content NOT IN ('','<p></p>') AND fair_content IN ('','<p></p>') FROM pages;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS summary_delete AFTER DELETE ON pages BEGIN DELETE FROM page_summary WHERE id=OLD.id; END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS summary_insert AFTER INSERT ON pages BEGIN
 INSERT OR REPLACE INTO page_summary VALUES(NEW.id, NEW.rough_content NOT IN ('','<p></p>') AND NEW.fair_content IN ('','<p></p>'));
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS summary_update AFTER UPDATE OF rough_content,fair_content ON pages BEGIN
 INSERT OR REPLACE INTO page_summary VALUES(NEW.id, NEW.rough_content NOT IN ('','<p></p>') AND NEW.fair_content IN ('','<p></p>'));
END;
