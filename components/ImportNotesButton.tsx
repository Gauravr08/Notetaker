"use client";

import { useRef, useState } from "react";
import { Modal } from "./ui/overlays";
import { FileUp, Loader2, Sparkles } from "lucide-react";
import { Button } from "./ui/primitives";

export function ImportNotesButton({
  onImport,
  label = "Import PDF / MD",
  size = "md",
  title = "Import PDF, Markdown or text files",
}: {
  onImport: (files: File[], ai?: boolean) => Promise<boolean>;
  label?: string;
  size?: "sm" | "md";
  title?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [pending, setPending] = useState<File[]>([]);
  async function run(files: File[], ai: boolean) {
    setPending([]);
    setBusy(ai ? "Building AI study guide…" : "Importing…");
    try {
      await onImport(files, ai);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf,.md,.markdown,.txt,text/markdown,text/plain"
        multiple
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ""; // allow picking the same file again
          if (files.length === 0) return;
          if (
            files.some(
              (file) =>
                file.type === "application/pdf" || /\.pdf$/i.test(file.name),
            )
          )
            setPending(files);
          else await run(files, false);
        }}
      />
      <Modal
        open={pending.length > 0}
        title="Import PDF"
        onClose={() => setPending([])}
      >
        <div className="grid max-h-[70dvh] gap-3 overflow-y-auto p-5 text-sm text-ink">
          <p className="truncate font-mono text-xs text-muted">
            {pending.length === 1
              ? pending[0].name
              : pending.length + " selected files"}
          </p>
          <button
            type="button"
            className="border-2 border-ink p-4 text-left hover:bg-ink/5 focus-visible:outline-2"
            onClick={() => run(pending, false)}
          >
            <strong className="mb-1 flex items-center gap-2 text-base">
              <FileUp size={18} />
              Import without AI
            </strong>
            Keep the document structure, formatted pages and source references.
            All processing stays local.
          </button>
          <button
            type="button"
            className="border-2 border-ink bg-amber-100 p-4 text-left text-black shadow-nb-sm hover:bg-amber-200 focus-visible:outline-2"
            onClick={() => run(pending, true)}
          >
            <strong className="mb-1 flex items-center gap-2 text-base">
              <Sparkles size={18} />
              Import with AI
            </strong>
            Add topic titles, summaries, key points and self-test questions
            alongside the source notes.
            <span className="mt-3 block border-t border-black/25 pt-2 text-xs">
              Sends extracted PDF text to your configured OpenCode model. Longer
              PDFs can take several minutes and may incur charges. Check AI
              answers against the source.
            </span>
          </button>
          <p className="text-xs text-muted">
            Both keep the original extracted text in Rough Draft. Markdown and
            text files always import locally.
          </p>
        </div>
      </Modal>
      <Button
        size={size}
        disabled={!!busy}
        title={title}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <FileUp className="h-4 w-4" strokeWidth={2.5} />
        )}
        <span>{busy || label}</span>
      </Button>
    </>
  );
}
