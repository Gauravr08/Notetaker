"use client";
import { requestAI } from "@/lib/ai/request";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  FileUp,
  Link2,
  Loader2,
  Settings,
  Sparkles,
  Type,
  MonitorPlay,
} from "lucide-react";
import type { Binder, Page, Section } from "@/db/schema";
import type { OrganizeFairMode } from "@/lib/ai/fairNotes";
import {
  getPreferredModelServerSnapshot,
  getPreferredModelSnapshot,
  subscribePreferredModel,
} from "@/lib/ai/clientPrefs";
import { SPLIT_THRESHOLD_CHARS, planSourcePages } from "@/lib/sources/plan";
import { Modal } from "./ui/overlays";
import { Button, Segmented, cn } from "./ui/primitives";

interface ExtractedSource {
  kind: "web" | "pdf" | "youtube" | "file" | "transcript" | "text";
  title: string;
  text: string;
  sourceUrl: string;
  sourceLabel: string;
  truncated: boolean;
  needsTranscript?: boolean;
}

const STYLE_OPTIONS: { id: OrganizeFairMode; label: string; desc: string }[] = [
  { id: "auto", label: "AI notes", desc: "Summary, headings, bullets & recall highlights" },
  { id: "table", label: "Reference table", desc: "Comparisons, rules & trade-offs in a table" },
  { id: "cheat_sheet", label: "Cheat sheet", desc: "Steps, checklists & pitfalls" },
  { id: "memory_map", label: "Memory map", desc: "Concept tree + short summary" },
  { id: "coach", label: "Coach me", desc: "Outline & prompts only. You write the notes" },
];

const TABS = [
  { id: "link", label: "Link" },
  { id: "file", label: "File" },
  { id: "paste", label: "Paste text" },
] as const;

const FILE_ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.vtt,.srt";

/** What the modal created: one page, or a new section of pages. */
export type SourceNotesResult =
  | { kind: "page"; page: Page }
  | { kind: "section"; binderId: number; pageId: number; pages: number; failed: number; stopped?: string };

