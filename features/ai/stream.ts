// Keep partial UTF-8 characters and split event lines between network reads.
export async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const rows = buffer.split("\n");
      buffer = rows.pop()!;
      for (const row of rows) if (row.trim()) yield row.trim();
    }
    if (buffer.trim()) yield buffer.trim();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function completionStream(
  body: ReadableStream<Uint8Array>,
  onToken: (s: string) => void,
) {
  let text = "";
  for await (const row of lines(body)) {
    if (!row.startsWith("data:")) continue;
    const data = row.slice(5).trim();
    if (data === "[DONE]") break;
    const parsed = JSON.parse(data);
    if (parsed.error) throw new Error("Generation interrupted");
    const delta = parsed.choices?.[0]?.delta?.content;
    if (typeof delta === "string") {
      text += delta;
      onToken(delta);
    }
  }
  if (!text.trim()) throw new Error("No preview received");
  return text;
}
export function partialPreview(text: string) {
  const value = /"fairHtml"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(text)?.[1];
  if (!value) return "";
  try {
    return (JSON.parse('"' + value + '"') as string)
      .replace(/<[^>]*(>|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return "";
  }
}
export function verifiedQuotes(raw: unknown, sources: string[]) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).flatMap((x) => {
    if (
      typeof x?.quote !== "string" ||
      !Number.isInteger(x.source) ||
      x.quote.trim().length < 8 ||
      x.quote.length > 260 ||
      !sources[x.source - 1]?.includes(x.quote)
    )
      return [];
    return [{ source: Number(x.source), quote: String(x.quote) }];
  });
}
