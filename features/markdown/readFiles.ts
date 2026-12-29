export type ImportFile = {
  name: string;
  text: string;
  pdfTitle?: string;
  pdfPages?: import("./plan").PdfPage[];
};
export const MAX_IMPORT_FILES = 30;
export const MAX_IMPORT_CHARS = 500_000;

export async function readFiles(files: File[]) {
  if (files.length > MAX_IMPORT_FILES)
    throw new Error("Choose up to 30 files at a time.");
  const payload: ImportFile[] = [];
  let bytes = 0;
  for (const file of files) {
    const name = file.name;
    let item: ImportFile;
    if (/\.pdf$/i.test(name) || file.type === "application/pdf") {
      if (file.size > 25 * 1024 * 1024)
        throw new Error(name + " exceeds the 25 MB PDF limit.");
      const form = new FormData();
      form.append("file", file);
      form.append("layout", "binder");
      const response = await fetch("/api/sources/extract", {
        method: "POST",
        body: form,
      });
      const { book, error } = await response.json();
      if (!response.ok || !book?.pages?.length)
        throw new Error(
          name + " — " + (error || "No readable PDF text found."),
        );
      item = {
        name,
        text: "",
        pdfTitle: book.title || name.replace(/\.pdf$/i, ""),
        pdfPages: book.pages,
      };
    } else if (/\.(md|markdown|txt)$/i.test(name)) {
      item = { name, text: await file.text() };
    } else
      throw new Error(
        name + " is unsupported. Choose PDF, Markdown or text files.",
      );
    if (item.text.length > MAX_IMPORT_CHARS)
      throw new Error(
        name + " exceeds 500,000 characters. Split it into smaller files.",
      );
    bytes += new TextEncoder().encode(JSON.stringify(item)).length;
    if (bytes > 15 * 1024 * 1024)
      throw new Error("Too much text for one import. Select fewer files.");
    payload.push(item);
  }
  return payload;
}