export function SourceNotesModal({
  binder,
  sections,
  defaultSectionId,
  onClose,
  onCreated,
  onOpenAISettings,
}: {
  binder: Binder;
  sections: Section[];
  defaultSectionId: number | null;
  onClose: () => void;
  onCreated: (result: SourceNotesResult) => void;
  onOpenAISettings: () => void;
}) {
  const preferredModel = useSyncExternalStore(
    subscribePreferredModel,
    getPreferredModelSnapshot,
    getPreferredModelServerSnapshot
  );
  const fileRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("link");
  const [url, setUrl] = useState("");
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteLink, setPasteLink] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [pasteIsTranscript, setPasteIsTranscript] = useState(false);

  /** YouTube link read: waiting for the transcript. */
  const [video, setVideo] = useState<ExtractedSource | null>(null);
  const [transcript, setTranscript] = useState("");

  const [source, setSource] = useState<ExtractedSource | null>(null);
  const [title, setTitle] = useState("");
  const [sectionId, setSectionId] = useState<number | null>(defaultSectionId);
  const [style, setStyle] = useState<OrganizeFairMode>("auto");
  const [layout, setLayout] = useState<"section" | "page">("section");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  /** Long sources can become a section with one page per part. */
  const plan = useMemo(
    () => (source && source.text.length > SPLIT_THRESHOLD_CHARS ? planSourcePages(source.text) : []),
    [source]
  );
  const canSplit = plan.length > 1;
  const splitting = canSplit && layout === "section";
  const chapterCount = plan.reduce((n, p) => n + p.chapters.length, 0);

  const [busy, setBusy] = useState<null | "reading" | "writing" | "saving">(null);
  const [error, setError] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState(false);

  function accept(next: ExtractedSource) {
    if (next.needsTranscript) {
      setVideo(next);
      return;
    }
    setSource(next);
    setTitle(next.title);
  }

  async function extract(request: RequestInit) {
    setBusy("reading");
    setError(null);
    setMissingKey(false);
    try {
      const res = await fetch("/api/sources/extract", { method: "POST", ...request });
      const data = (await res.json()) as { source?: ExtractedSource; error?: string };
      if (!res.ok || !data.source) {
        setError(data.error || "Couldn't read that source.");
        return;
      }
      accept(data.source);
    } catch {
      setError("Network error while reading the source.");
    } finally {
      setBusy(null);
    }
  }

  const json = (body: unknown): RequestInit => ({
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  function uploadFile(file: File, linked?: ExtractedSource | null) {
    const form = new FormData();
    form.append("file", file);
    if (linked) {
      form.append("sourceUrl", linked.sourceUrl);
      form.append("title", linked.title);
    }
    void extract({ body: form });
  }

  async function createPage(skipAI: boolean) {
    if (!source) return;
    setBusy(skipAI ? "saving" : "writing");
    setError(null);
    setMissingKey(false);
    try {
      const res = await requestAI(
        "/api/ai/source-notes",
        {
          method: "POST",
          ...json({
            binderId: binder.id,
            sectionId,
            title: title.trim() || source.title,
            text: source.text,
            sourceUrl: source.sourceUrl,
            sourceLabel: source.sourceLabel,
            isTranscript: source.kind === "transcript",
            mode: style,
            model: preferredModel || undefined,
            skipAI,
            layout: splitting ? "section" : "page",
          }),
        }
      );
      const type = res.headers.get("content-type") ?? "";
      if (res.ok && type.includes("ndjson") && res.body) {
        // Section layout: progress events, then "done" or "error".
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finished = false;
        for (;;) {
          const { value, done } = await reader.read();
          if (value) buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = done ? "" : (lines.pop() ?? "");
          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as {
              type: string;
              done?: number;
              total?: number;
              error?: string;
              code?: string;
              binderId?: number;
              pageId?: number;
              pages?: number;
              failed?: number;
              stopped?: string;
            };
            if (ev.type === "progress") setProgress({ done: ev.done ?? 0, total: ev.total ?? 0 });
            if (ev.type === "error") {
              setError(ev.error || "Couldn't make notes from this source.");
              setMissingKey(ev.code === "missing_key" || ev.code === "limit");
              finished = true;
            }
            if (ev.type === "done") {
              finished = true;
              onCreated({
                kind: "section",
                binderId: ev.binderId ?? binder.id,
                pageId: ev.pageId ?? 0,
                pages: ev.pages ?? 0,
                failed: ev.failed ?? 0,
                stopped: ev.stopped,
              });
              onClose();
            }
          }
          if (done) break;
        }
        if (!finished) setError("The connection closed before the notes were finished. Try again.");
        return;
      }
      const data = (await res.json()) as { page?: Page; error?: string; code?: string };
      if (!res.ok || !data.page) {
        setError(data.error || "Couldn't make notes from this source.");
        setMissingKey(data.code === "missing_key" || data.code === "limit");
        return;
      }
      onCreated({ kind: "page", page: data.page });
      onClose();
    } catch {
      setError("Network error while making notes.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const words = source ? source.text.split(/\s+/).filter(Boolean).length : 0;
  const minutes = Math.max(1, Math.round(words / 230));

  return (
    <Modal open onClose={busy ? () => {} : onClose} title="New page from a source" width="max-w-2xl">
      <div className="max-h-[78vh] space-y-5 overflow-y-auto pr-1">
        {/* ---------- Step 1: choose the source ---------- */}
        {!source && !video && (
          <>
            <Segmented
              label="Source type"
              value={tab}
              options={TABS.map((t) => ({ ...t }))}
              onChange={(id) => {
                setTab(id);
                setError(null);
              }}
            />

            {tab === "link" && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim()) void extract(json({ url }));
                }}
              >
                <div className="flex gap-2">
                  <input
                    data-autofocus
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://… an article, a paper (PDF / arXiv) or a YouTube video"
                    aria-label="Source link"
                    className="nb-input flex-1"
                  />
                  <Button type="submit" variant="primary" disabled={!url.trim() || busy !== null}>
                    {busy === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" strokeWidth={2.5} />}
                    Read
                  </Button>
                </div>
                <p className="font-mono text-[11px] text-muted">
                  Pages behind a login or paywall can&apos;t be read. Use File or Paste text for those.
                </p>
              </form>
            )}

            {tab === "file" && (
              <div className="space-y-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept={FILE_ACCEPT}
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) uploadFile(file);
                  }}
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full flex-col items-center gap-2 border-[3px] border-dashed border-ink bg-paper px-4 py-8 text-center hover:bg-nb-yellow-soft disabled:opacity-60"
                >
                  {busy === "reading" ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    <FileUp className="h-6 w-6" strokeWidth={2.5} />
                  )}
                  <span className="text-[14px] font-bold">
                    {busy === "reading" ? "Reading file…" : "Choose a file"}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    PDF · Word (.docx) · .txt · .md · captions (.vtt / .srt) · up to 25 MB
                  </span>
                </button>
              </div>
            )}

            {tab === "paste" && (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void extract(
                    json({
                      text: pasteText,
                      title: pasteTitle,
                      sourceUrl: pasteLink,
                      isTranscript: pasteIsTranscript,
                    })
                  );
                }}
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    value={pasteTitle}
                    onChange={(e) => setPasteTitle(e.target.value)}
                    placeholder="Title"
                    aria-label="Title"
                    className="nb-input"
                  />
                  <input
                    value={pasteLink}
                    onChange={(e) => setPasteLink(e.target.value)}
                    placeholder="Link to the original (optional)"
                    aria-label="Link to the original"
                    className="nb-input"
                  />
                </div>
                <textarea
                  rows={8}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste an article, chapter or transcript…"
                  aria-label="Source text"
                  className="nb-input resize-y text-[13px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={pasteIsTranscript}
                      onChange={(e) => setPasteIsTranscript(e.target.checked)}
                      className="h-4 w-4 accent-ink"
                    />
                    It&apos;s a video transcript (keep timestamps)
                  </label>
                  <Button type="submit" variant="primary" disabled={!pasteText.trim() || busy !== null}>
                    {busy === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Type className="h-4 w-4" strokeWidth={2.5} />}
                    Use this text
                  </Button>
                </div>
              </form>
            )}
          </>
        )}

        {/* ---------- Step 1b: YouTube transcript ---------- */}
        {!source && video && (
          <div className="space-y-3">
            <div className="flex items-start gap-3 border-2 border-ink bg-nb-pink-soft p-3">
              <MonitorPlay className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={2.5} />
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold">{video.title}</p>
                <p className="text-[12px]">
                  Now add the transcript. On YouTube: open the video, click{" "}
                  <strong>…more</strong> under it, then <strong>Show transcript</strong>,
                  select all the lines and copy them here. Or upload a <strong>.vtt / .srt</strong>{" "}
                  caption file.
                </p>
              </div>
            </div>
            <textarea
              data-autofocus
              rows={8}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={"0:00\nWelcome to the video…\n0:07\nToday we'll look at…"}
              aria-label="Transcript"
              className="nb-input resize-y font-mono text-[12px]"
            />
            <input
              ref={captionRef}
              type="file"
              accept=".vtt,.srt,.txt"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) uploadFile(file, video);
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setVideo(null);
                  setTranscript("");
                }}
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
              <div className="flex gap-2">
                <Button disabled={busy !== null} onClick={() => captionRef.current?.click()}>
                  <FileUp className="h-4 w-4" strokeWidth={2.5} /> Upload captions
                </Button>
                <Button
                  variant="primary"
                  disabled={!transcript.trim() || busy !== null}
                  onClick={() =>
                    void extract(
                      json({
                        text: transcript,
                        title: video.title,
                        sourceUrl: video.sourceUrl,
                        isTranscript: true,
                      })
                    )
                  }
                >
                  {busy === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Type className="h-4 w-4" strokeWidth={2.5} />}
                  Use transcript
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ---------- Step 2: review & make notes ---------- */}
        {source && (
          <div className="space-y-4">
            <div className="space-y-2 border-2 border-ink bg-paper p-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Page title"
                className="nb-input text-[15px] font-bold"
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted">
                <span>
                  {words.toLocaleString()} words · ~{minutes} min read
                </span>
                {source.sourceUrl ? (
                  <a
                    href={source.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="max-w-[320px] truncate underline"
                  >
                    {source.sourceUrl}
                  </a>
                ) : (
                  <span className="truncate">{source.sourceLabel}</span>
                )}
                {source.truncated && (
                  <span className="font-bold text-ink">Very long: only the first part is used</span>
                )}
              </div>
              <p className="max-h-28 overflow-y-auto whitespace-pre-line border-t-2 border-ink pt-2 text-[12px] leading-relaxed text-muted">
                {source.text.slice(0, 900).replace(/\*\*/g, "").replace(/^## /gm, "")}
                {source.text.length > 900 ? "…" : ""}
              </p>
            </div>

            {canSplit && (
              <div>
                <p className="nb-label mb-2">Layout</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      {
                        id: "section",
                        label: `New section · ${plan.length + 1} pages`,
                        desc: chapterCount > 1
                          ? `Overview + ${plan.length} pages grouped by its ${chapterCount} chapters`
                          : `Overview + ${plan.length} pages, one per part`,
                      },
                      { id: "page", label: "One page", desc: "Everything on a single page (shorter notes)" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLayout(opt.id)}
                      aria-pressed={layout === opt.id}
                      className={cn(
                        "border-2 border-ink p-2.5 text-left transition-colors",
                        layout === opt.id ? "bg-nb-yellow shadow-nb-xs" : "bg-paper hover:bg-nb-yellow-soft"
                      )}
                    >
                      <div className="text-[13px] font-bold uppercase">{opt.label}</div>
                      <div className="text-[12px] text-muted">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {splitting ? (
              <p className="text-[13px]">
                Creates the section <strong>{(title.trim() || source.title).slice(0, 120)}</strong> in{" "}
                {binder.title}. Each page gets the source text for its part in Rough and its own notes in Fair.
              </p>
            ) : (
            <label className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
              Add to
              <select
                value={sectionId ?? ""}
                onChange={(e) => setSectionId(e.target.value ? Number(e.target.value) : null)}
                className="nb-input !h-9 !w-auto !py-0 text-[13px]"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
                <option value="">Loose Pages</option>
              </select>
              <span className="font-normal text-muted">in {binder.title}</span>
            </label>
            )}

            <div>
              <p className="nb-label mb-2">Fair notes style</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStyle(opt.id)}
                    aria-pressed={style === opt.id}
                    className={cn(
                      "border-2 border-ink p-2.5 text-left transition-colors",
                      style === opt.id ? "bg-nb-yellow shadow-nb-xs" : "bg-paper hover:bg-nb-yellow-soft"
                    )}
                  >
                    <div className="text-[13px] font-bold uppercase">{opt.label}</div>
                    <div className="text-[12px] text-muted">{opt.desc}</div>
                  </button>
                ))}
              </div>
              <p className="mt-2 font-mono text-[11px] text-muted">
                The source text goes into Rough, the notes into Fair, and the link is saved on the page.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="flex flex-wrap items-start justify-between gap-3 border-2 border-ink bg-nb-pink-soft p-3 text-[13px]">
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} />
              {error}
            </span>
            {missingKey && (
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenAISettings();
                }}
              >
                <Settings className="h-3.5 w-3.5" /> AI Settings
              </Button>
            )}
          </div>
        )}

        {busy === "writing" && splitting && (
          <div className="space-y-1.5">
            <div className="h-3 w-full border-2 border-ink bg-paper">
              <div
                className="h-full bg-nb-green transition-[width] duration-500"
                style={{ width: `${progress && progress.total ? (progress.done / progress.total) * 100 : 2}%` }}
              />
            </div>
            <p className="font-mono text-[11px] text-muted">
              {progress ? `${progress.done} of ${progress.total} pages written` : "Starting…"} · about{" "}
              {Math.max(1, Math.round((plan.length / 3) * 0.75))} min for the whole source. Keep this window open.
            </p>
          </div>
        )}

        {source && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t-[3px] border-ink pt-4">
            <Button
              variant="ghost"
              disabled={busy !== null}
              onClick={() => {
                setSource(null);
                setError(null);
              }}
            >
              <ArrowLeft className="h-4 w-4" /> Different source
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={busy !== null}
                onClick={() => void createPage(true)}
                title="Create the page with the source in Rough and no AI notes"
              >
                {busy === "saving" && <Loader2 className="h-4 w-4 animate-spin" />}
                Save source only
              </Button>
              <Button variant="primary" disabled={busy !== null} onClick={() => void createPage(false)}>
                {busy === "writing" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" strokeWidth={2.5} />
                )}
                {busy === "writing"
                  ? progress && progress.total > 1
                    ? `Writing notes… ${progress.done}/${progress.total}`
                    : words > 8000
                      ? "Writing notes… (long source, ~1–2 min)"
                      : "Writing notes…"
                  : style === "coach"
                    ? "Make outline"
                    : "Make notes"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
