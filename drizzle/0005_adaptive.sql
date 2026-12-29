ALTER TABLE `pages` ADD `next_review_at` integer;
--> statement-breakpoint
CREATE TABLE review_cards(page INTEGER PRIMARY KEY, state TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE quiz_attempts(id INTEGER PRIMARY KEY,page INTEGER NOT NULL, correct INTEGER, partial INTEGER,total INTEGER,answered INTEGER);
--> statement-breakpoint
CREATE INDEX quiz_page ON quiz_attempts(page,answered);
--> statement-breakpoint
CREATE INDEX reviews_time ON reviews(reviewed);
--> statement-breakpoint
CREATE INDEX page_due ON pages(next_review_at);
--> statement-breakpoint
CREATE INDEX recent_pages ON pages(updated_at);
--> statement-breakpoint
CREATE INDEX tag_lookup ON labels(tag,page);
--> statement-breakpoint
UPDATE pages SET next_review_at=snoozed_until,snoozed_until=NULL WHERE snoozed_until=(SELECT due FROM reviews WHERE page=pages.id ORDER BY id DESC LIMIT 1);

