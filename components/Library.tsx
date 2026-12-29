"use client";
import { useState, useEffect } from "react";
import { Study } from "@/features/revision/Study";
import { Search } from "lucide-react";
import {
  libraryInfo,
  librarySearch,
  restoreItem,
  setTags,
} from "@/app/library";
import { updatePageAction } from "@/app/actions";
import { drafts, clearDraft, acknowledge, type Draft } from "@/lib/drafts";
import { stripHtml } from "@/lib/constants";
import { Button } from "./ui/primitives";
import { Modal } from "./ui/overlays";

const row =
  "block w-full border-b-2 border-ink/15 p-3 text-left hover:bg-nb-yellow-soft";
const input = "w-full border-2 border-ink bg-paper p-3 outline-offset-2";
export function Library({ page }: { page: number | null }) {
  const [open, show] = useState(false);
  const [tab, select] = useState("Search");
  const [text, query] = useState("");
  const [message, notify] = useState("");
  const [info, set] = useState<Awaited<ReturnType<typeof libraryInfo>>>();
  const [results, list] = useState<Awaited<ReturnType<typeof librarySearch>>>(
    [],
  );
  const [saved, recover] = useState<Draft[]>([]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        select("Search");
        show(true);
      }
      if (e.altKey && e.code === "KeyF" && page) {
        e.preventDefault();
        document.body.classList.toggle("focus-page");
      }
    };
    const error = () =>
      notify("Browser recovery unavailable. Keep this tab open until saved.");
    window.addEventListener("draft-error", error);
    window.addEventListener("keydown", key);
    drafts()
      .then((d) => recover(d))
      .catch(error);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("draft-error", error);
      document.body.classList.remove("focus-page");
    };
  }, [page]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    libraryInfo(page)
      .then((data) => {
        if (active) set(data);
      })
      .catch(() => notify("Could not load library."));
    drafts()
      .then((data) => {
        if (active) recover(data);
      })
      .catch(() => notify("Browser recovery unavailable."));
    return () => {
      active = false;
    };
  }, [open, page, tab]);
  useEffect(() => {
    if (!open || tab !== "Search") return;
    let active = true;
    const t = setTimeout(
      () =>
        librarySearch(text, page)
          .then((r) => {
            if (active) list(r);
          })
          .catch(() => notify("Search failed.")),
      150,
    );
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [text, open, page, tab]);
  async function restore(id: number, version = false) {
    if (
      version &&
      !confirm("Restore this version? Your current text will enter history.")
    )
      return;
    const error = await restoreItem(id, version);
    if (error) notify(error);
    else location.reload();
  }
  return (
    <>
      <Button
        size="sm"
        aria-label="Search and library"
        title="Search and library (Ctrl+K)"
        onClick={() => show(true)}
      >
        <Search size={16} />
        <span className="hidden lg:inline">Search</span>
        {saved.length > 0 && <span>!</span>}
      </Button>
      {!open && message && (
        <button
          className="fixed bottom-6 right-6 border-2 bg-nb-yellow p-3"
          onClick={() => show(true)}
        >
          {message}
        </button>
      )}
      <Modal
        open={open}
        onClose={() => {
          show(false);
          notify("");
          query("");
          select("Search");
        }}
        title="Library"
        width="max-w-2xl"
      >
        <div className="max-h-[70vh] overflow-auto">
          <div className="mb-4 flex flex-wrap gap-2">
            {[
              "Search",
              "Study",
              "Trash",
              "Recovery",
              ...(page ? ["History", "Tags"] : []),
            ].map((name) => (
              <Button
                key={name}
                size="sm"
                variant={tab === name ? "primary" : "neutral"}
                onClick={() => select(name)}
              >
                {name}
              </Button>
            ))}
          </div>
          {message && (
            <p role="status" className="mb-2 bg-nb-yellow-soft p-2">
              {message}
            </p>
          )}
          {tab === "Search" && (
            <>
              <input
                autoFocus
                aria-label="Search notes"
                placeholder="Find a title, phrase or #tag"
                className={input}
                value={text}
                onChange={(e) => query(e.target.value)}
              />
              <p className="nb-label mt-4">
                {text === "@links"
                  ? "Backlinks"
                  : text
                    ? "Matching pages"
                    : "Recently edited"}
              </p>
              {results.map((r) => (
                <a
                  key={r.id}
                  className={row}
                  href={"/?binder=" + r.parent + "&page=" + r.id}
                >
                  <strong>{r.title}</strong>
                  <span className="float-right text-sm text-muted">
                    {r.binder}
                  </span>
                </a>
              ))}
              {!results.length && <p className="py-5">No pages found.</p>}
              <div className="mt-4 flex flex-wrap gap-3">
                {page && (
                  <>
                    <Button size="sm" onClick={() => query("@links")}>
                      Backlinks
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        document.body.classList.toggle("focus-page");
                        show(false);
                      }}
                    >
                      Focus · Alt+F
                    </Button>
                  </>
                )}
                <a
                  className="text-sm font-bold underline"
                  href="/api/backup"
                  download
                >
                  Download SQLite backup
                </a>
              </div>
              <p className="mt-3 text-xs text-muted">
                Ctrl+K opens the library. Alt+N captures a note. Write [[Page
                title]] to create a backlink.
              </p>
            </>
          )}
          {tab === "Study" && <Study />}
          {tab === "Tags" && page && info && (
            <form
              key={info.tags.join()}
              onSubmit={async (e) => {
                e.preventDefault();
                const tags = await setTags(
                  page,
                  String(new FormData(e.currentTarget).get("tags")),
                );
                set({ ...info, tags });
                notify("Tags saved. Search #tag to find related notes.");
              }}
            >
              <input
                aria-label="Page tags"
                name="tags"
                className={input}
                defaultValue={info.tags.join(" ")}
                placeholder="Space-separated tags"
              />
              <Button type="submit">Save tags</Button>
            </form>
          )}
          {tab === "Trash" &&
            (info?.archive.length
              ? info.archive.map((a) => (
                  <button
                    key={a.id}
                    className={row}
                    onClick={() => restore(a.id)}
                  >
                    Restore {a.kind} · <strong>{a.title}</strong> ·{" "}
                    {new Date(a.saved).toLocaleString()}
                  </button>
                ))
              : "Trash is empty.")}
          {tab === "History" &&
            (info?.history.length
              ? info.history.map((a) => (
                  <button
                    key={a.id}
                    className={row}
                    onClick={() => restore(a.id, true)}
                  >
                    Restore · {new Date(a.saved).toLocaleString()} ·{" "}
                    <strong>{a.title}</strong>
                    <p>{stripHtml(a.sample)}</p>
                  </button>
                ))
              : "Earlier edits will appear here.")}
          {tab === "Recovery" &&
            (saved.length
              ? saved.map((d) => (
                  <div key={d.key} className={row}>
                    Page {d.page} · {d.field}
                    <p>{stripHtml(d.value).slice(0, 240)}</p>
                    <Button
                      onClick={async () => {
                        if (
                          !confirm(
                            "Replace this field with the recovered draft?",
                          )
                        )
                          return;
                        const res = await updatePageAction({
                          id: d.page,
                          [d.field]: d.value,
                        });
                        if (!res.ok) return notify(res.error);
                        acknowledge(d.page, { [d.field]: d.value });
                        await clearDraft(d);
                        location.reload();
                      }}
                    >
                      Recover draft
                    </Button>
                  </div>
                ))
              : "No pending drafts on this device.")}
        </div>
      </Modal>
    </>
  );
}
