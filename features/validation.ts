export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; error: string };

export function normalizeTitle(raw: string, fallback?: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length > 0) return trimmed;
  return fallback ?? null;
}

// ---------------------------------------------------------------------------
// Binders
// ---------------------------------------------------------------------------

/** Only "#RRGGBB" colours are stored; anything else falls back. */
export function cleanColor(
  value: string | undefined,
  fallback: string,
): string {
  const v = (value ?? "").trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : fallback;
}
