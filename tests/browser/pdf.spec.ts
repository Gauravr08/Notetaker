import { test, expect, type Page } from "@playwright/test";

async function pdf(page: Page, title: string, body: string) {
  await page.setContent("<title>" + title + "</title>" + body);
  return {
    name: title + ".pdf",
    mimeType: "application/pdf",
    buffer: await page.pdf(),
  };
}
async function picker(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import PDF / MD" }).click();
  return chooser;
}
test("Shelf imports all PDF pages as separate editable notes", async ({
  page,
}) => {
  const sample = await pdf(
    page,
    "Reading notes",
    "<p>Introduction to light</p><p style='break-before:page'>Refraction &amp; reflection</p>",
  );
  await page.goto("/");
  const chooser = await picker(page);
  expect(await chooser.element().getAttribute("accept")).toContain(".pdf");
  await chooser.setFiles(sample);
  await page.getByRole("button", { name: /Import without AI/ }).click();
  await expect(page).toHaveURL(/binder=\d+&view=index/);
  const indexUrl = page.url();
  await page
    .getByRole("main")
    .getByText("Page 1", { exact: true })
    .last()
    .click();
  const editor = page.locator('[contenteditable="true"]').first();
  await expect(editor).toContainText("Introduction to light");
  await expect(editor).not.toContainText("Refraction & reflection");
  await expect(page.getByTitle("Reading notes.pdf · PDF p. 1")).toBeVisible();
  await page.goto(indexUrl);
  await page
    .getByRole("main")
    .getByText("Page 2", { exact: true })
    .last()
    .click();
  await expect(editor).toContainText("Refraction & reflection");
});
test("Contents accepts PDFs alongside Markdown and preserves the binder", async ({
  page,
}) => {
  const sample = await pdf(page, "Optics", "Some observations");
  await page.goto("/?binder=2&view=index");
  await (
    await picker(page)
  ).setFiles([
    sample,
    {
      name: "lab.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Experiment log\n\n**Results**"),
    },
  ]);
  await page.getByRole("button", { name: /Import without AI/ }).click();
  const main = page.getByRole("main");
  await expect(main.getByText("Optics", { exact: true })).toBeVisible();
  await expect(main.getByText("Experiment log", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/binder=2&view=index/);
});
test("image-only PDF stops mixed import before writing", async ({ page }) => {
  const blank = await pdf(
    page,
    "Blank",
    "<div style='height:120px;border:1px solid'></div>",
  );
  await page.goto("/");
  await (
    await picker(page)
  ).setFiles([
    {
      name: "untouched.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("Not saved"),
    },
    blank,
  ]);
  await page.getByRole("button", { name: /Import without AI/ }).click();
  await expect(page.getByText(/no readable text/i)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Import PDF / MD" }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open Design studio" }),
  ).toBeVisible();
  await expect(page.getByText("untouched", { exact: true })).toHaveCount(0);
});

test("AI import adds study material and retains the PDF text", async ({
  page,
}) => {
  const sample = await pdf(
    page,
    "Geometry",
    "A triangle has three sides. Draw a triangle.",
  );
  await page.goto("/");
  await (await picker(page)).setFiles(sample);
  await page.getByRole("button", { name: /Import with AI/ }).click();
  await page
    .getByRole("main")
    .getByText("Triangle basics", { exact: true })
    .last()
    .click();
  const editor = page.locator('[contenteditable="true"]').first();
  for (const s of [
    "AI study notes",
    "How many sides",
    "triangle has three sides",
    "Draw a triangle.",
  ])
    await expect(editor).toContainText(s);
});
test("AI import rejects a quotation from a different page", async ({
  page,
}) => {
  const sample = await pdf(page, "Other", "A circle has no corners.");
  await page.goto("/");
  await (await picker(page)).setFiles(sample);
  await page.getByRole("button", { name: /Import with AI/ }).click();
  await expect(page.getByText(/No files saved/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Other · AI study guide/)).toHaveCount(0);
});
