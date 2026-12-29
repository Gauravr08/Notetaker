/**
 * Small Markdown → TipTap-compatible HTML converter for quick capture and
 * .md import. Every piece of text is HTML-escaped and only the tags below are
 * produced, so the output is safe to store and render.
 *
 * Supports: # headings, paragraphs (single newlines become <br>), - / * / 1.
 * lists, - [ ] task lists, > quotes, ``` code blocks, GFM tables, --- rules,
 * **bold**, *italic*, ==highlight==, ~~strike~~, `code`, [links](https://…).
 */

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

/** Inline formatting on one line of text. */
export function inlineMarkdownToHtml(text: string): string {
  // Code spans first: their content is not formatted further.
  const parts = text.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (/^`[^`]+`$/.test(part)) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      let out = escapeHtml(part);
      // Images: keep the alt text only.
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, "$1");
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
        // url was escaped above; undo &amp; for the check, re-escape for output
        const href = safeHref(url.replaceAll("&amp;", "&"));
        return href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
      });
      out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/__(.+?)__/g, "<strong>$1</strong>");
      out = out.replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, "$1<em>$2</em>");
      out = out.replace(/(^|[\s(])_(?!\s)([^_]+?)_(?=$|[\s).,;:!?])/g, "$1<em>$2</em>");
      out = out.replace(/==(.+?)==/g, "<mark>$1</mark>");
      out = out.replace(/~~(.+?)~~/g, "<s>$1</s>");
      return out;
    })
    .join("");
}

const RE = {
  fence: /^\s*```/,
  heading: /^(#{1,6})\s+(.*?)\s*#*\s*$/,
  rule: /^\s*([-*_])(\s*\1){2,}\s*$/,
  quote: /^\s*>\s?(.*)$/,
  task: /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/,
  bullet: /^\s*[-*+]\s+(.*)$/,
  ordered: /^\s*\d+[.)]\s+(.*)$/,
  tableRow: /^\s*\|.*\|\s*$/,
  tableSep: /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/,
};

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    out.push(`<p>${paragraph.map(inlineMarkdownToHtml).join("<br>")}</p>`);
    paragraph = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      flushParagraph();
      i++;
      continue;
    }

    if (RE.fence.test(line)) {
      flushParagraph();
      const code: string[] = [];
      i++;
      while (i < lines.length && !RE.fence.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++; // closing fence
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = RE.heading.exec(line);
    if (heading) {
      flushParagraph();
      const level = Math.min(heading[1].length, 3);
      out.push(`<h${level}>${inlineMarkdownToHtml(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    if (RE.rule.test(line)) {
      flushParagraph();
      out.push("<hr>");
      i++;
      continue;
    }

    if (RE.tableRow.test(line) && i + 1 < lines.length && RE.tableSep.test(lines[i + 1])) {
      flushParagraph();
      const header = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && RE.tableRow.test(lines[i])) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const cell = (tag: "th" | "td", text: string) =>
        `<${tag}><p>${inlineMarkdownToHtml(text)}</p></${tag}>`;
      const body = [
        `<tr>${header.map((h) => cell("th", h)).join("")}</tr>`,
        ...rows.map(
          (r) =>
            `<tr>${header.map((_, c) => cell("td", r[c] ?? "")).join("")}</tr>`
        ),
      ];
      out.push(`<table><tbody>${body.join("")}</tbody></table>`);
      continue;
    }

    if (RE.quote.test(line)) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (i < lines.length && RE.quote.test(lines[i])) {
        quoteLines.push(RE.quote.exec(lines[i])![1]);
        i++;
      }
      const paras = quoteLines
        .join("\n")
        .split(/\n\s*\n/)
        .map((p) => p.split("\n").map(inlineMarkdownToHtml).join("<br>"))
        .filter(Boolean);
      out.push(`<blockquote>${paras.map((p) => `<p>${p}</p>`).join("")}</blockquote>`);
      continue;
    }

    if (RE.task.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (i < lines.length && RE.task.test(lines[i])) {
        const m = RE.task.exec(lines[i])!;
        const checked = m[1].toLowerCase() === "x";
        items.push(
          `<li data-type="taskItem" data-checked="${checked}"><p>${inlineMarkdownToHtml(m[2])}</p></li>`
        );
        i++;
      }
      out.push(`<ul data-type="taskList">${items.join("")}</ul>`);
      continue;
    }

    if (RE.bullet.test(line) || RE.ordered.test(line)) {
      flushParagraph();
      const ordered = !RE.bullet.test(line);
      const re = ordered ? RE.ordered : RE.bullet;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i]) && !RE.task.test(lines[i])) {
        items.push(`<li><p>${inlineMarkdownToHtml(re.exec(lines[i])![1])}</p></li>`);
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.join("")}</${tag}>`);
      continue;
    }

    paragraph.push(line.trim());
    i++;
  }
  flushParagraph();
  return out.join("");
}
