/**
 * Transcript parsing (YouTube "Show transcript" copy, .vtt, .srt).
 * Pure functions: safe to use on the server and in the browser.
 */

export function toSeconds(stamp: string): number {
  const parts = stamp.split(":").map((p) => parseFloat(p.replace(",", ".")));
  return parts.reduce((acc, p) => acc * 60 + (Number.isFinite(p) ? p : 0), 0);
}

export function formatStamp(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * YouTube's transcript panel copies each line as
 * "0:088 secondsText…" or "1:05:301 hour, 5 minutes, 30 secondsText…":
 * the stamp, a spoken version of it for screen readers, then the text.
 * Returns the text with the spoken part removed, or null if `rest` does
 * not start with a spoken duration equal to `seconds`.
 */
function stripSpokenStamp(rest: string, seconds: number): string | null {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts: string[] = [];
  if (h) parts.push(unit(h, "hour"));
  if (m) parts.push(unit(m, "minute"));
  if (s || parts.length === 0) parts.push(unit(s, "second"));
  const trimmed = rest.trimStart();
  for (const sep of [", ", " "]) {
    const label = parts.join(sep);
    if (trimmed.toLowerCase().startsWith(label)) return trimmed.slice(label.length);
  }
  return null;
}

const CHAPTER_LINE = /^chapter\s+\d+\s*[:.\-–]\s*(.+)$/i;

/**
 * Turns a transcript into timestamped paragraphs ("**[1:05]** text…"),
 * about one per 45 seconds. Chapter titles become "## Chapter …" headings.
 * Plain text without timestamps is kept as is.
 */
export function transcriptToText(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  type Cue = { t: number; text: string; chapter?: boolean };
  const cues: Cue[] = [];
  const cueTime = /^(\d{1,2}:)?\d{1,2}:\d{2}([.,]\d+)?\s*-->\s*/; // vtt/srt
  let current: number | null = null;

  const push = (text: string) => {
    const clean = text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    // Auto-captions repeat the previous line while scrolling.
    const last = cues.at(-1);
    if (last && !last.chapter && last.text === clean) return;
    cues.push({ t: current ?? last?.t ?? 0, text: clean });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === "WEBVTT" || /^(NOTE|Kind:|Language:|STYLE)\b/.test(line) || /^\d+$/.test(line)) {
      continue;
    }
    if (cueTime.test(line)) {
      current = toSeconds(line.split("-->")[0].trim());
      continue;
    }
    const chapter = CHAPTER_LINE.exec(line);
    if (chapter) {
      cues.push({ t: current ?? cues.at(-1)?.t ?? 0, text: line, chapter: true });
      continue;
    }
    const stamp = /^((?:\d{1,2}:)?\d{1,2}:\d{2})/.exec(line);
    if (stamp) {
      const seconds = toSeconds(stamp[1]);
      const rest = line.slice(stamp[1].length);
      if (!rest.trim()) {
        // stamp on its own line; the text follows on the next line
        current = seconds;
        continue;
      }
      const spoken = stripSpokenStamp(rest, seconds);
      if (spoken !== null) {
        current = seconds;
        push(spoken);
        continue;
      }
      if (/^\s/.test(rest)) {
        // "1:05 text"
        current = seconds;
        push(rest);
        continue;
      }
    }
    // A spoken-only line ("8 seconds") left over from the panel.
    if (/^(\d+\s*(hours?|minutes?|seconds?),?\s*)+$/i.test(line)) continue;
    push(line);
  }

  if (!cues.some((c) => c.t > 0)) return raw.trim();

  const out: string[] = [];
  let start = 0;
  let words: string[] = [];
  const flush = () => {
    if (words.length > 0) out.push(`**[${formatStamp(start)}]** ${words.join(" ")}`);
    words = [];
  };
  for (const cue of cues) {
    if (cue.chapter) {
      flush();
      out.push(`## ${cue.text}`);
      start = cue.t;
      continue;
    }
    if (words.length === 0) start = cue.t;
    else if (cue.t - start >= 45) {
      flush();
      start = cue.t;
    }
    words.push(cue.text);
  }
  flush();
  return out.join("\n\n");
}
