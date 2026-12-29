# Folio

Single-user study notebook for Node 24.19 or later in the 24.x line. Next.js serves the UI on the loopback interface. Drizzle and Node SQLite persist the notebook on the server machine.

## Start

Run `npm ci`, then `npm run dev`. Open http://127.0.0.1:3000. For production mode run `npm run build` then `npm start`. The first run creates local.db. Migrations in drizzle/ run under a SQLite writer lock. Keep that directory with the app.

To use a separate sample notebook in PowerShell, set `$env:FOLIO_DEMO="1"` before starting the server on another port. Demo data lives in walkthrough.db. Use a fresh shell for personal notes. Use different ports so browser drafts stay separate.

## Study workflow

* **Import PDF / MD** on the Shelf creates a binder. In Contents it adds pages to the current binder. Each text-based PDF gets its own binder on the Shelf. Bookmarks or page ranges form sections. Each PDF page has an editable Fair Copy, extracted text in Rough Draft and a source page reference. The original file, illustrations and page layout are not stored. Scans require OCR first. Limits are 25 MB per PDF, 500,000 characters per file and 30 files per batch. Choose **Import without AI** for local formatting or **Import with AI** to send extracted PDF text to the selected OpenCode model for summaries, key points, recall questions and page-matched excerpts. AI can infer topic sections in unbookmarked PDFs. Review its interpretations against the retained source. Failed AI batches save nothing.
* Create a binder, add a page or press Alt+N. Edit Rough and Fair notes independently.
* Ctrl+K opens the library. Search uses title and note body prefixes, or enter #tag. On an open page, use Tags to assign labels. Write [[Exact page title]] in another page to reference it. Open Backlinks on the target. Title references are case-sensitive and do not follow renames.
* Alt+F toggles focus mode. The shortcut also exits it.
* The Revision desk uses ts-fsrs with 90% target retention. Rate recall Again, Hard, Good or Easy. The scheduler learns per page and updates after each rating. A manual snooze postpones a due review without changing the learning model. Due counts refresh every 15 seconds. Existing review deadlines survive upgrade. FSRS starts learning on the first new grade. Library → Study shows 30 days of activity, quiz accuracy, self-reported confidence by binder, difficult pages and upcoming reviews.
* Organize Fair streams draft previews from compatible providers. Compare additions and removals, select blocks and review verbatim source matches before appending or replacing. Imported AI notes include matching source excerpts when supplied. Matching a quotation does not establish that all generated claims are correct. AI is optional. Copy the settings in .env.example to .env.local, set OPENCODE_API_KEY and restart. AI transmits selected content to the configured provider after session confirmation. URL import contacts external websites. Do not expose the server to untrusted networks. There are no accounts or user isolation.

## Recovery and backups

* Recovery lists unsaved titles and editor drafts in this browser's IndexedDB. Use the same browser profile and origin. History stores up to 30 prior text and map versions per page. Trash restores deleted pages and binders. Restore the parent binder first.
* Search > Download SQLite backup exports a consistent database snapshot. Markdown is intended for sharing. Local snapshots in local.db.backups are taken once per UTC day on database startup or first page update or archive action with an existing database. There is no background job or automatic pruning. Keep periodic copies on a different device. Snapshots include deleted material and are unencrypted.
* To restore a full snapshot, stop all Folio processes, move local.db and its -wal and -shm companions together to a safe separate folder, copy a trusted backup into the project as local.db, then restart. Verify the restored notebook before removing old files.

## Development

Run `npm run check` for ESLint, TypeScript and Node tests. After building, run `npm run test:e2e` using local Chrome on port 3493. Browser tests use test-results/browser-test.db and a local AI fixture. The accessibility suite uses axe at 390, 768 and 1280 pixels. Run `npm run benchmark` to measure shelf, ordering and search operations with 10,000 synthetic pages in memory. CI uses Playwright Chromium. Builds need Google Fonts access. Generate schema changes with `npm run db:generate` and review generated SQL, preserving custom search triggers and tables from migration 0004.

The page loader uses lib/queries.ts. The workspace controller lives in features/workspace/useWorkspace.ts and renders through components/FolioWorkspace.tsx. app/actions.ts exposes feature-specific actions from features/. app/library.ts handles library operations. The editor save hook is in features/editor/. lib/drafts.ts queues editor writes. lib/library.ts handles archival. lib/revision.ts handles queue filters and features/revision/schedule.ts runs FSRS. features/revision/analytics.ts aggregates study results. lib/ai and lib/sources handle provider requests and imports.
