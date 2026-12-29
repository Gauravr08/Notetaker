import {
  getDocumentProxy,
  getResolvedPDFJS,
  extractOutline,
  getMeta,
} from "unpdf";
type Page = Awaited<
  ReturnType<Awaited<ReturnType<typeof getDocumentProxy>>["getPage"]>
>;
type Run = { x: number; y: number; size: number; width: number; text: string };
type Matrix = ArrayLike<number>;
function multiply(a: Matrix, b: Matrix) {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
// Illustrated PDFs sometimes paint each letter with its own rotation.
// Read the physical baseline instead of interpreting each rotation as a word break.
async function glyphs(page: Page) {
  const { OPS } = await getResolvedPDFJS();
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack: number[][] = [],
    out: Run[] = [];
  let matrix = [1, 0, 0, 1, 0, 0],
    line = matrix.slice(),
    size = 0,
    advance = 0;
  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save:
        stack.push(matrix);
        break;
      case OPS.restore:
        matrix = stack.pop() ?? matrix;
        break;
      case OPS.transform:
        matrix = multiply(matrix, args);
        break;
      case OPS.setFont:
        size = args[1];
        break;
      case OPS.setTextMatrix:
        line = Array.from((args.length === 1 ? args[0] : args) as Matrix);
        advance = 0;
        break;
      case OPS.moveText:
        line = multiply(line, [1, 0, 0, 1, args[0], args[1]]);
        advance = 0;
        break;
      case OPS.showText: {
        const m = multiply(matrix, line);
        const scale = Math.hypot(m[0], m[1]);
        for (const g of args[0]) {
          if (typeof g === "number") {
            advance -= (size * g) / 1000;
            continue;
          }
          const width = (g.width * size) / 1000;
          if (g.unicode?.trim())
            out.push({
              x: m[4] + advance * m[0],
              y: m[5] + advance * m[1],
              width: width * scale,
              size: Math.abs(size * scale),
              text: g.unicode,
            });
          advance += width;
        }
      }
    }
  }
  return out;
}
function rows(runs: Run[]) {
  const groups: Run[][] = [];
  for (const run of runs.sort((a, b) => b.y - a.y)) {
    const last = groups.at(-1);
    if (
      !last ||
      last[0].y - run.y > Math.max(2.5, Math.min(run.size, last[0].size) * 0.38)
    )
      groups.push([run]);
    else last.push(run);
  }
  return groups
    .map((group) => {
      let text = "",
        right = 0;
      for (const r of group.sort((a, b) => a.x - b.x)) {
        const gap = (r.x - right) / r.size;
        if (text && gap > 0.13) text += gap > 1.7 ? " | " : " ";
        text += r.text;
        right = r.x + r.width;
      }
      return {
        x: group[0].x,
        y: group[0].y,
        text: text.replace(/[ \t]+/g, " ").trim(),
        size: Math.round(group[0].size),
      };
    })
    .filter((l) => l.text);
}
export async function extractBook(bytes: Uint8Array) {
  const doc = await getDocumentProxy(bytes);
  try {
    const meta = await getMeta(doc).catch(() => null);
    const title = (meta?.info as { Title?: string })?.Title?.trim();
    const outline = await extractOutline(doc).catch(() => []);
    const labels = new Map<number, string>();
    function visit(nodes: typeof outline) {
      for (const n of nodes) {
        if (n.targetPageNumber && !labels.has(n.targetPageNumber))
          labels.set(n.targetPageNumber, n.title);
        visit(n.items);
      }
    }
    visit(outline);
    const pages = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const data = await page.getTextContent();
      const runs: Run[] = [];
      for (const t of data.items) {
        if (!("str" in t) || !t.str.trim()) continue;
        const [, , c, d, x, y] = t.transform;
        runs.push({
          x,
          y,
          width: t.width,
          size: Math.hypot(c, d),
          text: t.str,
        });
      }
      const split =
        runs.length > 60 &&
        runs.filter((r) => r.text.trim().length <= 2).length >
          runs.length * 0.55;
      let content = runs;
      if (split) {
        const chars = await glyphs(page);
        if (chars.length >= runs.length * 0.8) content = chars;
      }
      const w = page.view[2],
        h = page.view[3],
        center = w / 2;
      const heading = labels.get(i);
      const raw = rows(content);
      // A decorative page-number strip and centered chapter banner are outside the reading columns.
      const footer = raw.find(
        (l) => l.y < h * 0.09 && /Page\s*\d+/i.test(l.text),
      );
      const banner =
        heading &&
        raw.find(
          (l) =>
            l.y > h * 0.86 &&
            l.text.replace(/\s/g, "") === heading.replace(/\s/g, ""),
        );
      const top = banner ? banner.y - banner.size : Infinity;
      const bottom = footer ? footer.y + footer.size * 1.3 : -Infinity;
      const bodyRuns = content.filter((r) => r.y > bottom && r.y < top);
      const middle = bodyRuns.filter(
        (r) => r.x < center + w * 0.013 && r.x + r.width > center - w * 0.013,
      );
      const divided =
        middle.length < bodyRuns.length * 0.025 &&
        bodyRuns.filter((r) => r.x > center).length > bodyRuns.length * 0.2 &&
        bodyRuns.filter((r) => r.x < center).length > bodyRuns.length * 0.2 &&
        raw.length > 10;
      let lines = rows(bodyRuns).filter((l) => !/^[-–— •]+$/.test(l.text));
      const pairedHeading = lines[0]?.text.includes(" | ") && lines.length > 8;
      if (divided || pairedHeading) {
        // Wide whitespace separates independent pairs of columns and diagram bands.
        const bands: Run[][] = [];
        let previous = Infinity;
        for (const r of bodyRuns.sort((a, b) => b.y - a.y)) {
          if (previous - r.y > Math.max(33, r.size * 2.2)) bands.push([]);
          bands.at(-1)!.push(r);
          previous = r.y;
        }
        lines = bands.flatMap((band) => {
          const wide =
            band.filter((r) => r.x <= center && r.x + r.width >= center)
              .length >
            band.length * 0.007;
          if (
            !(
              pairedHeading && rows(band).some((l) => l.text === lines[0].text)
            ) &&
            (band[0].y - band.at(-1)!.y < 85 ||
              (wide &&
                rows(band).filter((l) => l.text.includes(" | ")).length < 5))
          )
            return rows(band);
          return [
            ...rows(band.filter((r) => r.x < center)),
            ...rows(band.filter((r) => r.x >= center)),
          ];
        });
      }
      const sizes = new Map<number, number>();
      for (const l of lines)
        sizes.set(l.size, (sizes.get(l.size) ?? 0) + l.text.length);
      const peak = Math.max(0, ...sizes.keys());
      const base = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
      lines = lines.filter((l) => !/^[-–— •]+$/.test(l.text));
      const text = lines
        .map((l, index) => {
          const prev = lines[index - 1];
          const gap =
            prev && prev.y - l.y > Math.max(1.92 * l.size, 1.9 * prev.size);
          const header =
            l.size > Math.max(base, peak * 0.89) &&
            l.text.length < 100 &&
            !/[.,;]$/.test(l.text);
          const code = l.size <= Math.max(base * 0.83, split ? peak * 0.7 : 0);
          return (
            (gap ? "\n" : "") + (header ? "## " : code ? "    " : "") + l.text
          );
        })
        .join("\n")
        .trimEnd();
      length += text.length;
      if (length > 500000) throw new Error("PDF_TOO_LONG");
      pages.push({
        number: i,
        heading: heading ?? "",
        text,
        raw: raw.map((l) => l.text).join("\n"),
      });
      page.cleanup();
    }
    return { title, pages };
  } finally {
    await doc.cleanup();
  }
}
