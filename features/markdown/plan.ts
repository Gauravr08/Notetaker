import type { ImportedBinder } from "@/lib/importMarkdown";
export type PdfPage = {
  number: number;
  heading: string;
  text: string;
  raw: string;
};
function escapeText(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function format(text: string) {
  const blocks: string[] = [];
  let buffer: string[] = [],
    kind = "";
  function flush() {
    if (!buffer.length) return;
    if (kind === "code")
      blocks.push(
        "<pre><code>" + escapeText(buffer.join("\n")) + "</code></pre>",
      );
    else if (kind === "list")
      blocks.push(
        "<ul>" +
          buffer.map((s) => "<li><p>" + escapeText(s) + "</p></li>").join("") +
          "</ul>",
      );
    else
      blocks.push(
        "<p>" +
          escapeText(buffer.join(" ")).replace(
            /^([^:]{1,32}:) /,
            "<strong>$1</strong> ",
          ) +
          "</p>",
      );
    buffer = [];
  }
  for (const line of text.split("\n")) {
    const bullet = /^[-•▪*]\s+/;
    const next = line.startsWith("    ")
      ? "code"
      : bullet.test(line)
        ? "list"
        : "paragraph";
    if (
      next !== kind ||
      !line ||
      line.startsWith("## ") ||
      line.includes(" | ") ||
      /^[\w ]{1,25}: /.test(line)
    )
      flush();
    kind = next;
    if (line.startsWith("## "))
      blocks.push("<h2>" + escapeText(line.slice(3)) + "</h2>");
    else if (line)
      buffer.push(next === "code" ? line.slice(4) : line.replace(bullet, ""));
  }
  flush();
  return blocks.join("");
}
export function planPdf(
  name: string,
  title: string,
  pages: PdfPage[],
): ImportedBinder {
  const groups: ImportedBinder["groups"] = [];
  const topics = pages.map((p) =>
    p.heading.replace(/\s*\((?:contd?\.?|continued)\)$/i, "").trim(),
  );
  const index = [...new Set(topics.filter((t) => t && !/^cover$/i.test(t)))];
  let section = "";
  for (const [i, page] of pages.entries()) {
    const text = page.text.replace(/^(## .+)\n## (?=[a-z(0-9])/gm, "$1 ");
    const first = text.match(/^## (.+)/)?.[1];
    const topic = topics[i];
    const cover = i === 0 && /^cover$/i.test(topic) && index.length > 0;
    if (cover) section = "Study guide";
    else if (topic) section = topic;
    else if (!section || (!index.length && i % 5 === 0))
      section =
        pages.length <= 5
          ? "Notes"
          : "Pages " + (i + 1) + "–" + Math.min(i + 5, pages.length);
    if (groups.at(-1)?.sectionTitle !== section)
      groups.push({ sectionTitle: section, pages: [] });
    const label =
      first || topic || (pages.length === 1 ? title : "Page " + page.number);
    const group = groups.at(-1)!;
    group.pages.push({
      title: cover
        ? "Topic index"
        : group.pages.some((p) => p.title === label)
          ? label + " · p. " + page.number
          : label,
      roughHtml: "<p>" + escapeText(page.raw).replaceAll("\n", "<br>") + "</p>",
      fairHtml: cover
        ? "<h2>" +
          escapeText(title) +
          "</h2><ul>" +
          index.map((t) => "<li><p>" + escapeText(t) + "</p></li>").join("") +
          "</ul>"
        : format(text || page.raw) ||
          "<p>No readable text on this PDF page.</p>",
      status: "reviewing",
      tabColor: "none",
      stickies: [],
      sourceLabel: name + " · PDF p. " + page.number,
    });
  }
  return {
    title,
    description: name + " · " + pages.length + " PDF pages",
    isFolioExport: false,
    groups,
  };
}
