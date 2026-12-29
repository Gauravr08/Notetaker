"use client";
import { requestAI } from "@/lib/ai/request";

import { useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ThumbsDown,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import {
  getPreferredModelServerSnapshot,
  getPreferredModelSnapshot,
  subscribePreferredModel,
} from "@/lib/ai/clientPrefs";
import { Badge, Button, cn } from "./ui/primitives";

interface QuizQuestion {
  id: string;
  question: string;
  hint?: string;
  /** Exact quote from the notes (verified on the server); "" if not found. */
  source?: string;
}

interface QuizGradeResult {
  id: string;
  verdict: "correct" | "partial" | "missed";
  feedback: string;
  missedDetail?: string;
}

export interface QuizMiss {
  question: string;
  verdict: "partial" | "missed";
  detail: string;
}

interface QuizMePanelProps {
  pageId: number;
  onOpenAISettings: () => void;
  onClose: () => void;
  /**
   * Save the questions the learner missed back onto the page (as sticky
   * notes) and put the page back in the revision queue.
   */
  onSaveMisses?: (misses: QuizMiss[]) => Promise<boolean>;
}

const VERDICT_META: Record<
  QuizGradeResult["verdict"],
  { label: string; badgeClass: string }
> = {
  correct: { label: "Solid", badgeClass: "bg-nb-green text-ink" },
  partial: { label: "Partial", badgeClass: "bg-nb-yellow text-ink" },
  missed: { label: "Missed", badgeClass: "bg-nb-pink text-ink" },
};

export function QuizMePanel({
  pageId,
  onOpenAISettings,
  onClose,
  onSaveMisses,
}: QuizMePanelProps) {
  const preferredModel = useSyncExternalStore(
    subscribePreferredModel,
    getPreferredModelSnapshot,
    getPreferredModelServerSnapshot
  );

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showHints, setShowHints] = useState<Record<string, boolean>>({});
  const [grading, setGrading] = useState<{
    summary: string;
    results: QuizGradeResult[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [savingMisses, setSavingMisses] = useState(false);
  const [missesSaved, setMissesSaved] = useState(false);

  const misses: QuizMiss[] = grading
    ? grading.results
        .filter(
          (r): r is QuizGradeResult & { verdict: "partial" | "missed" } =>
            r.verdict !== "correct"
        )
        .map((r) => ({
          question: questions.find((q) => q.id === r.id)?.question ?? "",
          verdict: r.verdict,
          detail: (r.missedDetail || r.feedback || "").trim(),
        }))
        .filter((m) => m.question)
    : [];

  async function handleSaveMisses() {
    if (!onSaveMisses || misses.length === 0 || savingMisses) return;
    setSavingMisses(true);
    const ok = await onSaveMisses(misses);
    setSavingMisses(false);
    if (ok) setMissesSaved(true);
  }

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setMissingKey(false);
    setGrading(null);
    setMissesSaved(false);

    try {
      const res = await requestAI("/api/ai/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          pageId,
          model: preferredModel || undefined,
        }),
      });
      const data = (await res.json()) as {
        questions?: QuizQuestion[];
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.questions) {
        setError(data.error || "Could not generate recall quiz.");
        setMissingKey(data.code === "missing_key");
        return;
      }

      setQuestions(data.questions);
      setAnswers({});
      setShowHints({});
    } catch {
      setError("Network error while contacting OpenCode AI.");
    } finally {
      setLoading(false);
    }
  }

  /** "Bad question": swap one question for a new one on a different point. */
  async function handleReplace(questionId: string) {
    if (replacingId) return;
    setReplacingId(questionId);
    setError(null);
    setMissingKey(false);
    try {
      const res = await requestAI("/api/ai/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "replace",
          pageId,
          model: preferredModel || undefined,
          avoid: questions.map((q) => q.question),
        }),
      });
      const data = (await res.json()) as {
        questions?: QuizQuestion[];
        error?: string;
        code?: string;
      };
      const replacement = data.questions?.[0];
      if (!res.ok || !replacement) {
        setError(data.error || "Could not write a replacement question.");
        setMissingKey(data.code === "missing_key");
        return;
      }
      setQuestions((prev) =>
        prev.map((q) => (q.id === questionId ? replacement : q))
      );
      setAnswers((prev) => {
        const next = { ...prev };
        delete next[questionId];
        return next;
      });
      setGrading((prev) =>
        prev
          ? { ...prev, results: prev.results.filter((r) => r.id !== questionId) }
          : prev
      );
      setMissesSaved(false);
    } catch {
      setError("Network error while contacting OpenCode AI.");
    } finally {
      setReplacingId(null);
    }
  }

  async function handleGrade(e: React.FormEvent) {
    e.preventDefault();
    if (questions.length === 0 || checking) return;
    setChecking(true);
    setError(null);
    setMissingKey(false);

    try {
      const res = await requestAI("/api/ai/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade",
          pageId,
          model: preferredModel || undefined,
          questions: questions.map((q) => ({ id: q.id, question: q.question })),
          answers: questions.map((q) => ({
            id: q.id,
            answer: answers[q.id] ?? "",
          })),
        }),
      });
      const data = (await res.json()) as {
        summary?: string;
        results?: QuizGradeResult[];
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.results) {
        setError(data.error || "Could not grade answers.");
        setMissingKey(data.code === "missing_key");
        return;
      }

      setGrading({
        summary: data.summary || "Recall check complete.",
        results: data.results,
      });
      setMissesSaved(false);
    } catch {
      setError("Network error while grading answers.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <section
      aria-label="AI Recall Quiz"
      className="no-print border-[3px] border-ink bg-surface p-5 shadow-nb"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4" strokeWidth={2.5} />
          <h3 className="text-[14px] font-bold uppercase tracking-wide">
            Quiz Me — Active Recall
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={loading}
            onClick={() => void handleGenerate()}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.5} />
            )}
            <span>
              {questions.length > 0 ? "New Questions" : "Generate Questions"}
            </span>
          </Button>
          <Button size="sm" onClick={onClose} aria-label="Collapse Quiz Me">
            <X className="h-3.5 w-3.5" strokeWidth={2.5} />
          </Button>
        </div>
      </div>

      {error && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3 border-2 border-ink bg-nb-pink-soft p-3 text-[13px]">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {missingKey && (
            <Button size="sm" onClick={onOpenAISettings}>
              <Settings className="h-3.5 w-3.5" />
              AI Settings
            </Button>
          )}
        </div>
      )}

      {questions.length === 0 && !loading && !error && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-2 border-dashed border-ink bg-paper p-4 text-[13px]">
          <span>
            Generate 2–3 practical &ldquo;why / how / what happens if&rdquo;
            questions strictly from this page&apos;s notes.
          </span>
          <Button
            size="sm"
            variant="dark"
            onClick={() => void handleGenerate()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Start Quiz
          </Button>
        </div>
      )}

      {questions.length > 0 && (
        <form onSubmit={handleGrade} className="mt-4 space-y-4">
          {questions.map((q, idx) => {
            const grade = grading?.results.find((r) => r.id === q.id);
            const verdictMeta = grade ? VERDICT_META[grade.verdict] : null;
            return (
              <div
                key={q.id}
                className="space-y-2.5 border-2 border-ink bg-paper p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[14px] font-bold leading-snug">
                    <span className="mr-1.5 font-mono text-[12px] text-muted">
                      Q{idx + 1}.
                    </span>
                    {q.question}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {q.hint && (
                      <button
                        type="button"
                        onClick={() =>
                          setShowHints((prev) => ({
                            ...prev,
                            [q.id]: !prev[q.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 border border-ink bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold hover:bg-nb-yellow-soft"
                      >
                        <HelpCircle className="h-3 w-3" />
                        Hint
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={replacingId !== null}
                      onClick={() => void handleReplace(q.id)}
                      title="Wrong, unclear or not from your notes? Swap it for a new question."
                      className="inline-flex items-center gap-1 border border-ink bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold hover:bg-nb-pink-soft disabled:opacity-50"
                    >
                      {replacingId === q.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ThumbsDown className="h-3 w-3" />
                      )}
                      Bad question
                    </button>
                  </div>
                </div>

                {q.hint && showHints[q.id] && (
                  <p className="border-l-4 border-ink bg-nb-yellow-soft px-2.5 py-1 text-[12px]">
                    Cue: {q.hint}
                  </p>
                )}

                <textarea
                  rows={2}
                  value={answers[q.id] ?? ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="Type your recall answer from memory…"
                  className="nb-input resize-none text-[13px]"
                />

                {grade && verdictMeta && (
                  <div
                    className={cn(
                      "space-y-1 border-2 border-ink p-2.5 text-[12px]",
                      grade.verdict === "correct"
                        ? "bg-nb-green-soft"
                        : grade.verdict === "partial"
                          ? "bg-nb-yellow-soft"
                          : "bg-nb-pink-soft"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <Badge className={verdictMeta.badgeClass}>
                        {verdictMeta.label}
                      </Badge>
                      <span className="font-bold">{grade.feedback}</span>
                    </div>
                    {grade.missedDetail && (
                      <p className="text-muted">
                        <strong>Missed detail:</strong> {grade.missedDetail}
                      </p>
                    )}
                    {q.source ? (
                      <blockquote className="mt-1.5 border-l-4 border-ink bg-surface px-2.5 py-1.5 text-[12px]">
                        <span className="mb-0.5 block font-mono text-[10px] font-bold uppercase tracking-wide text-muted">
                          From your notes
                        </span>
                        &ldquo;{q.source}&rdquo;
                      </blockquote>
                    ) : (
                      <p className="mt-1.5 font-mono text-[11px] text-muted">
                        Couldn&apos;t find this answer quoted in your notes.
                        If it looks wrong, use &ldquo;Bad question&rdquo;.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {grading && (
            <div className="flex items-center gap-2 border-2 border-ink bg-nb-lilac-soft px-3 py-2 text-[13px] font-bold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{grading.summary}</span>
            </div>
          )}

          {grading && misses.length > 0 && onSaveMisses && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-ink bg-nb-pink-soft px-3 py-2.5 text-[13px]">
              <span>
                {missesSaved ? (
                  <>
                    <strong>Saved.</strong> {misses.length} miss
                    {misses.length === 1 ? "" : "es"} added as sticky notes,
                    and this page is flagged to revisit.
                  </>
                ) : (
                  <>
                    <strong>
                      {misses.length} answer{misses.length === 1 ? "" : "s"}{" "}
                      need work.
                    </strong>{" "}
                    Keep them on the page so you revise them next time.
                  </>
                )}
              </span>
              {missesSaved ? (
                <Badge className="bg-nb-green">
                  <Check className="h-3 w-3" strokeWidth={3} />
                  Saved
                </Badge>
              ) : (
                <Button
                  size="sm"
                  variant="dark"
                  disabled={savingMisses}
                  onClick={() => void handleSaveMisses()}
                >
                  {savingMisses ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.5} />
                  )}
                  Save misses &amp; revisit
                </Button>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" variant="success" disabled={checking}>
              {checking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" strokeWidth={2.5} />
              )}
              <span>{checking ? "Grading…" : "Check My Answers"}</span>
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
